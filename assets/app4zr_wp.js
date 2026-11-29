/* =========================================================================
   Win probability — a tab of the game page (#/c/<cid>/wp/<mid>) for every
   finished game with a play-by-play, and the win bar on a live game page.
   The model (WPM) was fitted on 2,790 games of HoopStatsMY play-by-play:
   for each moment of time left, a logistic regression on the score margin,
   who has the ball (read from the last play) and how strong each team has
   been in the competition so far. Checked on games it never saw, it is well
   calibrated (WP_CAL). Everything is worked out here, in the browser, from
   the competition's play-by-play file (pbp/<cid>.js), so no new data ships.
   Team colours: the MBL clubs use their crest colours, as checked pairs
   (WP_PAIRS, light/dark); every other game uses the game page's two hues.
   ========================================================================= */
const WPM = {c: [0,5,10,15,20,25,30,35,40,45,50,55,60,65,70,75,80,85,90,95,100,105,110,115,120,135,150,165,180,195,210,225,240,255,270,285,300,315,330,345,360,375,390,405,420,435,450,465,480,495,510,525,540,555,570,585,600,640,680,720,760,800,840,880,920,960,1000,1040,1080,1120,1160,1200,1240,1280,1320,1360,1400,1440,1480,1520,1560,1600,1640,1680,1720,1760,1800,1840,1880,1920,1960,2000,2040,2080,2120,2160,2200,2240,2280,2320,2360,2400], b: [[0.282,1.397,0.5884,0.0341],[0.2678,1.3764,0.5975,0.0303],[0.2293,1.3243,0.5889,0.0269],[0.1431,1.2271,0.5749,0.0232],[0.0403,1.1121,0.5296,0.0215],[-0.0592,0.9885,0.4591,0.0208],[-0.136,0.8695,0.3704,0.021],[-0.1657,0.7825,0.2848,0.0233],[-0.1426,0.7267,0.2276,0.0257],[-0.0992,0.6833,0.1976,0.0267],[-0.0702,0.646,0.1863,0.0288],[-0.0617,0.6189,0.1922,0.0321],[-0.0668,0.6048,0.2144,0.0345],[-0.0805,0.5995,0.243,0.0356],[-0.1023,0.5963,0.2689,0.0364],[-0.1227,0.5913,0.2918,0.0369],[-0.1315,0.5805,0.3187,0.0374],[-0.1241,0.5617,0.3393,0.0372],[-0.1013,0.5395,0.3398,0.0352],[-0.064,0.5214,0.3239,0.0322],[-0.0166,0.5089,0.2929,0.0297],[0.0225,0.5004,0.2488,0.028],[0.0396,0.494,0.2067,0.027],[0.0216,0.4849,0.1881,0.0304],[-0.0048,0.4673,0.1538,0.0339],[-0.0115,0.4483,0.1297,0.036],[-0.008,0.4269,0.124,0.0372],[-0.012,0.4076,0.1386,0.0378],[-0.0108,0.3925,0.138,0.0351],[0.0012,0.3846,0.1593,0.0333],[0.0017,0.3782,0.1813,0.0324],[-0.0027,0.3745,0.1914,0.0312],[-0.0036,0.3687,0.1771,0.0307],[-0.0014,0.362,0.1603,0.0317],[-0.0071,0.357,0.1458,0.0327],[-0.0157,0.353,0.1348,0.0331],[-0.0211,0.3495,0.1318,0.0332],[-0.0166,0.3454,0.1296,0.0327],[-0.0028,0.3415,0.1298,0.0316],[0.0152,0.3373,0.1267,0.0312],[0.0247,0.3314,0.1329,0.0314],[0.0333,0.3237,0.1386,0.033],[0.0384,0.3167,0.1468,0.0349],[0.0368,0.3098,0.1502,0.0366],[0.0231,0.3036,0.1552,0.0373],[0.0173,0.2984,0.1576,0.0375],[-0.0008,0.2939,0.1567,0.037],[-0.022,0.2908,0.1519,0.0355],[-0.0324,0.2875,0.1502,0.0335],[-0.0423,0.2849,0.1492,0.0318],[-0.0496,0.2827,0.1348,0.0307],[-0.0421,0.2799,0.1309,0.0296],[-0.0311,0.275,0.1275,0.0308],[-0.019,0.2715,0.1249,0.0321],[0.0051,0.2667,0.1152,0.0334],[0.0273,0.2607,0.1187,0.0353],[0.0451,0.255,0.1106,0.0376],[0.0579,0.2494,0.101,0.0387],[0.0696,0.2422,0.0959,0.0403],[0.0761,0.2356,0.0915,0.0425],[0.0829,0.2296,0.0821,0.0444],[0.0829,0.2235,0.0652,0.0459],[0.0861,0.2183,0.0686,0.0474],[0.09,0.2148,0.0715,0.0484],[0.0897,0.211,0.0835,0.0491],[0.0824,0.2081,0.0937,0.0495],[0.0785,0.2063,0.1118,0.0494],[0.076,0.2033,0.1101,0.0503],[0.0661,0.1993,0.1042,0.0517],[0.0599,0.1952,0.0997,0.0526],[0.0549,0.1913,0.0977,0.0534],[0.0542,0.1873,0.0973,0.0552],[0.0468,0.185,0.1027,0.0562],[0.0392,0.1839,0.0994,0.058],[0.0324,0.1835,0.094,0.0605],[0.0286,0.184,0.0896,0.0633],[0.0198,0.1845,0.0854,0.0658],[0.0198,0.1863,0.0807,0.0678],[0.0174,0.1871,0.0864,0.0704],[0.0221,0.1875,0.0876,0.0723],[0.0263,0.188,0.084,0.074],[0.0372,0.1883,0.0861,0.0748],[0.0401,0.1865,0.0823,0.0765],[0.0488,0.1849,0.0819,0.077],[0.053,0.1843,0.0769,0.078],[0.0519,0.1818,0.0804,0.0788],[0.044,0.18,0.0755,0.0807],[0.0432,0.1796,0.0785,0.0823],[0.0431,0.1796,0.0735,0.0842],[0.039,0.1789,0.0768,0.0863],[0.0415,0.1797,0.0748,0.0887],[0.0513,0.1805,0.0853,0.0912],[0.0605,0.1806,0.0883,0.0933],[0.0632,0.1824,0.0943,0.0954],[0.0728,0.1842,0.0986,0.0972],[0.0819,0.1856,0.1057,0.0987],[0.0802,0.187,0.1012,0.1002],[0.0838,0.1905,0.1073,0.102],[0.0906,0.1916,0.1107,0.1037],[0.0913,0.1936,0.1139,0.1049],[0.0904,0.195,0.1152,0.1057],[0.097,0.1969,0.1216,0.1065]]};
const WP_PAIRS = {"KL Titans|Selangor Hornbills":[["#0a7fa8","#2a97c4"],["#e0561b","#f07038"]],"KL Titans|NS Matrix Deers":[["#0a7fa8","#2a97c4"],["#b8862b","#c0923a"]],"KL Titans|Johor Southern Tigers":[["#0a7fa8","#2a97c4"],["#d13030","#e85a5a"]],"KL Titans|Penang Sunrise Youngsters":[["#0a7fa8","#2a97c4"],["#d42a2a","#e85050"]],"Selangor Hornbills|KL Titans":[["#e0561b","#f07038"],["#0a7fa8","#2a97c4"]],"Selangor Hornbills|NS Matrix Deers":[["#a8323a","#c23a44"],["#b8862b","#c0923a"]],"Selangor Hornbills|Johor Southern Tigers":[["#e0561b","#f07038"],["#2747b0","#5b7fe6"]],"Selangor Hornbills|Penang Sunrise Youngsters":[["#e0561b","#f07038"],["#9e1c26","#b8323c"]],"NS Matrix Deers|KL Titans":[["#b8862b","#c0923a"],["#0a7fa8","#2a97c4"]],"NS Matrix Deers|Selangor Hornbills":[["#b8862b","#c0923a"],["#a8323a","#c23a44"]],"NS Matrix Deers|Johor Southern Tigers":[["#b8862b","#c0923a"],["#2747b0","#5b7fe6"]],"NS Matrix Deers|Penang Sunrise Youngsters":[["#b8862b","#c0923a"],["#9e1c26","#b8323c"]],"Johor Southern Tigers|KL Titans":[["#d13030","#e85a5a"],["#0a7fa8","#2a97c4"]],"Johor Southern Tigers|Selangor Hornbills":[["#2747b0","#5b7fe6"],["#e0561b","#f07038"]],"Johor Southern Tigers|NS Matrix Deers":[["#2747b0","#5b7fe6"],["#b8862b","#c0923a"]],"Johor Southern Tigers|Penang Sunrise Youngsters":[["#2747b0","#5b7fe6"],["#d42a2a","#e85050"]],"Penang Sunrise Youngsters|KL Titans":[["#d42a2a","#e85050"],["#0a7fa8","#2a97c4"]],"Penang Sunrise Youngsters|Selangor Hornbills":[["#9e1c26","#b8323c"],["#e0561b","#f07038"]],"Penang Sunrise Youngsters|NS Matrix Deers":[["#9e1c26","#b8323c"],["#b8862b","#c0923a"]],"Penang Sunrise Youngsters|Johor Southern Tigers":[["#d42a2a","#e85050"],["#2747b0","#5b7fe6"]]};
const WP_CAL = {cal: [[2.1, 2.2], [14.7, 16.2], [24.9, 26.4], [34.9, 35], [45.1, 43.6], [55, 55], [65, 64.1], [75.1, 73.3], [85.4, 84.7], [97.9, 98.1]],
  brier: 0.091, games: 2790, half: 88, q3: 93, two: 97};
const WP_FALLBACK = [['#e0a500', '#c99200'], ['#1d4fc4', '#5b8def']];   // the game page's home amber and away blue
const WP_CACHE = {};
const WPS = {mid: null, cur: -1, timer: null};

function wpAt(rem, mar, pos, spr) {
  if (rem <= 0) { if (mar) return mar > 0 ? 1 : 0; rem = 300; }
  const C = WPM.c, B = WPM.b;
  let i = 1; while (i < C.length - 1 && C[i] < rem) i++;
  const t = Math.max(0, Math.min(1, (rem - C[i - 1]) / ((C[i] - C[i - 1]) || 1)));
  const k = j => B[i - 1][j] + (B[i][j] - B[i - 1][j]) * t;
  return 1 / (1 + Math.exp(-(k(0) + k(1) * mar + k(2) * pos + k(3) * spr)));
}
function hasWP(cid, mid) {
  const g = matchGame(cid, mid);
  return !!g && g.st === 'COMPLETE' && !g.ff && g.hs != null && +g.hs !== +g.as && hasPbp(mid);
}
// how much stronger the home side has been in this competition before this game (average margins, shrunk toward 0)
function wpSpread(cid, g) {
  const c = COMP_BY_ID[cid]; if (!c || !g) return 0;
  const key = x => (x.date || '') + ' ' + (x.time || '') + ' ' + x.mid, me = key(g), S = {};
  c.games.forEach(x => {
    if (x.st !== 'COMPLETE' || x.hs == null || x.ff || key(x) >= me) return;
    const d = +x.hs - +x.as;
    (S[x.h] = S[x.h] || []).push(d); (S[x.a] = S[x.a] || []).push(-d);
  });
  const r = t => { const v = S[t] || []; return v.reduce((a, b) => a + b, 0) / (v.length + 3); };
  return r(g.h) - r(g.a);
}
function wpColors(g) {
  const p = WP_PAIRS[g.h + '|' + g.a];
  return p || WP_FALLBACK;
}
const wpSecs = c => { const q = String(c || '').split(':'); return q.length >= 2 ? (+q[0]) * 60 + (+q[1]) : null; };
// who has the ball after a play: 1 home, 2 away, 0 not known (a missed shot until the rebound)
function wpPoss(act, team, cur) {
  const t = String(act || '').toLowerCase(), other = team === 1 ? 2 : team === 2 ? 1 : 0;
  if (/^(2pt|3pt)/.test(t)) return /made/.test(t) ? other : 0;
  if (/^free throw/.test(t)) { const m = t.match(/free throw (\d) of (\d)/); return m && m[1] === m[2] ? (/made/.test(t) ? other : 0) : team; }
  if (/rebound/.test(t)) return team || cur;
  if (/^turnover/.test(t)) return other;
  if (t === 'steal' || t === 'jump ball - won') return team;
  if (t === 'offensive foul') return other;
  if (/^(period start|period end|game start)/.test(t)) return 0;
  return cur;
}

/* The game, play by play: [elapsed s, home, away, wp, team, playerIdx, act, period, clock, change] */
function wpSeries(cid, mid) {
  if (WP_CACHE[mid]) return WP_CACHE[mid];
  const data = PBP_DATA[cid], rec = data && data.G[mid], g = matchGame(cid, mid);
  if (!rec || !g) return null;
  const mx = rec.e.reduce((m, e) => +e[0] <= 4 && e[2] ? Math.max(m, +String(e[2]).split(':')[0]) : m, 0);
  const PL = mx >= 11 ? 12 : 10, spr = wpSpread(cid, g);
  const pre = wpAt(2400, 0, 0, spr);
  let h = 0, a = 0, poss = 0, prev = pre, run = 0;
  const ev = [];
  rec.e.forEach(e => {
    const p = +e[0] || 1, team = e[1], act = data.A[e[4]] || '', sc = e[5];
    if (sc) { const q = sc.split('-'); h = +q[0]; a = +q[1]; }
    poss = wpPoss(act, team, poss);
    let c = wpSecs(e[2]);
    if (c == null) {
      if (/^(period start|game start)/i.test(act)) c = p > 4 ? 300 : PL * 60;
      else if (/^(period end|game end)/i.test(act)) c = 0;
      else return;
    }
    const rem = p <= 4 ? ((4 - p) * PL * 60 + c) * 2400 / (4 * PL * 60) : c;
    const el = p <= 4 ? 2400 - rem : 2400 + (p - 5) * 300 + (300 - c);
    let w = /^game end/i.test(act) ? (h > a ? 1 : 0) : wpAt(rem, h - a, poss === 1 ? 1 : poss === 2 ? -1 : 0, spr);
    const d = w - prev; prev = w;
    if (el < run - 1) return;                       // a play the scorers entered late, out of time order
    run = Math.max(run, el);
    ev.push([el, h, a, w, team, e[3], act, p, String(e[2] || '').slice(0, 5), d]);
  });
  if (!ev.length) return null;
  const home = +g.hs > +g.as, win = e => home ? e[3] : 1 - e[3];
  let low = 0, lc = 0, last = 0, maxH = 0, maxA = 0;
  ev.forEach((e, i) => {
    if (win(e) < win(ev[low])) low = i;
    const l = Math.sign(e[1] - e[2]); if (l && last && l !== last) lc++; if (l) last = l;
    maxH = Math.max(maxH, e[1] - e[2]); maxA = Math.max(maxA, e[2] - e[1]);
  });
  const swings = ev.map((e, i) => [Math.abs(e[9]), i]).filter(x => ev[x[1]][6] && ev[x[1]][4]).sort((x, y) => y[0] - x[0]).slice(0, 5).map(x => x[1]);
  // win probability added: every play's change, credited to the player who made it
  const add = {};
  ev.forEach(e => { if (e[4] && e[5] >= 0) { const k = e[4] + ':' + e[5]; add[k] = (add[k] || 0) + (e[4] === 1 ? e[9] : -e[9]); } });
  const players = Object.entries(add).map(([k, v]) => { const [t, pi] = k.split(':').map(Number); return {t, pl: data.P[pi], v}; })
    .filter(x => x.pl && x.pl[1]).sort((x, y) => y.v - x.v);
  return (WP_CACHE[mid] = {ev, pre, home, low, winLow: win(ev[low]), lc, maxH, maxA, swings, players, end: ev[ev.length - 1][0], P: data.P});
}

const wpPct = p => { const v = p * 100; return v <= 0 || v >= 100 ? Math.round(v) + '%' : v < 1 || v > 99 ? v.toFixed(1) + '%' : Math.round(v) + '%'; };
const wpSgn = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(Math.round(v * 100)) + '%';
const wpPer = p => p > 4 ? 'OT' + (p - 4) : 'Q' + p;
const wpPoss2 = n => /s$/.test(n) ? n + '’' : n + '’s';
function wpShort(n) { n = String(n || ''); return n.length > 14 ? n.split(/\s+/).slice(0, 2).join(' ').replace(/,$/, '') : n; }
function wpPlay(S, g, e) {
  const pl = e[5] >= 0 ? S.P[e[5]] : null;
  const act = String(e[6] || '').replace(/\s{2,}made$/i, ' made').replace(/\s{2,}/g, ' ');
  const who = pl && pl[1] ? pl[1] : e[4] ? wpShort(e[4] === 1 ? g.h : g.a) : '';
  return (who ? who + ' · ' : '') + (act || 'Team rebound');
}

function renderMatchWP(cid, mid) {
  const g = matchGame(cid, mid);
  if (!g) return `<div class="page"><div class="card"><div class="note" style="border-top:none;">Game not found.</div></div></div>`;
  const head = matchHead(cid, mid, 'wp');
  if (!hasWP(cid, mid)) return head + `<div class="card"><div class="empty-row"><span class="empty-dot"></span>Win probability needs the game's play-by-play, which this game doesn't have.</div></div></div>`;
  ensurePbp(cid);
  if (!PBP_DATA[cid]) {
    if (PBP_ST[cid] === 'error') return head + `<div class="card"><div class="empty-row"><span class="empty-dot"></span>Couldn't load the play-by-play for this game.</div></div></div>`;
    return head + `<div class="card pbp-card"><div class="pbp-loading"><span class="pbp-spin"></span>Working out the win probability…</div></div></div>`;
  }
  const S = wpSeries(cid, mid);
  if (!S) return head + `<div class="card"><div class="empty-row"><span class="empty-dot"></span>No play-by-play for this game.</div></div></div>`;
  if (WPS.mid !== mid) { clearInterval(WPS.timer); WPS.timer = null; WPS.mid = mid; WPS.cur = S.ev.length - 1; }
  const col = wpColors(g), w = S.home ? g.h : g.a;
  const style = `--wph-l:${col[0][0]};--wph-d:${col[0][1]};--wpa-l:${col[1][0]};--wpa-d:${col[1][1]}`;
  const title = S.winLow < 0.05 ? `${esc(wpShort(w))} came back from ${wpPct(S.winLow)}` : S.lc >= 10 ? `${S.lc} lead changes, decided late` : `How ${esc(wpShort(w))} won it`;
  const lowE = S.ev[S.low], big = S.maxH >= S.maxA ? [S.maxH, g.h] : [S.maxA, g.a];
  const facts = [
    [Math.round(S.pre * 100) + '%', `${esc(wpPoss2(wpShort(g.h)))} chance at tip-off`],
    [wpPct(S.winLow), `${esc(wpPoss2(wpShort(w)))} lowest point · ${wpPer(lowE[7])} ${esc(lowE[8])}, ${lowE[1]}–${lowE[2]}`],
    S.winLow < 0.02 ? ['1 in ' + Math.round(1 / Math.max(S.winLow, 0.001)), 'How rare this comeback was'] : [String(S.lc), 'Lead changes'],
    ['+' + big[0], `${esc(wpPoss2(wpShort(big[1])))} biggest lead`],
  ].map(([v, k]) => `<div class="gb-card wp-fact"><b>${esc(v)}</b><span>${k}</span></div>`).join('');
  const swings = S.swings.map((i, k) => {
    const e = S.ev[i], helped = e[9] > 0 ? g.h : g.a;
    return `<li><span class="wp-rk">${k + 1}</span><div><b>${esc(wpPlay(S, g, e))}</b><small>${wpPer(e[7])} ${esc(e[8])} · ${e[1]}–${e[2]}</small></div><span class="wp-chg"><b>${wpSgn(Math.abs(e[9]))}</b>for ${esc(wpShort(helped))}</span></li>`;
  }).join('');
  // a player's line links to their profile when the box score knows them
  const b = getBox(mid), byNum = {}, byName = {};
  (b && b.p || []).forEach(l => {
    if (!l.pid) return;
    const side = l.team === g.h ? 1 : l.team === g.a ? 2 : 0; if (!side) return;
    if (l.num != null && l.num !== '') byNum[side + ':' + String(l.num)] = l.pid;
    const nm = l.name || personName(l.pid); if (nm) byName[side + ':' + normName(nm)] = l.pid;
  });
  const pidOf = x => byNum[x.t + ':' + String(x.pl[0])] || byName[x.t + ':' + normName(x.pl[1])] || null;
  const top = S.players.slice(0, 5), bot = S.players.slice(-2).reverse().filter(x => !top.includes(x) && x.v < 0);
  const mx = Math.max(0.05, ...top.concat(bot).map(x => Math.abs(x.v)));
  const prow = x => {
    const pid = pidOf(x), team = x.t === 1 ? g.h : g.a, wd = Math.abs(x.v) / mx * 50;
    const nm = pid && PERSONS[pid] ? `<a href="#/p/${pid}">${esc(x.pl[1])}</a>` : esc(x.pl[1]);
    return `<li>${GBX.face(pid, x.pl[1], x.t - 1, 'wp-av')}<div class="wp-pn"><b>${nm}</b><small>${crest(team, 14)}${esc(wpShort(team))}${x.pl[0] ? ' · #' + esc(x.pl[0]) : ''}</small></div><span class="wp-tr"><i class="wp-${x.t === 1 ? 'h' : 'a'}" style="left:${x.v >= 0 ? 50 : 50 - wd}%;width:${wd}%"></i></span><span class="wp-v">${wpSgn(x.v)}</span></li>`;
  };
  const legend = [[g.h, 'h', 'home'], [g.a, 'a', 'away']].map(([n, s, k]) => `<span>${crest(n, 18)}<i class="wp-sw wp-${s}"></i>${esc(n)} <small>(${k})</small></span>`).join('');
  return head + `<div class="wp" id="wp" data-mid="${esc(mid)}" data-cid="${esc(cid)}" style="${style}">
    <section class="gb-card wp-main">
      <div class="wp-top"><div><span class="wp-eb">Win probability</span><h2>${title}</h2><p>Each team's chance to win after every play. Above the middle line ${esc(g.h)} are favoured, below it ${esc(g.a)}.</p></div><div class="wp-leg">${legend}</div></div>
      <div class="wp-now" id="wp-now"></div>
      <div class="wp-chart" id="wp-chart"><svg id="wp-svg" role="img" aria-label="Win probability through the game"></svg><div class="wp-tip" id="wp-tip" hidden></div></div>
      <div class="wp-rep"><button type="button" class="wp-play" id="wp-play">▶ Replay as live</button><input type="range" id="wp-scrub" min="0" max="${S.ev.length - 1}" value="${WPS.cur}" aria-label="Move through the game"><button type="button" class="wp-full" id="wp-full">Full game</button><span class="wp-rl" id="wp-rl"></span></div>
      <div class="wp-feed" id="wp-feed"></div>
    </section>
    <div class="wp-facts">${facts}</div>
    <div class="wp-two">
      <section class="gb-card wp-list"><span class="wp-eb">Turning points</span><h2>Biggest swings</h2><p>The plays that moved the win chance most. The numbers match the markers on the chart.</p><ol class="wp-sws">${swings}</ol></section>
      <section class="gb-card wp-list"><span class="wp-eb">Win probability added</span><h2>Who moved the needle</h2><p>Each player's plays added up: how much they raised or lowered their team's chance to win. Rebounds and steals count, because they win the ball back.</p>
        <ul class="wp-pl">${top.map(prow).join('')}</ul>${bot.length ? `<div class="wp-div">Hurt their team most</div><ul class="wp-pl">${bot.map(prow).join('')}</ul>` : ''}</section>
    </div>
    <details class="gb-card wp-how"><summary>How does win probability work?<span>Learned from ${WP_CAL.games.toLocaleString()} games · tested on games it never saw</span></summary>
      <div class="wp-hin">${wpCalSvg()}<div>
        <p>The model learned from ${WP_CAL.games.toLocaleString()} Malaysian games on HoopStatsMY with full play-by-play: MBL, state leagues, national youth and school competitions. At every moment it weighs the score margin (which counts for more as the clock runs down), the time left, who has the ball (read from the last play) and how strong each team has been in the competition so far (which matters most early on).</p>
        <p>The chart is the honesty check. Each game was predicted by a version of the model that never saw it. When it said 70%, that team won about 70% of the time, so the dots sit on the diagonal. Its Brier score is ${WP_CAL.brier.toFixed(3)} (0 is perfect, 0.25 is a coin flip).</p>
        <p>The team it favours wins ${WP_CAL.half}% of the time at half-time, ${WP_CAL.q3}% after three quarters and ${WP_CAL.two}% with two minutes left. Who has the ball can't always be read from the play-by-play (just after a missed shot, for example), so those moments count possession as unknown.</p></div></div></details>
  </div></div>`;
}

function wpCalSvg() {
  const W = 300, H = 280, m = {l: 44, r: 10, t: 10, b: 42};
  const x = p => m.l + p / 100 * (W - m.l - m.r), y = p => m.t + (1 - p / 100) * (H - m.t - m.b);
  let s = `<svg class="wp-cal" viewBox="0 0 ${W} ${H}" role="img" aria-label="What the model said against what happened">`;
  [0, 25, 50, 75, 100].forEach(p => {
    s += `<line class="wp-g" x1="${x(0)}" x2="${x(100)}" y1="${y(p)}" y2="${y(p)}"/><line class="wp-g" x1="${x(p)}" x2="${x(p)}" y1="${y(0)}" y2="${y(100)}"/>`
      + `<text class="wp-ax" x="${m.l - 6}" y="${y(p) + 4}" text-anchor="end">${p}%</text><text class="wp-ax" x="${x(p)}" y="${H - m.b + 16}" text-anchor="middle">${p}%</text>`;
  });
  s += `<line class="wp-diag" x1="${x(0)}" y1="${y(0)}" x2="${x(100)}" y2="${y(100)}"/>`
    + `<text class="wp-axl" x="${(x(0) + x(100)) / 2}" y="${H - 6}" text-anchor="middle">What the model said</text>`
    + `<text class="wp-axl" x="12" y="${(y(0) + y(100)) / 2}" text-anchor="middle" transform="rotate(-90 12 ${(y(0) + y(100)) / 2})">What happened</text>`;
  WP_CAL.cal.forEach(c => { s += `<circle class="wp-dot" cx="${x(c[0])}" cy="${y(c[1])}" r="6"><title>Said ${Math.round(c[0])}%, happened ${Math.round(c[1])}%</title></circle>`; });
  return s + '</svg>';
}

/* the chart is drawn at the box's real width, so its type stays readable on a phone */
function wpDraw() {
  const box = document.getElementById('wp'); if (!box) return;
  const cid = box.dataset.cid, mid = box.dataset.mid, g = matchGame(cid, mid), S = wpSeries(cid, mid);
  const host = document.getElementById('wp-chart'), svg = document.getElementById('wp-svg'); if (!S || !host || !svg) return;
  const W = host.clientWidth || 800, H = Math.round(Math.max(220, Math.min(380, W * 0.4)));
  const m = {l: 44, r: 14, t: 26, b: 30}, end = Math.max(2400, S.end);
  const X = s => m.l + s / end * (W - m.l - m.r), Y = p => m.t + (1 - p) * (H - m.t - m.b);
  const qs = []; for (let s = 0; s < 2400; s += 600) qs.push([s, s + 600]); for (let s = 2400; s < end; s += 300) qs.push([s, s + 300]);
  let o = '';
  qs.forEach(([a, b2], i) => { o += `<line class="wp-g" x1="${X(a)}" x2="${X(a)}" y1="${m.t}" y2="${H - m.b}"/><text class="wp-ax" x="${(X(a) + X(b2)) / 2}" y="${H - 9}" text-anchor="middle">${i < 4 ? 'Q' + (i + 1) : 'OT' + (i - 3)}</text>`; });
  o += `<line class="wp-g" x1="${X(end)}" x2="${X(end)}" y1="${m.t}" y2="${H - m.b}"/>`;
  [0, .25, .75, 1].forEach(p => { o += `<line class="wp-g${p === .25 || p === .75 ? ' wp-gd' : ''}" x1="${m.l}" x2="${W - m.r}" y1="${Y(p)}" y2="${Y(p)}"/>`; });
  [[1, '100%'], [.75, '75%'], [.5, '50%'], [.25, '75%'], [0, '100%']].forEach(([p, t]) => { o += `<text class="wp-ax" x="${m.l - 8}" y="${Y(p) + 4}" text-anchor="end">${t}</text>`; });
  const pts = S.ev.map(e => [X(e[0]), Y(e[3])]);
  const line = 'M' + pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join('L');
  const area = line + `L${pts[pts.length - 1][0].toFixed(1)},${Y(.5)}L${pts[0][0].toFixed(1)},${Y(.5)}Z`;
  o += `<defs><clipPath id="wpcA"><rect x="0" y="0" width="${W}" height="${Y(.5)}"/></clipPath><clipPath id="wpcB"><rect x="0" y="${Y(.5)}" width="${W}" height="${H}"/></clipPath><clipPath id="wpcP"><rect id="wp-cp" x="0" y="0" width="${W}" height="${H}"/></clipPath></defs>`
    + `<g clip-path="url(#wpcP)"><path class="wp-fh" d="${area}" clip-path="url(#wpcA)"/><path class="wp-fa" d="${area}" clip-path="url(#wpcB)"/></g>`
    + `<line class="wp-mid" x1="${m.l}" x2="${W - m.r}" y1="${Y(.5)}" y2="${Y(.5)}"/><path class="wp-ghost" d="${line}"/><path class="wp-ln" d="${line}" clip-path="url(#wpcP)"/>`;
  const lab = (n, yy, s) => { const l = typeof teamLogo === 'function' && teamLogo(n);
    return (l ? `<image href="${l}" x="${m.l + 8}" y="${yy - 13}" width="18" height="18"/>` : '') + `<rect class="wp-${s}" x="${m.l + (l ? 30 : 8)}" y="${yy - 9}" width="10" height="10" rx="2"/><text class="wp-lab" x="${m.l + (l ? 46 : 24)}" y="${yy}">${esc(wpShort(n))} favoured</text>`; };
  o += lab(g.h, m.t + 14, 'h') + lab(g.a, H - m.b - 8, 'a');
  S.swings.slice(0, 3).forEach((i, k) => { o += `<circle class="wp-mk" cx="${pts[i][0]}" cy="${pts[i][1]}" r="10"/><text class="wp-mkn" x="${pts[i][0]}" y="${pts[i][1] + 4}" text-anchor="middle">${k + 1}</text>`; });
  o += `<line id="wp-cur" class="wp-cur" y1="${m.t}" y2="${H - m.b}"/><circle id="wp-dot" class="wp-dotc" r="5"/><circle id="wp-hov" class="wp-hov" r="6" opacity="0"/><rect id="wp-hit" x="${m.l}" y="0" width="${W - m.l - m.r}" height="${H}" fill="transparent"/>`;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.style.height = H + 'px'; svg.innerHTML = o;
  host._wp = {pts, W};
  wpShow();
}
function wpNearest(ev) {
  const host = document.getElementById('wp-chart'), d = host && host._wp; if (!d) return 0;
  const r = host.querySelector('svg').getBoundingClientRect(), sx = (ev.clientX - r.left) * d.W / r.width;
  let best = 0, bd = 1e9; d.pts.forEach((p, i) => { const q = Math.abs(p[0] - sx); if (q <= bd) { bd = q; best = i; } });
  return best;
}
// the replay position: cursor, played part of the chart, the scoreline and the latest plays
function wpShow() {
  const box = document.getElementById('wp'); if (!box) return;
  const g = matchGame(box.dataset.cid, box.dataset.mid), S = wpSeries(box.dataset.cid, box.dataset.mid), host = document.getElementById('wp-chart');
  if (!S || !host || !host._wp) return;
  const i = Math.max(0, Math.min(S.ev.length - 1, WPS.cur)), e = S.ev[i], [px, py] = host._wp.pts[i], done = i === S.ev.length - 1;
  const set = (id, a) => { const el = document.getElementById(id); if (el) Object.entries(a).forEach(([k, v]) => el.setAttribute(k, v)); };
  set('wp-cur', {x1: px, x2: px, opacity: done ? 0 : 1}); set('wp-dot', {cx: px, cy: py}); set('wp-cp', {width: px + 1});
  const p = e[3];
  document.getElementById('wp-now').innerHTML = `<span class="wp-st${done ? '' : ' live'}">${done ? 'FINAL' : wpPer(e[7]) + ' · ' + esc(e[8])}</span><b class="wp-sc">${esc(wpShort(g.h))} ${e[1]}–${e[2]} ${esc(wpShort(g.a))}</b>
    <span class="wp-bar" role="img" aria-label="Chance to win: ${esc(g.h)} ${wpPct(p)}, ${esc(g.a)} ${wpPct(1 - p)}"><i class="wp-h" style="width:${p * 100}%"></i><i class="wp-a" style="width:${(1 - p) * 100}%"></i></span><span class="wp-pp"><b>${wpPct(p)}</b> · <b>${wpPct(1 - p)}</b></span>`;
  document.getElementById('wp-rl').textContent = done ? 'Whole game' : `${wpPer(e[7])} ${e[8]} · ${e[1]}–${e[2]}`;
  const recent = []; if (!done) for (let k = i; k >= 0 && recent.length < 3; k--) if (S.ev[k][6] && S.ev[k][4] && Math.abs(S.ev[k][9]) >= 0.003) recent.push(S.ev[k]);
  const feed = document.getElementById('wp-feed'); feed.hidden = done;
  feed.innerHTML = recent.map(r => `<div><span>${wpPer(r[7])} ${esc(r[8])}</span><span>${esc(wpPlay(S, g, r))}</span><b>${crest(r[9] > 0 ? g.h : g.a, 16)}${wpSgn(Math.abs(r[9]))}</b></div>`).join('');
  const pb = document.getElementById('wp-play'); if (pb) pb.textContent = WPS.timer ? '❚❚ Pause' : done ? '▶ Replay as live' : '▶ Resume';
  const sc = document.getElementById('wp-scrub'); if (sc && +sc.value !== i) sc.value = i;
}
function wpStop() { if (WPS.timer) { clearInterval(WPS.timer); WPS.timer = null; } }
function wpAfterRender() {
  if (!document.getElementById('wp')) { wpStop(); return; }
  wpDraw();
}
document.addEventListener('click', e => {
  const t = e.target;
  if (t.closest('#wp-play')) {
    const box = document.getElementById('wp'), S = box && wpSeries(box.dataset.cid, box.dataset.mid); if (!S) return;
    if (WPS.timer) { wpStop(); wpShow(); return; }
    if (WPS.cur >= S.ev.length - 1) WPS.cur = 0;
    const rm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    WPS.timer = setInterval(() => {
      if (!document.getElementById('wp')) { wpStop(); return; }
      WPS.cur = Math.min(S.ev.length - 1, WPS.cur + (rm ? 8 : 1)); if (WPS.cur >= S.ev.length - 1) wpStop(); wpShow();
    }, rm ? 400 : 70);
    wpShow();
  } else if (t.closest('#wp-full')) {
    const box = document.getElementById('wp'), S = box && wpSeries(box.dataset.cid, box.dataset.mid); if (!S) return;
    wpStop(); WPS.cur = S.ev.length - 1; wpShow();
  } else if (t.id === 'wp-hit') { wpStop(); WPS.cur = wpNearest(e); wpShow(); }
});
document.addEventListener('input', e => { if (e.target.id === 'wp-scrub') { wpStop(); WPS.cur = +e.target.value; wpShow(); } });
document.addEventListener('pointermove', e => {
  if (e.target.id !== 'wp-hit') return;
  const box = document.getElementById('wp'), host = document.getElementById('wp-chart'), tip = document.getElementById('wp-tip');
  const g = matchGame(box.dataset.cid, box.dataset.mid), S = wpSeries(box.dataset.cid, box.dataset.mid), i = wpNearest(e), ev = S.ev[i], [px, py] = host._wp.pts[i];
  const hv = document.getElementById('wp-hov'); hv.setAttribute('cx', px); hv.setAttribute('cy', py); hv.setAttribute('opacity', 1);
  const k = host.querySelector('svg').getBoundingClientRect().width / host._wp.W;
  tip.innerHTML = `<div class="wp-t1"><span>${wpPer(ev[7])} ${esc(ev[8])}</span><span>${ev[1]}–${ev[2]}</span></div><div class="wp-t2">${esc(ev[6] ? wpPlay(S, g, ev) : 'Break in play')}</div><div class="wp-t3"><span><i class="wp-sw wp-h"></i>${esc(wpShort(g.h))} ${wpPct(ev[3])}</span><span><i class="wp-sw wp-a"></i>${esc(wpShort(g.a))} ${wpPct(1 - ev[3])}</span></div>`;
  tip.hidden = false;
  let lx = px * k + 14; if (lx + 268 > host.clientWidth) lx = px * k - 274;
  tip.style.left = Math.max(0, lx) + 'px'; tip.style.top = Math.max(0, py * k - 36) + 'px';
});
document.addEventListener('pointerout', e => { if (e.target.id === 'wp-hit') { const t = document.getElementById('wp-tip'); if (t) t.hidden = true; const h = document.getElementById('wp-hov'); if (h) h.setAttribute('opacity', 0); } });
let wpRt; window.addEventListener('resize', () => { clearTimeout(wpRt); wpRt = setTimeout(() => { if (document.getElementById('wp')) wpDraw(); }, 120); });

/* ---------------- the live game page: the win bar under the scoreboard ---------------- */
function wpLivePoss(plays) {
  for (const p of plays || []) {             // newest first
    const team = p.team === 1 ? 1 : p.team === 2 ? 2 : 0, other = team === 1 ? 2 : team === 2 ? 1 : 0, t = p.type, s = String(p.sub || '');
    if (!team && t !== 'period') continue;
    if (t === '2pt' || t === '3pt') return p.made ? other : 0;
    if (t === 'freethrow') { const m = s.match(/(\d)of(\d)/); return m && m[1] === m[2] ? (p.made ? other : 0) : team; }
    if (t === 'rebound' || t === 'steal') return team;
    if (t === 'turnover') return other;
    if (t === 'jumpball' && s === 'won') return team;
    if (t === 'foul' && s === 'offensive') return other;
    if (t === 'period') return 0;
  }
  return 0;
}
function wpLiveBar(x) {
  const d = x.data, g = x.g; if (!d || !g || !d.teams) return '';
  const [h, a] = d.teams, fin = d.status === 'final';
  const per = +d.period || 0; if (!per) return '';
  const c = wpSecs(d.clock); if (c == null) return '';
  const ot = per > 4 || /OVERTIME/i.test(d.periodType || '') || d.inOT;
  const rem = ot ? c : (4 - per) * 600 + c;
  const mar = (+h.score || 0) - (+a.score || 0);
  const pos = wpLivePoss(d.plays), cid = g.cid || (GAME_BY_MID[g.mid] && GAME_BY_MID[g.mid].cid);
  const fx = cid ? matchGame(cid, g.mid) : null;
  const p = fin ? (mar > 0 ? 1 : mar < 0 ? 0 : 0.5) : wpAt(rem, mar, pos === 1 ? 1 : pos === 2 ? -1 : 0, fx ? wpSpread(cid, fx) : 0);
  const col = wpColors({h: h.name, a: a.name});
  return `<div class="wp-live" style="--wph-l:${col[0][0]};--wph-d:${col[0][1]};--wpa-l:${col[1][0]};--wpa-d:${col[1][1]}">
    <span class="wp-lv-n">${wpPct(p)}</span><span class="wp-bar" role="img" aria-label="Chance to win: ${esc(h.name)} ${wpPct(p)}, ${esc(a.name)} ${wpPct(1 - p)}"><i class="wp-h" style="width:${p * 100}%"></i><i class="wp-a" style="width:${(1 - p) * 100}%"></i></span><span class="wp-lv-n r">${wpPct(1 - p)}</span>
    <small>Chance to win${fin ? '' : ' right now'}, from the score, the time left and who has the ball</small></div>`;
}
