# Changelog — August 26, 2026

## Branch: `main`

First high school season event. Everything below was driven by one report:
the 2026 Texas Showdown loads on the setup screen, lists its 24 teams — and
then **"Save & Continue" silently does nothing.**

## Fix: high school events couldn't be saved (empty `TeamCode`)

**Root cause.** Club events give every team an AES `TeamCode` (`g14askyl2ls`).
High school events leave it as `""` for *every* team:

```json
{"TeamId": -50179, "TeamName": "Brennan", "TeamCode": "", "Club": null}
```

The whole app treats `teamCode` as team identity. On the setup screen the team
dropdown renders `<option key={t.teamCode} value={t.teamCode}>`, so all 24
options carried `value=""` — identical to the placeholder option. Picking a team
left `selectedTeam` as `''`, and `handleSave` is gated on `if (selectedTeam)`:

```ts
if (selectedTeam) {
  localStorage.setItem('tracker_defaultTeam', selectedTeam);
  // …push onto tracker_savedTournaments
}
```

So Save ran, wrote the event/division, skipped the team *and the saved-tournament
entry*, and redirected — behaving exactly like "Skip", with no error. The
tournament never appeared in the saved list.

**Fix.** Team identity now falls back to `TeamId` when there's no code, via three
helpers in `lib/aes.ts`:

- `teamKey(t)` — identity: `TeamCode`, else `TeamId`.
- `displayCode(t)` — what to *print*; empty when the event has no codes, so an
  internal id like `-50179` is never shown as if it were a team code.
- `sameTeam(a, b)` — comparison that **refuses to match two empty identities**.

`/api/teams` and `/api/event-teams` now return `teamCode` (identity, id-backed)
plus `displayCode`, and every UI site that printed a code prints `displayCode`.
`/api/tournament` already accepted a `TeamId` in its `?team=` param, so the
tracker needed no protocol change.

## Fix: every team highlighted as "us" on events without team codes

Latent, and exposed by the same data. Identity comparisons were written as:

```ts
isUs: t.TeamCode?.toLowerCase() === teamCode.toLowerCase()
```

When both sides are `""` that is `true`. `/api/division` calls
`buildPoolStandings(teams, '')` deliberately (it's team-agnostic), so on a high
school event **every row in every pool** came back `isUs: true` — the whole
division would have rendered highlighted yellow.

Measured against the live event: **24 of 24 rows flagged before, 0 of 24 after.**

`sameTeam()` now guards every such comparison, in `standings.ts`,
`active-bracket.ts`, `bracket-paths.ts`, `app/page.tsx` (pool tables, seeds,
bracket match cards), and `/api/division`.

Related, in `bracket-paths.ts` `isOurTeamRef()`:

```ts
if (text.toLowerCase().includes(teamCode.toLowerCase())) return true;
```

`includes('')` is `true` for **every** bracket reference. Now gated on the code
actually looking like an AES code (`/[a-z]/i`), which also stops a bare numeric
id from matching incidentally.

## Fix: match opponent identity

`buildMatches` read `m.FirstTeamCode` / `m.SecondTeamCode`. AES does not put
those fields on match objects **in club events either** — `opponentCode` has
always been `undefined`. It now falls back to `First/SecondTeamId`. The field is
carried in the payload but not rendered anywhere.

## Setup: Save can no longer silently no-op

"Save & Continue" is disabled until a team is selected. "Skip (select team
later)" already covers the no-team case, so an un-picked team now shows as a
dead button instead of quietly behaving like Skip.

## High school events are a different shape

See the new table in `REGRESSION-EVENTS.md`. Summary:

- **Event token is the slug, not the padded id.**
  `MjAyNl9UZXhhc19TaG93ZG93bg2` is base64 of `2026_Texas_Showdown` — not
  `encodeEventId()`'s `=0000041240=` form.
- **Ids are negative**: event `-50000`, division `-50007`, teams `-501xx`.
- **`TeamCode` is `""`, `Club` is `null`.** Team names are school names.
- **These events are not in the public event directory.** The OData feed behind
  `/api/events` (`advancedeventsystems.com/api/events`) returns **0 results** for
  "texas showdown", so **name search cannot find a high school event — the
  paste-a-URL path is the only way in.** Not changed here; worth knowing.

## Verification

- Full `regression-smoke.sh` run, all 9 club events: **output identical
  pre- and post-fix.**
- Byte-level JSON diff of `/api/tournament` for LSR 14 Bid, AAU 12 Classic, and
  USAV 14 USA before vs after: the **only** difference is the newly-populated
  `opponentCode` field. All pool standings, bracket trees, projected paths, and
  final standings unchanged.
- Texas Showdown Varsity now resolves: 24 unique team identities, pool
  standings with exactly one `isUs`, and all 3 pool matches with times/courts.
- `regression-smoke.sh` gains the event as row 10.

`totalTeams=0` on that row is correct — it's derived from bracket finish ranges
and the event's brackets aren't published yet (Aug 28/29 `plays` return `[]`).
`app/page.tsx` already guards on `totalTeams > 0`.

Files: `lib/aes.ts`, `lib/tournament/standings.ts`, `lib/tournament/matches.ts`,
`lib/tournament/active-bracket.ts`, `lib/tournament/bracket-paths.ts`,
`app/api/teams/route.ts`, `app/api/event-teams/route.ts`,
`app/api/division/route.ts`, `app/page.tsx`, `app/setup/page.tsx`,
`docs/REGRESSION-EVENTS.md`, `docs/regression-smoke.sh`.
