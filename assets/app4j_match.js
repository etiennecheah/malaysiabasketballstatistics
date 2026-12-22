/* -------------------- Match detail: shared header + sub-tabs -------------------- */
/* One match has up to four views — the box score, a FIBA-style play-by-play, a
   computed team analysis and the shot chart (app4z_gameshots.js). They share a header (crest · score · period breakdown)
   and a sub-tab bar. Play-by-play is scraped per game and only exists for games in
   DB.pbp; team analysis is computed from the box score, so it works for any game
   that has one. */

function matchGame(cid, mid) {
  const c = COMP_BY_ID[cid];
  return c ? c.games.find(x => x.mid === mid) : null;
}

/* Play-by-play is loaded per competition on demand. DB.pbpGames is the small list
   of match ids that have it; the compact data lives in pbp/<cid>.js, which calls
   pbpReg() when it arrives. */
const PBP_GAMES = new Set(DB.pbpGames || []);
const PBP_DATA = {};   // cid -> {P,A,G}
const PBP_ST = {};     // cid -> 'loading' | 'done' | 'error'
function hasPbp(mid) { return PBP_GAMES.has(mid); }
function pbpReg(cid, data) { PBP_DATA[cid] = data; PBP_ST[cid] = 'done'; }
function ensurePbp(cid) {
  if (PBP_ST[cid]) return;
  PBP_ST[cid] = 'loading';
  const s = document.createElement('script');
  s.src = HS.BASE + 'pbp/' + cid + '.js';
  // the Watch page repaints only its panels, so its video keeps playing
  const done = () => { if (/\/(pbp|wp)\//.test(HS.hash())) softRoute(); else if (HS.hash().indexOf('#/watch/') === 0 && typeof watchRefresh === 'function') watchRefresh(); };
  s.onload = () => { PBP_ST[cid] = PBP_DATA[cid] ? 'done' : 'error'; done(); };
  s.onerror = () => { PBP_ST[cid] = 'error'; done(); };
  document.head.appendChild(s);
}
function perLabel(p) {
  if (p === 'OT' || p === 'ot') return 'OT';
  const n = +p;
  return n >= 5 ? 'OT' + (n - 4) : 'Q' + p;
}
function fmtClk(clk) {
  if (!clk) return '';
  const p = String(clk).split(':');
  return p.length >= 2 ? p[0] + ':' + p[1] : clk;
}
// what a game's pages share: the sections it has, its quarter scores and its status line
function matchInfo(cid, mid) {
  const c = COMP_BY_ID[cid];
  const g = matchGame(cid, mid);
  const b = getBox(mid);
  const pbpOk = hasPbp(mid);
  const hasBox = !!(b && b.p && b.p.length);
  const periods = (b && b.periods && b.periods.length) ? b.periods : (DB.pbpPer && DB.pbpPer[mid]);
  const tabs = [['box', 'Box Score', hasBox], ['pbp', 'Play-by-play', pbpOk], ['manalysis', 'Team Analysis', hasBox]];
  // the Highlights tab, third, where there is a video of the game (app4jc_highlights.js)
  if (HL.game(mid)) tabs.splice(2, 0, ['highlights', 'Highlights', true]);
  // the Shot chart tab only where the game has a chart (app4z_gameshots.js)
  if (typeof hasGameShots === 'function' && hasGameShots(cid, mid)) tabs.push(['shots', 'Shot Chart', true]);
  // the Post Game Report wherever the game is final with a play-by-play (app4zc_postgame.js)
  if (typeof hasPostgame === 'function' && hasPostgame(cid, mid)) tabs.push(['postgame', 'Post Game Report', true]);
  // win probability wherever the game is final with a play-by-play (app4zr_wp.js)
  if (typeof hasWP === 'function' && hasWP(cid, mid)) tabs.push(['wp', 'Win Probability', true]);
  const status = g.st === 'COMPLETE' ? (g.ff ? 'Forfeit · awarded 20–0' : g.hs == null ? 'Final · score not published' : g.sb ? 'Final · score from the box score' : 'Final') : g.st === 'NOT_PLAYED' ? 'Not played' : g.st;
  return { g, tabs, periods, status, round: phaseLabel(c, mid) };
}
function matchHead(cid, mid, tab) {
  // the header, line score, game flow and section tabs are drawn by app4zj_gamebox.js
  return GBX.head(Object.assign(matchInfo(cid, mid), { cid, mid, tab }));
}

/* -------------------- Play-by-play -------------------- */
/* Names reach the page in two spellings ("Chong Kee, Damian Ghai" and "Damian Ghai
   Chong Kee"), so a name matches on its sorted set of words. */
function normName(n) {
  return String(n || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean).sort().join(' ');
}
/* The page itself is drawn by app4jb_playbyplay.js (PBX); this picks what it shows while the
   competition's plays are on their way. */
function renderPBP(cid, mid) {
  const g = matchGame(cid, mid);
  if (!g) return `<div class="page"><div class="card"><div class="note" style="border-top:none;">Game not found.</div></div></div>`;
  if (!hasPbp(mid)) return matchHead(cid, mid, 'pbp') + `<div class="card"><div class="empty-row"><span class="empty-dot"></span>Play-by-play for this game hasn't been captured yet — it's being rolled out competition by competition.</div></div></div>`;
  // the competition's compact file loads on demand; show a resting state while it arrives
  ensurePbp(cid);
  // the clip index and the game's shot chart are small: asked for now, they are usually here before the plays are,
  // so the page is drawn once with everything rather than again as each one lands
  if (typeof pvcLoad === 'function') pvcLoad();
  if (typeof hasGameShots === 'function' && hasGameShots(cid, mid)) ensureGameShots(mid);
  const data = PBP_DATA[cid];
  const say = t => `<div class="empty-row"><span class="empty-dot"></span>${t}</div>`;
  const wait = data ? (data.G[mid] ? '' : say('No play-by-play for this game.'))
    : PBP_ST[cid] === 'error' ? say("Couldn't load the play-by-play for this competition.")
    : `<div class="pbp-loading"><span class="pbp-spin"></span>Loading play-by-play…</div>`;
  return PBX.page(Object.assign(matchInfo(cid, mid), { cid, mid, wait }));
}

/* -------------------- Team analysis (computed from the box score) -------------------- */
function teamAgg(lines) {
  const g = {};
  ['pts', 'fgm', 'fga', 'twopm', 'twopa', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'ast', 'tov', 'stl', 'blk', 'pf']
    .forEach(k => g[k] = lines.reduce((a, l) => a + (parseFloat(l[k]) || 0), 0));
  g.reb = g.oreb + g.dreb;
  return g;
}
function pct(n, d) { return d ? (n / d * 100) : null; }
function fourFactors(t, opp) {
  return {
    efg: pct(t.fgm + 0.5 * t.tpm, t.fga),
    tsp: pct(t.pts, 2 * (t.fga + 0.44 * t.fta)),
    tov: pct(t.tov, t.fga + 0.44 * t.fta + t.tov),
    oreb: pct(t.oreb, t.oreb + opp.dreb),
    ftr: pct(t.ftm, t.fga),
  };
}
function renderMatchAnalysis(cid, mid) {
  const g = matchGame(cid, mid);
  if (!g) return `<div class="page"><div class="card"><div class="note" style="border-top:none;">Game not found.</div></div></div>`;
  const head = matchHead(cid, mid, 'manalysis');
  const b = getBox(mid);
  if (!b || !b.p || !b.p.length) return head + `<div class="card"><div class="empty-row"><span class="empty-dot"></span>No box score is published for this game, so there's nothing to analyse.</div></div></div>`;
  const H = teamAgg(b.p.filter(l => l.team === g.h));
  const A = teamAgg(b.p.filter(l => l.team === g.a));
  const hf = fourFactors(H, A), af = fourFactors(A, H);

  // A comparison row: two values sharing a split bar (home fills from the left).
  const bar = (hv, av, hi) => {
    const tot = (hv || 0) + (av || 0);
    const hp = tot ? (hv / tot * 100) : 50;
    const hwin = hi ? hv >= av : hv <= av;
    return `<div class="ta-bars"><div class="ta-bar h ${hwin ? 'win' : ''}" style="width:${hp}%"></div><div class="ta-bar a ${!hwin ? 'win' : ''}" style="width:${100 - hp}%"></div></div>`;
  };
  const row = (label, hv, av, dec, hi) => {
    const f = v => v == null ? '—' : (dec ? fmt1(v) : fmt0(v));
    return `<div class="ta-row"><span class="ta-h">${f(hv)}</span><span class="ta-lab">${esc(label)}</span><span class="ta-a">${f(av)}</span></div>${bar(hv, av, hi !== false)}`;
  };
  const prow = (label, hn, hd, an, ad) => {
    const hp = pct(hn, hd), ap = pct(an, ad);
    return `<div class="ta-row"><span class="ta-h">${hp == null ? '—' : fmt1(hp) + '%'} <small>${fmt0(hn)}/${fmt0(hd)}</small></span><span class="ta-lab">${esc(label)}</span><span class="ta-a"><small>${fmt0(an)}/${fmt0(ad)}</small> ${ap == null ? '—' : fmt1(ap) + '%'}</span></div>${bar(hp, ap, true)}`;
  };

  return head + `<div class="ta-teams">
      <div class="ta-team"><div class="team">${crest(g.h, 24)}${esc(g.h)}</div></div>
      <div class="ta-team right"><div class="team">${esc(g.a)}${crest(g.a, 24)}</div></div>
    </div>
    <div class="card ta-card">
      <div class="card-head">Four Factors <span class="ta-note">the four things that decide a basketball game</span></div>
      ${row('Effective FG%', hf.efg, af.efg, true)}
      ${row('Turnover %', hf.tov, af.tov, true, false)}
      ${row('Offensive rebound %', hf.oreb, af.oreb, true)}
      ${row('Free-throw rate', hf.ftr, af.ftr, true)}
      ${row('True shooting %', hf.tsp, af.tsp, true)}
    </div>
    <div class="card ta-card">
      <div class="card-head">Shooting</div>
      ${prow('Field goals', H.fgm, H.fga, A.fgm, A.fga)}
      ${prow('2-pointers', H.twopm, H.twopa, A.twopm, A.twopa)}
      ${prow('3-pointers', H.tpm, H.tpa, A.tpm, A.tpa)}
      ${prow('Free throws', H.ftm, H.fta, A.ftm, A.fta)}
    </div>
    <div class="card ta-card">
      <div class="card-head">Possession & the glass</div>
      ${row('Points', H.pts, A.pts)}
      ${row('Rebounds', H.reb, A.reb)}
      ${row('Offensive rebounds', H.oreb, A.oreb)}
      ${row('Assists', H.ast, A.ast)}
      ${row('Steals', H.stl, A.stl)}
      ${row('Blocks', H.blk, A.blk)}
      ${row('Turnovers', H.tov, A.tov, false, false)}
      ${row('Fouls', H.pf, A.pf, false, false)}
    </div>
    <div class="card"><div class="note" style="border-top:none;">Four Factors and shooting splits are computed from the published box score. Effective FG% credits a three as worth 1.5 twos; turnover and rebound rates are per possession; free-throw rate is free throws made per field-goal attempt. A filled bar marks the team ahead in that row.</div></div>
  </div>`;
}
