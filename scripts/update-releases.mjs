#!/usr/bin/env node
/**
 * Cek GitHub Releases terbaru untuk setiap modul yang punya field "source".
 * Kalau ada versi baru: unduh APK terbaru, ganti file lama, perbarui
 * version / size / updated / file / changelog di modules.json.
 *
 * Pemakaian: node scripts/update-releases.mjs [--dry-run]
 */
import { readFile, writeFile, unlink } from 'node:fs/promises';
import path from 'node:path';

const API = 'https://api.github.com';
const TOKEN = process.env.GITHUB_TOKEN || '';
const DRY_RUN = process.argv.includes('--dry-run');
const ROOT = process.cwd();
const MODULES_PATH = path.join(ROOT, 'modules.json');

const baseHeaders = {
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'light-krusher-repo-updater'
};
if (TOKEN) baseHeaders.Authorization = `Bearer ${TOKEN}`;

async function request(url, extraHeaders = {}) {
  const res = await fetch(url, {
    headers: { ...baseHeaders, ...extraHeaders },
    redirect: 'follow'
  });
  if (!res.ok) throw new Error(`GitHub API ${res.status} ${res.statusText} (${url})`);
  return res;
}

function normalizeVersion(tag) {
  const value = String(tag || '').trim();
  if (!value) return '';
  return /^v/i.test(value) ? `v${value.slice(1)}` : `v${value}`;
}

function formatSize(bytes) {
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function cleanInline(text) {
  return String(text || '')
    .replace(/<!--.*?-->/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|`|~~)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseChangelog(body) {
  const lines = String(body || '').split(/\r?\n/);
  const changes = [];

  for (const raw of lines) {
    const line = raw.trim();
    const match = line.match(/^[-*]\s+(.+)$/);
    if (!match) continue;
    const text = cleanInline(match[1]).replace(/^[-*]\s*/, '');
    if (!text || text.length < 4) continue;
    if (/^(add files via upload|co-authored-by)/i.test(text)) continue;
    if (!changes.includes(text)) changes.push(text);
    if (changes.length >= 6) break;
  }

  if (changes.length === 0) {
    const first = lines
      .map((line) => line.trim())
      .find((line) => line && !line.startsWith('#') && !line.startsWith('<!--'));
    if (first) changes.push(cleanInline(first).slice(0, 200));
  }

  if (changes.length === 0) changes.push('Rilis terbaru dari GitHub Releases.');
  return changes;
}

function pickApkAsset(assets) {
  const apks = (assets || []).filter((asset) => /\.apk$/i.test(asset.name || ''));
  if (apks.length === 0) return null;
  return apks.find((asset) => !/debug|unsigned/i.test(asset.name)) || apks[0];
}

function relativeFile(mod) {
  return String(mod.file || '').replace(/^\.\//, '');
}

async function updateModule(mod, modules) {
  const res = await request(`${API}/repos/${mod.source}/releases/latest`);
  const release = await res.json();
  const version = normalizeVersion(release.tag_name);
  const current = normalizeVersion(mod.version);

  if (!version) {
    console.log('  ! rilis terbaru tidak punya tag, dilewati');
    return false;
  }
  if (version === current) {
    console.log(`  = sudah terbaru (${version})`);
    return false;
  }

  const asset = pickApkAsset(release.assets);
  if (!asset) {
    console.log(`  ! rilis ${version} tidak punya asset .apk, dilewati`);
    return false;
  }

  const oldRel = relativeFile(mod);
  const newRel = `downloads/${asset.name}`;
  const updated = String(release.published_at || release.created_at || new Date().toISOString()).slice(0, 10);
  const changes = parseChangelog(release.body);

  console.log(`  + update ${current || '(kosong)'} -> ${version}`);
  console.log(`    asset : ${asset.name} (${asset.size} bytes)`);
  console.log(`    file  : ${oldRel || '-'} -> ${newRel}`);

  if (!DRY_RUN) {
    const download = await request(asset.url, { Accept: 'application/octet-stream' });
    const buffer = Buffer.from(await download.arrayBuffer());
    if (buffer.length < 4 || buffer.subarray(0, 2).toString('latin1') !== 'PK') {
      throw new Error(`Asset ${asset.name} bukan APK/ZIP yang valid`);
    }
    if (buffer.length !== asset.size) {
      console.warn(`    ! ukuran unduhan ${buffer.length} beda dari metadata ${asset.size}`);
    }
    await writeFile(path.join(ROOT, newRel), buffer);

    const stillUsed = modules.some((other) => other !== mod && relativeFile(other) === oldRel);
    if (oldRel && oldRel !== newRel && oldRel.startsWith('downloads/') && !stillUsed) {
      try {
        await unlink(path.join(ROOT, oldRel));
        console.log(`    - file lama dihapus: ${oldRel}`);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
  }

  mod.version = version;
  mod.file = `./${newRel}`;
  mod.size = formatSize(asset.size);
  mod.updated = updated;

  if (!Array.isArray(mod.changelog)) mod.changelog = [];
  if (!mod.changelog.some((entry) => normalizeVersion(entry.version) === version)) {
    mod.changelog.unshift({ version, date: updated, changes });
    mod.changelog = mod.changelog.slice(0, 5);
  }
  return true;
}

async function main() {
  if (DRY_RUN) console.log('Mode dry-run: file tidak diubah.\n');

  const modules = JSON.parse(await readFile(MODULES_PATH, 'utf8'));
  const targets = modules.filter((mod) => mod.source);
  console.log(`Cek ${targets.length} modul dengan sumber GitHub Releases...\n`);

  let changed = false;
  const failures = [];

  for (const mod of targets) {
    console.log(`== ${mod.name} (${mod.source})`);
    try {
      if (await updateModule(mod, modules)) changed = true;
    } catch (error) {
      console.error(`  ! gagal: ${error.message}`);
      failures.push(`${mod.name}: ${error.message}`);
    }
  }

  if (changed && !DRY_RUN) {
    await writeFile(MODULES_PATH, `${JSON.stringify(modules, null, 2)}\n`);
    console.log('\nmodules.json diperbarui.');
  } else if (!changed) {
    console.log('\nTidak ada update.');
  }

  if (failures.length > 0) {
    console.error(`\n${failures.length} modul gagal dicek.`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
