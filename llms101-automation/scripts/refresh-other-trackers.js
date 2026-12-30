/**
 * llms101.com — refresh the Epoch ECI table on other-trackers.html
 *
 * Run: node scripts/refresh-other-trackers.js
 * No API key, no LLM: downloads Epoch AI's published ECI CSV (CC BY) and
 * rewrites the rows between the ECI-ROWS markers in other-trackers.html.
 * Fails loudly (non-zero exit, file untouched) if the CSV looks wrong.
 */

import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..', '..');
const PAGE_PATH = path.join(ROOT, 'other-trackers.html');
const CSV_URL = 'https://epoch.ai/data/eci_scores.csv';
const TOP_N = 10;
const MIN_ROWS = 100;
const REQUIRED = ['Display name', 'eci', 'eci_ci_low', 'eci_ci_high', 'Organization', 'Model accessibility'];

function log(msg) {
  console.log(`[${new Date().toISOString()}] ${msg}`);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
function formatOrdinalDate(isoDate) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  return `${ordinal(d.getUTCDate())} ${d.toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' })} ${d.getUTCFullYear()}`;
}

export function parseCsv(text) {
  const rows = [];
  let row = [], field = '', inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  const [header, ...body] = rows;
  return body.map(r => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
}

export function selectTop(records, n = TOP_N) {
  if (records.length < MIN_ROWS) throw new Error(`ECI CSV has only ${records.length} rows (expected >= ${MIN_ROWS}) — refusing to publish`);
  for (const col of REQUIRED) {
    if (!(col in records[0])) throw new Error(`ECI CSV is missing column "${col}" — Epoch may have changed the format`);
  }
  const scored = records
    .map(r => ({ ...r, _eci: Number(r.eci) }))
    .filter(r => Number.isFinite(r._eci) && r['Display name']);
  if (scored.length < MIN_ROWS) throw new Error(`Only ${scored.length} rows have a numeric ECI — refusing to publish`);
  return scored.sort((a, b) => b._eci - a._eci).slice(0, n);
}

export function renderRows(top) {
  return top.map((r, i) => {
    const access = r['Model accessibility'] || '—';
    const lo = Number(r.eci_ci_low), hi = Number(r.eci_ci_high);
    const range = Number.isFinite(lo) && Number.isFinite(hi) ? `${lo.toFixed(0)}–${hi.toFixed(0)}` : '—';
    return `        <tr>
          <td class="num">${i + 1}</td>
          <td class="strong">${escapeHtml(r['Display name'])}</td>
          <td data-label="Organisation">${escapeHtml(r.Organization || '—')}</td>
          <td class="num" data-label="ECI score">${r._eci.toFixed(1)}</td>
          <td class="num" data-label="Likely range">${range}</td>
          <td data-label="Access">${escapeHtml(access)}</td>
        </tr>`;
  }).join('\n');
}

async function main() {
  log(`Downloading ${CSV_URL}`);
  const res = await fetch(CSV_URL, { headers: { 'User-Agent': 'llms101-bot (+https://llms101.com)' } });
  if (!res.ok) throw new Error(`Epoch CSV download failed: HTTP ${res.status}`);
  const top = selectTop(parseCsv(await res.text()));
  log(`Top ${top.length}: ${top.map(r => r['Display name']).join(', ')}`);

  const today = new Date().toISOString().slice(0, 10);
  let html = await fs.readFile(PAGE_PATH, 'utf8');

  const rowsRe = /(<!-- ECI-ROWS:START -->)[\s\S]*?(<!-- ECI-ROWS:END -->)/;
  const dateRe = /(<!-- ECI-DATE:START -->)[\s\S]*?(<!-- ECI-DATE:END -->)/;
  if (!rowsRe.test(html) || !dateRe.test(html)) throw new Error('other-trackers.html is missing the ECI markers');

  html = html.replace(rowsRe, `$1\n${renderRows(top)}\n        $2`);
  html = html.replace(dateRe, `$1${formatOrdinalDate(today)}$2`);
  html = html.replace(/("dateModified":\s*")[^"]*(")/, `$1${today}$2`);

  await fs.writeFile(PAGE_PATH, html, 'utf8');
  log('other-trackers.html updated');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(err => { console.error(`ERROR: ${err.message}`); process.exit(1); });
}
