# Live relay v3.3: FIBA games from FIBA's live stats (29 Nov 2026)

**Problem.** During FIBA games (Asia Cup 2029 Pre-Qualifiers) the live page ran minutes behind the arena.
Relay v3.2 read each FIBA game from FIBA's public game page (`/en/events/<event>/games/<id>`). FIBA's CDN keeps
that page `max-age=240` with stale-while-revalidate on top of Next.js prerendering, and when a copy expires the
next read often gets a ~230 KB shell with no game data in it (relay: "game not found in FIBA page", then a stale
copy). Measured on Fiji v Indonesia (132586), 29 Nov, 13:09: the relay still showed 0-0, Q1 10:00, no plays, while
FIBA had 5-6 at Q1 8:19 with 21 plays. The site also asked only once a minute for FIBA games.

**Relay v3.3 (deployed 29 Nov 2026 13:09 MYT, rev "3.3" at the relay root).**
- The live game comes from `https://www.fiba.basketball/en/events/api/game-live-info/<id>/detail`, the feed
  FIBA's own game page polls (`max-age=20`). It carries the same `gameDetails` (as `game.content`),
  `playByPlay` (as `periodActions.content`) and rosters (as `gameCompetitors.content.playersTeamA/B`) the page
  has, so the same builder (`fibaBuild`) makes the relay's game from either.
- The game page is still read, but only for what the API lacks (team names, organisation ids, tip-off, status
  code), kept 15 min (`FIBA_SUM_HOLD`, isolate memory + `caches.default`). If the page fails while the API has
  plays, teams come from the API itself (`fibaSumApi`, no tip-off; the site never reads `tipoff`).
- If the API fails, or has no plays while the page has (old games), the game is read off the page as in v3.2.
- Each game says where it came from: `via: "api"` or `via: "page"`.
- Hold: 10 s (`FIBA_LIVE_HOLD`) while a game read from the API is live or within 30 min of tip-off; 60 s near
  tip-off otherwise; 600 s when final or far from tip-off.
- Differences from the page, checked on Malaysia v Fiji (132592), whole game: identical plays, scores, quarter
  scores and team totals, except (a) the API writes play clocks as `00:05` (normalised to the page's `0:05`),
  (b) bench points are `T_PFB` in the API (read as `A_PFB ?? T_PFB`), (c) player rows are sorted by shirt
  number, high to low, as the page had them, (d) the page gave `0:00` minutes for 8 players who played; the
  API's minutes are right. A finished game is now told by the live record first (game-end action), because the
  kept summary can still say `isLive` after the buzzer.
- The LiveStats path (`/games`, `/game/<id>`) is unchanged byte for byte.

`claude/relay-v3.3-deployed.js` is the exact file now deployed (the v3.2 bundle with these changes; it was
pulled from Cloudflare because the readable relay source is not on this PC). Bring `relay/worker.js` up to it.
It was uploaded with Cloudflare's code-only endpoint (`PUT .../workers/scripts/hoopstatsmy-live/content`), so the
Worker's settings (workers.dev on, previews off, logs on, no bindings) are as they were.

**Rollback.** `claude/relay-v3.2-before.js` is the exact file it replaced (as pulled from Cloudflare): upload it
the same way, or redeploy v3.2 from Cowork.

**Site side (this bundle).**
- `assets/app4n_live.js`: `LIVE_FIBA_FAST = 15e3` and `liveFibaApi(d)` (`d.via === 'api'`). When only FIBA games
  are on, the site asks every 15 s while the relay reads FIBA's live stats, else once a minute as before. The live
  strip reads "every 15 s, from FIBA's live stats (about half a minute behind the arena)".
- `assets/app4zj_gamebox.js`: the note under a live FIBA game says the figures come from FIBA's live stats,
  about half a minute behind the arena (the old game-page wording stays for `via: "page"`).
- Without this bundle the relay fix still works; the site just asks once a minute instead of every 15 s.
- Cost: ~4 requests a minute per open live page. The relay got ~40 requests a day on 26-27 Nov, far under the
  free plan's 100,000.
