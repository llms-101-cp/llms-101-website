/**
 * Monthly check of ai-courses.html, called from fortnightly-review.js (full mode).
 *
 * REPORT ONLY: the page is hand-maintained, so this never edits a course entry.
 * Two passes:
 *   1. Free link check: dead (404/410), moved (redirect), or unverifiable
 *      (bot-blocked etc; reported, not treated as broken).
 *   2. One web_search call asking whether each course still exists and whether
 *      its Free/Paid placement, level and summary still hold.
 *
 * The page's "Checked <date>" badge is bumped only when both passes are clean.
 */

import { callWithRetry } from './api-retry.js';

const WEB_SEARCH_TOOL = { type: 'web_search_20250305', name: 'web_search', max_uses: 24 };
const MAX_CONTINUATIONS = 5;

const stripTags = s => s.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

export function extractCourses(html) {
  const courses = [];
  for (const [, tier, table] of html.matchAll(/<table id="(free|paid)-table">([\s\S]*?)<\/table>/g)) {
    for (const [, level, row] of table.matchAll(/<tr data-level="([a-z]+)">([\s\S]*?)<\/tr>/g)) {
      const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m => m[1]);
      const url = (row.match(/href="(https?:\/\/[^"]+)"/) || [])[1];
      if (!url || cells.length < 4) continue;
      courses.push({ tier, level, url, name: stripTags(cells[0]), provider: stripTags(cells[1]), summary: stripTags(cells[3]) });
    }
  }
  return courses;
}

const normaliseUrl = u => {
  const x = new URL(u);
  return x.host.replace(/^www\./, '') + x.pathname.replace(/\/+$/, '');
};

export async function checkCourseLinks(courses, { fetchImpl = fetch, timeoutMs = 10000 } = {}) {
  const dead = [], moved = [], unverified = [];
  for (const { name, url } of courses) {
    try {
      const res = await fetchImpl(url, { redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
      if (res.status === 404 || res.status === 410) dead.push({ name, url, detail: `HTTP ${res.status}` });
      else if (!res.ok) unverified.push({ name, url, detail: `HTTP ${res.status}` });
      // Landing deeper under the same address (e.g. a first chapter) is fine.
      else if (res.url && !`${normaliseUrl(res.url)}/`.startsWith(`${normaliseUrl(url)}/`)) moved.push({ name, url, detail: res.url });
      await res.body?.cancel();
    } catch (err) {
      unverified.push({ name, url, detail: err.message });
    }
  }
  return { dead, moved, unverified };
}

async function factCheckCourses(client, courses, log) {
  const todayISO = new Date().toISOString().slice(0, 10);
  const system = `You check a course list on llms101.com, an educational site. Today is ${todayISO}.
For each course use web_search to see whether it still exists and whether its
Free/Paid placement, level and summary are still accurate. "free" means it can be
followed without paying. Report "issue" only with evidence from search results,
and "unverified" when you could not confirm either way. Do not guess.`;
  const user = `COURSES (JSON):
${JSON.stringify(courses, null, 1)}

Return ONLY JSON, no markdown fences, one entry per course:
{ "results": [ { "url": "<url exactly as given>", "status": "ok" | "issue" | "unverified", "note": "..." } ] }`;

  const messages = [{ role: 'user', content: user }];
  let message;
  for (let i = 0; i <= MAX_CONTINUATIONS; i++) {
    message = await callWithRetry(
      () => client.messages.create({ model: 'claude-opus-4-8', max_tokens: 16000, system, messages, tools: [WEB_SEARCH_TOOL] }),
      'course check',
      { log }
    );
    // A long server-tool turn can pause; send it back to let it finish.
    if (message.stop_reason !== 'pause_turn') break;
    messages.push({ role: 'assistant', content: message.content });
  }
  if (message.stop_reason !== 'end_turn') {
    throw new Error(`course check did not finish (stop_reason: ${message.stop_reason})`);
  }

  // Citations split the answer across text blocks, so join without separators.
  const text = message.content.filter(b => b.type === 'text').map(b => b.text).join('');
  const start = text.indexOf('{"results"') !== -1 ? text.indexOf('{"results"') : text.indexOf('{');
  const { results } = JSON.parse(text.slice(start, text.lastIndexOf('}') + 1));

  // A course the response skipped counts as unverified, never as clean.
  return courses.map(c => {
    const r = results.find(x => x.url === c.url);
    return { name: c.name, url: c.url, status: r?.status ?? 'unverified', note: r?.note ?? 'no result returned' };
  });
}

export async function checkCourses(client, html, { log = console.log, fetchImpl } = {}) {
  const courses = extractCourses(html);
  if (!courses.length) throw new Error('no courses found in ai-courses.html — check the table markup');
  log(`Checking ${courses.length} courses on ai-courses.html`);
  const links = await checkCourseLinks(courses, { fetchImpl });
  const result = { total: courses.length, ...links, facts: [], error: null, clean: false };
  try {
    result.facts = await factCheckCourses(client, courses, log);
  } catch (err) {
    result.error = err.message;
    log(`WARNING: course fact-check failed — ${err.message}`);
  }
  result.clean = !result.error && !links.dead.length && !links.moved.length
    && result.facts.every(f => f.status === 'ok');
  return result;
}

export function courseReportLines(r) {
  const lines = ['AI COURSES PAGE (report only — edit ai-courses.html by hand):'];
  if (!r) return [...lines, '  Not checked this run — see the workflow log.'];
  if (r.clean) lines.push(`  All ${r.total} courses passed; the "Checked" date was updated.`);
  if (r.error) lines.push(`  Fact-check failed: ${r.error}`);
  for (const d of r.dead) lines.push(`  • DEAD: ${d.name} — ${d.url} (${d.detail})`);
  for (const d of r.moved) lines.push(`  • MOVED: ${d.name} — ${d.url} → ${d.detail}`);
  for (const f of r.facts.filter(f => f.status !== 'ok')) lines.push(`  • ${f.status.toUpperCase()}: ${f.name} — ${f.note}`);
  for (const d of r.unverified) lines.push(`  • link not checkable: ${d.name} (${d.detail})`);
  return lines;
}
