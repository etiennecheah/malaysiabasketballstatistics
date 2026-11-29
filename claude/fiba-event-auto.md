# FIBA import reads fixtures, results and standings from FIBA's pages (29 Nov 2026)

**What changed.** `import_fiba_acpq2029.py` no longer hand-codes the results, fixtures and group order. It reads
them from FIBA's own public pages (the open data behind fiba.basketball, no key) through a new helper,
`fiba_event.py`. Box scores still come from the hand-made `data/fiba_acpq2029_raw.json` as before.

**New file:** `fiba_event.py` (repo root). Reads a FIBA event's `/games` and `/standings` pages (the Next.js data
in them, same stream the live relay reads) with the stdlib only:
- `games(slug)` — every game: id, teams, UTC tip-off, status, score, round code, group.
- `standings(slug)` — the group tables FIBA publishes.
- `load(slug, path)` — fetch both once and cache to a json file.

**Changed file:** `import_fiba_acpq2029.py`. On each run it calls `fiba_event.load(EVENT, data/fiba_acpq2029_event.json)`
and derives:
- the Second Round Group F table (First Round records of Groups C and D carried over, plus the Group F results) —
  the script still computes the table itself with its own rules; FIBA only supplies the results that feed it;
- Malaysia's fixtures and results: before tip-off a `SCHEDULED` row; once FIBA marks the game final, a `COMPLETE`
  row with FIBA's score and no box (`box` flag 0), until a box score is added to `GAMES` + the raw file, which
  upgrades it to a full box as before.

**Why.** The hand-coded `SECOND_ROUND` list had gone two games stale (INA–THA and HKG–MGL, both 27 Nov), so the
live Group F table was wrong. Reading from FIBA fixes it and keeps it right by itself. After tonight's
Mongolia v Malaysia (FIBA 132588, 7:00 PM), re-running shows the result and the updated table straight away,
before anyone types a box score.

**Verified (29 Nov ~14:10).** Ran the new script against the current repo data: the only change to
`data/manual_comps.json` is the Group F standings table (now correct and complete); the rest of the 2.9 MB file is
byte-for-byte identical. A simulated final of 132588 produced the right `COMPLETE` result row and table.

**How to apply.** Upload `fiba_event.py` and `import_fiba_acpq2029.py` to the repo, then (in Cowork, where the repo
and network are) run `python import_fiba_acpq2029.py` to refresh `data/manual_comps.json` and commit it. It fetches
FIBA at run time; `FIBA_EVENT_OFFLINE=1` uses only the cached `data/fiba_acpq2029_event.json`. Re-run after each
game. Only the `fiba-acpq-2029` competition is touched; everything else in the file is preserved.

**The other FIBA imports** (`import_fiba_u18_seaba_2026.py`, `import_fiba_wac2027_seaba.py`) are finished past
events, so their results don't move — left as they are. They can be pointed at `fiba_event.py` the same way if you
ever want to.

**Ground rules kept.** Only reads what FIBA's pages already show the public; a normal browser User-Agent; FIBA's
CDN caches these pages ~4 min, which is fine for non-live data. No FIBA key is used.
