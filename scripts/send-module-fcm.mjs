#!/usr/bin/env node
// Kirim notifikasi FCM per modul (data-only, English di app) ke topic module_<id>
// untuk setiap modul yang baru saja diperbarui katalognya oleh update-releases.mjs.
import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';

const CHANGED_FILE = process.env.CHANGED_MODULES_FILE || '';
const rawEnv = process.env.FIREBASE_SERVICE_ACCOUNT || '';
const DRY_RUN = process.argv.includes('--dry-run');
const BASE_URL = 'https://lightkrusher.github.io/light-krusher-shizuku-repo/';

if (!CHANGED_FILE) {
  console.log('CHANGED_MODULES_FILE belum diset, notifikasi modul dilewati.');
  process.exit(0);
}

let entries = [];
try {
  entries = JSON.parse(await readFile(CHANGED_FILE, 'utf8'));
} catch {
  entries = [];
}

const targets = (Array.isArray(entries) ? entries : []).filter(
  (m) => m && typeof m.id === 'string' && m.id.trim() && m.id !== 'light-repo',
);

if (targets.length === 0) {
  console.log('Tidak ada update modul baru untuk dikirim.');
  process.exit(0);
}

function topicFor(id) {
  return `module_${String(id).replace(/[^A-Za-z0-9_.~-]/g, '_')}`;
}

const messages = targets.map((m) => {
  const version = String(m.version || '').trim().replace(/^v/i, '');
  const iconPath = String(m.icon || '').trim()
    .replace(/^https?:\/\/[^/]+\//i, '')
    .replace(/^\.?\//, '');
  const data = {
    type: 'module_update',
    module: String(m.id).trim(),
    name: String(m.name || m.id).trim(),
    version,
  };
  const note = String(m.note || '').trim().slice(0, 160);
  if (note) data.note = note;
  if (iconPath) data.icon = `${BASE_URL}${iconPath}`;
  return { topic: topicFor(m.id), data, label: `${m.name || m.id} v${version}` };
});

if (DRY_RUN) {
  for (const m of messages) console.log(`[dry-run] ${m.topic} ${JSON.stringify(m.data)}`);
  process.exit(0);
}

if (!rawEnv) {
  console.log('Secret FIREBASE_SERVICE_ACCOUNT belum diset, notifikasi modul dilewati.');
  process.exit(0);
}

function loadServiceAccount(value) {
  const trimmed = value.trim();
  if (trimmed.startsWith('{')) return JSON.parse(trimmed);
  return JSON.parse(Buffer.from(trimmed, 'base64').toString('utf8'));
}

const sa = loadServiceAccount(rawEnv);
const b64url = (input) => Buffer.from(input).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify({
  iss: sa.client_email,
  scope: 'https://www.googleapis.com/auth/firebase.messaging',
  aud: 'https://oauth2.googleapis.com/token',
  iat: now,
  exp: now + 3600,
}))}`;
const signer = crypto.createSign('RSA-SHA256');
signer.update(unsigned);
const assertion = `${unsigned}.${signer.sign(sa.private_key, 'base64url')}`;

const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  }),
});
const tokenText = await tokenRes.text();
if (!tokenRes.ok) {
  console.error('Gagal ambil token OAuth:', tokenRes.status, tokenText);
  process.exit(1);
}
const { access_token: accessToken } = JSON.parse(tokenText);

let failed = 0;
for (const m of messages) {
  const payload = {
    message: {
      topic: m.topic,
      data: m.data,
      android: { priority: 'HIGH', ttl: '86400s' },
    },
  };
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  if (!res.ok) {
    failed += 1;
    console.error(`Gagal kirim FCM modul ${m.label} -> ${m.topic}:`, res.status, text);
  } else {
    console.log(`FCM modul terkirim: ${m.label} -> ${m.topic}: ${text}`);
  }
}
if (failed > 0) process.exit(1);
