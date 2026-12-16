This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## Commissioner tools

The wheel and duck pages are public and read-only. Commissioner controls are available at `/admin` after signing in. Ladbrokes uses commissioner-generated, per-owner access codes; picks are stored privately by Sleeper week while the public lock-status board shows only who has submitted.

To correct an individual's Ladbrokes entry, sign in at `/admin`, open **Manage Ladbrokes**, then **Lock Status**. Choose **Reset picks** beside that owner and confirm. This clears only their current-week picks, tiebreakers and mute votes; their existing access code, everyone else's entries and previous weeks remain unchanged. They should reload Ladbrokes and submit again before first kickoff. Resets are not allowed after the weekly deadline.

Ladbrokes closes at the start of the league playoffs, no later than Week 15, and reopens when the next linked Sleeper league begins its regular season. The results hub includes only finalized regular-season weeks; the champion is announced after the final week settles. The table ranks weekly wins first and correct picks second, with tied leaders sharing the title. Accuracy excludes tied matchups. Seasons use separate Redis keys, retaining the existing 2026 keys; playoff entries are left untouched but excluded. A new season is discovered through Sleeper's `previous_league_id` links and the preceding league's managers, so the successor must be linked and retain at least one of those managers. Access codes are provisioned separately each season.

The postseason special is a separate prediction competition using the same access codes. Once Sleeper confirms the two six-team playoff brackets, its initial structure is snapshotted before the first Week 15 kickoff. Both brackets must be completed and locked together before the deadline. The Poop Bowl follows losing teams; the commissioner must update Sleeper's future fixtures to match that path. Later Poop Bowl rounds remain unsettled if the confirmed fixtures do not match it. In a reseeding league, the commissioner must confirm each tournament's seed order before the bracket opens. Commissioner controls also provide an audited exceptional deadline override. Drafts and submissions use a separate league- and season-specific Redis key; the regular-season records are not modified. Other managers' picks and consensus remain private until the viewer submits.

Run `npm run test:postseason` to test postseason progression, locking, privacy and scoring.

Run `npm run test:ladbrokes` to test individual resets, permissions, deadline enforcement and concurrent submissions.

Copy `.env.example` to `.env.local` and set `ADMIN_PASSWORD`. For shared persistent state, create an Upstash Redis integration in the Vercel Marketplace and provide `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`. Without Redis, development uses process-local memory that resets when the server restarts.

Set the same variables in the Vercel project's Environment Variables settings before deploying. Do not commit their values.

## Dynasty trade grades

The dynasty trade history grades every trade A–F for each manager, using the public [Stats Guy Fantasy](https://statsguyfantasy.com) API (no key needed; the page shows the required "Data from Stats Guy Fantasy" credit) plus Sleeper rosters, scoring and stats.

- Each manager gets one **Trade Grade** (A–F) and a one-line summary, e.g. "Won the value by 38%, lineup +5% as a contender."
- The grade weighs Superflex dynasty value given vs received the day before the trade, plus the change to the manager's best starting lineup. Rosters are rebuilt by undoing every Sleeper transaction and draft pick back to the trade. Standings rank (in-season record, or last season's finish in the offseason) sets the weighting: contenders favour lineup, rebuilders favour value.
- Stats Guy history starts on 2025-09-01, so older trades are graded on today's values instead (and the summary says so).
- **League scoring**: TE premium and first-down scoring are applied with factors from last season's Sleeper stats (league points vs half-PPR). FAAB is not valued.

Values are fetched in batches, kept in memory, and the full grade set is cached for six hours in the shared store (`dynastry:trade-grades:v2`). Run `npm run test:trades` to test the grading.

## Redraft record book

Open **The Record Book** from the Redraft headquarters (`/the-redraft/records`) for eight scoring records and the longest winning and losing streaks. Each record includes the top five entries (including ties at the cutoff), the site's local manager avatars, season/week, and expandable historical starting lineups for scoring entries.

Scoring records include finalized head-to-head weeks from the linked Sleeper league history, including the current season, playoffs and consolation games; multi-week playoff matchups count as separate weekly scores. For an active season, the cutoff is the lesser of the league's `last_scored_leg` and the last finished week from Sleeper's NFL state, rather than the potentially lagging league `leg`. Byes, unpaired teams, missing scores and in-progress weeks are excluded. Actual zeros and commissioner score overrides count. Missing player scores are shown as N/A, not zero. Historical team names reflect the current metadata for that season, not guaranteed weekly snapshots.

Streaks use regular-season games only and carry across consecutive seasons for the same normalized manager identity, not roster ID. Ties break streaks; leaving the league breaks continuity. Playoff and consolation results are ignored. Results are cached for an hour; failed loads show an explicit error rather than partial records.

Run `npm run test:records` for completion boundaries, historical identities, scoring, ties, lineup details and streak rules.

## Weekly newsletter

Dynastry of Darkness uses the shared editorial layout with its own league branding, results, weekly highlights, Power Rankings, standings, playoff chances and Fraud Watch. Its rookie draft positioning retains Max PF ordering, projected playoff seeds and traded-pick ownership for every round. Redraft-only side games and the FAAB market are not included in the dynasty edition.

Side quests include the highest-scoring completed waiver or free-agent addition from that Sleeper week. The player must appear on the acquiring manager's weekly roster with a recorded score; bench players count and scoring ties share the award. Trades and failed claims do not count. Scores use the league's actual scoring, not projections.

The default summaries use the matchup result, leading starter and best higher-scoring direct bench substitution allowed by the league's lineup slots. Counterfactuals are explicitly hindsight, not next-week start recommendations. No injury claims are inferred from scores.

Optional AI commentary:

1. Set `OPENAI_API_KEY` server-side, never in a `NEXT_PUBLIC_` variable. `OPENAI_NEWSLETTER_MODEL` defaults to `gpt-4.1` and must support Responses API web search and structured output.
2. Configure shared Redis storage in production. Development can use the existing in-memory store, which resets on restart.
3. Sign in at `/admin`, select the Redraft or Dynastry of Darkness tab and a completed week under Weekly Commentary, and choose that league's **Generate weekly commentary** button. The server fetches the selected league's week and roster details from Sleeper, calculates the ranking facts, then sends all managers together with results, scores, leading scorers, legal swap gains/outcomes, bench points, lineup efficiency, rankings/movement and next opponents. For both leagues, the same request also carries the server-calculated Fraud Watch facts (actual record, all-play, expected wins, schedule luck, PF rank, standings and power positions for the primary subject, the next two suspects and the Most Robbed manager), and the model returns the Fraud Watch headline and prose alongside the Power Rankings. Saved copy and clearing actions are isolated by league; older dynasty saves containing only Power Rankings are upgraded on the next generation request. Rookie draft positioning stays calculated by the application, not written by AI. The model writes from those supplied facts; it does not call Sleeper itself. This incurs model costs and optional web-search costs.
4. Review the newsletter. OpenAI is the writer, not the calculator: it must preserve the supplied numbers and vary its jokes, sentence structure and next-opponent advice across the league. Optional injury research must relate to the exact season/week; uncertain, missing or contradictory information is omitted. No URLs, citation indexes or source lists are requested, displayed or validated. Missing injury context does not invalidate copy. Fraud Watch prose is validated separately: if it fails, the Power Rankings copy is still saved, the admin page reports the Fraud Watch error and the newsletter shows a factual Fraud Watch fallback until the next run. **Use factual copy** removes saved AI copy; generating again then incurs another API call.

Fraud Watch statistics are always calculated on the server from Weeks 1 to the newsletter's own week: each week, a team earns 1 all-play win per opponent it outscored and 0.5 per exact tie (the same all-play rule the Power Index and weekly all-play records use), expected wins = cumulative all-play wins / (teams − 1), and schedule luck = actual wins − expected wins. The largest positive luck is the primary subject (ties: lower PF, then fewer all-play wins, then roster ID); a top value at or below +0.10 shows **No fraud detected**.

Ordinary newsletter views never call OpenAI. Generated copy is cached by format version, season, week and a fingerprint of the underlying facts; unchanged generation requests reuse it. Prompt changes invalidate prior generated copy by advancing the format version. Score/lineup corrections invalidate old copy automatically. API failures, missing configuration or malformed/incomplete JSON leave the factual summaries available. Upcoming weeks must be generated after Sleeper marks them completed; there is no scheduled background generation.

Run `npm run test:newsletter` for the scoring, authoritative request payload, source-free output and mocked generation/cache regression tests. These tests do not call OpenAI.

Commentary diagnostics are structured server logs with `scope: "newsletter.commentary"`. After deploying, filter Vercel runtime logs by the `requestId` shown in the admin failure message. Events cover route/generation start and end, configuration presence, OpenAI status/response ID/output length, JSON parsing, per-roster identity/text validation (with matchup IDs), and cache operations (`backend: "redis"` or `"memory"`). Errors include redacted exception stacks and causes via `console.error`; keys, authentication headers/cookies, and raw commentary are not intentionally logged. The admin API returns safe `stage` and `reason` fields without exposing provider exception bodies. Validation checks roster completeness, uniqueness and text shape/length, not the truth of every sentence: factual fidelity and conservative injury handling are model instructions, not a guarantee. The application's scores, rankings and calculations are never modified by AI output.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Injury analysis foundation

The [Redraft Injury Report](https://mainleagues.net/the-redraft/injury-report) reads saved reports for the configured current Redraft league and defaults to the latest saved week. Select a week to see who was ruled out and how teams rank across imported weeks up to that point. The page shows its coverage and does not trigger ingestion on page views.

### Sources and coverage

- [nflverse injury archive](https://github.com/nflverse/nflverse-data/releases/tag/injuries) (NFL weekly injury and practice reports, distributed by nflverse under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). The importer accepts both historical CSV layouts and only requests regular-season rows. Feeds were observed for 2024 and 2025 and for the in-progress 2026 season; successful download does not establish full coverage for a given week. Every saved report carries its source URL and refresh timestamp.
- [Sleeper](https://docs.sleeper.com/) supplies the league, weekly matchup rosters and starters, completed transactions, draft picks, and the player directory. Matching uses GSIS IDs rather than names, supplemented by the [DynastyProcess player ID crosswalk](https://github.com/dynastyprocess/data). Missing or conflicting IDs count against coverage. If the crosswalk is unavailable, the refresh can use Sleeper's direct IDs and marks the degraded coverage. Weekly matchup ownership is labelled as such; it does not establish ownership at NFL kickoff. A missing draft pick does not establish that the player went undrafted.
- Reports and practices are observations, not confirmed injuries at a particular moment, verified NFL IR placements, completed-game absences, exits or recovery dates. Removed observations are retained but are no longer marked as present in the latest feed. Missing weeks remain unavailable. Ingestion does not generate verified injury episodes or calculate live impact rankings from designations alone.

### Run and inspect

1. Configure the existing `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL` and `KV_REST_API_TOKEN`). Use a staging Upstash database for testing; disable eviction and verify persistence, retention and backups before production use. Injury data refuses to use the application's process-local fallback.
2. Set `CRON_SECRET` in Vercel. The schedule in `vercel.json` calls the refresh endpoint daily in the 12:00 UTC hour (12:30 on plans with exact timing). It refreshes the latest two eligible weeks and uses the third slot for the earliest missing week, or reconciles the third-most-recent week if there are no gaps. No AI or paid data API is called; provider usage is limited to the configured Vercel and Upstash plans.
3. For an immediate backfill, sign in at `/admin`, enter the last week to import under **Injury report backfill**, and keep the page open until all batches finish. Admin API clients can instead `POST /api/injury-report/refresh` with JSON such as `{"season":2026,"weeks":[8,9,10]}`. For earlier seasons include the relevant Sleeper `leagueId`; the importer validates that ID against the requested season. The public page currently displays the configured season only. Each week is saved independently, and batches can be retried without duplicating observations.
4. Inspect saved data as an admin at `GET /api/injury-report?season=2026&week=8`, with `leagueId` for a historical season. Reads do not contact upstream providers. Redis snapshots are versioned and isolated by league ID, season and week, use non-expiring keys, and use compare-and-set to prevent stale concurrent writes.

### Analytics methodology

The public leaderboard counts one archived `OUT` designation per player per week and attributes it to the saved Sleeper matchup roster. Conflicting game designations without a reliable update order are excluded. It shows unique players, listed starters, top-36 pick weeks, and **draft capital exposure**: the sum of round weights for player-weeks marked `OUT` with a verified fantasy draft pick. Unresolved picks are listed separately, not treated as undrafted. These are observed designations, not confirmed games missed or points lost.

The calculator accepts separately verified injury episodes, confirmed injury-related missed NFL games, in-game exits, historical ownership and fantasy draft information. It deduplicates games by player and game ID, attributes missed games to the owner at the relevant time, and counts only games in the fantasy competition window. A missing draft record is unknown, not undrafted. Draft Capital Lost weights each missed game by fantasy draft round: 5 for round 1, 4 for round 2, 3 for round 3, 2 for rounds 4–5, 1.5 for rounds 6–8, 1 for later rounds and 0.5 for undrafted players. Original Draft Investment Lost only includes games missed while the original drafting manager owned the player. These are comparative indices, not fantasy points.

When coverage is complete, the Injury Impact Score combines each team's games missed (50%), Draft Capital Lost (30%) and starter in-game exits (20%), each normalized against the highest league value. Zero denominators contribute zero. Incomplete coverage or unknown ownership, starter status, occurrence attribution or draft weights suppresses the score; the other observed counts are lower bounds. Coverage flags must be established by the ingestion pipeline, not inferred from empty data.

Run `npm run test:injuries` for ingestion and calculation tests. The calculator stays separate from the report importer until confirmed game absences, injury exits and event-time ownership are available.

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
