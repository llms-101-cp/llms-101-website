# Aggregate Tracker — design draft (2026-12-30)

**Status: SUPERSEDED 2026-12-30.** Not built. The terms review (sections 9-10) showed
too few openly licensed sources for a real aggregate, so the site shipped a simpler
"Other Trackers" page instead (Epoch ECI table + a directory of trackers). See
ARCHITECTURE.md, "Other Trackers". Kept for the reasoning if the idea is revisited,
e.g. once Artificial Analysis, OpenRouter or others grant permission.

## 1. What it is

A new page, **"Meta Tracker"** (`/meta-tracker`), that does not
rank models itself. It collects the rankings published by independent AI-model
trackers and shows one combined scoreboard, with every number traceable to the
tracker it came from.

`tracker.html` stays as the site's own, hand-reviewed, editorial view. The new page
answers a different question: "where do the trackers agree?"

## 2. Sources

Pilot with sources that were reachable without a bot check on 2026-12-30.
Reachable does not mean permitted: section 6 gates each source on its terms.

| Source | Measures | Scale | Pilot? |
|---|---|---|---|
| Artificial Analysis | quality index, speed, price | index 0-100 | yes |
| Epoch AI models database | benchmark aggregate / capability | index | yes |
| LiveBench | contamination-resistant benchmark | % | yes |
| OpenRouter rankings | real usage share | token share | yes (separate column, see 4) |
| SWE-bench / Aider | coding | % | later |
| Arena (arena.ai, was LMArena) | human preference | Elo | later: leaderboards sit behind a Cloudflare check and the Arena API is an inference gateway, not a rankings feed |
| HF Open LLM Leaderboard | - | - | no: retired 2025 |

Moved since last checked: Scale SEAL is now `labs.scale.com/leaderboard`; Vellum is now
`llmleaderboard.com`. This is why section 5 includes a source-health check.

## 3. Scoring method

Raw scores cannot be mixed (Elo vs index vs %). Use **rank aggregation**:

1. Per source, convert each model's score to a rank within that source.
2. Normalise to a 0-100 percentile so sources with different model counts compare.
3. Aggregate score = mean percentile across the sources that ranked the model.
4. Show `n/N sources` beside every score. A model needs a minimum number of quality sources (2 in the pilot, 3 later, see section 8) to be
   ranked; otherwise it is listed under "Not enough data".
5. Show **spread** (best and worst source rank) so disagreement is visible, not hidden
   inside an average.

Rules that keep it honest:
- Model-name matching is the hard part (`gpt-6.2-sol` vs `GPT-6.2 Sol`). Keep a reviewed
  alias table, `content/meta-tracker/aliases.json`. An unmatched name is reported, never
  guessed.
- Variants (reasoning on/off, dated snapshots) are matched to the base model only when the
  alias table says so.
- Usage share (OpenRouter) measures popularity, not quality. Show it as its own column and
  keep it out of the quality aggregate.

## 4. Page layout

- Hero: "Updated" badge (ordinal date, site standard) and a one-paragraph explainer.
- Main table: rank, model, aggregate score, `n/N sources`, spread, one column per source
  showing that source's rank with a link out to the source.
- "Where trackers disagree": the 5 models with the widest spread.
- Source panel: each source, what it measures, last checked, health status.
- Method section, linked from the existing `/methodology` page.
- Mobile: table collapses to cards with per-source ranks in a disclosure.

## 5. Pipeline fit

Mirror the existing monthly tracker job (`monthly-tracker-refresh.yml` and
`generate-tracker.js`): scheduled job, fresh branch, PR, **human clicks merge**. Public
ranking errors are visible and the review step is cheap, the same reasoning as the tracker.

New files:
- `llms101-automation/scripts/generate-scoreboard.js`
- `llms101-automation/scripts/sources/{artificial-analysis,epoch,livebench,openrouter}.js`:
  one small adapter per source, each returning `[{ model, score, rank, asOf, url }]`
- `content/meta-tracker/aliases.json` (reviewed by hand)
- `content/meta-tracker/data.json` (generated; the page renders from this)
- `scoreboard.html`, a nav entry in `content/settings/nav.json`, a changelog entry, an
  ARCHITECTURE.md section

Data collection is **deterministic first**: use a source's published data file or API where
one exists, with the adapter parsing it in plain code. Use the model only as a last-resort
reader for a page with no structured data, and then require two independent reads to agree.
Do not use unconstrained web search for numbers, which is the weakness already noted in the
tracker's methodology.

Source-health check, run every refresh:
- Fetch succeeded, parsed N models, newest `asOf` is under 45 days old.
- On failure, drop the source from that run, say so on the page ("Source X unavailable"),
  and put it in the report email. Never silently fall back to stale data.
- If fewer than 3 sources (2 quality) are healthy, do not open a PR.

Gate (matches the existing pre-merge discipline): the PR description lists rank changes of
more than 5 places and any model newly matched or unmatched.

## 6. Risks

- **Terms and licensing.** Republishing another tracker's numbers may be restricted. Plan: show
  only our derived percentile and rank, link to the source for its raw figures, and read each
  source's terms (and `robots.txt`) before building its adapter. A source with unclear terms
  stays out until you decide.
- **Bot protection.** A source that blocks automated fetches is excluded, not worked around.
- **Name matching errors** produce a confidently wrong row. Mitigated by the alias table and
  the PR diff review.
- **Source bias.** Vendors can tune to a popular benchmark. The spread column and the `n/N`
  count are the mitigation; the method page says so plainly.
- **Maintenance.** Each adapter breaks when its source changes layout. The health check turns
  that into a visible flag rather than a bad number.

## 7. Build order

1. Read terms for the four pilot sources; keep those that permit it.
2. One adapter end to end (Artificial Analysis) writing `data.json`.
3. Aggregation and alias table; a unit test over a fixed fixture.
4. Page rendering from `data.json`.
5. Remaining adapters, then the workflow and PR automation, then docs and changelog.

## 8. Decisions (settled 2026-12-30)

1. **Name and URL:** "Meta Tracker" at `/meta-tracker` (`meta-tracker.html`, plus a
   `_redirects` line like the existing `/tracker` one). Wherever this doc says
   "Tracker of Trackers" or `/scoreboard`, read "Meta Tracker" and `/meta-tracker`.
2. **Minimum sources:** the pilot has 4 sources but only 3 of them measure quality
   (Artificial Analysis, Epoch AI, LiveBench); OpenRouter measures usage. A minimum of 4
   would therefore rank nothing. Rule: a model needs **2 quality sources** during the pilot
   and is labelled "limited data" at 2; this rises to **3** once a fourth quality source is
   added. The Arena and coding trackers are the likely fourth.
3. **Usage share:** in the pilot, as its own column, kept out of the quality aggregate.
4. **Nav:** new item "Meta Tracker" in the "Models and AI Tracking" group of
   `content/settings/nav.json`, directly after "Model Tracker".
5. **Cadence:** monthly, in line with the Model Tracker (cron `0 9 1 * *`, the 1st of each
   month). Run it as a separate workflow so a failure in one does not block the other.

## 9. Terms review (2026-12-30)

Read from the live sites. Not legal advice; a source's terms can change.

| Source | robots.txt | Terms finding | Verdict |
|---|---|---|---|
| Epoch AI | allows `/data` (blocks only `/assets/` and benchmark-problem paths) | Data "free to use, distribute, and reproduce" under **CC BY**: credit the source and authors. Stated on the data page and in its FAQ. | **Usable.** Cite as "Epoch AI, Data on AI models, epoch.ai". |
| Artificial Analysis | allows all | Terms of Use (2.2, 3.3): personal, non-commercial use only; no copying, republishing or displaying the Site's content; **no automated requests or scraping**; no building a "similar or competitive" product. A separate Pro Data Platform licence exists (PDF linked from their site, **not read**). | **Blocked** without written permission or a paid licence. |
| OpenRouter | allows `/rankings` | Terms (s.12): the Site's "Materials" are OpenRouter's or its licensors', and you "may not make use of the Materials" unless expressly authorised. `/api/v1/models` is a documented public endpoint (491 models, includes a `benchmarks` field) but carries **no usage-share rankings**. Their `/data` page says aggregated usage data is shared, so a data arrangement may exist. | **Rankings blocked** without permission. The models endpoint is usable for model metadata. |
| LiveBench | allows all | Code repo is **Apache-2.0**. I found no licence or terms for the leaderboard data on the site. Dataset licences on Hugging Face were **not checked**. | **Unconfirmed.** |

Consequence for the pilot: only Epoch is confirmed usable, so the minimum-2-quality-sources
rule cannot be met yet. See decisions below.

## 10. Open-source candidates checked (2026-12-30, option 2)

| Source | Licence / status | Verdict |
|---|---|---|
| Epoch AI: ECI + benchmarks hub | CC BY. CSV downloads (ECI model scores, per-benchmark results), updated daily. Caveat: benchmark rows taken from external projects "retain their original licensing". | **Usable.** Build on the ECI CSVs; check per-benchmark licences before using hub rows. |
| MTEB results | CC0 | Licensed, but ranks embedding models, which barely overlap the chat models we track. Skip for the aggregate. |
| Aider leaderboard | Repo is Apache-2.0, but the data was last updated Oct 2025 | **Stale.** Skip. |
| SWE-bench | Code MIT; the results repo (`swe-bench/experiments`) has **no licence** | Unusable without permission. |
| LiveBench | Code Apache-2.0; HF datasets carry no licence tag and were last updated 2025 | Unconfirmed and apparently stale. Skip. |
| Stanford HELM | Code Apache-2.0; results-data licence **not found** | Unconfirmed. |

Result: option 2 yields **one openly licensed, fresh source (Epoch)**. An aggregate needs
several independent sources, so this is not enough on its own. See section 8, decision 2.
