#!/usr/bin/env node
// Arsipkan komentar modul dari topik ntfy publik ke comments.json (per modul).
// Aturan: hanya pesan JSON {v:1,id,name,text,module} yang valid, dedupe by id,
// simpan maksimal 100 komentar terbaru per modul.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const ROOT = process.env.COMMENTS_ROOT || process.cwd();
const FILE = process.env.COMMENTS_FILE || path.join(ROOT, 'comments.json');
const DRY_RUN = process.argv.includes('--dry-run') || process.env.DRY_RUN === '1';
const MAX_PER_MODULE = 100;
const MAX_COMMENTS = 500;
const NTFY_BASE = process.env.NTFY_BASE || 'https://ntfy.sh';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchTopic(topic) {
  const url = `${NTFY_BASE}/${encodeURIComponent(topic)}/json?poll=1&since=all`;
  const maxAttempts = 4;
  let lastError = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (res.ok) return await res.text();
      const retryable = res.status === 429 || res.status >= 500;
      lastError = new Error(`HTTP ${res.status}`);
      if (!retryable || attempt === maxAttempts) throw lastError;
    } catch (err) {
      lastError = err;
      if (attempt === maxAttempts) throw err;
    }
    const delay = 1500 * 2 ** (attempt - 1) + Math.floor(Math.random() * 500);
    await sleep(delay);
  }
  throw lastError || new Error('fetch gagal');
}

function cleanText(value, maxLen) {
  return String(value ?? '')
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function parseComment(raw, moduleId) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.v !== 1) return null;
  const id = String(raw.id ?? '').trim();
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(id)) return null;
  if (String(raw.module ?? '') !== moduleId) return null;
  const name = cleanText(raw.name, 32);
  const text = cleanText(raw.text, 500);
  if (name.length < 1 || text.length < 2) return null;
  return { id, name, text };
}

const config = JSON.parse(await readFile(FILE, 'utf8'));
config.version = 1;
config.topics = config.topics || {};
config.comments = config.comments || {};

let added = 0;
for (const [moduleId, topic] of Object.entries(config.topics)) {
  if (!topic || typeof topic !== 'string') continue;
  if (!Array.isArray(config.comments[moduleId])) config.comments[moduleId] = [];
  const existing = new Map();
  for (const item of config.comments[moduleId]) {
    if (item && typeof item.id === 'string') {
      existing.set(item.id, item);
    }
  }
  let text = '';
  try {
    text = await fetchTopic(topic);
  } catch (err) {
    const cause = err?.cause?.code || err?.code || '';
    console.log(`lewati ${moduleId}: ${err?.message || err}${cause ? ` (${cause})` : ''}`);
    continue;
  }
  let changedForModule = false;
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let event;
    try {
      event = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (!event || event.event !== 'message' || typeof event.message !== 'string') continue;
    let payload;
    try {
      payload = JSON.parse(event.message);
    } catch {
      continue;
    }
    const parsed = parseComment(payload, moduleId);
    if (!parsed) continue;
    if (existing.has(parsed.id)) continue;
    const time = Number.isFinite(event.time) ? Math.trunc(event.time) : Math.trunc(Date.now() / 1000);
    const entry = { id: parsed.id, name: parsed.name, text: parsed.text, time };
    existing.set(parsed.id, entry);
    changedForModule = true;
    added += 1;
  }
  if (changedForModule) {
    const merged = Array.from(existing.values())
      .sort((a, b) => (Number(a.time) || 0) - (Number(b.time) || 0) || String(a.id).localeCompare(String(b.id)))
      .slice(-MAX_PER_MODULE);
    config.comments[moduleId] = merged;
  }
}

if (JSON.stringify(config).length > MAX_COMMENTS * 1024) {
  // Batasi ukuran total agar comments.json tetap ringan.
  for (const moduleId of Object.keys(config.comments)) {
    if (Array.isArray(config.comments[moduleId])) {
      config.comments[moduleId] = config.comments[moduleId].slice(-MAX_PER_MODULE);
    }
  }
}

const output = `${JSON.stringify(config, null, 2)}\n`;
if (DRY_RUN) {
  console.log(`[dry-run] ${added} komentar baru.`);
} else {
  let previous = '';
  try { previous = await readFile(FILE, 'utf8'); } catch {}
  if (previous !== output) {
    await writeFile(FILE, output, 'utf8');
    console.log(`comments.json diperbarui: +${added} komentar.`);
  } else {
    console.log(`Tidak ada komentar baru (${added}).`);
  }
}
