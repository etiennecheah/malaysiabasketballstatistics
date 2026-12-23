/* -------------------- Play-by-play: the game page (app4jb_playbyplay.js) -------------------- */
/* #/c/<cid>/pbp/<mid>: a scoreboard with the quarter scores and the game's tabs, the game flow, the
   leaders, and the plays on two sides of one timeline (home left, away right). A made shot with a Film
   Room clip (app4l_profile2.js: PVC) plays beside the list; where the game's shot chart says which shot
   is which (stats/shg, app4u_shots.js), its spot is drawn too. Everything comes from pbp/<cid>.js and
   the box score. The page is drawn by renderPBP (app4j_match.js) and woken by PBX.mount() after each
   render; a re-render of the same game (data arriving) keeps the filters and the video. */
const PBX = (() => {
  const RIM = 1.575;                       // metres from the baseline to the rim
  const S = { mid: null, per: 'all', view: 'all', player: '', newest: false, auto: true, playing: -1, list: null, time: 0, rolling: false, fresh: true, seen: false };
  // the page on screen: its game, what derive() made of it, and the elements that outlive a re-render
  let G = null, D = null, root = null, chart = null, io = null, vid = null, hdr = 64, foot = 0;

  const $ = (s, el = root) => el ? el.querySelector(s) : null;
  const $$ = (s, el = root) => el ? [...el.querySelectorAll(s)] : [];
  const mq = q => typeof matchMedia === 'function' && matchMedia(q).matches;
  const calm = () => mq('(prefers-reduced-motion: reduce)');
  const phone = () => mq('(max-width: 700px)');
  const floats = () => mq('(max-width: 1100px)');
  const live = () => !!root && root.isConnected;

  /* ---------------------------- the game, read from the site's data ---------------------------- */
  function model(cid, mid) {
    const c = COMP_BY_ID[cid], g = matchGame(cid, mid), data = PBP_DATA[cid], rec = data.G[mid], b = getBox(mid);
    const rows = (b && b.p) || [];
    // the play-by-play names a player by [jersey, name]; the box score carries the person id
    const byNum = {}, byName = {};
    rows.forEach(l => {
      const s = l.team === g.h ? 0 : l.team === g.a ? 1 : -1;
      if (!l.pid || s < 0) return;
      if (l.num != null && l.num !== '') byNum[s + ':' + l.num] = l.pid;
      const nm = l.name || PERSONS[l.pid];
      if (nm) byName[s + ':' + normName(nm)] = l.pid;
    });
    const av = DB.avatars || {};
    const nick = (n, pid) => (GBX.short ? GBX.short(n, cid, pid) : n) || n;
    const players = {}, ev = [];
    rec.e.forEach((e, i) => {
      // compact event: [period, team(0/1/2), "MM:SS", playerIdx, actionIdx, "h-a"|""]
      const s = e[1] === 1 ? 0 : e[1] === 2 ? 1 : -1, pl = e[3] >= 0 && s >= 0 ? data.P[e[3]] : null;
      let key = '';
      if (pl) {
        key = s + ':' + e[3];
        if (!players[key]) {
          const pid = byNum[s + ':' + pl[0]] || byName[s + ':' + normName(pl[1])] || '';
          const name = (pid && PERSONS[pid]) || pl[1];
          players[key] = { pid, name, short: nick(name, pid), num: String(pl[0] || ''), side: s, img: (pid && PHOTOS[pid]) || '', av: (pid && av[pid]) || '' };
        }
      }
      const [m, sec] = String(e[2] || '0:00').split(':').map(Number);
      const sc = e[5] ? e[5].split('-').map(Number) : null;
      ev.push({ i, per: +e[0] || 5, side: s, sec: (m || 0) * 60 + (sec || 0), pk: key, act: data.A[e[4]] || '', sc });
    });
    const num = v => v == null || v === '' || isNaN(+v) ? 0 : +v;
    const box = rows.filter(l => l.team === g.h || l.team === g.a).map(l => ({ pid: l.pid || '', side: l.team === g.h ? 0 : 1, min: String(l.min || ''),
      pts: num(l.pts), reb: l.oreb == null && l.dreb == null ? num(l.reb) : num(l.oreb) + num(l.dreb), ast: num(l.ast), fgm: num(l.fgm), fga: num(l.fga), tpm: num(l.tpm), tpa: num(l.tpa) }));
    const periods = (b && b.periods && b.periods.length) ? b.periods : (DB.pbpPer && DB.pbpPer[mid]) || null;
    const team = (name, side) => ({ name, code: watchCode(name), record: GBX.record ? GBX.record(cid, name, g) : '', side });
    const maxClk = ev.reduce((m, e) => e.per <= 4 ? Math.max(m, e.sec) : m, 0);
    return { cid, mid, g, comp: c.name, round: phaseLabel(c, mid), teams: [team(g.h, 0), team(g.a, 1)], score: [g.hs, g.as],
      players, ev, box, periods, qlen: maxClk > 600 ? 720 : 600, clips: clipsOf(mid, ev), spots: spotsOf(mid, ev, players) };
  }

  /* The Film Room's clips are cut from the same LiveStats events, so a made shot is found by its quarter,
     clock and score. In an MBL entry (persp 'player') a clip's score is the scorer's team first. */
  function clipsOf(mid, ev) {
    const meta = PVC.idx && (PVC.idx.games || {})[mid], out = {};
    if (!meta) return out;
    const at = {};
    Object.values(PVC.idx.players).forEach(games => (games[mid] || []).forEach(c => {
      const k = c.q + '|' + pvcSecs(c.clk);
      (at[k] = at[k] || []).push(c);
    }));
    ev.forEach(e => {
      if (!e.sc || e.side < 0 || !/^([23]pt|made$)/i.test(e.act)) return;
      const own = meta.persp === 'player' && e.side === 1 ? [e.sc[1], e.sc[0]] : e.sc;
      const c = (at[e.per + '|' + e.sec] || []).find(x => x.sa === own[0] && x.sb === own[1]);
      if (c) out[e.i] = c;
    });
    return out;
  }

  /* A shot chart has no clock, so a basket takes a spot only where there is no doubt: the one shot of its
     kind by that player in that quarter, or several taken from the same place. */
  function spotsOf(mid, ev, players) {
    if (typeof SHG_DATA === 'undefined' || !SHG_DATA[mid]) return {};
    const kind = s => String(s).replace(/^[23]pt\s+/i, '').replace(/\s*made$/i, '').replace(/\s+/g, '').toLowerCase();
    const groups = {};
    ev.forEach(e => {
      if (!/^[23]pt.*made$/i.test(e.act)) return;
      const p = players[e.pk], k = [e.per, e.side, p ? p.pid : '', /^3/.test(e.act) ? 1 : 0, kind(e.act)].join('|');
      (groups[k] || (groups[k] = { ev: [], sh: [] })).ev.push(e);
    });
    smGameShots(mid).forEach(s => { if (!s.made) return; const k = [s.per, s.side, s.pid, s.three, s.type].join('|'); if (groups[k]) groups[k].sh.push(s); });
    const out = {};
    Object.values(groups).forEach(({ ev: es, sh }) => {
      if (!sh.length || es.length !== sh.length) return;
      if (sh.length > 1 && !sh.every(s => Math.hypot(s.x - sh[0].x, s.y - sh[0].y) < 1.6)) return;
      es.forEach((e, j) => { out[e.i] = [+sh[j].x.toFixed(2), +sh[j].y.toFixed(2)]; });
    });
    return out;
  }

  /* ---------------------------- reading the events ---------------------------- */
  function kindOf(a) {
    const s = a.toLowerCase().replace(/\s+/g, ' ').trim();
    if (s === 'made' || /^[23]pt .*made$/.test(s) || s === '2pt made') return 'fg';
    if (/^[23]pt( |$)/.test(s)) return 'miss';
    if (/^free throw/.test(s)) return /made$/.test(s) ? 'ft' : 'ftx';
    if (s === 'assist') return 'ast';
    if (s === 'offensive rebound') return 'oreb';
    if (s === 'defensive rebound') return 'dreb';
    if (s === 'steal') return 'stl';
    if (s === 'block') return 'blk';
    if (s.startsWith('turnover')) return 'tov';
    if (s === 'foul on') return 'foulon';
    if (s.includes('foul') || s.includes('technical') || s.includes('disqualifying')) return 'foul';
    if (s.startsWith('substitution')) return s.endsWith(' in') ? 'subin' : 'subout';
    if (s.startsWith('timeout')) return 'timeout';
    if (/^jump ?ball/.test(s)) return s.endsWith('won') ? 'jumpwon' : s.endsWith('lost') ? 'jumplost' : 'jumpball';
    if (s === 'period start') return 'pstart';
    if (s === 'period end') return 'pend';
    if (s === 'game end') return 'gend';
    if (s === 'game start' || s.startsWith('possession arrow') || !s) return 'skip';
    return 'other';
  }
  const SHOT_NAMES = {
    'jump shot': 'jumper', 'lay up': 'layup', 'driving layup': 'driving layup', 'pull up jump shot': 'pull-up jumper',
    'floating jump shot': 'floater', 'turn around jump shot': 'turnaround jumper', 'step back jump shot': 'step-back jumper',
    'fade away': 'fadeaway', hookshot: 'hook shot', dunk: 'dunk', 'alley oop': 'alley-oop', alleyoopdunk: 'alley-oop dunk',
    'euro step': 'euro step', 'tip in layup': 'tip-in', 'tip in': 'tip-in', 'reverse layup': 'reverse layup'
  };
  const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
  function shotName(act) {
    const s = String(act).toLowerCase().replace(/\s+/g, ' ').replace(/^[23]pt ?/, '').replace(/ ?made$/, '').trim();
    return s ? (SHOT_NAMES[s] || s) : 'basket';
  }
  const threeAct = a => /^3pt/i.test(a);
  function shotTitle(act, pts) {
    const n = shotName(act);
    return pts === 3 ? (n === 'jumper' ? '3-point jumper' : '3-point ' + n) : cap(n);
  }
  function howTov(a) {
    const s = String(a || '').replace(/^turnover\s*-?\s*/i, '').trim().toLowerCase();
    const m = { 'bad pass': 'bad pass', 'ball handling': 'lost ball', travel: 'travelling', 'out of bounds': 'out of bounds',
      offensive: 'offensive foul', backcourt: 'backcourt violation', 'shot clock violation': 'shot clock', '24sec': 'shot clock',
      'double dribble': 'double dribble', '3 seconds': '3-second violation', '5 seconds': '5-second violation', '8 seconds': '8-second violation', other: 'turnover' };
    return m[s] || s || 'turnover';
  }
  function foulName(a) {
    const s = String(a).trim().toLowerCase();
    if (s.startsWith('coach')) return /disqualifying/.test(s) ? 'Coach disqualified' : 'Coach technical foul';
    if (s.startsWith('bench')) return 'Bench technical foul';
    if (s.startsWith('technical')) return 'Technical foul';
    return cap(s);
  }
  const noteName = a => /challenge/i.test(a) ? 'Coach’s challenge' : /held ball/i.test(a) ? 'Held ball' : /lodged/i.test(a) ? 'Ball lodged on the rim'
    : /out of bounds/i.test(a) ? 'Out of bounds' : cap(String(a).replace(/^jumpball$/i, 'Jump ball'));

  const perLen = p => p <= 4 ? G.qlen : 300;
  const perStart = p => p <= 4 ? (p - 1) * G.qlen : 4 * G.qlen + (p - 5) * 300;
  const elapsed = (p, sec) => perStart(p) + Math.max(0, perLen(p) - sec);
  const perShort = p => p <= 4 ? 'Q' + p : p === 5 ? 'OT' : 'OT' + (p - 4);
  const perLong = p => p <= 4 ? ['1st', '2nd', '3rd', '4th'][p - 1] + ' quarter' : p === 5 ? 'Overtime' : 'Overtime ' + (p - 4);
  const clock = sec => Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');

  function derive(g) {
    const evs = g.ev.map(e => Object.assign({}, e));
    // a basket the feed only calls "made" takes its points from the change in the score
    let prev = [0, 0];
    evs.forEach(e => { e.d = e.sc && e.side >= 0 ? e.sc[e.side] - prev[e.side] : 0; if (e.sc) prev = e.sc; });
    // the feed stamps a period's start and the opening tip 0:00: until its clock first shows, an event belongs at the top
    // of the period. A period's or the game's end belongs at its foot wherever the feed put it
    const running = {};
    evs.forEach(e => {
      const full = perLen(e.per);
      if (/^(period start|game start|possession arrow)/i.test(e.act)) e.sec = full;
      else if (/^(period|game) end/i.test(e.act)) e.sec = 0;
      else if (e.sec > 0 && e.sec < full) running[e.per] = true;
      else if (e.sec === 0 && !running[e.per]) e.sec = full;
    });
    evs.forEach(e => {
      e.k = kindOf(e.act);
      e.pts = e.k === 'fg' ? (threeAct(e.act) ? 3 : /^2pt/i.test(e.act) ? 2 : e.d > 0 && e.d <= 3 ? e.d : 2) : e.k === 'ft' ? 1 : 0;
      e.t = elapsed(e.per, e.sec);
    });
    evs.sort((x, y) => x.per - y.per || y.sec - x.sec);
    let h = 0, a = 0;
    evs.forEach(e => { if (e.side === 0) h += e.pts; else if (e.side === 1) a += e.pts; e.run = [h, a]; });
    const exact = h === +g.score[0] && a === +g.score[1];
    if (!exact) { let last = [0, 0]; evs.forEach(e => { if (e.sc) last = e.sc; e.run = last; }); }

    /* one moment (same period and second) becomes one or more feed items */
    const items = [];
    const moment = m => {
      const used = new Set(), out = [];
      const take = f => { const e = m.find(x => !used.has(x) && f(x)); if (e) used.add(e); return e; };
      const mk = (type, e, extra) => Object.assign({ type, side: e.side, per: e.per, sec: e.sec, t: e.t, pk: e.pk, run: e.run, i: e.i, at: m.indexOf(e) }, extra);
      const subbed = new Set();
      m.forEach(e => {
        if (used.has(e)) return;
        switch (e.k) {
          case 'fg': { used.add(e); const as = take(x => x.k === 'ast' && x.side === e.side);
            out.push(mk('basket', e, { pts: e.pts, act: e.act, ast: as ? as.pk : '' })); break; }
          case 'ft': case 'ftx': {
            const set = m.filter(x => !used.has(x) && (x.k === 'ft' || x.k === 'ftx') && x.pk === e.pk && x.side === e.side);
            set.forEach(x => used.add(x));
            const of = set.map(x => +((/of\s*(\d)/i.exec(x.act) || [])[1] || 0)).reduce((p, q) => Math.max(p, q), set.length);
            const as = take(x => x.k === 'ast' && x.side === e.side);
            out.push(mk('ft', e, { shots: set.map(x => x.k === 'ft'), pts: set.filter(x => x.k === 'ft').length, of, run: set[set.length - 1].run, ast: as ? as.pk : '' }));
            break; }
          case 'miss': { used.add(e); const b = take(x => x.k === 'blk' && x.side !== e.side);
            out.push(b ? mk('block', b, { on: e.pk, act: e.act }) : mk('miss', e, { act: e.act })); break; }
          case 'blk': { used.add(e); const sh = take(x => x.k === 'miss' && x.side !== e.side);
            out.push(mk('block', e, sh ? { on: sh.pk, act: sh.act } : {})); break; }
          case 'tov': { used.add(e); const s = take(x => x.k === 'stl' && x.side !== e.side);
            out.push(s ? mk('steal', s, { from: e.pk, how: e.act }) : mk('tov', e, { how: e.act })); break; }
          case 'stl': { used.add(e); const t = take(x => x.k === 'tov' && x.side !== e.side);
            out.push(mk('steal', e, t ? { from: t.pk, how: t.act } : {})); break; }
          case 'foul': { used.add(e); const on = take(x => x.k === 'foulon' && x.side !== e.side);
            out.push(mk('foul', e, { act: e.act, on: on ? on.pk : '' })); break; }
          case 'foulon': { if (m.some(x => !used.has(x) && x.k === 'foul' && x.side !== e.side)) return; used.add(e); break; }
          case 'ast': { if (m.some(x => !used.has(x) && (x.k === 'fg' || x.k === 'ft' || x.k === 'ftx') && x.side === e.side)) return; used.add(e); out.push(mk('assist', e, {})); break; }
          case 'oreb': case 'dreb': used.add(e); out.push(mk('reb', e, { off: e.k === 'oreb' })); break;
          case 'subin': case 'subout': {
            used.add(e);
            if (subbed.has(e.side)) break;
            subbed.add(e.side);
            const all = m.filter(x => (x.k === 'subin' || x.k === 'subout') && x.side === e.side);
            all.forEach(x => used.add(x));
            out.push(mk('sub', e, { pk: '', in: all.filter(x => x.k === 'subin').map(x => x.pk), out: all.filter(x => x.k === 'subout').map(x => x.pk) }));
            break; }
          case 'timeout': used.add(e); out.push(mk('timeout', e, {})); break;
          case 'jumpwon': case 'jumplost': {
            used.add(e); const o = take(x => x.k === (e.k === 'jumpwon' ? 'jumplost' : 'jumpwon'));
            const won = e.k === 'jumpwon' ? e : o, lost = e.k === 'jumpwon' ? o : e;
            out.push(mk('jump', won || e, { winner: won ? won.pk : '', loser: lost ? lost.pk : '' })); break; }
          case 'jumpball': { used.add(e); const label = noteName(e.act); if (!out.some(x => x.type === 'note' && x.label === label)) out.push(mk('note', e, { label })); break; }
          case 'pstart': used.add(e); out.push(mk('pstart', e, {})); break;
          case 'pend': used.add(e); out.push(mk('pend', e, {})); break;
          case 'gend': used.add(e); out.push(mk('gend', e, {})); break;
          case 'other': used.add(e); out.push(mk('note', e, { label: noteName(e.act) })); break;
          default: used.add(e);
        }
      });
      const rank = { pstart: -1, pend: 1, gend: 2 };
      out.sort((x, y) => (rank[x.type] || 0) - (rank[y.type] || 0) || x.at - y.at);
      items.push(...out);
    };
    for (let k = 0; k < evs.length;) {
      let j = k + 1;
      while (j < evs.length && evs[j].per === evs[k].per && evs[j].sec === evs[k].sec) j++;
      moment(evs.slice(k, j));
      k = j;
    }
    // an assist stamped a second or two off its basket joins it
    for (let k = items.length - 1; k >= 0; k--) {
      const a = items[k];
      if (a.type !== 'assist') continue;
      const home = items.slice(Math.max(0, k - 6), k + 4).find(x => (x.type === 'basket' || x.type === 'ft') && x.side === a.side && x.per === a.per && !x.ast && Math.abs(x.sec - a.sec) <= 3);
      if (home) { home.ast = a.pk; items.splice(k, 1); }
    }

    /* the quarter marks: the feed leaves some out, repeats some, or ends the game before overtime */
    const isMark = x => x.type === 'pstart' || x.type === 'pend' || x.type === 'gend';
    const plays = items.filter(x => !isMark(x));
    if (plays.length) {
      const lastPer = plays.reduce((p, x) => Math.max(p, x.per), 1);
      const final = items[items.length - 1].run, whole = final[0] === +g.score[0] && final[1] === +g.score[1];
      const mark = (type, per, run) => { const sec = type === 'pstart' ? perLen(per) : 0; return { type, side: -1, per, sec, t: elapsed(per, sec), pk: '', run, i: -1 }; };
      const marked = [];
      let before = [0, 0];
      [...new Set(plays.map(x => x.per))].forEach(p => {
        const inP = items.filter(x => x.per === p), has = t => inP.find(x => x.type === t);
        const own = inP.filter(x => !isMark(x)), end = own[own.length - 1].run;
        marked.push(has('pstart') || mark('pstart', p, before), ...own);
        if (has('pend') || p < lastPer || whole) marked.push(has('pend') || mark('pend', p, end));
        if (p === lastPer && (has('gend') || whole)) marked.push(has('gend') || mark('gend', p, end));
        before = end;
      });
      items.length = 0;
      items.push(...marked);
    }

    /* who is involved, running lines, key moments */
    const blank = () => ({ pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0 });
    const lines = {};
    const L = pk => lines[pk] || (lines[pk] = blank());
    const periods = [];
    const P = p => periods[p] || (periods[p] = { pts: [0, 0], fg: [[0, 0], [0, 0]], three: [[0, 0], [0, 0]], reb: [0, 0], tov: [0, 0], by: {} });
    const shotOf = (pk, side, per, made, three) => {
      if (side < 0) return;
      const q = P(per);
      q.fg[side][1]++; if (made) q.fg[side][0]++;
      if (three) { q.three[side][1]++; if (made) q.three[side][0]++; }
      if (pk) { const l = L(pk); l.fga++; if (made) l.fgm++; if (three) { l.tpa++; if (made) l.tpm++; } }
    };
    const scored = (pk, side, per, pts) => {
      if (side < 0) return;
      P(per).pts[side] += pts;
      if (pk) { L(pk).pts += pts; const by = P(per).by; by[pk] = (by[pk] || 0) + pts; }
    };
    items.forEach(it => {
      it.who = [];
      const add = k => { if (k) it.who.push(k); };
      add(it.pk); add(it.ast); add(it.on); add(it.from); add(it.winner); add(it.loser); (it.in || []).forEach(add); (it.out || []).forEach(add);
      switch (it.type) {
        case 'basket': shotOf(it.pk, it.side, it.per, true, it.pts === 3); scored(it.pk, it.side, it.per, it.pts); if (it.ast) L(it.ast).ast++; break;
        case 'ft': if (it.pk) { const l = L(it.pk); l.fta += it.shots.length; l.ftm += it.pts; } scored(it.pk, it.side, it.per, it.pts); if (it.ast) L(it.ast).ast++; break;
        case 'miss': shotOf(it.pk, it.side, it.per, false, threeAct(it.act)); break;
        case 'block': if (it.on) shotOf(it.on, 1 - it.side, it.per, false, threeAct(it.act || '')); if (it.pk) L(it.pk).blk++; break;
        case 'reb': if (it.side >= 0) P(it.per).reb[it.side]++; if (it.pk) L(it.pk).reb++; break;
        case 'steal': if (it.pk) L(it.pk).stl++; if (it.from) L(it.from).tov++; if (it.side >= 0) P(it.per).tov[1 - it.side]++; break;
        case 'tov': if (it.pk) L(it.pk).tov++; if (it.side >= 0) P(it.per).tov[it.side]++; break;
        case 'foul': if (it.pk) L(it.pk).pf++; break;
      }
      it.line = it.pk ? Object.assign({}, L(it.pk)) : null;
      if (it.type === 'basket') { it.clip = g.clips[it.i] || null; it.spot = g.spots[it.i] || null; }
    });

    /* lead changes, ties, runs, biggest leads, time in front */
    const scoring = items.filter(it => it.type === 'basket' || (it.type === 'ft' && it.pts));
    let sign = 0, was = 0, runSide = -1, runPts = 0, runLast = null, changes = 0, ties = 0;
    const big = [0, 0], bigAt = [null, null], longest = [0, 0];
    const closeRun = () => {
      if (runSide < 0) return;
      if (runPts >= 8 && runLast) runLast.tags.push(['run', runPts + '–0 run']);
      longest[runSide] = Math.max(longest[runSide], runPts);
    };
    items.forEach(it => { it.tags = []; });
    scoring.forEach(it => {
      if (it.side < 0) return;
      const m = it.run[0] - it.run[1], s = Math.sign(m);
      const tie = !s && was !== 0, change = !!s && !!sign && s !== sign;
      if (tie) ties++;
      if (change) changes++;
      const late = it.per >= 4 && it.sec <= 120 && Math.abs(was) <= 5;
      const real = it.per >= 2 || Math.max(it.run[0], it.run[1]) >= 10;   // early swaps are just the game starting
      if (tie && real) it.tags.push(['tie', 'Tied ' + it.run[0] + '–' + it.run[1]]);
      else if (change && real) it.tags.push(['lead', late ? 'Go-ahead' : 'Lead change']);
      else if (late && it.type === 'basket') it.tags.push(['clutch', 'Clutch']);
      if (it.side !== runSide) { closeRun(); runSide = it.side; runPts = 0; }
      runPts += it.pts; runLast = it;
      const lead = it.side === 0 ? m : -m;
      if (lead > big[it.side]) { big[it.side] = lead; bigAt[it.side] = it; }
      if (it.type === 'basket' && it.sec <= 1) it.tags.push(['buzzer', 'At the buzzer']);
      if (s) sign = s;
      was = m;
    });
    closeRun();
    bigAt.forEach((it, side) => { if (it && big[side] >= 8) it.tags.push(['big', 'Biggest lead +' + big[side]]); });
    items.forEach(it => { it.tags = it.tags.slice(0, 2); });

    const maxPer = items.reduce((p, it) => Math.max(p, it.per), 4);
    const T = 4 * g.qlen + 300 * Math.max(0, maxPer - 4);
    const ahead = [0, 0];
    let t0 = 0, m0 = 0;
    const flow = scoring.filter(it => it.side >= 0).map(it => ({ t: it.t, m: it.run[0] - it.run[1], it }));
    flow.concat({ t: T, m: null }).forEach(p => {
      if (m0 > 0) ahead[0] += p.t - t0; else if (m0 < 0) ahead[1] += p.t - t0;
      t0 = p.t; if (p.m != null) m0 = p.m;
    });
    const maxAbs = flow.reduce((x, p) => Math.max(x, Math.abs(p.m)), 0);
    return { items, lines, periods, flow, T, maxPer, maxAbs, exact, film: items.filter(x => x.clip).length, stats: { changes, ties, big, longest, ahead, bigAt } };
  }

  /* ---------------------------- small pieces ---------------------------- */
  const player = pk => G.players[pk] || null;
  const nameOf = pk => { const p = player(pk); return p ? p.short || p.name : ''; };
  const teamName = s => s >= 0 ? G.teams[s].name : '';
  const code = s => s >= 0 ? G.teams[s].code : '';
  const sideCls = s => s === 0 ? 'px-h' : s === 1 ? 'px-a' : 'px-n';
  const logo = (s, size) => `<span class="px-logo" style="width:${size}px;height:${size}px">${crest(teamName(s), size)}</span>`;
  const plink = (pk, html) => { const p = player(pk); return p && p.pid && PERSONS[p.pid] ? `<a class="px-plink" href="#/p/${p.pid}">${html}</a>` : `<span>${html}</span>`; };
  const who = pk => plink(pk, `<b>${esc(nameOf(pk))}</b>`);
  const scoreText = run => `${run[0]}–${run[1]}`;
  const scoreHtml = (run, side) => `<b class="${side === 0 ? 'on px-h' : ''}">${run[0]}</b><s>–</s><b class="${side === 1 ? 'on px-a' : ''}">${run[1]}</b>`;
  const clipUrl = c => PVC_HOME + G.mid + '/' + c.f;

  /* the player's cut-out on a team-colour backdrop with the shirt number in the corner */
  function plate(pk, side, cls) {
    const p = player(pk) || { num: '', name: teamName(side), img: '', av: '' };
    const src = p.img || p.av;
    return `<span class="px-plate ${cls || ''} ${sideCls(side)}${src ? (p.img ? '' : ' px-head') : ' px-nophoto'}">${p.num && src ? `<i aria-hidden="true">${esc(p.num)}</i>` : ''}${src
      ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async">`
      : `<b>${esc(p.num || initials(p.name))}</b>`}</span>`;
  }
  function face(pk, side) {
    const p = player(pk);
    if (!p) return `<span class="px-face ${sideCls(side)}">${side >= 0 ? logo(side, 20) : ''}</span>`;
    const src = p.av || p.img;
    return `<span class="px-face ${sideCls(side)}${p.av ? '' : ' px-face-por'}">${src ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async">` : `<b>${esc(p.num || initials(p.name))}</b>`}</span>`;
  }

  const ICON = {
    reb: '<path d="M12 3v10M8 7l4-4 4 4"/><circle cx="12" cy="18" r="3"/>',
    steal: '<path d="M4 8h13l-3-3M20 16H7l3 3"/>',
    block: '<path d="M12 3l7 3v5c0 5-3.5 8-7 10-3.5-2-7-5-7-10V6z"/><path d="M9 9l6 6"/>',
    tov: '<path d="M7 7l10 10M17 7L7 17"/>',
    foul: '<circle cx="9" cy="14" r="5"/><path d="M13 11h8v3h-7M9 5v2"/>',
    miss: '<circle cx="12" cy="12" r="8"/><path d="M6.5 17.5l11-11"/>',
    ft: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>',
    sub: '<path d="M7 19V6M3.5 9.5L7 6l3.5 3.5M17 5v13M13.5 14.5L17 18l3.5-3.5"/>',
    timeout: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M10 2h4"/>',
    assist: '<path d="M4 12h13M13 7l5 5-5 5"/>',
    jump: '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c3 3 3 13 0 16M12 4c-3 3-3 13 0 16"/>',
    note: '<circle cx="12" cy="12" r="8"/><path d="M12 11v5M12 8v.5"/>',
    people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M17.5 14a6.5 6.5 0 0 1 4 6"/>'
  };
  const icon = k => `<span class="px-ic px-i-${k}" aria-hidden="true"><svg viewBox="0 0 24 24">${ICON[k] || ICON.note}</svg></span>`;
  const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>';

  /* The videos need a free account, like a player's Clips tab (accWalled, app4p_account.js); the plays
     themselves stay open to everyone. No video is loaded for anyone else. While a returning member's sign-in
     is still being checked the page is drawn as usual. */
  const vidShut = () => typeof accWalled === 'function' && accWalled();
  const vidLocked = () => vidShut() && ACC.state !== 'loading';
  const askToJoin = () => { if (ACC.state === 'loading') accToast('Checking your account…'); else accNeedSignIn(null); };
  // the play triangle on a button that opens a video, or a lock for a signed-out visitor
  const playIc = () => vidLocked() ? ACC_LOCK.replace('<svg', '<svg class="px-lk"') : PLAY;

  /* half court, the basket at the top, with the spot the shot came from */
  function court(spot, side, cls) {
    if (!spot) return '';
    const [x, y] = spot;
    const arcY = 6.75 * Math.cos(Math.asin(6.6 / 6.75));
    return `<svg class="px-court ${cls || ''} ${sideCls(side)}" viewBox="-8 -2 16 12" role="img" aria-label="Shot taken ${Math.hypot(x, y).toFixed(1)} metres from the basket">
      <path class="ln" d="M-7.5 ${-RIM}H7.5M-7.5 ${-RIM}V10M7.5 ${-RIM}V10M-2.45 ${-RIM}V${5.8 - RIM}H2.45V${-RIM}M-1.8 ${5.8 - RIM}a1.8 1.8 0 0 0 3.6 0M-6.6 ${-RIM}V${arcY.toFixed(2)}A6.75 6.75 0 0 0 6.6 ${arcY.toFixed(2)}V${-RIM}M-1.25 0a1.25 1.25 0 0 0 2.5 0M-.9 -.38H.9"/>
      <circle class="px-rim" cx="0" cy="0" r=".23"/>
      <circle class="halo" cx="${x}" cy="${y}" r="1.1"/><circle class="dot" cx="${x}" cy="${y}" r=".48"/></svg>`;
  }
  const zoneName = ([x, y], three) => {
    if (three) return y < 1.5 && Math.abs(x) >= 6.4 ? 'Corner three' : 'Above the arc';
    if (Math.abs(x) <= 2.45 && y <= 5.8 - RIM) return Math.hypot(x, y) <= 1.3 ? 'At the rim' : 'In the paint';
    return 'Mid-range';
  };

  /* ---------------------------- the feed ---------------------------- */
  function spine(it, withScore) {
    return `<div class="px-spine"><span class="px-clk">${clock(it.sec)}</span><i class="px-node${it.type === 'basket' ? ' big' : ''}" aria-hidden="true"></i>${withScore ? `<span class="px-sc">${scoreHtml(it.run, it.side)}</span>` : ''}</div>`;
  }
  const tagsHtml = it => it.tags.length ? `<span class="px-tags">${it.tags.map(([k, t]) => `<span class="px-tag ${k}">${t}</span>`).join('')}</span>` : '';
  function basketHtml(it, n) {
    const s = it.side, l = it.line || { pts: it.pts };
    const title = shotTitle(it.act, it.pts);
    const bits = [it.ast ? `Assist ${who(it.ast)}` : '', it.pk ? `${l.pts} pts` : ''].filter(Boolean).join('<span class="px-dot"></span>');
    const media = it.clip
      ? `<button type="button" class="px-thumb" data-px-play="${n}" aria-label="${esc((vidLocked() ? 'Sign up to watch: ' : 'Watch: ') + nameOf(it.pk) + ', ' + title + ', ' + perShort(it.per) + ' ' + clock(it.sec))}">
          <img src="${esc(clipUrl(it.clip))}.jpg" alt="" loading="lazy" decoding="async"><span class="px-pbtn">${playIc()}</span><span class="px-eq" aria-hidden="true"><i></i><i></i><i></i></span></button>`
      : it.spot ? `<span class="px-thumb px-thumb-court">${court(it.spot, s)}</span>` : '';
    return `<div class="px-bc${it.tags.length ? ' px-key' : ''}${it.clip ? ' px-film' : ''}">
      ${plate(it.pk, s)}
      <div class="px-info">
        ${tagsHtml(it)}
        <div class="px-name">${it.pk ? who(it.pk) : `<b>${esc(teamName(s))}</b>`}<small>${esc(code(s))}</small></div>
        <div class="px-what"><span class="px-plus">+${it.pts}</span><span>${esc(title)}</span></div>
        ${bits ? `<div class="px-meta">${bits}</div>` : ''}
      </div>
      ${media}
    </div>`;
  }
  function rowHtml(it) {
    const s = it.side, l = it.line || {};
    let ic = it.type, lead = '', text = '', extra = '', person = it.pk;
    const nm = it.pk ? who(it.pk) : `<b>${esc(s >= 0 ? teamName(s) : '')}</b>`;
    switch (it.type) {
      case 'miss': text = `${nm} <span>missed ${threeAct(it.act) ? '3-point ' : ''}${esc(shotName(it.act))}</span>`; break;
      case 'block': lead = 'Block'; text = `${nm}${it.on ? ` <span>on ${who(it.on)}’s ${esc(shotName(it.act || ''))}</span>` : ''}`; if (l.blk) extra = l.blk + ' BLK'; break;
      case 'reb': lead = it.off ? 'Offensive rebound' : 'Rebound'; text = it.pk ? nm : `<b>${esc(teamName(s))}</b> <span>(team)</span>`; if (it.pk) extra = l.reb + ' REB'; break;
      case 'steal': lead = 'Steal'; text = `${nm}${it.from ? ` <span>from ${who(it.from)}${it.how ? ' · ' + esc(howTov(it.how)) : ''}</span>` : ''}`; if (l.stl) extra = l.stl + ' STL'; break;
      case 'tov': lead = 'Turnover'; text = `${nm} <span>${esc(howTov(it.how))}</span>`; if (it.pk && l.tov) extra = l.tov + ' TO'; break;
      case 'foul': lead = foulName(it.act); text = `${nm}${it.on ? ` <span>on ${who(it.on)}</span>` : ''}`; if (it.pk && l.pf) extra = l.pf + (l.pf === 1 ? ' foul' : ' fouls'); break;
      case 'assist': lead = 'Assist'; text = nm; break;
      case 'ft': {
        const dots = it.shots.map(m => `<i class="${m ? 'on' : ''}"></i>`).join('');
        lead = it.of === 1 ? 'Free throw' : 'Free throws';
        text = `${nm} <span class="px-fts" aria-label="${it.pts} of ${it.shots.length} made">${dots}</span>${it.ast ? ` <span>assist ${who(it.ast)}</span>` : ''}`;
        if (it.pk && it.pts) extra = l.pts + ' PTS';
        break;
      }
      case 'sub': {
        person = '';
        const names = a => a.map(k => who(k)).join(', ');
        text = `${it.in.length ? `<span class="px-in">In</span> ${names(it.in)}` : ''}${it.out.length ? ` <span class="px-out">Out</span> <span class="px-dim">${names(it.out)}</span>` : ''}`;
        break;
      }
    }
    return `<div class="px-line${it.tags.length ? ' px-key' : ''}${it.type === 'sub' ? ' px-subline' : ''}">
      ${person || it.type !== 'sub' ? face(person, s) : ''}
      <span class="px-tx">${tagsHtml(it)}${lead ? `<span class="px-lead ${ic}">${esc(lead)}</span>` : ''}<span class="px-say">${text}</span>${extra ? `<em>${esc(extra)}</em>` : ''}</span>
      ${icon(ic)}
    </div>`;
  }
  function recapHtml(it) {
    const p = it.per, q = D.periods[p] || { pts: [0, 0], fg: [[0, 0], [0, 0]], three: [[0, 0], [0, 0]], reb: [0, 0], tov: [0, 0], by: {} };
    const best = side => Object.entries(q.by).filter(([k]) => player(k) && player(k).side === side).sort((a, b) => b[1] - a[1])[0];
    const col = side => {
      const b = best(side);
      return `<div class="px-rc-col ${sideCls(side)}">
        <div class="px-rc-team">${logo(side, 26)}<span>${esc(code(side))}</span><b class="${q.pts[side] > q.pts[1 - side] ? 'win' : ''}">${q.pts[side]}<small>in ${perShort(p)}</small></b></div>
        ${b ? `<div class="px-rc-star">${plate(b[0], side, 'px-sm')}<span class="px-rc-t"><b>${esc(nameOf(b[0]))}</b><small>${b[1]} pts this ${p <= 4 ? 'quarter' : 'period'}</small></span></div>` : ''}
      </div>`;
    };
    const cmp = (label, a, b, fmt) => {
      const tot = a + b || 1;
      return `<div class="px-cmp"><span class="${a > b ? 'win' : ''}">${fmt ? fmt(0) : a}</span><div><small>${label}</small><i class="bar"><i class="px-h" style="flex:${a / tot || .0001}"></i><i class="px-a" style="flex:${b / tot || .0001}"></i></i></div><span class="${b > a ? 'win' : ''}">${fmt ? fmt(1) : b}</span></div>`;
    };
    const pctOf = m => s => m[s][1] ? Math.round(m[s][0] / m[s][1] * 100) + '%' : '–';
    const pv = m => m[1] ? m[0] / m[1] : 0;
    return `<div class="px-recap">
      <div class="px-rc-head"><span>End of ${esc(perLong(p).toLowerCase())}</span><b>${scoreText(it.run)}</b></div>
      <div class="px-rc-grid">${col(0)}
        <div class="px-rc-mid">
          ${cmp('Field goals', pv(q.fg[0]), pv(q.fg[1]), pctOf(q.fg))}
          ${cmp('3-pointers made', q.three[0][0], q.three[1][0])}
          ${cmp('Rebounds', q.reb[0], q.reb[1])}
          ${cmp('Turnovers', q.tov[0], q.tov[1])}
        </div>
        ${col(1)}</div>
    </div>`;
  }
  function finalHtml() {
    const s = G.score, won = i => s[i] != null && +s[i] > +s[1 - i];
    return `<div class="px-finalcard">
      <span class="px-final-k">Final</span>
      <div class="px-final-s">${logo(0, 40)}<b class="${won(0) ? 'win' : ''}">${s[0] ?? ''}</b><s>–</s><b class="${won(1) ? 'win' : ''}">${s[1] ?? ''}</b>${logo(1, 40)}</div>
      ${D.film ? `<button type="button" class="px-btn hl" data-px-list="all">${playIc()}<span>Watch all ${D.film} filmed ${D.film === 1 ? 'basket' : 'baskets'}</span></button>` : ''}
    </div>`;
  }
  function itemHtml(it, n) {
    const attrs = `data-px-n="${n}"`;
    if (it.type === 'pstart') return `<li class="px-ev px-mark" ${attrs}><span><b>${esc(perLong(it.per))}</b><small>${scoreText(it.run)}</small></span></li>`;
    if (it.type === 'pend') return `<li class="px-ev px-wide" ${attrs}>${recapHtml(it)}</li>`;
    if (it.type === 'gend') return `<li class="px-ev px-wide" ${attrs}>${finalHtml()}</li>`;
    if (it.type === 'timeout') return `<li class="px-ev px-mark px-timeout ${sideCls(it.side)}" ${attrs}><span>${icon('timeout')}<b>Timeout</b><small>${esc(teamName(it.side) || 'Officials')} · ${clock(it.sec)}</small></span></li>`;
    if (it.type === 'jump') { const w = player(it.winner); return `<li class="px-ev px-mark" ${attrs}><span>${icon('jump')}<b>Jump ball</b><small>${w ? esc(nameOf(it.winner)) + ' wins it for ' + esc(code(w.side)) : ''}</small></span></li>`; }
    if (it.type === 'note') return `<li class="px-ev px-mark" ${attrs}><span>${icon('note')}<b>${esc(it.label)}</b><small>${clock(it.sec)}</small></span></li>`;
    const big = it.type === 'basket';
    return `<li class="px-ev ${sideCls(it.side)} px-${it.type}${big ? ' px-big' : ''}" ${attrs}>
      <div class="px-slot">${big ? basketHtml(it, n) : rowHtml(it)}</div>${spine(it, big || (it.type === 'ft' && it.pts))}</li>`;
  }
  const feedHtml = () => { const rows = D.items.map(itemHtml); if (S.newest) rows.reverse(); return rows.join(''); };

  /* ---------------------------- page pieces ---------------------------- */
  function lineScore(per, score, codes) {
    const row = s => `<tr class="${sideCls(s)}"><th scope="row">${esc(codes[s])}</th>${per.map(q => `<td class="${+q[s] > +q[1 - s] ? 'win' : ''}">${q[s] ?? '–'}</td>`).join('')}<td class="tot">${score[s] ?? '–'}</td></tr>`;
    return `<div class="px-ls-wrap${per.length > 5 ? ' px-ot-line' : ''}" data-nofit><table class="px-ls"><thead><tr><th><span class="px-sr">Team</span></th>${per.map((_, i) => `<th scope="col">${perShort(i + 1)}</th>`).join('')}<th scope="col" class="tot">T</th></tr></thead><tbody>${row(0)}${row(1)}</tbody></table></div>`;
  }
  /* the scoreboard: shown at once, before the plays arrive */
  function hero(o) {
    const { g, tab, tabs, status, round, cid, mid, comp, teams, score } = o;
    const label = ((tabs.find(t => t[0] === tab) || [])[1] || '').toLowerCase();
    const done = g.st === 'COMPLETE' && score[0] != null;
    const win = s => done && +score[s] > +score[1 - s];
    const lose = s => done && +score[s] < +score[1 - s];
    const t = s => `<div class="px-tm ${sideCls(s)}${lose(s) ? ' lose' : ''}"><span class="px-logo px-logo-lg">${crest(teams[s].name, 76)}</span><div><b class="px-tn">${esc(teams[s].name)}</b><b class="px-tc">${esc(teams[s].code)}</b><small>${s === 0 ? 'Home' : 'Away'}${teams[s].record ? `<span class="px-sep"> · </span><span class="px-rec">${esc(teams[s].record)}</span>` : ''}</small></div></div>`;
    const day = g.date ? new Date(g.date + 'T00:00:00') : null;
    const date = day && !isNaN(day) ? day.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '';
    const when = [date, g.time].filter(Boolean).map(esc).join('<span class="px-dot"></span>');
    const venue = g.venue ? `<span class="px-venue">${when ? '<span class="px-dot"></span>' : ''}${esc(g.venue)}</span>` : '';
    const btns = (typeof watchLink === 'function' ? watchLink(mid, g.st === 'COMPLETE' ? 'Watch the game with stats' : 'Watch with live stats', 'px-btn px-watchgame') : '')
      + (typeof scoutGameLinks === 'function' ? scoutGameLinks(mid, g).replace(/class="m-watch"/g, 'class="px-btn"') : '');
    // the badge between the scores stays short ("Final"); what else there is to say about the result goes on its own line
    const [word, ...more] = String(status).split(' · ');
    const badge = word === 'Final' && o.ot ? word + ' · ' + o.ot : word;
    const note = more.join(' · ');
    return `<section class="px-hero" aria-label="Scoreboard">
      <h1 class="px-sr">${esc(g.h)}${score[0] != null ? ' ' + fmt0(score[0]) + ' – ' + fmt0(score[1]) + ' ' : ' v '}${esc(g.a)} ${esc(label)}</h1>
      <div class="px-hero-meta">
        <p class="px-comp">${esc(comp)}${round ? `<span class="px-round">${esc(round)}</span>` : ''}</p>
        ${when || venue ? `<p class="px-when">${when}${venue}</p>` : ''}
      </div>
      <div class="px-hero-mid">
        ${t(0)}
        <div class="px-scorebox">
          <div class="px-score"><b class="${lose(0) ? 'lose' : ''}"${done ? ` data-px-count="${+score[0]}"` : ''}>${score[0] != null ? fmt0(score[0]) : '–'}</b><span class="px-final">${esc(badge)}</span><b class="${lose(1) ? 'lose' : ''}"${done ? ` data-px-count="${+score[1]}"` : ''}>${score[1] != null ? fmt0(score[1]) : '–'}</b></div>
          ${note ? `<p class="px-fnote">${esc(note.charAt(0).toUpperCase() + note.slice(1))}</p>` : ''}
          ${o.line || ''}
        </div>
        ${t(1)}
      </div>
      ${btns ? `<div class="px-hero-btns">${btns}</div>` : ''}
      <nav class="px-tabs" aria-label="Game sections">${tabs.map(([k, l, ok]) => `<a class="${k === tab ? 'on' : ''}${ok ? '' : ' off'}" href="#/c/${cid}/${k}/${mid}"${k === tab ? ' aria-current="page"' : ''}>${l}</a>`).join('')}</nav>
    </section>`;
  }
  const crumb = (cid, g) => `<div class="px-crumb"><a href="#/c/${cid}/schedule">Games</a> / ${esc(g.h)} v ${esc(g.a)}</div>`;
  const otLabel = n => n > 4 ? perShort(n) : '';
  /* What every tab of a game opens with: the crumb and the scoreboard with the quarter scores and the section tabs.
     o: matchInfo (g, tabs, periods, status, round) plus cid, mid and tab, the tab that is open.
     app4zj_gamebox.js uses it for the box score and the other tabs. */
  function header(o) {
    const { cid, mid, g, tab, tabs, periods, status, round } = o;
    const done = g.st === 'COMPLETE' && g.hs != null;
    const teams = [g.h, g.a].map(name => ({ name, code: watchCode(name), record: done ? GBX.record(cid, name, g) : '' }));
    const per = periods || [];
    const line = per.length ? lineScore(per, [g.hs, g.as], teams.map(t => t.code)) : '';
    return crumb(cid, g) + hero({ g, tab, tabs, status, round, cid, mid, comp: COMP_BY_ID[cid].name, teams, score: [g.hs, g.as], line, ot: otLabel(per.length) });
  }

  function flowCard() {
    const s = D.stats, tot = s.ahead[0] + s.ahead[1] || 1;
    const big = i => s.big[i] ? `+${s.big[i]}` : '–';
    const tile = (label, body) => `<div class="px-stat"><small>${label}</small>${body}</div>`;
    const two = (a, b) => `<div class="px-two"><span class="px-h"><i></i>${a}</span><span class="px-a"><i></i>${b}</span></div>`;
    return `<section class="px-card px-flow">
      <header><h2>Game flow</h2>
        <div class="px-legend"><span class="px-h"><i></i>${esc(teamName(0))} ahead</span><span class="px-a"><i></i>${esc(teamName(1))} ahead</span></div>
        <small class="px-hint">Tap the chart to jump to that moment</small>
      </header>
      <div class="px-chart"></div>
      <div class="px-stats">
        ${tile('Lead changes', `<b>${s.changes}</b>`)}
        ${tile('Times tied', `<b>${s.ties}</b>`)}
        ${tile('Biggest lead', two(big(0), big(1)))}
        ${tile('Longest run', two(s.longest[0] + '–0', s.longest[1] + '–0'))}
        ${tile('Time in front', `${two(Math.round(s.ahead[0] / D.T * 100) + '%', Math.round(s.ahead[1] / D.T * 100) + '%')}<i class="px-split"><i class="px-h" style="flex:${s.ahead[0] / tot}"></i><i class="px-a" style="flex:${s.ahead[1] / tot}"></i></i>`)}
      </div>
    </section>`;
  }
  const seg = (attr, cur, list, label) => `<div class="px-seg px-seg-${attr}" role="group" aria-label="${label}">${list.map(([v, t]) => `<button type="button" data-px-${attr}="${v}" aria-pressed="${String(cur) === String(v)}">${t}</button>`).join('')}</div>`;
  const pickLabel = () => `${S.player ? `${face(S.player, player(S.player).side)}<span>${esc(nameOf(S.player))}</span>` : `<span class="px-pick-ic">${icon('people')}</span><span>All players</span>`}<i class="px-caret" aria-hidden="true"></i>`;
  function bar() {
    const pers = [];
    for (let p = 1; p <= D.maxPer; p++) pers.push(p);
    const views = [['all', 'All plays'], ['scoring', 'Scoring']];
    if (D.film) views.push(['video', `Video <small>${D.film}</small>`]);
    return `<div class="px-bar">
      <div class="px-board" aria-hidden="true">
        <span class="px-bd-t px-h">${logo(0, 24)}<b>${esc(code(0))}</b></span>
        <span class="px-bd-n" data-px-bd="0">${G.score[0] ?? ''}</span>
        <span class="px-bd-c" data-px-bd="c">Final</span>
        <span class="px-bd-n" data-px-bd="1">${G.score[1] ?? ''}</span>
        <span class="px-bd-t px-a"><b>${esc(code(1))}</b>${logo(1, 24)}</span>
      </div>
      <div class="px-ctrls">
        ${D.film ? `<button type="button" class="px-btn hl px-watch" data-px-list="here">${playIc()}<span>Watch</span></button>` : ''}
        ${seg('view', S.view, views, 'Show')}
        ${seg('per', S.per, [['all', '<span class="px-long">Full game</span><span class="px-short">All</span>']].concat(pers.map(p => [p, perShort(p)])), 'Period')}
        <div class="px-pick">
          <button type="button" class="px-btn" data-px-pick aria-expanded="false">${pickLabel()}</button>
          <div class="px-pop" hidden>${picker()}</div>
        </div>
        <button type="button" class="px-btn px-order" data-px-order aria-pressed="${S.newest}" title="Oldest or latest first" aria-label="Show the latest plays first"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v16M3.5 16.5L7 20l3.5-3.5M17 20V4M13.5 7.5L17 4l3.5 3.5"/></svg><span>${S.newest ? 'Latest first' : 'Oldest first'}</span></button>
      </div>
    </div>`;
  }
  function picker() {
    const by = side => Object.entries(G.players).filter(([, p]) => p.side === side)
      .sort((a, b) => ((D.lines[b[0]] || {}).pts || 0) - ((D.lines[a[0]] || {}).pts || 0))
      .map(([k, p]) => `<button type="button" data-px-player="${k}" aria-pressed="${S.player === k}">${face(k, side)}<span><b>${esc(p.short || p.name)}</b><small>${p.num ? '#' + esc(p.num) + ' · ' : ''}${(D.lines[k] || {}).pts || 0} pts</small></span></button>`).join('');
    return `<button type="button" class="px-pop-all" data-px-player="">All players</button>
      <div class="px-pop-cols">${[0, 1].map(s => `<div class="${sideCls(s)}"><h4>${logo(s, 20)}${esc(teamName(s))}</h4>${by(s)}</div>`).join('')}</div>`;
  }
  const boxLine = k => { const p = player(k); return p && p.pid ? G.box.find(x => x.pid === p.pid && x.side === p.side) : null; };
  function strip() {
    if (!S.player) return '';
    const p = player(S.player), l = D.lines[S.player] || {}, box = boxLine(S.player);
    const pts = box ? box.pts : l.pts || 0, reb = box ? box.reb : l.reb || 0, ast = box ? box.ast : l.ast || 0;
    const fg = box ? `${box.fgm}/${box.fga}` : `${l.fgm || 0}/${l.fga || 0}`, tp = box ? `${box.tpm}/${box.tpa}` : `${l.tpm || 0}/${l.tpa || 0}`;
    const n = D.items.filter(x => x.clip && x.pk === S.player).length;
    const stat = (v, k) => `<span><b>${v}</b><small>${k}</small></span>`;
    return `<div class="px-strip ${sideCls(p.side)}">
      ${plate(S.player, p.side, 'px-lg')}
      <div class="px-strip-t"><b>${esc(p.name)}</b><small>${p.num ? '#' + esc(p.num) + ' · ' : ''}${esc(teamName(p.side))}${box && box.min ? ' · ' + esc(box.min) + ' min' : ''}</small>
        <div class="px-strip-s">${stat(pts, 'PTS')}${stat(reb, 'REB')}${stat(ast, 'AST')}${stat(fg, 'FG')}${stat(tp, '3PT')}</div></div>
      <div class="px-strip-a">${n ? `<button type="button" class="px-btn hl" data-px-list="player">${playIc()}<span>Watch ${n} ${n === 1 ? 'basket' : 'baskets'}</span></button>` : ''}${p.pid && PERSONS[p.pid] ? `<a class="px-btn" href="#/p/${p.pid}">Profile</a>` : ''}<button type="button" class="px-btn" data-px-player="">Clear</button></div>
    </div>`;
  }
  function leaders() {
    const per = S.per === 'all' ? 0 : +S.per;
    let tot;
    if (!per && G.box.length) tot = G.box.map(l => ({ side: l.side, pid: l.pid, pts: l.pts, reb: l.reb, ast: l.ast }));
    else {
      const c = {};
      D.items.forEach(it => {
        if (per && it.per !== per) return;
        const add = (k, f, v) => { if (!k) return; (c[k] || (c[k] = { pts: 0, reb: 0, ast: 0 }))[f] += v; };
        if (it.type === 'basket' || it.type === 'ft') { add(it.pk, 'pts', it.pts); add(it.ast, 'ast', 1); }
        if (it.type === 'reb') add(it.pk, 'reb', 1);
      });
      tot = Object.entries(c).map(([k, v]) => Object.assign({ side: player(k).side, pid: player(k).pid, key: k }, v));
    }
    const keyOf = x => x.key || Object.keys(G.players).find(k => G.players[k].pid === x.pid && G.players[k].side === x.side) || '';
    const top = (side, f) => tot.filter(x => x.side === side && x[f] > 0).sort((a, b) => b[f] - a[f])[0];
    const cell = (x, side, f, win) => {
      const k = x ? keyOf(x) : '';
      const nm = k ? nameOf(k) : x && x.pid && PERSONS[x.pid] ? (GBX.short ? GBX.short(PERSONS[x.pid], G.cid, x.pid) : PERSONS[x.pid]) : '–';
      return `<div class="px-ld-p ${sideCls(side)}${win ? ' win' : ''}">${k ? plate(k, side, 'px-sm') : ''}<span class="px-ld-t"><b>${x ? x[f] : '–'}</b><small>${esc(nm)}</small></span></div>`;
    };
    return `<h3>${per ? esc(perShort(per)) + ' leaders' : 'Game leaders'}</h3><div class="px-ld-list">${[['pts', 'Points'], ['reb', 'Rebounds'], ['ast', 'Assists']].map(([f, label]) => {
      const h = top(0, f), a = top(1, f), hv = h ? h[f] : 0, av = a ? a[f] : 0;
      return `<div class="px-ld"><div class="px-ld-l">${label}</div>${cell(h, 0, f, hv && hv >= av)}${cell(a, 1, f, av && av >= hv)}</div>`;
    }).join('')}</div>`;
  }
  /* the moment of the game: a late go-ahead on film, else the winner's basket that took the lead for good */
  function signature() {
    const c = D.items.map((it, n) => [it, n]).filter(([it]) => it.clip);
    const late = c.filter(([it]) => it.tags.some(t => t[1] === 'Go-ahead')).pop();
    if (late) return [...late, 'Late go-ahead'];
    const end = D.flow.length ? D.flow[D.flow.length - 1].m : 0, w = end >= 0 ? 0 : 1;
    let from = null;
    for (let k = D.flow.length - 1; k >= 0 && D.flow[k].m * (w ? -1 : 1) > 0; k--) from = D.flow[k].it;
    const at = from ? D.items.indexOf(from) : 0;
    const good = c.find(([it, n]) => it.side === w && n >= at);
    return good ? [...good, 'Took the lead for good'] : [...(c.filter(([it]) => it.side === w).pop() || c[c.length - 1]), 'Featured basket'];
  }
  const clipRow = m => {
    const it = D.items[m], tag = it.tags[0];
    return `<li><button type="button" data-px-play="${m}"><img src="${esc(clipUrl(it.clip))}.jpg" alt="" loading="lazy"><span><b>${esc(nameOf(it.pk))}</b><small>+${it.pts} · ${perShort(it.per)} ${clock(it.sec)} · ${scoreText(it.run)}</small></span>${tag ? `<em class="px-tag ${tag[0]}">${tag[1]}</em>` : ''}</button></li>`;
  };
  const clipList = (title, ns) => ns.length ? `<li class="px-next-h">${title}</li>` + ns.map(clipRow).join('') : '';
  // what the panel lists before anything is playing follows the filters
  const keyMoments = () => {
    const all = D.items.map((it, n) => n).filter(n => { const it = D.items[n]; return it.clip && (S.per === 'all' || it.per === +S.per) && (!S.player || it.pk === S.player); });
    if (S.player) return clipList(esc(nameOf(S.player)) + '’s baskets', all.slice(0, 8));
    return clipList(S.per === 'all' ? 'Key moments' : 'Key moments · ' + perShort(+S.per), all.filter(n => D.items[n].tags.length).slice(-6));
  };
  function playerCard() {
    const clips = D.items.filter(x => x.clip);
    const [sig, at, why] = signature();
    const url = clipUrl(sig.clip), locked = vidLocked(), half = locked && ACC.state === 'in';   // half: signed in, sign-up not finished
    const quick = [['all', 'All baskets', clips.length], ['threes', 'Threes', clips.filter(x => x.pts === 3).length],
      ['key', 'Key moments', clips.filter(x => x.tags.length).length], ['team0', code(0), clips.filter(x => x.side === 0).length], ['team1', code(1), clips.filter(x => x.side === 1).length]].filter(q => q[2]);
    return `<section class="px-card px-player" aria-label="Video">
      <div class="px-screen">
        <video class="px-video" playsinline preload="none" controls></video>
        <button type="button" class="px-idle" data-px-play="${at}">
          <img src="${esc(url)}.jpg" alt="">
          <span class="px-idle-k">${why}</span>
          <span class="px-idle-play">${playIc()}</span>
          <span class="px-idle-t"><b>${esc(nameOf(sig.pk))}</b> ${esc(shotTitle(sig.act, sig.pts))} · ${perShort(sig.per)} ${clock(sig.sec)} · ${scoreText(sig.run)}</span>
        </button>
        <div class="px-lower" aria-hidden="true"></div>
      </div>
      <div class="px-nowp" hidden></div>
      <div class="px-ctrl" hidden>
        <button type="button" data-px-step="-1" aria-label="Previous basket"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg></button>
        <div class="px-prog"><span class="px-count"></span><i><i></i></i></div>
        <button type="button" data-px-step="1" aria-label="Next basket"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>
        <label class="px-auto"><input type="checkbox" data-px-auto${S.auto ? ' checked' : ''}><i></i><span>Auto-play</span></label>
        <button type="button" class="px-close" data-px-close aria-label="Close the video">✕</button>
      </div>
      <p class="px-how">${locked ? `The videos are for members. <button type="button" class="acc-link" data-acc="${half ? 'welcome' : 'signin'}">${half ? 'Finish sign-up' : 'Sign up free'}</button> to watch them.` : `Tap any play with a ${PLAY} picture to watch it here.`}</p>
      <div class="px-quick"><small>Watch</small>${quick.map(([k, t, n]) => `<button type="button" data-px-list="${k}">${esc(t)} <i>${n}</i></button>`).join('')}</div>
      <ol class="px-next">${keyMoments()}</ol>
    </section>`;
  }

  /* ---------------------------- the page ---------------------------- */
  /* o: matchInfo (g, tabs, periods, status, round) plus cid, mid and wait, a line to show while the plays load */
  function page(o) {
    const { cid, mid, g, tabs, periods, status, round, wait } = o;
    if (S.mid !== mid) Object.assign(S, { mid, per: 'all', view: 'all', player: '', newest: false, playing: -1, list: null, time: 0, rolling: false, fresh: true, seen: false });
    if (wait) {
      G = D = null;
      S.seen = true;
      return `<div class="page pbx" data-mid="${esc(mid)}">${header({ cid, mid, g, tab: 'pbp', tabs, periods, status, round })}
        <div class="px-card px-wait">${wait}</div></div>`;
    }
    G = model(cid, mid);
    D = derive(G);
    if (S.playing >= 0 && !(D.items[S.playing] && D.items[S.playing].clip)) S.playing = -1;
    if (S.player && !G.players[S.player]) S.player = '';
    const film = D.film > 0;
    const per = [];
    for (let p = 1; p <= D.maxPer; p++) per.push(G.periods && G.periods[p - 1] ? G.periods[p - 1] : (D.periods[p] || { pts: [0, 0] }).pts);
    const head = hero({ g, tab: 'pbp', tabs, status, round, cid, mid, comp: G.comp, teams: G.teams, score: G.score, line: D.items.length ? lineScore(per, G.score, [code(0), code(1)]) : '', ot: otLabel(D.maxPer) });
    const ld = `<section class="px-card px-leaders">${leaders()}</section>`;
    return `<div class="page pbx${film ? '' : ' px-nofilm'}" data-mid="${esc(mid)}">
      ${crumb(cid, g)}
      ${head}
      <div class="px-top">${flowCard()}${film ? ld : ''}</div>
      <div class="px-layout">
        <div class="px-main">
          ${bar()}
          <div class="px-strip-host">${strip()}</div>
          <div class="px-sides" aria-hidden="true"><span class="px-h">${logo(0, 20)}${esc(teamName(0))}</span><span class="px-mid">Time</span><span class="px-a">${esc(teamName(1))}${logo(1, 20)}</span></div>
          <ol class="px-feed" aria-label="Play-by-play">${feedHtml()}</ol>
          <p class="px-empty" hidden>No plays match these filters. <button type="button" class="px-btn" data-px-reset>Show everything</button></p>
        </div>
        <aside class="px-rail"><div class="px-stage">${film ? playerCard() : ld}</div></aside>
      </div>
      <button type="button" class="px-btn px-up" data-px-up hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg><span>Top</span></button>
    </div>`;
  }

  /* ---------------------------- filters ---------------------------- */
  const lis = () => $$('.px-feed > li');
  const itemOf = li => D.items[+li.dataset.pxN];
  function applyFilters(animate) {
    const list = lis(), seen = new Set();
    list.forEach(li => {
      const it = itemOf(li);
      if (['pstart', 'pend', 'gend'].includes(it.type)) return;
      const ok = (S.per === 'all' || it.per === +S.per)
        && (S.view === 'all' || (S.view === 'scoring' ? it.type === 'basket' || (it.type === 'ft' && it.pts) : !!it.clip))
        && (!S.player || it.who.includes(S.player));
      li.hidden = !ok;
      if (ok) seen.add(it.per);
    });
    list.forEach(li => {
      const it = itemOf(li);
      if (!['pstart', 'pend', 'gend'].includes(it.type)) return;
      let ok = (S.per === 'all' || it.per === +S.per) && seen.has(it.per) && S.view !== 'video';
      if (it.type === 'pend' && S.player) ok = false;
      if (it.type === 'gend') ok = S.view !== 'video' && !S.player && (S.per === 'all' || +S.per === D.maxPer);
      li.hidden = !ok;
    });
    const empty = $('.px-empty');
    if (empty) empty.hidden = list.some(li => !li.hidden && !li.classList.contains('px-mark'));
    const feed = $('.px-feed');
    if (feed) {
      feed.classList.toggle('px-filtered', S.view !== 'all' || !!S.player);
      if (animate && !calm()) { feed.classList.remove('px-swap'); void feed.offsetWidth; feed.classList.add('px-swap'); }
    }
    queueSync();
  }
  function paintControls() {
    $$('.px-seg [data-px-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.pxView === S.view)));
    $$('.px-seg [data-px-per]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.pxPer === String(S.per))));
    const pick = $('[data-px-pick]'), pop = $('.px-pop');
    if (pick) pick.innerHTML = pickLabel();
    if (pop) pop.innerHTML = picker();
  }
  // change some filters at once, e.g. setFilters({ per: 2 })
  function setFilters(change, quiet) {
    const player_ = S.player, per = S.per;
    Object.assign(S, change);
    S.list = null;
    paintControls();
    if (S.player !== player_) { const h = $('.px-strip-host'); if (h) h.innerHTML = strip(); }
    if (S.per !== per) { const l = $('.px-leaders'); if (l) l.innerHTML = leaders(); }
    applyFilters(!quiet);
    paintPlaying();
    // if the reader was further down, show the filtered list from its start
    const main = $('.px-main');
    if (!quiet && main) { const top = main.getBoundingClientRect().top; if (top < hdr) window.scrollBy({ top: top - hdr - 4, behavior: calm() ? 'auto' : 'smooth' }); }
  }

  /* ---------------------------- video ---------------------------- */
  /* how much of the screen the site's bars cover: the header where it sticks (not on a tablet held
     upright, where it scrolls away), and the phone's tab bar (the installed iPad app's rail is at the side) */
  function offsets() {
    if (!live()) return;
    const nav = document.querySelector('.nav'), stick = nav ? getComputedStyle(nav).position : '';
    hdr = stick === 'sticky' || stick === 'fixed' ? nav.offsetHeight : 0;
    const tabs = document.querySelector('.ph-bar'), r = tabs && tabs.getBoundingClientRect();
    foot = r && r.height && r.width > r.height ? r.height : 0;
    root.style.setProperty('--px-top', hdr + 'px');
    root.style.setProperty('--px-bot', foot + 'px');
  }
  function playlist() {
    if (S.list) return S.list;
    return D.items.map((it, n) => n).filter(n => {
      const it = D.items[n];
      return it.clip && (S.per === 'all' || it.per === +S.per) && (!S.player || it.pk === S.player);
    });
  }
  function makeList(kind) {
    if (kind === 'here') { S.list = null; return playlist(); }
    const f = { all: () => true, threes: it => it.pts === 3, key: it => it.tags.length, team0: it => it.side === 0, team1: it => it.side === 1, player: it => it.pk === S.player }[kind];
    return D.items.map((it, n) => n).filter(n => D.items[n].clip && f(D.items[n]) && (S.per === 'all' || D.items[n].per === +S.per));
  }
  const liOf = n => $(`.px-feed > li[data-px-n="${n}"]`);
  const floor = () => { const box = $('.px-player.on'); return floats() && box ? Math.min(innerHeight, box.getBoundingClientRect().top) : innerHeight - foot; };
  const ceiling = () => { const bar = $('.px-bar'); return Math.max(hdr, bar ? Math.min(bar.getBoundingClientRect().bottom, hdr + bar.offsetHeight) : 0); };
  const inView = el => { const r = el.getBoundingClientRect(); return r.bottom > ceiling() && r.top < floor(); };
  function keepClear(n, centre) {
    const li = liOf(n), bar = $('.px-bar');
    if (!li || li.hidden) return;
    const r = li.getBoundingClientRect(), top = hdr + (bar ? bar.offsetHeight : 0) + 8, bottom = floor() - 8;
    if (!(centre || r.top < top || r.bottom > bottom)) return;
    const by = r.top - top - Math.max(0, (bottom - top - r.height) / 2);
    const far = Math.abs(by) > innerHeight * 2.5;
    // the rows we land among should already be there, not fading in
    const list = lis(), at = list.indexOf(li);
    list.slice(Math.max(0, at - 24), at + 25).forEach(x => { if (io) io.unobserve(x); x.classList.remove('px-pre', 'px-in-view'); });
    window.scrollBy({ top: by, behavior: calm() || far ? 'auto' : 'smooth' });
  }
  function play(n, how) {
    const it = D && D.items[n];
    const box = $('.px-player');
    if (!it || !it.clip || !box) return;
    if (vidShut()) { if (how !== 'restore') askToJoin(); return; }
    const v = $('.px-video', box);
    const prevLi = S.playing >= 0 ? liOf(S.playing) : null;
    const follow = (how === 'auto' || how === 'swipe') && prevLi && inView(prevLi);
    S.playing = n;
    const url = clipUrl(it.clip), restore = how === 'restore', at = S.time;
    const stage = $('.px-stage');
    if (!box.classList.contains('on') && floats() && stage) stage.style.minHeight = stage.offsetHeight + 'px';
    box.classList.toggle('px-still', restore);   // drawn again: no sliding in a second time
    box.classList.add('on');
    root.classList.add('px-playing');
    if (v.getAttribute('src') !== url + '.mp4') {
      v.poster = url + '.jpg';
      v.src = url + '.mp4';
      if (restore && at > 0) v.addEventListener('loadedmetadata', () => { v.currentTime = at; }, { once: true });
    } else if (!restore) v.currentTime = 0;
    if (!restore || S.rolling) { const p = v.play(); if (p && p.catch) p.catch(() => {}); }
    box.classList.toggle('rolling', !restore || S.rolling);
    const low = $('.px-lower', box);
    low.className = 'px-lower ' + sideCls(it.side);
    low.innerHTML = `${logo(it.side, 26)}<span><b>${esc(nameOf(it.pk))}</b><small>+${it.pts} ${esc(shotName(it.act))}</small></span><em>${scoreText(it.run)}</em>`;
    if (!restore) {
      void low.offsetWidth;
      low.classList.add('show');
      clearTimeout(play.t);
      play.t = setTimeout(() => low.classList.remove('show'), 3200);
    }
    const now = $('.px-nowp', box);
    now.hidden = false;
    now.className = 'px-nowp ' + sideCls(it.side);
    const p = player(it.pk);
    now.innerHTML = `${plate(it.pk, it.side, 'px-md')}
      <div class="px-nowp-t">
        ${tagsHtml(it)}
        <b>${esc(p ? p.name : teamName(it.side))}</b>
        <span><i class="px-plus">+${it.pts}</i>${esc(shotTitle(it.act, it.pts))}</span>
        <small>${perShort(it.per)} ${clock(it.sec)} · ${esc(code(0))} ${scoreText(it.run)} ${esc(code(1))}${it.ast ? ' · Assist ' + esc(nameOf(it.ast)) : ''}</small>
      </div>
      ${it.spot ? `<figure class="px-where">${court(it.spot, it.side)}<figcaption>${zoneName(it.spot, it.pts === 3)}<br>${Math.hypot(...it.spot).toFixed(1)} m</figcaption></figure>` : ''}`;
    $('.px-ctrl', box).hidden = false;
    paintPlaying();
    // follow along on auto-play; a basket picked from the video panel brings the list to it.
    // The sheet on phones slides up over the list, so wait for it before moving the list.
    if (follow || how === 'pick' || how === 'list' || (how === 'tap' && floats())) setTimeout(() => keepClear(n), floats() ? 390 : 0);
  }
  function paintPlaying() {
    const n = S.playing, box = $('.px-player');
    lis().forEach(li => li.classList.toggle('px-on', +li.dataset.pxN === n));
    if (!box) return;
    const next = $('.px-next', box);
    if (n < 0) { if (next) { next.innerHTML = keyMoments(); next.hidden = !next.innerHTML; } return; }
    const list = playlist(), at = list.indexOf(n);
    // a filter changed while a basket plays can leave it outside the list now shown
    $('.px-count', box).textContent = at < 0 ? 'Now playing' : `Basket ${at + 1} of ${list.length}`;
    $('.px-prog > i > i', box).style.width = (at < 0 ? 0 : (at + 1) / list.length * 100) + '%';
    const after = list.filter(m => m > n).slice(0, 3);
    next.hidden = !after.length;
    next.innerHTML = clipList('Up next', after);
    $('[data-px-step="-1"]', box).disabled = !list.some(m => m < n);
    $('[data-px-step="1"]', box).disabled = !after.length;
    queueSync();
  }
  function step(d, how) {
    if (!D) return;
    const list = playlist(), n = S.playing;
    const next = d > 0 ? list.find(m => m > n) : [...list].reverse().find(m => m < n);
    if (next != null) play(next, how || 'auto');
  }
  function closeVideo() {
    const box = $('.px-player');
    if (!box || !box.classList.contains('on')) return;
    const v = $('.px-video', box);
    v.pause(); v.removeAttribute('src'); v.load();
    box.classList.remove('on', 'rolling', 'px-still');
    root.classList.remove('px-playing');
    $('.px-nowp', box).hidden = true;
    $('.px-ctrl', box).hidden = true;
    const stage = $('.px-stage');
    if (stage) stage.style.minHeight = '';
    S.playing = -1; S.list = null; S.time = 0; S.rolling = false;
    paintPlaying();
    queueSync();
  }

  /* ---------------------------- game flow chart ---------------------------- */
  function drawChart() {
    const host = $('.px-chart');
    if (!host || !D) return;
    const W = Math.max(260, host.clientWidth), H = phone() ? 138 : 166;
    const pad = { l: phone() ? 30 : 40, r: 12, t: 16, b: 22 };
    const T = D.T, mx = Math.max(10, Math.ceil((D.maxAbs + 1) / 5) * 5);
    const X = t => pad.l + t / T * (W - pad.l - pad.r);
    const mid = pad.t + (H - pad.t - pad.b) / 2;
    const Y = m => mid - m / mx * ((H - pad.t - pad.b) / 2);
    let path = `M${X(0)} ${Y(0)}`;
    D.flow.forEach(p => { path += `H${X(p.t).toFixed(1)}V${Y(p.m).toFixed(1)}`; });
    path += `H${X(T).toFixed(1)}`;
    const area = path + `V${Y(0)}H${X(0)}Z`;
    const starts = []; for (let p = 1; p <= D.maxPer; p++) starts.push(perStart(p));
    const end = i => i < starts.length - 1 ? starts[i + 1] : T;
    const marks = D.stats.bigAt.map((it, s) => it && D.stats.big[s] >= 5 ? { x: X(it.t), y: Y(it.run[0] - it.run[1]), s, v: D.stats.big[s] } : null).filter(Boolean);
    host.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Score margin through the game. Above the line ${esc(teamName(0))} lead, below it ${esc(teamName(1))} lead.">
      <defs>
        <clipPath id="px-up"><rect x="0" y="0" width="${W}" height="${Y(0)}"/></clipPath>
        <clipPath id="px-dn"><rect x="0" y="${Y(0)}" width="${W}" height="${H - Y(0)}"/></clipPath>
        <linearGradient id="px-gh" x1="0" x2="0" y1="${pad.t}" y2="${Y(0)}" gradientUnits="userSpaceOnUse"><stop offset="0" class="sh" stop-opacity=".55"/><stop offset="1" class="sh" stop-opacity=".08"/></linearGradient>
        <linearGradient id="px-ga" x1="0" x2="0" y1="${H - pad.b}" y2="${Y(0)}" gradientUnits="userSpaceOnUse"><stop offset="0" class="sa" stop-opacity=".55"/><stop offset="1" class="sa" stop-opacity=".08"/></linearGradient>
      </defs>
      ${starts.map((s, i) => i % 2 ? `<rect class="band" x="${X(s)}" y="${pad.t - 6}" width="${X(end(i)) - X(s)}" height="${H - pad.t - pad.b + 12}"/>` : '').join('')}
      ${[mx, -mx].map(v => `<line class="grid" x1="${pad.l}" x2="${W - pad.r}" y1="${Y(v)}" y2="${Y(v)}"/><text class="yl" x="${pad.l - 6}" y="${Y(v) + 4}" text-anchor="end">+${mx}</text>`).join('')}
      <text class="yl" x="${pad.l - 6}" y="${Y(0) + 4}" text-anchor="end">0</text>
      <text class="tm px-h" x="${pad.l + 6}" y="${pad.t + 9}">${esc(code(0))} ▲</text>
      <text class="tm px-a" x="${pad.l + 6}" y="${H - pad.b - 4}">${esc(code(1))} ▼</text>
      <g class="draw">
        <path class="ar h" d="${area}" clip-path="url(#px-up)" fill="url(#px-gh)"/>
        <path class="ar a" d="${area}" clip-path="url(#px-dn)" fill="url(#px-ga)"/>
        <path class="ln h" d="${path}" clip-path="url(#px-up)"/>
        <path class="ln a" d="${path}" clip-path="url(#px-dn)"/>
        ${marks.map(m => `<circle class="bm ${sideCls(m.s)}" cx="${m.x}" cy="${m.y}" r="4.5"/><text class="bl" x="${Math.min(W - pad.r - 4, Math.max(pad.l + 16, m.x))}" y="${m.s === 0 ? m.y - 8 : m.y + 16}" text-anchor="middle">+${m.v}</text>`).join('')}
      </g>
      <line class="zero" x1="${pad.l}" x2="${W - pad.r}" y1="${Y(0)}" y2="${Y(0)}"/>
      ${starts.map((s, i) => `<text class="ql" x="${(X(s) + X(end(i))) / 2}" y="${H - 5}" text-anchor="middle">${perShort(i + 1)}</text>`).join('')}
      <g class="here" hidden><line y1="${pad.t - 6}" y2="${H - pad.b + 6}"/><circle r="4.5"/></g>
      <g class="hov" hidden><line y1="${pad.t - 6}" y2="${H - pad.b + 6}"/><circle r="5"/></g>
      <rect class="hit" x="${pad.l}" y="0" width="${W - pad.l - pad.r}" height="${H - pad.b + 6}"/>
    </svg><div class="px-tip" hidden></div>`;
    chart = { host, W, H, pad, T, X, Y, svg: host.querySelector('svg'), tip: host.querySelector('.px-tip') };
    const hit = host.querySelector('.hit'), game = D;
    const at = e => {
      const r = chart.svg.getBoundingClientRect();
      const x = Math.min(W - pad.r, Math.max(pad.l, e.clientX - r.left));
      const t = (x - pad.l) / (W - pad.l - pad.r) * T;
      let p = null; for (const q of game.flow) { if (q.t <= t) p = q; else break; }
      return { x, t, p };
    };
    const show = e => {
      const { x, t, p } = at(e), hov = host.querySelector('.hov'), m = p ? p.m : 0;
      hov.removeAttribute('hidden');
      const ln = hov.querySelector('line'), dot = hov.querySelector('circle');
      ln.setAttribute('x1', x); ln.setAttribute('x2', x);
      dot.setAttribute('cx', x); dot.setAttribute('cy', Y(m));
      let per = 1; for (let i = 0; i < starts.length; i++) if (t >= starts[i]) per = i + 1;
      const sec = Math.max(0, Math.round(perLen(per) - (t - starts[per - 1])));
      const run = p ? p.it.run : [0, 0];
      chart.tip.hidden = false;
      chart.tip.innerHTML = `<small>${perShort(per)} ${clock(sec)}</small><b>${esc(code(0))} ${scoreText(run)} ${esc(code(1))}</b>
        <span class="${m > 0 ? 'px-h' : m < 0 ? 'px-a' : ''}">${m ? esc(code(m > 0 ? 0 : 1)) + ' by ' + Math.abs(m) : 'Tied'}</span>
        ${p ? `<em>${esc(nameOf(p.it.pk))} +${p.it.pts}</em>` : ''}`;
      const w = chart.tip.offsetWidth;
      chart.tip.style.left = Math.min(W - w - 4, Math.max(4, x > W / 2 ? x - w - 12 : x + 12)) + 'px';
    };
    const hide = () => { host.querySelector('.hov').setAttribute('hidden', ''); chart.tip.hidden = true; };
    hit.addEventListener('pointermove', show);
    hit.addEventListener('pointerdown', show);
    hit.addEventListener('pointerleave', hide);
    hit.addEventListener('click', e => {
      const { p } = at(e);
      jump(p ? game.items.indexOf(p.it) : 0);
      if (e.pointerType !== 'mouse') setTimeout(hide, 900);
    });
    queueSync();
  }
  function jump(n) {
    let li = liOf(n);
    if (!li) return;
    if (li.hidden) setFilters({ view: 'all', per: 'all', player: '' }, true);
    keepClear(n, true);
    li.classList.remove('px-flash'); void li.offsetWidth; li.classList.add('px-flash');
  }

  /* ---------------------------- the board follows the reader ---------------------------- */
  let syncQueued = false, lastBoard = '';
  function queueSync() { if (syncQueued || !live()) return; syncQueued = true; requestAnimationFrame(sync); }
  function setNum(el, v) {
    if (!el || el.textContent === String(v)) return;
    el.textContent = v;
    if (!calm()) { el.classList.remove('roll'); void el.offsetWidth; el.classList.add('roll'); }
  }
  function sync() {
    syncQueued = false;
    const bar = $('.px-bar');
    if (!live() || !bar || !D) return;
    const line = bar.getBoundingClientRect().bottom + 12;
    const list = lis().filter(li => !li.hidden);
    let lo = 0, hi = list.length - 1, found = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (list[m].getBoundingClientRect().bottom > line) { found = m; hi = m - 1; } else lo = m + 1; }
    const stuck = bar.getBoundingClientRect().top <= hdr + 1;    // the reader is in the list
    const li = stuck && found >= 0 ? list[found] : null;
    const it = li ? itemOf(li) : null;
    const key = it ? it.i + ':' + it.type : 'final';
    bar.classList.toggle('px-stuck', stuck);
    const upBtn = $('.px-up');
    if (upBtn) upBtn.hidden = $('.px-layout').getBoundingClientRect().top > -1500;
    if (key !== lastBoard) {
      lastBoard = key;
      const run = it ? it.run : G.score;
      setNum(bar.querySelector('[data-px-bd="0"]'), run[0] ?? '');
      setNum(bar.querySelector('[data-px-bd="1"]'), run[1] ?? '');
      [0, 1].forEach(i => bar.querySelector(`[data-px-bd="${i}"]`).classList.toggle('trail', +run[i] < +run[1 - i]));
      bar.querySelector('[data-px-bd="c"]').innerHTML = it ? `<b>${perShort(it.per)}</b>${it.type === 'pend' || it.type === 'gend' ? 'End' : clock(it.sec)}` : 'Final';
    }
    // where the reader is, on the chart; the playing basket wins
    const mark = S.playing >= 0 ? D.items[S.playing] : it;
    if (chart && chart.host.isConnected) {
      const g = chart.host.querySelector('.here');
      if (!g) return;
      if (!mark) { g.setAttribute('hidden', ''); return; }
      g.removeAttribute('hidden');
      g.classList.toggle('playing', S.playing >= 0);
      const x = chart.X(mark.t), y = chart.Y(mark.run[0] - mark.run[1]);
      const ln = g.querySelector('line'), dot = g.querySelector('circle');
      ln.setAttribute('x1', x); ln.setAttribute('x2', x);
      dot.setAttribute('cx', x); dot.setAttribute('cy', y);
    }
  }

  /* ---------------------------- motion ---------------------------- */
  function reveal() {
    if (io) io.disconnect();
    io = null;
    lis().forEach(li => li.classList.remove('px-pre'));
    if (calm() || !('IntersectionObserver' in window)) return;
    io = new IntersectionObserver(es => es.forEach(en => {
      if (!en.isIntersecting) return;
      en.target.classList.remove('px-pre');
      en.target.classList.add('px-in-view');
      io.unobserve(en.target);
    }), { rootMargin: '0px 0px -4% 0px' });
    lis().forEach(li => { if (li.getBoundingClientRect().top > innerHeight) { li.classList.add('px-pre'); io.observe(li); } });
  }
  function countUp() {
    if (calm()) return;
    $$('[data-px-count]').forEach(el => {
      const to = +el.dataset.pxCount, t0 = performance.now();
      const tick = t => { const k = Math.min(1, (t - t0) / 800); el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(tick); };
      el.textContent = 0;
      requestAnimationFrame(tick);
      setTimeout(() => { el.textContent = to; }, 900);   // a hidden tab gets no frames
    });
  }
  // a re-render (the clips or the shot chart arriving) draws a fresh <video>: the one playing goes back in its place
  function keepVideo() {
    const fresh = $('.px-video');
    if (S.playing >= 0 && vid && fresh && vid !== fresh) fresh.replaceWith(vid);
    else vid = fresh;
  }
  function wireVideo() {
    const v = $('.px-video');
    if (!v) return;
    if (!v.dataset.wired) {
      v.dataset.wired = '1';
      const box = () => v.isConnected ? v.closest('.px-player') : null;
      v.addEventListener('ended', () => { if (S.auto && v.isConnected) step(1); });
      v.addEventListener('play', () => { const b = box(); if (!b) return; b.classList.add('rolling'); S.rolling = true; });
      v.addEventListener('pause', () => { const b = box(); if (!b) return; b.classList.remove('rolling'); S.rolling = false; });
      v.addEventListener('timeupdate', () => { if (v.isConnected) S.time = v.currentTime; });
    }
    let sx = null;
    const scr = $('.px-screen');
    scr.addEventListener('touchstart', e => { sx = e.touches[0].clientX; }, { passive: true });
    scr.addEventListener('touchend', e => { if (sx == null || S.playing < 0) return; const dx = e.changedTouches[0].clientX - sx; sx = null; if (Math.abs(dx) > 60) step(dx < 0 ? 1 : -1, 'swipe'); }, { passive: true });
  }
  // after every render (app5_rest.js: afterRender)
  function mount() {
    // on a narrow screen the open tab may be off the side of the row (every tab of a game): bring it into view
    const tab = document.querySelector('.px-tabs a.on'), row = tab && tab.parentNode;
    if (row && row.scrollWidth > row.clientWidth) row.scrollLeft += tab.getBoundingClientRect().left - row.getBoundingClientRect().left - (row.clientWidth - tab.offsetWidth) / 2;
    if (io) { io.disconnect(); io = null; }
    root = document.querySelector('.pbx[data-mid]');
    chart = null;
    if (!root) { S.mid = null; vid = null; return; }
    offsets();
    if (!D) return;
    const fresh = S.fresh;
    S.fresh = false;
    lastBoard = '';
    if (fresh) { root.classList.add('px-fresh'); const el = root; setTimeout(() => el.classList.remove('px-fresh'), 1600); }
    // signed out while a video was up (the page is drawn again): that video stops and is not put back
    if (vidLocked() && S.playing >= 0) {
      if (vid) { vid.pause(); vid.removeAttribute('src'); vid.load(); }
      S.playing = -1; S.list = null; S.time = 0; S.rolling = false;
    }
    keepVideo();
    wireVideo();
    drawChart();
    applyFilters(false);
    if (fresh) { reveal(); if (!S.seen) countUp(); }
    if (S.playing >= 0) play(S.playing, 'restore');
    // the video clips and the shot chart arrive on their own: ask for them, then draw again
    if (typeof pvcLoad === 'function') pvcLoad();
    const cid = G.cid, mid = G.mid;
    if (typeof hasGameShots === 'function' && hasGameShots(cid, mid) && typeof ensureGameShots === 'function') ensureGameShots(mid);
  }
  // the clip index arrived: draw this page again if it has clips
  function clipsArrived() {
    if (live() && G && PVC.idx && (PVC.idx.games || {})[G.mid]) softRoute();
  }

  /* ---------------------------- events ---------------------------- */
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('click', e => {
      if (!live() || !D) return;
      const at = s => e.target.closest && e.target.closest(s);
      let el;
      const pop = $('.px-pop');
      if (pop && !pop.hidden && !at('.px-pick')) { pop.hidden = true; $('[data-px-pick]').setAttribute('aria-expanded', 'false'); }
      if (!root.contains(e.target)) return;
      if ((el = at('[data-px-pick]'))) { pop.hidden = !pop.hidden; el.setAttribute('aria-expanded', String(!pop.hidden)); return; }
      if ((el = at('[data-px-player]'))) { if (pop) { pop.hidden = true; $('[data-px-pick]').setAttribute('aria-expanded', 'false'); } setFilters({ player: el.dataset.pxPlayer }); return; }
      if ((el = at('.px-seg [data-px-view]'))) { setFilters({ view: el.dataset.pxView }); return; }
      if ((el = at('.px-seg [data-px-per]'))) { setFilters({ per: el.dataset.pxPer === 'all' ? 'all' : +el.dataset.pxPer }); return; }
      if ((el = at('[data-px-order]'))) {
        S.newest = !S.newest; el.setAttribute('aria-pressed', S.newest); el.querySelector('span').textContent = S.newest ? 'Latest first' : 'Oldest first';
        const f = $('.px-feed'); f.append(...[...f.children].reverse()); applyFilters(true); reveal(); return;
      }
      if (at('[data-px-up]')) { window.scrollTo({ top: 0, behavior: calm() || scrollY > innerHeight * 3 ? 'auto' : 'smooth' }); return; }
      if (at('[data-px-reset]')) { setFilters({ view: 'all', per: 'all', player: '' }); return; }
      if ((el = at('[data-px-list]'))) { const list = makeList(el.dataset.pxList); if (list.length) { S.list = list; S.time = 0; play(list[0], 'list'); } return; }
      if ((el = at('[data-px-play]'))) { S.list = null; S.time = 0; const n = +el.dataset.pxPlay; if (!playlist().includes(n)) S.list = makeList('all'); play(n, el.closest('.px-feed') ? 'tap' : 'pick'); return; }
      if ((el = at('[data-px-step]'))) { step(+el.dataset.pxStep, 'pick'); return; }
      if (at('[data-px-close]')) { closeVideo(); return; }
      // signed out, only the picture itself asks to sign up: a tap elsewhere on the card does nothing
      if ((el = at('.px-bc')) && !at('a') && !vidShut()) { const t = el.querySelector('[data-px-play]'); if (t) { S.list = null; S.time = 0; play(+t.dataset.pxPlay, 'tap'); } }
    });
    document.addEventListener('change', e => { if (e.target.matches && e.target.matches('[data-px-auto]')) S.auto = e.target.checked; });
    document.addEventListener('keydown', e => {
      if (!live() || !D) return;
      if (e.key === 'Escape') { const pop = $('.px-pop'); if (pop && !pop.hidden) { pop.hidden = true; return; } closeVideo(); return; }
      if (S.playing < 0 || e.altKey || e.ctrlKey || e.metaKey || /^(INPUT|SELECT|TEXTAREA|VIDEO)$/.test(e.target.tagName)) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); step(1, 'auto'); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1, 'auto'); }
    });
    window.addEventListener('scroll', queueSync, { passive: true });
    let rz = 0;
    window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (!live()) return; offsets(); const st = $('.px-stage'); if (st && S.playing < 0) st.style.minHeight = ''; drawChart(); }, 120); });
  }

  return { page, header, mount, clipsArrived, state: S, data: () => D, play, step, jump };
})();
