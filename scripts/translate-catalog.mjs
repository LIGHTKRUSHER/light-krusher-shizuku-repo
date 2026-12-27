#!/usr/bin/env node
/**
 * Terjemahkan konten teks katalog (modules.json) ke 8 bahasa:
 * en, vi, tl, zh-CN, zh-TW, pt-BR, ja, ms.
 *
 * Output: i18n/<lang>.json berisi subtitle, description, requires, tags,
 * dan changelog[].changes per modul. Cache hash teks ada di i18n/cache.json
 * supaya teks yang tidak berubah tidak dikirim ulang ke layanan terjemahan.
 *
 * Pemakaian:
 *   node scripts/translate-catalog.mjs [--langs=en,ja] [--dry-run] [--force]
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

const ROOT = process.cwd();
const MODULES_PATH = path.join(ROOT, 'modules.json');
const OUT_DIR = path.join(ROOT, 'i18n');
const CACHE_PATH = path.join(OUT_DIR, 'cache.json');

const DRY_RUN = process.argv.includes('--dry-run');
const FORCE = process.argv.includes('--force');
const LANGS_ARG = process.argv.find((arg) => arg.startsWith('--langs='));
const LANGS_FILTER = LANGS_ARG
  ? LANGS_ARG.slice('--langs='.length).split(',').map((s) => s.trim()).filter(Boolean)
  : null;

// kode output -> kode Google Translate
const LANGS = {
  en: 'en',
  vi: 'vi',
  tl: 'tl',
  'zh-CN': 'zh-CN',
  'zh-TW': 'zh-TW',
  'pt-BR': 'pt',
  ja: 'ja',
  ms: 'ms'
};

const ENDPOINT = 'https://translate.googleapis.com/translate_a/t';
const MAX_BATCH_ITEMS = 30;
const MAX_BATCH_ENCODED = 1400;

// Istilah teknis/brand yang tidak boleh diubah penerjemah mesin.
const GLOSSARY = [
  'LIGHT Repo', 'Root/Non-Root', 'Non-Root', 'AxManager', 'Shizuku', 'Magisk', 'KernelSU',
  'LIGHT', 'Game Library', 'Auto Profile', 'Latency Lab', 'Background Freezer', 'Thermal Guard',
  'Charging Guard', 'Smart DNS', 'Gaming Hub', 'Fixed Performance Mode', 'WebUI', 'Gaming',
  'Daily', 'Root', 'Repo', 'Wi-Fi', '60Hz', 'FPS', 'CPU', 'GPU', 'RAM', 'DNS', 'JSON', 'APK',
  'ZIP', 'Android'
].sort((a, b) => b.length - a.length);

const GLOSSARY_RX = new RegExp(
  GLOSSARY.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'),
  'gi'
);

function maskGlossary(text) {
  const values = [];
  const masked = text.replace(GLOSSARY_RX, (match) => {
    const index = values.length;
    values.push(match);
    return `[[${index}]]`;
  });
  return { masked, values };
}

function unmaskGlossary(text, values) {
  return text.replace(/\[\[\s*(\d+)\s*\]\]?/g, (match, index) => values[Number(index)] ?? match);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const hashText = (text) => createHash('sha1').update(text, 'utf8').digest('hex');

function cacheKey(lang, text) {
  return `v4|${lang}|${hashText(text)}`;
}

function hasLetters(text) {
  return /\p{L}/u.test(text);
}

function collectTexts(modules) {
  const seen = new Set();
  const add = (value) => {
    const text = String(value || '').trim();
    if (!text || text.length < 2 || !hasLetters(text)) return;
    seen.add(text);
  };
  for (const mod of modules) {
    add(mod.subtitle);
    add(mod.description);
    add(mod.requires);
    for (const tag of mod.tags || []) add(tag);
    for (const entry of mod.changelog || []) {
      for (const change of entry.changes || []) add(change);
    }
  }
  return [...seen];
}

async function translateBatch(targetLang, texts) {
  const params = new URLSearchParams();
  params.set('client', 'gtx');
  params.set('sl', 'id');
  params.set('tl', targetLang);
  params.set('dt', 't');
  const masks = texts.map((text) => maskGlossary(text));
  for (const item of masks) params.append('q', item.masked);
  const url = `${ENDPOINT}?${params.toString()}`;

  let lastError = null;
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (light-krusher-catalog-translator)' }
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
      const data = await res.json();
      const out = Array.isArray(data)
        ? data.map((item) => (typeof item === 'string' ? item : Array.isArray(item) ? String(item[0] ?? '') : ''))
        : [];
      if (out.length !== texts.length) {
        throw new Error(`jumlah hasil ${out.length} != ${texts.length}`);
      }
      return out.map((item, index) => unmaskGlossary(item, masks[index].values));
    } catch (error) {
      lastError = error;
      if (attempt < 5) await sleep(1500 * 2 ** (attempt - 1));
    }
  }
  throw lastError;
}

function makeBatches(texts) {
  const batches = [];
  let current = [];
  let encoded = 0;
  for (const text of texts) {
    const size = encodeURIComponent(text).length + 3;
    if (size > MAX_BATCH_ENCODED) {
      // Teks ekstrem panjang: kirim sendiri (GET mungkin kepanjangan, tetap dicoba).
      if (current.length > 0) {
        batches.push(current);
        current = [];
        encoded = 0;
      }
      batches.push([text]);
      continue;
    }
    if (current.length >= MAX_BATCH_ITEMS || (current.length > 0 && encoded + size > MAX_BATCH_ENCODED)) {
      batches.push(current);
      current = [];
      encoded = 0;
    }
    current.push(text);
    encoded += size;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

async function fetchTranslatedBatch(targetLang, text) {
  // Fallback untuk teks yang terlalu panjang buat GET: potong per 450 karakter di batas kata.
  if (encodeURIComponent(text).length + 3 <= MAX_BATCH_ENCODED) {
    const [value] = await translateBatch(targetLang, [text]);
    return value;
  }
  const chunks = [];
  let rest = text;
  while (rest.length > 0) {
    let cut = Math.min(rest.length, 420);
    if (cut < rest.length) {
      const space = rest.lastIndexOf(' ', cut);
      if (space > 200) cut = space + 1;
    }
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  const parts = [];
  for (const chunk of chunks) {
    const [value] = await translateBatch(targetLang, [chunk.trim()]);
    parts.push(value.trim());
  }
  return parts.join(' ');
}

async function translateAll(lang, texts, cache) {
  const missing = [];
  for (const text of texts) {
    if (!FORCE && cache[cacheKey(lang, text)]) continue;
    missing.push(text);
  }
  const failed = new Set();
  if (missing.length === 0) return { translated: 0, failed: 0, batches: 0 };

  const batches = makeBatches(missing);
  console.log(`    ${lang}: ${missing.length} teks baru dalam ${batches.length} batch`);
  let translated = 0;
  for (const batch of batches) {
    try {
      let results;
      try {
        results = await translateBatch(LANGS[lang], batch);
        for (let i = 0; i < batch.length; i += 1) {
          const value = String(results[i] || '').trim();
          if (!value) {
            failed.add(batch[i]);
            continue;
          }
          cache[cacheKey(lang, batch[i])] = value;
          translated += 1;
        }
      } catch (batchError) {
        // Coba satu per satu untuk batch yang gagal (mis. satu teks bikin error).
        for (const text of batch) {
          try {
            const value = await fetchTranslatedBatch(LANGS[lang], text);
            if (!value) {
              failed.add(text);
              continue;
            }
            cache[cacheKey(lang, text)] = value;
            translated += 1;
          } catch (singleError) {
            console.error(`    ! teks ${lang} gagal: ${singleError.message} :: ${text.slice(0, 60)}`);
            failed.add(text);
          }
          await sleep(300);
        }
      }
    } catch (error) {
      console.error(`    ! batch ${lang} gagal: ${error.message}`);
      for (const text of batch) failed.add(text);
    }
    await sleep(400);
  }
  return { translated, failed: failed.size, batches: batches.length };
}

function trim(value) {
  return String(value || '').trim();
}

function buildLangFile(lang, modules, cache) {
  const tr = (text) => {
    const source = trim(text);
    if (!source) return '';
    return cache[cacheKey(lang, source)] || source;
  };
  const mods = {};
  for (const mod of modules) {
    const entry = {
      subtitle: tr(mod.subtitle),
      description: tr(mod.description),
      requires: tr(mod.requires),
      tags: (mod.tags || []).map((tag) => tr(tag)),
      changelog: (mod.changelog || []).map((item) => ({
        version: item.version,
        changes: (item.changes || []).map((change) => tr(change))
      }))
    };
    mods[mod.id] = entry;
  }
  return { lang, source: 'modules.json', modules: mods };
}

async function readJsonFile(filePath, fallback) {
  try {
    return JSON.parse(await readFile(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

async function writeIfChanged(filePath, content) {
  let current = null;
  try {
    current = await readFile(filePath, 'utf8');
  } catch {
    current = null;
  }
  if (current === content) return false;
  if (!DRY_RUN) {
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, content);
  }
  return true;
}

async function main() {
  const modules = JSON.parse(await readFile(MODULES_PATH, 'utf8'));
  const texts = collectTexts(modules);
  const cache = await readJsonFile(CACHE_PATH, {});
  const langs = Object.keys(LANGS).filter((lang) => !LANGS_FILTER || LANGS_FILTER.includes(lang));

  console.log(`Terjemahan katalog: ${modules.length} modul, ${texts.length} teks unik, ${langs.length} bahasa.`);
  if (DRY_RUN) console.log('Mode dry-run: file tidak diubah.');

  const cacheBefore = JSON.stringify(cache);
  let totalFailed = 0;

  for (const lang of langs) {
    const stats = await translateAll(lang, texts, cache);
    totalFailed += stats.failed;
    const output = buildLangFile(lang, modules, cache);
    const changed = await writeIfChanged(
      path.join(OUT_DIR, `${lang}.json`),
      `${JSON.stringify(output, null, 2)}\n`
    );
    console.log(`  ${lang}: diterjemahkan ${stats.translated} teks${stats.failed ? `, gagal ${stats.failed}` : ''}${changed ? ', file diperbarui' : ', sudah sama'}`);
  }

  if (JSON.stringify(cache) !== cacheBefore) {
    const sorted = Object.fromEntries(Object.keys(cache).sort().map((key) => [key, cache[key]]));
    await writeIfChanged(CACHE_PATH, `${JSON.stringify(sorted, null, 2)}\n`);
  } else if (totalFailed === 0) {
    console.log('Cache terjemahan tidak berubah.');
  }

  if (totalFailed > 0) {
    console.error(`Selesai dengan ${totalFailed} teks gagal diterjemahkan (dicoba lagi pada run berikutnya).`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
