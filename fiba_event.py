"""Read a FIBA event's games and standings from its public pages on fiba.basketball, the open data behind the
site that FIBA's own pages show (no key). The import scripts use this so fixtures, results and the group order
load themselves, instead of being typed in by hand each time a game finishes.

  games(slug)      -> list of Game, every game of the event (ids, teams, tip-off UTC, status, score, round, group)
  standings(slug)  -> {group code: [TeamRow sorted by FIBA's rank]}, from the event's standings page
  load(slug, path) -> fetch both once and cache to <path> (a json file), so a run is reproducible and offline

FIBA's pages are Next.js: the data is in `self.__next_f.push([1,"..."])` fragments, the same stream the live
relay reads (relay/worker.js fibaFlight). This reads it with the stdlib only. Pages are cached ~4 min by FIBA's
CDN, which is fine for anything that is not live; a normal browser User-Agent is required.
"""
from __future__ import annotations

import json
import re
import urllib.request
from dataclasses import dataclass, field

BASE = "https://www.fiba.basketball/en/events/"
UA = "HoopStatsMY event reader (+https://hoopstats.my/)"
_PUSH = re.compile(r'self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)')


@dataclass
class Game:
    gid: str
    status: str                 # 'scheduled' | 'live' | 'final'
    tipoff: str                 # UTC, e.g. '2026-11-29T11:00:00Z'  ('' if FIBA has no time)
    round_code: str             # 'FR' first round, 'SR' second round, ...
    round_name: str             # 'First Round', 'Second Round', ...
    group: str                  # 'C', 'D', 'F', ...  ('' if none)
    venue: str
    home: str                   # team code, e.g. 'MAS'
    away: str
    home_name: str
    away_name: str
    hs: int | None = None       # final score, else None
    as_: int | None = None


@dataclass
class TeamRow:
    code: str
    name: str
    rank: int
    gp: int
    w: int
    l: int
    pf: int
    pa: int


def _fetch(url: str) -> str:
    rq = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html"})
    with urllib.request.urlopen(rq, timeout=30) as r:
        return r.read().decode("utf-8", "replace")


def _flight(html: str) -> str:
    """The page's Next.js data as one string (the pushed fragments, JSON-unescaped and joined)."""
    return "".join(json.loads('"' + m.group(1) + '"') for m in _PUSH.finditer(html))


def _match(s: str, at: int) -> str | None:
    """The balanced {...} or [...] that starts at s[at], as raw JSON text (quote- and escape-aware)."""
    depth, j, q = 0, at, False
    while j < len(s):
        ch = s[j]
        if q:
            if ch == "\\":
                j += 1
            elif ch == '"':
                q = False
        elif ch == '"':
            q = True
        elif ch in "{[":
            depth += 1
        elif ch in "}]":
            depth -= 1
            if depth == 0:
                return s[at:j + 1]
        j += 1
    return None


def _grab(s: str, key: str, starts: str | None = None):
    """The first JSON value under "key": that begins with `starts` (a {/[ and optional head), parsed."""
    k = '"' + key + '":'
    i = s.find(k)
    while i >= 0:
        at = i + len(k)
        if at < len(s) and s[at] in "{[" and (not starts or s.startswith(starts, at)):
            raw = _match(s, at)
            if raw:
                try:
                    return json.loads(raw)
                except json.JSONDecodeError:
                    pass
        i = s.find(k, i + 1)
    return None


def _summaries(s: str) -> list[dict]:
    """Every game card on the page (objects shaped {"gameId":N,"gameName":...})."""
    out, seen = [], set()
    for m in re.finditer(r'\{"gameId":(\d{4,8}),"gameName"', s):
        gid = m.group(1)
        if gid in seen:
            continue
        raw = _match(s, m.start())
        if raw:
            try:
                out.append(json.loads(raw))
                seen.add(gid)
            except json.JSONDecodeError:
                pass
    return out


_FINAL = {"VALID", "FINISHED", "COMPLETE", "COMPLETED"}


def _status(g: dict) -> str:
    if g.get("isLive"):
        return "live"
    if str(g.get("statusCode", "")).upper() in _FINAL or g.get("liveGameStatus") == 999:
        return "final"
    return "scheduled"


def games_from_html(html: str) -> list[Game]:
    s = _flight(html)
    out = []
    for g in _summaries(s):
        a, b = g.get("teamA") or {}, g.get("teamB") or {}
        rnd = g.get("round") or {}
        st = _status(g)
        final = st == "final"
        tip = g.get("gameDateTimeUTC") or ""
        out.append(Game(
            gid=str(g["gameId"]), status=st, tipoff=(tip + "Z") if tip else "",
            round_code=rnd.get("roundCode") or "", round_name=rnd.get("roundName") or "",
            group=g.get("groupPairingCode") or "", venue=g.get("venueName") or "",
            home=a.get("code") or "", away=b.get("code") or "",
            home_name=a.get("officialName") or a.get("shortName") or "",
            away_name=b.get("officialName") or b.get("shortName") or "",
            hs=g.get("teamAScore") if final else None, as_=g.get("teamBScore") if final else None,
        ))
    out.sort(key=lambda x: (x.tipoff or "z", x.gid))
    return out


def standings_from_html(html: str, code_by_teamid: dict[int, str], name_by_code: dict[str, str]) -> dict[str, list[TeamRow]]:
    s = _flight(html)
    groups = _grab(s, "groups")
    out = {}
    if not isinstance(groups, list):
        return out
    for grp in groups:
        name = grp.get("groupName") or ""
        rows = []
        for t in grp.get("teamsStats") or []:
            code = code_by_teamid.get(t.get("team"), "")
            if not code:
                continue
            rows.append(TeamRow(code=code, name=name_by_code.get(code, code), rank=t.get("rank") or 0,
                                gp=t.get("gamesPlayed") or 0, w=t.get("gamesWon") or 0, l=t.get("gamesLost") or 0,
                                pf=t.get("pointsFor") or 0, pa=t.get("pointsAgainst") or 0))
        rows.sort(key=lambda r: r.rank or 99)
        if rows:
            out[name] = rows
    return out


def _codes(html: str):
    """From the games page: team code by FIBA teamId, and official name by code."""
    s = _flight(html)
    by_id, by_code = {}, {}
    for g in _summaries(s):
        for side in ("teamA", "teamB"):
            t = g.get(side) or {}
            code = t.get("code")
            if code:
                if t.get("teamId"):
                    by_id[t["teamId"]] = code
                by_code[code] = t.get("officialName") or t.get("shortName") or code
    return by_id, by_code


def games(slug: str) -> list[Game]:
    return games_from_html(_fetch(BASE + slug + "/games"))


def standings(slug: str) -> dict[str, list[TeamRow]]:
    gh = _fetch(BASE + slug + "/games")
    by_id, by_code = _codes(gh)
    return standings_from_html(_fetch(BASE + slug + "/standings"), by_id, by_code)


def load(slug: str, path: str | None = None) -> dict:
    """Fetch games + standings once; if `path` is given, write/read a json cache there so runs are reproducible."""
    gh = _fetch(BASE + slug + "/games")
    sh = _fetch(BASE + slug + "/standings")
    by_id, by_code = _codes(gh)
    gl = games_from_html(gh)
    st = standings_from_html(sh, by_id, by_code)
    data = {
        "slug": slug,
        "games": [vars(g) for g in gl],
        "standings": {k: [vars(r) for r in v] for k, v in st.items()},
        "name_by_code": by_code,
    }
    if path:
        with open(path, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=1)
    return data


if __name__ == "__main__":
    import sys
    d = load(sys.argv[1] if len(sys.argv) > 1 else "fiba-asia-cup-2029-pre-qualifiers")
    print(len(d["games"]), "games")
    for g in d["games"]:
        sc = f"{g['hs']}-{g['as_']}" if g["hs"] is not None else "vs"
        print(f"  {g['gid']} {g['tipoff'][:16]:17} {g['round_code']} grp {g['group']:2} {g['home']:4} {sc:7} {g['away']:4} [{g['status']}]")
    for grp, rows in d["standings"].items():
        print("Group", grp, "::", ", ".join(f"{r['code']} {r['w']}-{r['l']}" for r in rows))
