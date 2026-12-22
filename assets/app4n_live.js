/* =========================================================================
   Live layer — the Home tab, the live bar on every page and the live game
   page (#/live/<mid>).

   Everything else on the site is a stored snapshot. This part is not: while a
   game is on it asks the HoopStatsMY relay (a Cloudflare Worker, see
   relay/worker.js and claude/live-relay.md) for that game's score, clock,
   players and plays, which the relay takes from Genius Sports' LiveStats feed.

   Which games to ask about comes from the snapshot's own fixture list: a game
   still marked as not played whose tip-off is between 20 minutes from now and
   3.5 hours ago, plus (every two minutes, shown only once the feed has them)
   unfinished MBL games listed within 30 hours of now, because MBL's listed
   times are often wrong (liveLoose). If the relay does not answer the page
   simply shows the saved data.

   Requests: every 15 s on Home, a live game page and the Watch page, every 60 s
   elsewhere, and none while the tab is in the background. Every game being
   followed comes in one request (relay v3), so two or three games at once cost
   no more than one (Cloudflare's free plan allows 100,000 a day; see
   claude/live-game-feed.md and claude/live-relay-v3.md).
   ========================================================================= */

// relay v3.5 answers on hoopstats.my's own subdomain, where Cloudflare's cache is shared between viewers;
// copies elsewhere (github.io, a local server) keep using the workers.dev address
const LIVE_RELAY = /(^|\.)hoopstats\.my$/.test(location.hostname) ? 'https://live.hoopstats.my' : 'https://hoopstatsmy-live.etiennecheah26.workers.dev';
const LIVE_FAST = 15e3;   // Home, a live game page and the Watch page, when the relay gives no timing
/* Relay v3.1 says, for each game, how many seconds until Genius Sports' CDN can have a
   newer copy (nextIn; the feed refreshes about every 30 s). On the fast pages the next
   request goes out just after the soonest of those, so new stats show seconds after the
   feed has them, with no more requests than a fixed clock would make. */
const LIVE_AFTER_FEED = 0.8e3, LIVE_MIN_WAIT = 4e3, LIVE_MAX_WAIT = 31e3, LIVE_GROUP = 5e3;
function liveFeedWait() {
  const next = Object.values(LIVE.games).filter(x => x.state === 'live' && x.nextAt)
    .map(x => x.nextAt - Date.now()).sort((a, b) => a - b);
  if (!next.length) return null;
  // with several games, one request picks up every game whose new copy lands within 5 s of the first
  const t = next.filter(v => v <= next[0] + LIVE_GROUP).pop();
  return Math.max(LIVE_MIN_WAIT, Math.min(LIVE_MAX_WAIT, t + LIVE_AFTER_FEED));
}
const LIVE_BEFORE = 20 * 60e3, LIVE_AFTER = 3.5 * 3600e3;
const LIVE = { games: {}, timer: null, last: 0, fails: 0, now: null, per: 'all', scoring: false, bt: 0 };
/* the play-by-play filter on the live game page: a period, or scoring plays only */
function livePlaysFilter(per, scoring) {
  if (per != null) LIVE.per = per;
  if (scoring != null) LIVE.scoring = scoring;
  const page = document.getElementById('live-game');
  if (page) page.innerHTML = liveGameInner(page.dataset.mid);
  const box = page && page.querySelector('.gb-plays');
  if (box) box.scrollTop = 0;
}

/* tip-off as a timestamp: the fixture's date and time are Malaysian (UTC+8) */
// worked out once per fixture: Home sorts every game of the database by it on the first page
const LIVE_T0 = new Map();
function liveStart(g) {
  if (!g || !g.date) return null;
  const k = g.date + ' ' + (g.time || '');
  if (LIVE_T0.has(k)) return LIVE_T0.get(k);
  const v = liveStart0(g);
  LIVE_T0.set(k, v);
  return v;
}
function liveStart0(g) {
  const [y, m, d] = g.date.split('-').map(Number);
  const t = String(g.time || '').match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!t) return null;
  let h = +t[1] % 12;
  if (t[3] && /pm/i.test(t[3])) h += 12;
  if (!t[3]) h = +t[1];
  return Date.UTC(y, m - 1, d, h - 8, +t[2]);
}
function liveNow() { return LIVE.now != null ? LIVE.now : Date.now(); }

/* the fixtures that could be on right now */
function liveCandidates() {
  const now = liveNow(), out = [];
  COMPS.forEach(c => c.games.forEach(g => {
    if (g.st === 'COMPLETE' || g.st === 'NOT_PLAYED') return;
    const s = liveStart(g);
    if (s != null && now >= s - LIVE_BEFORE && now <= s + LIVE_AFTER) out.push(g);
  }));
  return out.sort((a, b) => liveStart(a) - liveStart(b));
}

/* MBL's listed fixtures are often wrong: a game moved two hours earlier, or to another day, while the portal
   still shows the old time (Dec 2026). So every unfinished MBL game listed within 30 hours of now is asked
   about too, every two minutes. Such a game is shown only once the feed has it (live or finished), so a wrong
   listing never puts a "tip-off soon" note on the page; the moment Genius starts keying it, it is followed
   like any other live game. */
const LIVE_LOOSE = 30 * 3600e3, LIVE_LOOSE_WAIT = 120e3;
function liveLoose(core) {
  const now = liveNow(), have = new Set(core.map(g => g.mid)), out = [];
  COMPS.forEach(c => {
    if (!c || c.series !== MBL_SERIES) return;
    c.games.forEach(g => {
      if (g.st === 'COMPLETE' || g.st === 'NOT_PLAYED' || have.has(g.mid)) return;
      const s = liveStart(g);
      if (s != null && Math.abs(now - s) <= LIVE_LOOSE) out.push(g);
    });
  });
  return out;
}

// how the reader is told the page keeps itself current
function liveCadence() {
  const fiba = liveList('live').filter(x => liveIsFiba(x.data));
  if (fiba.length && LIVEWS && LIVEWS.ws && LIVEWS.ws.readyState === 1 && LIVEWS.joined.size) return 'live from FIBA\u2019s feed, within seconds of the arena';
  if (fiba.length && fiba.every(x => liveFibaApi(x.data))) return 'every 15 s, from FIBA\u2019s live stats (about half a minute behind the arena)';
  if (fiba.length) return 'every minute, from FIBA\u2019s game page (a few minutes behind the arena)';
  return LIVE.batch === false ? 'every 30 s' : liveFeedWait() != null ? 'seconds after the official feed' : 'every 15 s';
}
function liveFast() { return /^#\/(home|live\/|watch\/)/.test(HS.hash()) || HS.hash() === '' || HS.hash() === '#/'; }

/* One request for every game being followed (relay v3: /games?ids=…), so the count of
   requests does not grow with the number of games on at once. A relay that does not
   know /games (v2) gets the old one-request-per-game instead, from then on. */
/* FIBA events (relay v3.2): their fixtures are 'fiba-<FIBA game id>'. Competition id -> FIBA's event slug.
   Relay v3.3 reads each game from FIBA's live stats (game-live-info, the feed FIBA's own game page polls,
   cached 20 s by FIBA's CDN) and says so with via: 'api'; those games are asked for every 15 s. The game
   page itself, which FIBA's CDN keeps for 4 minutes and more, is only the relay's fallback (via: 'page'):
   then once a minute is plenty. */
const LIVE_FIBA = { 'fiba-acpq-2029': 'fiba-asia-cup-2029-pre-qualifiers' };
const LIVE_FIBA_WAIT = 60e3, LIVE_FIBA_FAST = 15e3;
const liveFibaApi = d => !!(d && d.src === 'fiba' && d.via === 'api');
const liveFibaEvent = m => { const g = GAME_BY_MID[m]; return /^fiba-\d{5,7}$/.test(m) && g ? LIVE_FIBA[g.cid] || null : null; };
const liveIsFiba = d => !!(d && d.src === 'fiba');
async function liveFetchFiba(mids, out) {
  const by = {};
  mids.forEach(m => { (by[liveFibaEvent(m)] = by[liveFibaEvent(m)] || []).push(m); });
  await Promise.all(Object.entries(by).map(async ([ev, ms]) => {
    try {
      const r = await fetch(LIVE_RELAY + '/fiba/' + ev + '/games?ids=' + ms.map(m => m.slice(5)).join(','));
      if (!r.ok) { ms.forEach(m => { out[m] = { status: r.status === 404 ? 0 : r.status }; }); return; }
      const j = await r.json();
      ms.forEach(m => { const d = (j.games || {})[m]; out[m] = !d ? { status: 502 } : d.error ? { status: d.status || 502 } : { status: 200, d, next: typeof d.nextIn === 'number' ? d.nextIn : null }; });
    } catch (e) { ms.forEach(m => { out[m] = { status: 0 }; }); }
  }));
}
async function liveFetchAll(mids) {
  const fiba = mids.filter(liveFibaEvent);
  const ok = mids.filter(m => /^\d{5,9}$/.test(m)), out = {};
  mids.forEach(m => { if (!ok.includes(m) && !fiba.includes(m)) out[m] = { status: 404 }; });
  if (fiba.length) await liveFetchFiba(fiba, out);
  if (LIVE.batch !== false && ok.length) {
    try {
      for (let i = 0; i < ok.length; i += 8) {
        const part = ok.slice(i, i + 8);
        const r = await fetch(LIVE_RELAY + '/games?ids=' + part.join(','));
        if (r.status === 404 || r.status === 400) { LIVE.batch = false; break; }
        if (!r.ok) throw new Error('relay ' + r.status);
        const j = await r.json();
        part.forEach(m => { const d = (j.games || {})[m]; out[m] = !d ? { status: 502 } : d.error ? { status: d.status || 502 } : { status: 200, d, next: typeof d.nextIn === 'number' ? d.nextIn : null }; });
      }
      if (LIVE.batch !== false) return out;
    } catch (e) {
      ok.forEach(m => { out[m] = { status: 0 }; });
      return out;
    }
  }
  await Promise.all(ok.map(async m => {
    try {
      const r = await fetch(LIVE_RELAY + '/game/' + m);
      out[m] = r.ok ? { status: 200, d: await r.json() } : { status: r.status };
    } catch (e) { out[m] = { status: 0 }; }
  }));
  return out;
}

async function liveTick() {
  clearTimeout(LIVE.timer);
  if (document.hidden) return;                      // resumes on visibilitychange
  // whatever goes wrong in one round, the next one is always booked (an error here used to stop the
  // live scores until the page was loaded again)
  try { await liveRound(); } catch (e) {
    if (typeof console !== 'undefined') console.error('live:', e);
    clearTimeout(LIVE.timer);
    LIVE.timer = setTimeout(liveTick, 30e3);
  }
}
async function liveRound() {
  const cands = liveCandidates(), loose = liveLoose(cands);
  const keep = {};
  const got = cands.length || loose.length ? await liveFetchAll(cands.concat(loose).map(g => g.mid)) : {};
  // an MBL game outside its listed window counts only once the feed has it; until then it is not on the page
  loose.forEach(g => {
    const r = got[g.mid] || { status: 0 }, prev = LIVE.games[g.mid];
    if ((r.status === 200 && r.d && Array.isArray(r.d.teams) && (r.d.status === 'live' || r.d.status === 'final')) || (prev && prev.data)) cands.push(g);
  });
  cands.forEach(g => {
    const prev = LIVE.games[g.mid] || { g, state: 'pending', data: null, at: 0 };
    prev.g = g;
    const r = got[g.mid] || { status: 0 };
    // a stale feed time must never speed up the next request; FIBA games keep their own minute (below)
    prev.nextAt = r.status === 200 && r.next != null && !liveFibaEvent(g.mid) ? Date.now() + r.next * 1000 : 0;
    if (r.status === 404) { prev.state = prev.data ? prev.state : 'pending'; prev.err = 0; }
    else if (r.status !== 200 || !r.d || !Array.isArray(r.d.teams)) prev.err = Date.now();
    else {
      const d = r.d, d0 = prev.data, t = x => Date.parse((x && x.lastModified) || '') || 0;
      // Genius Sports' CDN edges can disagree for a while: never swap the page back to an older copy
      if (d0 && t(d) && t(d) < t(d0)) { prev.err = 0; keep[g.mid] = prev; return; }
      prev.data = d; prev.at = Date.now(); prev.err = 0;
      prev.state = d.status === 'final' ? 'final' : d.status === 'live' ? 'live' : 'pending';
    }
    keep[g.mid] = prev;
  });
  LIVE.games = keep;
  LIVE.last = Date.now();
  liveWsSync();                                     // keep the FIBA live socket in step with what's on
  // when to ask again: just after the feed's next copy (relay v3.1), else every 15 s (v3) or 30 s (older
  // relay) on the fast pages, every 60 s elsewhere, and every 5 minutes with nothing near tip-off
  let fast = LIVE.batch === false ? 30e3 : (liveFeedWait() || LIVE_FAST);
  // only FIBA games on: every 15 s while the relay reads FIBA's live stats, else once a minute (FIBA's
  // game page changes at most every few minutes)
  if (cands.length && cands.every(g => liveFibaEvent(g.mid)))
    fast = cands.some(g => LIVE.games[g.mid] && liveFibaApi(LIVE.games[g.mid].data)) ? LIVE_FIBA_FAST : LIVE_FIBA_WAIT;
  const wait = cands.length ? (liveFast() || document.getElementById('cn') ? fast : 60e3) : loose.length ? LIVE_LOOSE_WAIT : 5 * 60e3;
  LIVE.wait = wait;
  liveRefresh();
  LIVE.timer = setTimeout(liveTick, wait);
}
/* A tab left open (a phone keeps one for hours) knows only the fixtures and data files of the build it was
   opened with: a game added since, or a data file the newer build replaced, never shows. When the reader
   comes back after ten minutes or more and the site has been rebuilt meanwhile, the page is loaded again
   (hsMiss in the page head: at most once a minute), so it opens on today's fixtures and live scores. */
LIVE.build = null;
fetch(HS.BASE + 'build.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : null)
  .then(b => { LIVE.build = (b && (b.commit || b.built)) || null; }).catch(() => {});
async function liveBack() {
  const away = LIVE.hiddenAt ? Date.now() - LIVE.hiddenAt : 0;
  LIVE.hiddenAt = 0;
  if (away >= 10 * 60e3 && LIVE.build && typeof hsMiss === 'function' && !/^#\/(admin|me|scout)/.test(HS.hash())) {
    try {
      const b = await (await fetch(HS.BASE + 'build.json', { cache: 'no-store' })).json();
      const now = (b && (b.commit || b.built)) || null;
      if (now && now !== LIVE.build) { hsMiss(); return; }
    } catch (e) {}
  }
  liveTick();
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { LIVE.hiddenAt = Date.now(); liveWsClose(); } else liveBack();
});
// a page the browser kept in memory and shows again (Back, or reopening the app) counts as coming back
addEventListener('pagehide', () => { if (!LIVE.hiddenAt) LIVE.hiddenAt = Date.now(); });
addEventListener('pageshow', e => { if (e.persisted) liveBack(); });

// which games have live data, and in what state: what Home's lists were last drawn with
function liveSig() { return Object.values(LIVE.games).filter(x => x.data).map(x => x.g.mid + ':' + x.state).sort().join(); }
function liveList(state) { return Object.values(LIVE.games).filter(x => !state || x.state === state); }
function liveErr() { const v = Object.values(LIVE.games); return v.length && v.every(x => x.err && !x.data); }

/* repaint only the live parts, so the reader keeps their scroll position */
function liveRefresh() {
  liveBarPaint();
  const home = document.getElementById('live-home');
  if (home) home.innerHTML = liveHomeInner();
  const side = document.getElementById('lv-hero-side');
  if (side && typeof hmHeroSide === 'function') side.innerHTML = hmHeroSide();
  // Home's Coming up list leaves out the games that are on (they have their own cards): when a game starts or
  // ends while the page is open the list is drawn again, otherwise only its count changes
  const games = document.getElementById('hm-games'), sig = liveSig();
  if (games && typeof hmGamesInner === 'function' && games.dataset.lv !== sig) { games.classList.remove('again'); games.classList.add('lvq'); games.innerHTML = hmGamesInner(); games.dataset.lv = sig; }
  const upn = document.getElementById('hm-upn');
  if (upn && typeof hmUpCountNow === 'function') upn.innerHTML = hmUpCountNow();
  const page = document.getElementById('live-game');
  if (page) {
    const box = page.querySelector('.gb-plays'), top = box ? box.scrollTop : 0;
    page.innerHTML = liveGameInner(page.dataset.mid);
    const box2 = page.querySelector('.gb-plays');
    if (box2 && top) box2.scrollTop = top;
  }
  // the Watch page repaints its stats panels (never its video)
  if (typeof cpnOnTick === 'function' && document.getElementById('cn')) cpnOnTick();
  else if (typeof watchRefresh === 'function') watchRefresh();
  // the fixture list of a competition's schedule
  if (typeof scheduleLiveRefresh === 'function') scheduleLiveRefresh();
}

/* ---------------------------- formatting ---------------------------- */
function livePeriod(d) {
  if (!d) return '';
  const ot = /OVERTIME/i.test(d.periodType || '') || d.inOT;
  const n = ot ? (d.period > 4 ? d.period - 4 : d.period) : d.period;
  return ot ? 'OT' + (n > 1 ? n : '') : 'Q' + n;
}
function liveClock(d) {
  if (!d) return '';
  if (d.status === 'final') return 'Final';
  const last = (d.plays || [])[0];
  if (last && last.type === 'period' && last.sub === 'end') {
    return /OVERTIME/i.test(d.periodType || '') ? 'End of ' + livePeriod(d)
      : d.period === 2 ? 'Half-time' : 'End of ' + livePeriod(d);
  }
  // the feed writes the game clock with hundredths ("02:26:00"): minutes and seconds only
  const c = String(d.clock || '').replace(/^(\d+:\d\d):\d\d$/, '$1').replace(/^0(\d:)/, '$1');
  return livePeriod(d) + ' · ' + c;
}
function liveAgo(t) {
  if (!t) return '';
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  return s < 60 ? s + ' s ago' : Math.round(s / 60) + ' min ago';
}
function liveTip(g) {
  const s = liveStart(g); if (s == null) return '';
  const d = new Date(s + 8 * 3600e3);
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()];
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()];
  return day + ' ' + d.getUTCDate() + ' ' + mon + ' · ' + g.time;
}
function liveCompName(cid) { const c = COMP_BY_ID[cid]; return c ? (c.label || c.name) : ''; }
/* Boys or Girls (Men or Women) for a game whose championship runs a twin of the other sex in the same
   year, the same age group and series (a national U15 with its boys' and girls' events side by side):
   there the teams carry the same names, so a game box says which one it is. '' where no twin exists
   (the MBL), so nothing is added where nobody could confuse them. */
const LIVE_SX = {};
function liveSex(cid) {
  if (cid in LIVE_SX) return LIVE_SX[cid];
  const c = COMP_BY_ID[cid];
  let v = '';
  if (c && (c.gender === 'Men' || c.gender === 'Women')) {
    const twin = COMPS.some(o => o !== c && o.year === c.year && o.level === c.level && o.series === c.series
      && (o.gender === 'Men' || o.gender === 'Women') && o.gender !== c.gender);
    if (twin) v = /^U\d|Youth/.test(c.level || '') ? (c.gender === 'Men' ? 'Boys' : 'Girls') : c.gender;
  }
  return (LIVE_SX[cid] = v);
}
const liveSexTag = (cid, cls) => { const v = liveSex(cid); return v ? `<span class="sx-tag${cls ? ' ' + cls : ''}" data-sx="${v.toLowerCase()}">${v}</span>` : ''; };

/* a player in the feed → their profile, through the competition roster (team + shirt number) */
const LIVE_ROSTER = {};
/* Who wore shirt `no` for `team`. A number can change hands during a season (Kenneth Perkins Jr's 0 went to
   Jaycson Bereal at NS Matrix Deers), so the competition's roster, which is today's, is asked last:
     1. the game's own box score (`mid`), when it is saved: the player with that number in that game, when the
        feed's own name for him (`name`) agrees; else the box-score player the feed's name matches (two words
        or more: the live feed and the published box score sometimes disagree on a shirt number);
     2. today's roster, but only when the feed's name agrees with it;
   otherwise nobody (the feed's name is shown without a profile link or face). */
const LIVE_NAME_SKIP = new Set(['jr', 'sr', 'ii', 'iii', 'iv', 'a', 'l', 'al', 'ap', 'bin', 'binti', 'bt', 'bte', 'de', 'van', 'da']);
function liveNameWords(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]+/g, ' ').trim().split(' ').filter(w => w && !LIVE_NAME_SKIP.has(w));
}
function liveNameScore(a, b) {
  const B = new Set(liveNameWords(b));
  return liveNameWords(a).filter(w => B.has(w) || (w.length >= 5 && [...B].some(x => x.length >= 5 && x.startsWith(w.slice(0, 4)) && x.endsWith(w.slice(-3))))).length;
}
function liveSameName(a, b) {
  const A = liveNameWords(a), B = new Set(liveNameWords(b));
  if (!A.length || !B.size) return true;              // nothing to compare: take the number's word for it
  return A.some(w => B.has(w) || (w.length >= 5 && [...B].some(x => x.length >= 5 && (x.startsWith(w.slice(0, 4)) && x.endsWith(w.slice(-3))))));
}
function livePid(cid, team, no, mid, name) {
  if (no == null || no === '') return null;
  const T = String(team || '').toUpperCase();
  const b = mid && typeof getBox === 'function' ? getBox(mid) : null;
  if (b && b.p) {
    const real = p => PALIAS && PALIAS[p] ? PALIAS[p] : p;
    const mine = b.p.filter(l => l.pid && String(l.team || '').toUpperCase() === T), pool = mine.length ? mine : b.p.filter(l => l.pid);
    const byNo = pool.find(l => String(l.num) === String(no));
    if (byNo && (!name || liveSameName(name, personName(byNo.pid)))) return real(byNo.pid);
    if (name) {
      let best = null, top = 1;
      pool.forEach(l => { const sc = liveNameScore(name, personName(l.pid)); if (sc > top) { top = sc; best = l; } });
      if (best) return real(best.pid);
    }
    if (byNo) return null;
  }
  if (!LIVE_ROSTER[cid]) {
    const m = {}, c = COMP_BY_ID[cid];
    Object.entries((c && c.roster) || {}).forEach(([tid, rows]) => {
      const nm = String(TEAMS[tid] || '').toUpperCase();
      rows.forEach(r => { m[nm + '#' + r.num] = r.pid; });
    });
    LIVE_ROSTER[cid] = m;
  }
  const pid = LIVE_ROSTER[cid][T + '#' + no] || null;
  if (pid && (!name || liveSameName(name, personName(pid)))) return pid;
  return liveJoined(cid, T, name);
}
/* Not on the source's roster page: a signing made during the season (Ray McCallum and Chris Vogt, Johor
   Southern Tigers, MBL 2026/27) is missing there for weeks, so his live line had no profile link and no photo.
   He is found by name among those who played for the team in this competition (two name words must agree, a
   surname and an initial will do), then among everyone in the competition (a move between its teams: two
   whole words). The match must be the only one. */
const LIVE_JOINED = {};
// how far a feed name agrees with a site name: a word counts when equal, when one is the short form of the
// other ("Chris" / "Christopher") or close in spelling (liveNameScore's rule); an initial ("C.") counts half.
// Every word of the shorter name must agree, so two shared given names with different surnames ("Wei Hong
// Liew" / "Wei Hong Choo") are no match.
function liveWordsMeet(w, x) {
  if (w.length === 1 || x.length === 1) return w[0] === x[0] ? 0.5 : 0;
  return w === x || (Math.min(x.length, w.length) >= 3 && (x.startsWith(w) || w.startsWith(x)))
    || (w.length >= 5 && x.length >= 5 && x.startsWith(w.slice(0, 4)) && x.endsWith(w.slice(-3))) ? 1 : 0;
}
function liveNameAgree(a, b) {
  const A = liveNameWords(a), B = liveNameWords(b);
  if (!A.length || !B.length) return 0;
  const [S, L] = A.length <= B.length ? [A, B] : [B, A];
  const each = S.map(w => Math.max(0, ...L.map(x => liveWordsMeet(w, x))));
  return each.every(v => v > 0) ? each.reduce((n, v) => n + v, 0) : 0;
}
function liveNameBest(name, list, need) {
  let best = null, top = 0, tie = false;
  list.forEach(pid => {
    const sc = liveNameAgree(name, personName(pid));
    if (sc > top) { top = sc; best = pid; tie = false; } else if (sc && sc === top && pid !== best) tie = true;
  });
  return best && !tie && top >= need ? best : null;
}
function liveJoined(cid, T, name) {
  if (!name) return null;
  const c = COMP_BY_ID[cid];
  if (!LIVE_JOINED[cid]) {
    const m = {};
    ((c && c.players) || []).forEach(p => { if (p.pid && p.team) (m[String(p.team).toUpperCase()] = m[String(p.team).toUpperCase()] || []).push(p.pid); });
    LIVE_JOINED[cid] = m;
  }
  const real = p => (PALIAS && PALIAS[p]) || p;
  const hit = liveNameBest(name, [...new Set(LIVE_JOINED[cid][T] || [])], 1.5);
  if (hit) return real(hit);
  // moved from another team of the same competition during the season: two whole name words, the only match
  const all = [...new Set([].concat(...Object.values(LIVE_JOINED[cid]), ...Object.values((c && c.roster) || {}).map(rs => rs.map(r => r.pid))))];
  const moved = liveNameBest(name, all, 2);
  return moved ? real(moved) : null;
}
function livePlayer(cid, team, p, mid) {
  const pid = livePid(cid, team, p.no, mid, p.name);
  const n = esc(p.name || '');
  return pid && PERSONS[pid] ? `<a href="#/p/${pid}">${n}</a>` : n;
}

const LIVE_SUB = { jumpshot: 'jump shot', layup: 'layup', drivinglayup: 'driving layup', dunk: 'dunk',
  hookshot: 'hook shot', tipin: 'tip-in', alleyoop: 'alley-oop', fadeaway: 'fadeaway', floatingjumpshot: 'floater',
  pullupjumpshot: 'pull-up jumper', stepbackjumpshot: 'step-back jumper', turnaroundjumpshot: 'turnaround jumper',
  badpass: 'bad pass', ballhandling: 'ball handling', outofbounds: 'out of bounds', travel: 'travelling',
  offensive: 'offensive', defensive: 'defensive', personal: 'personal', technical: 'technical',
  unsportsmanlike: 'unsportsmanlike', disqualifying: 'disqualifying', shotclock: 'shot clock', '3sec': '3 seconds',
  '5sec': '5 seconds', '8sec': '8 seconds', doubledribble: 'double dribble', other: 'other' };
function liveSub(s) { return LIVE_SUB[s] || String(s || '').replace(/(\d)of(\d)/, '$1 of $2'); }
function livePlayText(a) {
  const t = a.type, s = a.sub;
  if (t === '2pt' || t === '3pt') return (t === '3pt' ? '3pt ' : '2pt ') + liveSub(s || 'shot') + (a.made ? ', made' : ', missed');
  if (t === 'freethrow') return 'Free throw ' + liveSub(s) + (a.made ? ', made' : ', missed');
  if (t === 'rebound') return (s ? liveSub(s) + ' rebound' : 'Rebound') + ((a.tags || []).includes('team') ? ' (team)' : '');
  if (t === 'turnover') return 'Turnover' + (s ? ' — ' + liveSub(s) : '');
  if (t === 'foul') return (s ? liveSub(s) + ' foul' : 'Foul');
  if (t === 'foulon') return 'Fouled';
  if (t === 'assist') return 'Assist';
  if (t === 'steal') return 'Steal';
  if (t === 'block') return 'Block';
  if (t === 'substitution') return s === 'in' ? 'Comes in' : 'Goes out';
  if (t === 'timeout') return 'Timeout';
  if (t === 'jumpball') return 'Jump ball' + (s ? ' — ' + liveSub(s) : '');
  if (t === 'period') return (s === 'start' ? 'Start of ' : 'End of ') + livePeriod(a);
  if (t === 'game') return s === 'start' ? 'Game starts' : 'Game ends';
  if (t === 'note') return s || '';                    // FIBA: a coach's challenge and the like, in FIBA's words
  return (t || '') + (s ? ' — ' + liveSub(s) : '');
}
function livePlayCap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

/* leaders across both teams, or one team's */
function liveTop(d, n, team) {
  const all = [];
  d.teams.forEach((t, i) => { if (team == null || team === i) t.pl.forEach(p => all.push({ p, t, i })); });
  return all.filter(x => x.p.min !== '0:00' || x.p.pts).sort((a, b) => b.p.pts - a.p.pts || b.p.reb - a.p.reb).slice(0, n);
}

/* ---------------------------- the live bar ----------------------------
   Every game on now, in one band under the menu (update-89). One game stands still;
   two or more drift left to right in a loop (the set is copied until it fills the
   band, then moved one set's width: liveTickFit). Hover or focus holds it; a tap
   opens that game. A poll with the same games only changes the numbers in place, so
   the drift never jumps; a game starting or ending redraws the band. */
function liveBar() { setTimeout(liveTickFit, 0); return `<div id="live-bar">${liveBarInner()}</div>`; }
const liveBarGames = () => liveList('live').sort((p, q) => (liveStart(p.g) || 0) - (liveStart(q.g) || 0));
const liveNowMid = () => { const m = HS.hash().match(/^#\/(?:live|watch)\/([^/?]+)/); return m ? m[1] : null; };
const liveTkClock = d => liveClock(d).replace(' · ', ' ');
function liveTkChip(x) {
  const d = x.data, [h, a] = d.teams, c = COMP_BY_ID[x.g.cid];
  const side = (t, o, i) => `<span class="tk-t${t.score > o.score ? ' lead' : ''}" data-tkt="${x.g.mid}:${i}">${i ? '' : crest(t.name, 20)}${i ? `<strong data-tks="${x.g.mid}:${i}">${t.score}</strong>` : ''}<b>${esc(watchCode(t.name))}</b>${i ? crest(t.name, 20) : `<strong data-tks="${x.g.mid}:${i}">${t.score}</strong>`}</span>`;
  return `<a class="tk-g${liveNowMid() === x.g.mid ? ' on' : ''}" href="#/live/${x.g.mid}" aria-label="${esc(h.name)} ${h.score}, ${esc(a.name)} ${a.score}, ${esc(liveClock(d))}">
    ${c ? compCrest(c, 18) : ''}${liveSexTag(x.g.cid, 'tk-sx')}${side(h, a, 0)}<span class="tk-d">–</span>${side(a, h, 1)}<span class="tk-clk" data-tkc="${x.g.mid}">${esc(liveTkClock(d))}</span></a>`;
}
function liveBarSig() { return liveBarGames().map(x => x.g.mid).join(',') + '|' + liveNowMid(); }
function liveBarInner() {
  const on = liveBarGames();
  if (!on.length) return '';
  const one = on.length === 1, x = on[0];
  const set = on.map(liveTkChip).join('<span class="tk-sep"></span>') + (one ? '' : '<span class="tk-sep"></span>');
  return `<div class="tk ${one ? 'one' : 'go'}" role="region" aria-label="Live games" data-sig="${esc(liveBarSig())}">
    <span class="tk-tag"><span class="lv-tag"><span class="lv-dot"></span>LIVE<span class="tk-w"> NOW</span></span>${one ? '' : `<b><span class="tk-n">${on.length}</span><span class="tk-w"> GAMES</span></b>`}</span>
    <div class="tk-vp"><div class="tk-track"><div class="tk-set">${set}</div></div></div>
    <span class="tk-end"><span class="tk-ago">Updated ${liveAgo(x.at)}</span>${one ? `<a href="#/live/${x.g.mid}">Follow the game →</a>` : ''}</span></div>`;
}
function liveTickFit() {
  const tk = document.querySelector('#live-bar .tk.go');
  if (!tk || tk.dataset.fit) return;
  const vp = tk.querySelector('.tk-vp'), tr = tk.querySelector('.tk-track'), set = tr && tr.firstElementChild;
  const w = set && set.offsetWidth;
  if (!w) return;
  const n = Math.max(2, Math.ceil(vp.offsetWidth / w) + 1);
  for (let i = 1; i < n; i++) {
    const c = set.cloneNode(true);
    c.setAttribute('aria-hidden', 'true');
    c.querySelectorAll('a').forEach(a => { a.tabIndex = -1; });
    tr.appendChild(c);
  }
  tk.style.setProperty('--w', w);
  tk.style.setProperty('--dur', (w / 38).toFixed(1) + 's');
  tk.dataset.fit = '1';
}
// the same games as on screen: new numbers in place, a changed score pops
function liveBarUpdate(bar) {
  const quiet = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const on = liveBarGames();
  on.forEach(x => {
    const [h, a] = x.data.teams;
    [h.score, a.score].forEach((v, i) => bar.querySelectorAll(`[data-tks="${x.g.mid}:${i}"]`).forEach(el => {
      if (el.textContent === String(v)) return;
      el.textContent = v;
      if (!quiet) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
    }));
    bar.querySelectorAll(`[data-tkt="${x.g.mid}:0"]`).forEach(el => el.classList.toggle('lead', h.score > a.score));
    bar.querySelectorAll(`[data-tkt="${x.g.mid}:1"]`).forEach(el => el.classList.toggle('lead', a.score > h.score));
    bar.querySelectorAll(`[data-tkc="${x.g.mid}"]`).forEach(el => { el.textContent = liveTkClock(x.data); });
  });
  const ago = bar.querySelector('.tk-ago');
  if (ago && on[0]) ago.textContent = 'Updated ' + liveAgo(on[0].at);
}
function liveBarPaint() {
  const bar = document.getElementById('live-bar');
  if (!bar) return;
  const tk = bar.querySelector('.tk');
  if (tk && tk.dataset.sig === liveBarSig()) { liveBarUpdate(bar); return; }
  bar.innerHTML = liveBarInner();
  liveTickFit();
}
addEventListener('resize', () => { clearTimeout(LIVE.rz); LIVE.rz = setTimeout(() => { const b = document.getElementById('live-bar'); if (b) { b.innerHTML = liveBarInner(); liveTickFit(); } }, 250); });

/* ---------------------------- Home's live part ---------------------------- */
/* Home itself is app4o_home.js; this is the part that changes with the feed. */
function liveHomeInner() {
  const on = liveList('live'), done = liveList('final'), soon = liveList('pending');
  let html = '';
  if (on.length) html += `<div class="lv-head"><h2 class="lv-h">Live now</h2><span class="lv-sub">Score, clock, players and plays · ${liveCadence()}</span></div>` + on.map(liveCard).join('');
  else if (soon.length) html += `<div class="card lv-quiet"><span class="lv-dot lv-dot-idle"></span>${soon.map(x => `<b>${esc(x.g.h)}</b> vs <b>${esc(x.g.a)}</b>`).join(', ')} — tip-off ${esc(soon[0].g.time)}. The score shows here by itself once the game starts.</div>`;
  if (liveErr()) html += `<div class="card lv-quiet"><span class="lv-dot lv-dot-idle"></span>The live feed is not answering — the rest of the site is the saved data.</div>`;
  if (done.length) html += `<div class="lv-head"><h2 class="lv-h">Just finished</h2></div>` + done.map(liveCard).join('');
  if (on.length || done.length) html += `<div class="lv-notes">
    <div class="card lv-note"><div class="lv-note-k">When the buzzer goes</div><p>The LIVE tag turns into FINAL. Season stats,
      leaders, standings and BPM take the game in at the next update of the database.</p></div>
    <div class="card lv-note"><div class="lv-note-k">Games not scored live</div><p>Some competitions are keyed in after the game.
      Those never show as live here — they appear in the results once the database is updated.</p></div></div>`;
  return html;
}

function liveCard(x) {
  const d = x.data, g = x.g, [h, a] = d.teams, fin = d.status === 'final';
  const qn = Math.max(h.q.length, a.q.length, 4);
  const qh = Array.from({ length: qn }, (_, i) => `<th${i === qn - 1 && !fin ? ' class="lv-qnow"' : ''}>${i < 4 ? 'Q' + (i + 1) : 'OT' + (i > 4 ? i - 3 : '')}</th>`).join('');
  const qr = t => Array.from({ length: qn }, (_, i) => `<td>${t.q[i] != null ? t.q[i] : ''}</td>`).join('');
  const last = (d.plays || []).find(p => p.name);
  const lead = liveTop(d, 4);
  const pen = t => t.fouls >= 4 ? ' <span class="lv-pen">penalty</span>' : '';
  return `<article class="card lv-card${fin ? ' lv-fin' : ''}">
    <div class="lv-card-main">
      <div class="lv-card-top">${fin ? '<span class="lv-tag lv-tag-fin">FINAL</span>' : '<span class="lv-tag"><span class="lv-dot"></span>LIVE</span>'}
        <a href="#/c/${g.cid}">${esc(liveCompName(g.cid))}</a>${liveSexTag(g.cid)}</div>
      <div class="lv-teams">
        ${[h, a].map((t, i) => `<div class="lv-team${(i === 0 ? h.score >= a.score : a.score >= h.score) ? ' lv-ahead' : ''}">
          ${crest(t.name, 30)}<span class="lv-tname">${esc(t.name)}</span><span class="lv-tscore">${t.score}</span></div>`).join('')}
      </div>
      <div class="lv-meta">
        <div><div class="lv-k">${fin ? 'Result' : 'Period · clock'}</div><div class="lv-v">${esc(liveClock(d))}</div></div>
        ${fin ? '' : `<div><div class="lv-k">Team fouls this quarter</div><div class="lv-v">${h.fouls} · ${a.fouls}</div><div class="lv-pens">${esc(h.code || '')}${pen(h)} · ${esc(a.code || '')}${pen(a)}</div></div>`}
      </div>
      <div class="table-wrap"><table class="lv-q"><thead><tr><th></th>${qh}</tr></thead>
        <tbody><tr><td>${esc(h.code || h.name)}</td>${qr(h)}</tr><tr><td>${esc(a.code || a.name)}</td>${qr(a)}</tr></tbody></table></div>
    </div>
    <div class="lv-card-side">
      ${last ? `<div class="lv-last"><div class="lv-k">${fin ? 'Last play' : 'Last play · ' + esc(livePeriod(last) + ' ' + String(last.clock || '').replace(/^0(\d:)/, '$1'))}</div>
        <p><b>${livePlayer(g.cid, d.teams[(last.team || 1) - 1].name, last, g.mid)}</b> — ${esc(livePlayText(last))}</p></div>` : ''}
      <div class="lv-k lv-lead-k"><span>${fin ? 'Top scorers' : 'Leading so far'}</span><span>players ${liveAgo(x.at)}</span></div>
      <table class="lv-lead"><thead><tr><th></th><th>PTS</th><th>REB</th><th>AST</th></tr></thead><tbody>
        ${lead.map(y => `<tr><td>${livePlayer(g.cid, y.t.name, y.p, g.mid)} <span class="lv-code">${esc(y.t.code || '')}</span></td>
          <td class="lv-pts">${y.p.pts}</td><td>${y.p.reb}</td><td>${y.p.ast}</td></tr>`).join('')}
      </tbody></table>
      <a class="lv-follow" href="#/live/${g.mid}">${fin ? 'Box score and plays' : 'Follow the game'}</a>
      ${typeof watchLink === 'function' ? watchLink(g.mid, fin ? 'Watch the replay with stats' : 'Watch with live stats', 'lv-follow lv-watch') : ''}
    </div>
  </article>`;
}

/* ---------------------------- the live game page ---------------------------- */
function renderLiveGame(mid) {
  if (!LIVE.games[mid] && GAME_BY_MID[mid] && GAME_BY_MID[mid].st !== 'COMPLETE') {
    LIVE.games[mid] = { g: GAME_BY_MID[mid], state: 'pending', data: null, at: 0 };
    setTimeout(liveTick, 0);
  }
  return `<div class="page lv-page"><div id="live-game" data-mid="${esc(mid)}">${liveGameInner(mid)}</div></div>`;
}
function liveGameInner(mid) {
  const x = LIVE.games[mid], g = (x && x.g) || GAME_BY_MID[mid];
  if (!g) return `<div class="card lv-quiet">This game is not in the database.</div>`;
  if (g.st === 'COMPLETE' && !(x && x.data)) {
    return `<div class="card lv-quiet">This game has finished and is in the database —
      <a href="#/c/${g.cid}/box/${g.mid}">open its box score</a>.</div>`;
  }
  // no feed yet, or the feed's warm-up record (teams listed, no plays): the game has not begun
  if (!x || !x.data || (x.data.status === 'scheduled' && !(x.data.plays || []).length)) {
    const t0 = liveStart(g), over = t0 != null && liveNow() > t0 + LIVE_AFTER;
    return `<div class="lv-crumb"><a href="#/">Home</a> › <a href="#/c/${g.cid}">${esc(liveCompName(g.cid))}</a></div>
      <div class="card lv-quiet"><span class="lv-dot lv-dot-idle"></span><b>${esc(g.h)}</b> vs <b>${esc(g.a)}</b> · ${esc(liveTip(g))}.
      ${over ? 'This game has finished. Its result and box score arrive with the next update of the database.'
        : x && x.err ? 'The live feed is not answering right now — this page keeps trying.' : 'Waiting for the game to start — this page fills in by itself.'}</div>`;
  }
  // scoreboard, plays and box score: app4zj_gamebox.js
  return GBX.live(x);
}

/* start once the page has drawn */
setTimeout(liveTick, 300);

/* ---------------------------- live websocket (FIBA) ----------------------------
   FIBA's own game page does not poll for the play-by-play; it opens a websocket to FIBA's
   live push service (Azure Web PubSub) and gets each play within a few seconds. On a live
   FIBA game we do the same: the browser opens that socket and joins the game's group
   ("game-<id>", FIBA's own name for it). The relay hands us FIBA's open token (/fiba/token),
   so there is no key and the CORS is ours. Plays, the score and the box then update the
   instant FIBA publishes them, instead of waiting for the 15 s poll behind FIBA's 20 s cache
   (~half a minute behind the arena).

   The 15 s poll stays on as the fallback: if the socket is down or a push is missed the page
   still fills in from the relay as before. A socket update stamps lastModified from the play's
   game-time, and liveTick already refuses to replace a newer copy with an older one, so the
   socket (live) and the poll (≤20 s behind) never fight — whichever is fresher wins. The
   message shape, the group name and the gzip of some bodies are all FIBA's own, read from its
   site's code; nothing here asks FIBA for anything its own game page does not. */
const LIVE_WS_TOKEN = LIVE_RELAY + '/fiba/token';
const LIVE_WS_PROTO = 'json.reliable.webpubsub.azure.v1';
const LIVEWS = { ws: null, connecting: false, joined: new Set(), ack: 0, backoff: 2000, retry: null };

// the FIBA game ids (6-digit) we want live pushes for: a followed FIBA-event game that is on now
function liveWsWant() {
  const s = new Set();
  Object.values(LIVE.games).forEach(x => { if (x.state === 'live' && liveFibaEvent(x.g.mid)) s.add(x.g.mid.slice(5)); });
  return s;
}
// gunzip a base64/url-encoded body (FIBA sends some push bodies gzipped; its own client does this)
async function liveWsUnzip(s) {
  try {
    const bytes = new Uint8Array(atob(decodeURIComponent(s)).split('').map(c => c.charCodeAt(0)));
    const rd = new ReadableStream({ start(c) { c.enqueue(bytes); c.close(); } }).pipeThrough(new DecompressionStream('gzip')).getReader();
    const dec = new TextDecoder(); let out = '', r;
    for (;;) { r = await rd.read(); if (r.done) break; out += dec.decode(r.value, { stream: true }); }
    try { return JSON.parse(out); } catch (e) { return out; }
  } catch (e) { return null; }
}
function liveWsClose() {
  if (LIVEWS.retry) { clearTimeout(LIVEWS.retry); LIVEWS.retry = null; }
  const ws = LIVEWS.ws; LIVEWS.ws = null; LIVEWS.joined = new Set(); LIVEWS.connecting = false;
  if (ws) { try { ws.onopen = ws.onclose = ws.onmessage = ws.onerror = null; ws.close(); } catch (e) {} }
}
function liveWsRetry() {
  if (LIVEWS.retry || document.hidden || !liveWsWant().size) return;
  LIVEWS.retry = setTimeout(() => { LIVEWS.retry = null; liveWsOpen(); }, LIVEWS.backoff);
  LIVEWS.backoff = Math.min(30e3, LIVEWS.backoff * 2);
}
async function liveWsOpen() {
  if (LIVEWS.connecting || (LIVEWS.ws && LIVEWS.ws.readyState <= 1) || document.hidden || !liveWsWant().size) return;
  LIVEWS.connecting = true;
  let tk = null;
  try { const r = await fetch(LIVE_WS_TOKEN); if (r.ok) tk = await r.json(); } catch (e) {}
  LIVEWS.connecting = false;
  if (!tk || !tk.url || document.hidden || !liveWsWant().size) { liveWsRetry(); return; }
  let ws;
  try { ws = new WebSocket(tk.url, LIVE_WS_PROTO); } catch (e) { liveWsRetry(); return; }
  LIVEWS.ws = ws; LIVEWS.joined = new Set();
  ws.onopen = () => { LIVEWS.backoff = 2000; };
  ws.onerror = () => {};
  ws.onclose = () => { if (LIVEWS.ws === ws) { LIVEWS.ws = null; LIVEWS.joined = new Set(); liveWsRetry(); } };
  ws.onmessage = liveWsMsg;
}
function liveWsJoin() {
  const ws = LIVEWS.ws;
  if (!ws || ws.readyState !== 1) return;
  liveWsWant().forEach(id => {
    const g = 'game-' + id;
    if (LIVEWS.joined.has(g)) return;
    LIVEWS.joined.add(g);
    try { ws.send(JSON.stringify({ type: 'joinGroup', group: g, ackId: ++LIVEWS.ack })); } catch (e) { LIVEWS.joined.delete(g); }
  });
}
// called from liveTick: hold one socket open while a FIBA game is on, join new ones, close when none
function liveWsSync() {
  if (document.hidden || !liveWsWant().size) { liveWsClose(); return; }
  if (!LIVEWS.ws || LIVEWS.ws.readyState > 1) { liveWsOpen(); return; }
  if (LIVEWS.ws.readyState === 1) liveWsJoin();
}
async function liveWsMsg(ev) {
  let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
  if (m.sequenceId != null && LIVEWS.ws) { try { LIVEWS.ws.send(JSON.stringify({ type: 'sequenceAck', sequenceId: m.sequenceId })); } catch (e) {} }
  if (m.type === 'system' && m.event === 'connected') { liveWsJoin(); return; }
  if (m.type !== 'message') return;
  const mm = String(m.group || '').match(/^game-(\d{5,7})$/), mid = mm ? 'fiba-' + mm[1] : null;
  if (!mid || !LIVE.games[mid]) return;
  let p = m.data;
  if (typeof p === 'string') p = await liveWsUnzip(p);
  if (!p || typeof p !== 'object') return;
  let body = p.content != null ? p.content : (p.message != null ? p.message : p.data);
  if (typeof body === 'string') body = await liveWsUnzip(body);
  if (body == null) return;
  liveWsApply(mid, p.fileType, body);
}
function liveWsApply(mid, fileType, body) {
  const x = LIVE.games[mid];
  if (!x || !x.data || !Array.isArray(x.data.teams)) return;   // need the baseline from the first poll
  let changed = false;
  if (fileType === 'periodactions') changed = liveWsPlays(x.data, body);
  else if (fileType === 'game') changed = liveWsGame(x.data, body);
  else return;
  if (!changed) return;
  x.at = Date.now();
  x.state = x.data.status === 'final' ? 'final' : x.data.status === 'live' ? 'live' : x.state;
  liveRefresh();
}

/* Decode FIBA's raw content into the relay's v2 shape — the same code the relay runs, ported to
   the browser and checked play-for-play against the relay's own output (582/582 plays, full box,
   score, quarters — no difference). 'oid' (added to the relay's team objects) maps a play to a
   team; the player names come from the box the poll already loaded. */
const liveWsNum = x => +x || 0;
const liveWsMin = t => { const m = String(t || '').match(/^(\d+):(\d\d)/); return m ? +m[1] + ':' + m[2] : '0:00'; };
const liveWsPerNo = p => { const m = String(p || '').match(/^(Q|OT)(\d+)$/i); return m ? (/OT/i.test(m[1]) ? 4 + +m[2] : +m[2]) : 0; };
const liveWsPerType = p => /^OT/i.test(p || '') ? 'OVERTIME' : 'REGULAR';
function liveWsPlay(a, side, who, perName){let t=String(a.txt||"").toLowerCase(),ac=a.ac,P={period:liveWsPerNo(perName),periodType:liveWsPerType(perName),clock:String(a.Time||"").replace(/^0(\d:\d\d)$/,"$1"),team:side,no:who?who.no:"",name:who?who.name:"",type:ac,sub:"",made:a.made?1:0,scoring:0,score:[liveWsNum(a.SA),liveWsNum(a.SB)],tags:[]};if(ac==="P2"||ac==="P3"||ac==="FT")if(P.type=ac==="P2"?"2pt":ac==="P3"?"3pt":"freethrow",a.made===void 0&&(P.made=/\bmade\b/.test(t)?1:0),P.scoring=1,ac==="FT"){let m=t.match(/(\d)(?:st|nd|rd|th)?\s*(?:of|\/)\s*(\d)/);P.sub=m?m[1]+"of"+m[2]:""}else P.sub=/dunk/.test(t)?"dunk":/lay-?up/.test(t)?"layup":/hook/.test(t)?"hookshot":/tip/.test(t)?"tipin":"jumpshot";else ac==="REB"||ac==="TREB"?(P.type="rebound",P.sub=/offensive/.test(t)?"offensive":/defensive/.test(t)?"defensive":"",ac==="TREB"&&(P.tags=["team"])):ac==="TO"||ac==="TTO"?(P.type="turnover",P.sub=t.replace(/^.*?turnover[;:,]?\s*/,"").trim()):ac==="ASS"?P.type="assist":ac==="ST"?P.type="steal":ac==="BS"?P.type="block":ac==="CFOUL"?(P.type="foul",P.sub="technical",P.tags=["bench"]):ac==="FOUL"?(P.type="foul",P.sub=/technical/.test(t)?"technical":/unsportsmanlike/.test(t)?"unsportsmanlike":/offensive/.test(t)?"offensive":"personal"):ac==="RFOUL"?P.type="foulon":ac==="TIMO"?P.type="timeout":ac==="SUBST"?(P.type="substitution",P.sub=/\bout\b/.test(t)?"out":"in"):ac==="JB"||ac==="JS"?(P.type="jumpball",P.sub=ac==="JB"?"won":""):ac==="STARTP"||ac==="ENDP"?(P.type="period",P.sub=ac==="STARTP"?"start":"end"):ac==="STARTG"||ac==="ENDG"?(P.type="game",P.sub=ac==="STARTG"?"start":"end"):(P.type="note",P.sub=String(a.txt||""));return P}
function liveWsTot(st){const n=k=>liveWsNum(st[k]);return{pts:n('PTS'),reb:n('REB'),oreb:n('OR'),dreb:n('DR'),ast:n('AS'),stl:n('ST'),blk:n('BS'),tov:n('TO'),pf:n('PF'),fgm:n('FGM'),fga:n('FGA'),tpm:n('FG3M'),tpa:n('FG3A'),ftm:n('FTM'),fta:n('FTA'),teamReb:n('T_REB'),teamTov:n('T_TO'),paint:n('A_PIP'),fast:n('A_FBP'),second:n('A_SCP'),offTov:n('A_PAT'),bench:liveWsNum(st.A_PFB!=null?st.A_PFB:st.T_PFB),biggestLead:n('A_BL')};}
function liveWsPlays(data, content) {
  const items = content && content.items;
  if (!items || typeof items !== 'object') return false;
  const keys = Object.keys(items).filter(k => items[k] && Array.isArray(items[k].items));
  if (!keys.length) return false;
  const oidSide = {}; data.teams.forEach((t, i) => { if (t.oid) oidSide[t.oid] = i + 1; });
  const people = {}; data.teams.forEach(t => (t.pl || []).forEach(p => { if (p.pid) people[p.pid] = { no: p.no, name: p.name }; }));
  const touched = new Set(), byPer = {}; let maxGt = 0;
  keys.forEach(k => { const pn = liveWsPerNo(k); touched.add(pn); byPer[pn] = byPer[pn] || [];
    (items[k].items || []).forEach(a => { byPer[pn].push([liveWsNum(a.order), liveWsPlay(a, oidSide[a.oId] || 0, people[a.pId], k)]); const gt = liveWsNum(a.GT); if (gt > maxGt) maxGt = gt; }); });
  const baseByPer = {}; (data.plays || []).forEach(p => { if (!touched.has(p.period)) (baseByPer[p.period] = baseByPer[p.period] || []).push(p); });
  const allPn = [...new Set([...touched, ...Object.keys(baseByPer).map(Number)])].sort((a, b) => b - a);
  const plays = [];
  allPn.forEach(pn => { if (touched.has(pn)) byPer[pn].sort((a, b) => b[0] - a[0]).forEach(x => plays.push(x[1])); else baseByPer[pn].forEach(p => plays.push(p)); });
  data.plays = plays;
  const top = plays[0];
  if (top) { if (Array.isArray(top.score)) { data.teams[0].score = top.score[0]; data.teams[1].score = top.score[1]; } data.clock = top.clock; data.period = top.period; data.periodType = top.periodType; data.inOT = /OVERTIME/i.test(top.periodType) ? 1 : 0; }
  const cur = top ? top.period : data.period, f = [0, 0];
  plays.forEach(p => { if (p.type === 'foul' && p.team && p.period === cur && p.sub !== 'technical') f[p.team - 1]++; });
  if (data.teams[0]) data.teams[0].fouls = f[0]; if (data.teams[1]) data.teams[1].fouls = f[1];
  if (plays.some(p => p.type === 'game' && p.sub === 'end')) data.status = 'final'; else if (data.status !== 'final') data.status = 'live';
  if (maxGt && (!data.lastModified || Date.parse(data.lastModified) < maxGt)) data.lastModified = new Date(maxGt).toISOString();
  data.relayedAt = new Date().toISOString();
  return true;
}
function liveWsGame(data, gd) {
  if (!gd || typeof gd !== 'object') return false;
  const box = Array.isArray(gd.c) ? gd.c : [];
  if (box.length) {
    const people = {}; data.teams.forEach(t => (t.pl || []).forEach(p => { if (p.pid) people[p.pid] = { no: p.no, name: p.name }; }));
    data.teams.forEach((t, i) => {
      const b = box.find(z => z && z.Id === 'T_' + t.oid) || box[i]; if (!b) return;
      if (b.Score != null) t.score = liveWsNum(b.Score);
      if (Array.isArray(b.Periods)) t.q = b.Periods.map(p => liveWsNum(p.Score));
      if (b.Stats) t.tot = liveWsTot(b.Stats);
      if (Array.isArray(b.Children)) t.pl = b.Children.filter(c => c && c.Stats && typeof c.Stats === 'object').map(c => { const pid = String(c.Id).replace(/^P_/, ''), x = c.Stats, who = people[pid] || {}; return { pid, no: who.no || '', name: who.name || '', on: 0, starter: x.Starter ? 1 : 0, min: liveWsMin(x.TP), pts: liveWsNum(x.PTS), reb: liveWsNum(x.REB), oreb: liveWsNum(x.OR), dreb: liveWsNum(x.DR), ast: liveWsNum(x.AS), stl: liveWsNum(x.ST), blk: liveWsNum(x.BS), tov: liveWsNum(x.TO), pf: liveWsNum(x.PF), pm: liveWsNum(x.PM), fgm: liveWsNum(x.FGM), fga: liveWsNum(x.FGA), tpm: liveWsNum(x.FG3M), tpa: liveWsNum(x.FG3A), ftm: liveWsNum(x.FTM), fta: liveWsNum(x.FTA) }; }).sort((a, b2) => (+b2.no || 0) - (+a.no || 0));
    });
  }
  const per = gd.CurrentPeriod || '';
  if (per) { data.period = liveWsPerNo(per); data.periodType = liveWsPerType(per); data.inOT = /^OT/i.test(per) ? 1 : 0; }
  if (gd.RC != null) data.clock = gd.RC;
  data.periodEnded = (gd.CurrentPeriodStatus === 'E') ? 1 : 0;
  if (gd.status === 999 || gd.status === 5) data.status = 'final';
  data.relayedAt = new Date().toISOString();
  return true;
}
