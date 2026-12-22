/* =========================================================================
   Game preview — #/c/<cid>/preview/<mid>, for a game still to be played:
   both teams' recent results, every meeting on record, three players to watch
   on each side and the season side by side. All of it is worked out here from
   the results and box scores the site already has. The chance at tip-off is
   the Win Probability tab's own starting number (app4zr_wp.js). The box score
   address of a game to be played shows this page too (app5_rest.js); once a
   game is final its preview address shows the box score.
   ========================================================================= */
function hasPreview(g) {
  return !!g && isUpcoming(g) && !!g.h && !!g.a && !HM_TBD(g.h) && !HM_TBD(g.a);
}

const GPV = (() => {
  const RECENT = 5, MEETINGS = 6, WATCH = 3;
  // one side across competitions: the team's name without the squad mark, and the squad
  const KEYS = new Map();
  const who = name => { let k = KEYS.get(name); if (k === undefined) KEYS.set(name, k = teamKey(name) + '#' + (squadNo(name) || '')); return k; };
  const at = g => liveStart(g) || Date.parse((g.date || '2000-01-01') + 'T12:00:00+08:00') || 0;
  const final = g => g.st === 'COMPLETE' && g.hs != null && g.as != null && +g.hs !== +g.as;
  const sameDiv = (a, b) => { const x = compDivision(a), y = compDivision(b); return x.sex === y.sex && x.age === y.age; };
  const name1 = c => c.label || c.name;
  const num = (v, d = 1) => v == null || !isFinite(v) ? '—' : v.toFixed(d);
  const tidOf = (c, team) => (c.teams || []).find(t => TEAMS[t] === team);
  const teamLink = (c, team, html) => { const t = tidOf(c, team); return t ? `<a href="#/c/${c.id}/team/${t}">${html}</a>` : html; };

  // every result of a side before this game, newest first: this competition and others of the same division
  function results(c, g, team) {
    const me = who(team), cut = at(g), out = [];
    COMPS.forEach(x => {
      if (x !== c && !sameDiv(c, x)) return;
      x.games.forEach(m => {
        if (!final(m) || m.mid === g.mid || at(m) >= cut) return;
        const s = who(m.h) === me ? 0 : who(m.a) === me ? 1 : -1;
        if (s < 0) return;
        out.push({ c: x, g: m, side: s, opp: s ? m.h : m.a, pf: +(s ? m.as : m.hs), pa: +(s ? m.hs : m.as) });
      });
    });
    return out.sort((a, b) => at(b.g) - at(a.g));
  }

  /* ---------------- the two teams' season, per game ---------------- */
  const SUMS = ['fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'ast', 'tov', 'stl', 'blk'];
  function seasonOf(c, team, mine) {
    const own = mine.filter(r => r.c === c), scored = own.filter(r => !r.g.ff);
    const sum = { reb: 0 }; SUMS.forEach(k => { sum[k] = 0; });
    let boxed = 0;
    scored.forEach(r => {
      const b = getBox(r.g.mid), nm = r.side ? r.g.a : r.g.h;
      const lines = b && b.p ? b.p.filter(l => l.team === nm) : [];
      if (!lines.length) return;
      boxed++;
      lines.forEach(l => {
        SUMS.forEach(k => { sum[k] += +l[k] || 0; });
        sum.reb += l.oreb != null || l.dreb != null ? (+l.oreb || 0) + (+l.dreb || 0) : +l.reb || 0;
      });
    });
    const avg = (v, n) => n && v ? v / n : null;
    const pts = scored.reduce((s, r) => s + r.pf, 0), opp = scored.reduce((s, r) => s + r.pa, 0), n = scored.length;
    const w = own.filter(r => r.pf > r.pa).length;
    const row = (c.groups || []).length <= 1 ? standTotals(c)[team] : null;
    return {
      gp: own.length, w, l: own.length - w, pos: row && row.pos,
      ppg: n ? pts / n : null, opp: n ? opp / n : null, margin: n ? (pts - opp) / n : null,
      fg: pct(sum.fgm, sum.fga), tp: pct(sum.tpm, sum.tpa), ft: pct(sum.ftm, sum.fta),
      reb: avg(sum.reb, boxed), ast: avg(sum.ast, boxed), tov: avg(sum.tov, boxed), stl: avg(sum.stl, boxed), blk: avg(sum.blk, boxed),
    };
  }
  // [label, key, a lower figure is the better one, how it is written]
  const ROWS = [['Points', 'ppg'], ['Points allowed', 'opp', 1], ['Margin', 'margin', 0, v => v == null ? '—' : sgn(v)],
    ['Field goal %', 'fg'], ['3-point %', 'tp'], ['Free throw %', 'ft'], ['Rebounds', 'reb'], ['Assists', 'ast'],
    ['Turnovers', 'tov', 1], ['Steals', 'stl'], ['Blocks', 'blk']];
  const sgn = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1);
  function compare(g, S) {
    const rows = ROWS.map(([label, k, low, show]) => {
      const v = [S[0][k], S[1][k]];
      if (v[0] == null && v[1] == null) return '';
      // compared as written (one decimal), so "2.2" against "2.2" names no side
      const [x, y] = v.map(n => n == null ? null : Math.round(n * 10));
      const best = x == null || y == null || x === y ? -1 : (x > y) !== !!low ? 0 : 1;
      const top = Math.max(v[0] || 0, v[1] || 0);
      const bar = s => `<span class="gpv-bar ${s ? 'r' : 'l'}">${show || !top ? '' : `<i style="width:${Math.round((v[s] || 0) / top * 100)}%"></i>`}</span>`;
      const fig = s => `<b class="${s ? 'r' : 'l'}${best === s ? ' best' : ''}">${show ? show(v[s]) : num(v[s])}</b>`;
      return `<div class="gpv-row">${fig(0)}${bar(0)}<em>${label}</em>${bar(1)}${fig(1)}</div>`;
    }).join('');
    return `<div class="gpv-row gpv-rowh"><span class="l">${esc(g.h)}</span><em></em><span class="r">${esc(g.a)}</span></div>${rows}`;
  }

  /* ---------------- recent form ---------------- */
  function formColumn(c, g, team, mine) {
    const last = mine.slice(0, RECENT);
    let run = 0;
    while (run < mine.length && (mine[run].pf > mine[run].pa) === (mine[0].pf > mine[0].pa)) run++;
    const streak = run > 1 ? (mine[0].pf > mine[0].pa ? 'Won ' : 'Lost ') + run + ' in a row' : '';
    const squares = last.slice().reverse().map(r => r.pf > r.pa ? '<i class="w">W</i>' : '<i class="l">L</i>').join('');
    const rows = last.map(r => {
      const win = r.pf > r.pa;
      const inner = `<i class="gpv-wl ${win ? 'w' : 'l'}">${win ? 'W' : 'L'}</i>
        <span class="o"><b>${r.side ? 'at' : 'vs'} ${esc(r.opp)}</b><small>${fmtDate(r.g.date)}${r.c === c ? '' : ' · ' + esc(name1(r.c))}</small></span>
        <span class="sc">${r.pf}–${r.pa}</span>`;
      return r.g.box ? `<a class="gpv-game" href="#/c/${r.c.id}/box/${r.g.mid}">${inner}</a>` : `<div class="gpv-game">${inner}</div>`;
    }).join('');
    return `<div class="gpv-col">
      <h3>${crest(team, 26)}<span>${teamLink(c, team, esc(team))}${streak ? `<small>${streak}</small>` : ''}</span><span class="gpv-form" aria-label="Last ${last.length} results, oldest first">${squares}</span></h3>
      ${rows || '<p class="gpv-none">No result on record yet.</p>'}
    </div>`;
  }

  /* ---------------- head to head ---------------- */
  function meetings(c, g, mine) {
    const all = mine.filter(r => who(r.opp) === who(g.a));
    if (!all.length) return { n: 0, html: '<p class="gpv-none">These two have not met in any game on this site.</p>' };
    const hw = all.filter(r => r.pf > r.pa).length, aw = all.length - hw;
    const here = all.filter(r => r.c === c), hh = here.filter(r => r.pf > r.pa).length;
    const rows = all.slice(0, MEETINGS).map(r => {
      const m = r.g, first = +m.hs > +m.as;
      const inner = `<span class="d">${fmtDate(m.date)}<small>${esc(name1(r.c))}</small></span>
        <span class="s"><span class="${first ? 'w' : ''}">${esc(m.h)}</span><b>${m.hs}–${m.as}</b><span class="${first ? '' : 'w'}">${esc(m.a)}</span></span>`;
      return m.box ? `<a class="gpv-meet" href="#/c/${r.c.id}/box/${m.mid}">${inner}</a>` : `<div class="gpv-meet">${inner}</div>`;
    }).join('');
    return {
      n: all.length,
      html: `<div class="gpv-series"><div>${crest(g.h, 40)}<b class="${hw > aw ? 'lead' : ''}">${hw}</b></div>
          <span>${hw === aw ? 'Level' : esc(hw > aw ? g.h : g.a) + ' lead'}${here.length && here.length < all.length ? `<small>This competition: ${hh}–${here.length - hh}</small>` : ''}</span>
          <div><b class="${aw > hw ? 'lead' : ''}">${aw}</b>${crest(g.a, 40)}</div></div>
        ${rows}${all.length > MEETINGS ? `<p class="gpv-none">And ${all.length - MEETINGS} earlier meeting${all.length - MEETINGS > 1 ? 's' : ''}.</p>` : ''}`,
    };
  }

  /* ---------------- players to watch ---------------- */
  const per = (p, k) => (+p[k] || 0) / p.g;
  const worth = p => (p.eff != null ? +p.eff : (+p.pts || 0) + (+p.reb || 0) + (+p.ast || 0)) / p.g;
  const lineOf = (mid, pid) => { const b = getBox(mid); return b && b.p ? b.p.find(l => String(l.pid) === String(pid)) : null; };
  const didPlay = l => !!l && (/[1-9]/.test(String(l.min || '')) || +l.pts > 0 || +l.fga > 0);
  // three a side: the leading scorer first, then the best all-round lines among the rest
  const three = pool => {
    if (!pool.length) return [];
    const scorer = pool.reduce((m, p) => per(p, 'pts') > per(m, 'pts') ? p : m);
    return [scorer, ...pool.filter(p => p !== scorer).sort((a, b) => worth(b) - worth(a) || per(b, 'pts') - per(a, 'pts'))].slice(0, WATCH);
  };
  function picks(c, team, games) {
    let pool = c.players.filter(p => p.team === team && p.g > 0);
    const regular = pool.filter(p => p.g >= Math.max(1, Math.round(games * 0.4)));
    if (regular.length >= WATCH) pool = regular;
    if (pool.length) return { pool, list: three(pool), earlier: false };
    // nobody has played here yet: the listed players, on their latest line in an earlier competition of this division
    pool = ((c.roster || {})[tidOf(c, team)] || []).map(r => {
      const rows = (CAREER[r.pid] || []).filter(x => x.c !== c && x.p.g > 0 && sameDiv(c, x.c))
        .sort((a, b) => String(b.c.end || b.c.start || '').localeCompare(String(a.c.end || a.c.start || '')));
      return rows.length ? Object.assign({}, rows[0].p, { pid: r.pid, from: rows[0].c }) : null;
    }).filter(Boolean);
    return { pool, list: three(pool), earlier: true };
  }
  function playerColumn(c, g, side, team, opp, mine) {
    const { pool, list, earlier } = picks(c, team, mine.filter(r => r.c === c).length);
    const best = k => pool.reduce((m, p) => !m || per(p, k) > per(m, k) ? p : m, null);
    const tops = earlier ? [] : [[best('pts'), 'Top scorer'], [best('reb'), 'Top rebounder'], [best('ast'), 'Top playmaker']];
    const rows = list.map(p => {
      const name = personName(p.pid), bio = ((c.roster || {})[tidOf(c, team)] || []).find(r => r.pid === p.pid) || {};
      const tags = tops.filter(t => t[0] === p).map(t => t[1]);
      // the last three games here against the season: named only when clearly up
      if (!earlier && p.g >= 4) {
        const recent = mine.filter(r => r.c === c).map(r => lineOf(r.g.mid, p.pid)).filter(didPlay).slice(0, 3);
        const hot = recent.length === 3 ? recent.reduce((s, l) => s + (+l.pts || 0), 0) / 3 : 0;
        if (hot >= 10 && hot >= per(p, 'pts') + 4) tags.push(hot.toFixed(1) + ' ppg in last 3');
      }
      let vs = '';
      for (const r of mine) {
        if (who(r.opp) !== who(opp)) continue;
        const l = lineOf(r.g.mid, p.pid);
        if (!didPlay(l)) continue;
        const reb = l.oreb != null || l.dreb != null ? (+l.oreb || 0) + (+l.dreb || 0) : +l.reb || 0;
        vs = `Last time against ${esc(opp)}: <b>${+l.pts || 0} pts, ${reb} reb, ${+l.ast || 0} ast</b> · ${fmtDate(r.g.date)}`;
        break;
      }
      return `<div class="gpv-player">
        ${GBX.face(p.pid, name, side, 'gb-lg')}
        <div class="t"><a class="nm" href="#/p/${p.pid}">${esc(name)}</a>
          <small>${[bio.pos, bio.ht ? bio.ht + ' cm' : '', bio.num != null && bio.num !== '' ? 'No. ' + bio.num : ''].filter(Boolean).map(esc).join(' · ')}</small>
          <div class="gpv-nums">${[['pts', 'PPG'], ['reb', 'RPG'], ['ast', 'APG']].map(([k, l]) => `<div><b>${per(p, k).toFixed(1)}</b><span>${l}</span></div>`).join('')}</div>
          ${tags.length ? `<div class="gpv-tags">${tags.map(t => `<i>${t}</i>`).join('')}</div>` : ''}
          ${earlier ? `<p class="gpv-last">Figures from ${esc(name1(p.from))}</p>` : vs ? `<p class="gpv-last">${vs}</p>` : ''}
        </div></div>`;
    }).join('');
    return `<div class="gpv-col">
      <h3>${crest(team, 26)}<span>${teamLink(c, team, esc(team))}</span></h3>
      ${rows || '<p class="gpv-none">No player figures on record yet.</p>'}
    </div>`;
  }

  /* ---------------- the page ---------------- */
  const card = (title, sub, body) => `<section class="gb-card gpv-card"><header><h2>${title}</h2>${sub ? `<small>${sub}</small>` : ''}</header>${body}</section>`;
  function render(cid, mid) {
    const c = COMP_BY_ID[cid], g = c.games.find(x => x.mid === mid);
    const mine = [results(c, g, g.h), results(c, g, g.a)];
    const S = [seasonOf(c, g.h, mine[0]), seasonOf(c, g.a, mine[1])];
    const teams = [g.h, g.a];
    const s = liveStart(g), round = phaseLabel(c, mid);
    const rec = i => [i ? 'Away' : 'Home', S[i].gp ? S[i].w + '–' + S[i].l : '', S[i].gp && S[i].pos ? ordinal(S[i].pos) : ''].filter(Boolean).join(' · ');
    const side = i => `<div class="gb-ht${i ? ' r' : ''}">${i ? '' : crest(teams[i], 72)}<div><b>${teamLink(c, teams[i], esc(teams[i]))}</b><small>${rec(i)}</small></div>${i ? crest(teams[i], 72) : ''}</div>`;
    // before tip-off the countdown; after it (the data has no result yet) say where the game stands
    const lv = typeof fixtureLive === 'function' ? fixtureLive(g) : null;
    const count = !s ? '' : s > liveNow() ? `<span class="td-cd" data-cdbox="${s}" aria-label="Countdown to tip-off">${hmCdBoxes(s - liveNow())}</span>`
      : `<span class="gpv-late">${lv && lv.d ? (lv.state === 'final' ? 'Final: ' + fmt0(lv.d.teams[0].score) + '–' + fmt0(lv.d.teams[1].score) : 'Live now') : 'Tip-off has passed, result to follow'}</span>`;
    const when = [g.date ? fmtDate(g.date) : '', g.time || '', g.venue || ''].filter(Boolean).map(esc).join(' · ');
    const hero = `<section class="gb-hero gpv-hero">
      <h1 class="sr-only">${esc(g.h)} v ${esc(g.a)}: game preview</h1>
      ${side(0)}
      <div class="gb-hs"><div class="gpv-vs">VS</div>
        <div class="gb-chips2"><span class="gb-chip">Game preview</span>${round ? `<span class="gb-chip gb-chip-r">${esc(round)}</span>` : ''}</div>
        ${when ? `<small>${when}</small>` : ''}
        ${count}
        <div class="gb-hb">${watchLink(mid, 'Watch with live stats', 'm-watch gb-pri')}<button type="button" class="m-watch gpv-share" data-gpvshare>Share</button></div></div>
      ${side(1)}
    </section>`;

    let chance = '';
    if (S[0].gp && S[1].gp) {
      const p = Math.round(wpAt(2400, 0, 0, wpSpread(cid, g)) * 100);
      chance = card('Chance at tip-off', '', `<div class="gpv-pad">
        <div class="gpv-chance"><b>${p}%</b><span class="gpv-split" role="img" aria-label="${esc(g.h)} ${p}%, ${esc(g.a)} ${100 - p}%"><i style="width:${p}%"></i><i style="width:${100 - p}%"></i></span><b>${100 - p}%</b></div>
        <div class="gpv-chance-n"><span>${esc(g.h)}</span><span>${esc(g.a)}</span></div>
        <p class="gpv-hint">An estimate from home court and how far each team has outscored its opponents so far. The Win Probability tab starts from the same number once the game has been played.</p>
      </div>`);
    }
    const h2h = meetings(c, g, mine[0]);
    const form = card('Recent form', 'Last five games', `<div class="gpv-cols">${teams.map((t, i) => formColumn(c, g, t, mine[i])).join('')}</div>`);
    const meet = card('Head to head', h2h.n ? h2h.n + ' meeting' + (h2h.n > 1 ? 's' : '') + ' on record' : '', h2h.html);
    const watch = card('Players to watch', S[0].gp || S[1].gp ? 'Averages in ' + esc(name1(c)) : '', `<div class="gpv-cols">${teams.map((t, i) => playerColumn(c, g, i, t, teams[1 - i], mine[i])).join('')}</div>`);
    const season = S[0].gp || S[1].gp ? card('Season so far', 'Per game in ' + esc(name1(c)), `<div class="gpv-cmp">${compare(g, S)}</div>`) : '';
    const col = wpColors(g);
    return `<div class="page gb-page gpv" style="--gpv-hl:${col[0][0]};--gpv-hd:${col[0][1]};--gpv-al:${col[1][0]};--gpv-ad:${col[1][1]}">
      <div class="crumb"><a href="#/c/${cid}/schedule">Games</a> / ${esc(g.h)} v ${esc(g.a)}</div>
      ${hero}${chance}${form}${meet}${watch}${season}</div>`;
  }

  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-gpvshare]');
    if (!b) return;
    const url = location.href.split('#')[0], title = document.title;
    if (navigator.share) navigator.share({ title, url }).catch(() => {});
    else if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => { const old = b.textContent; b.textContent = 'Link copied'; setTimeout(() => { b.textContent = old; }, 1600); });
  });

  return { render };
})();

function renderPreview(cid, mid) {
  const c = COMP_BY_ID[cid], g = c && c.games.find(x => x.mid === mid);
  // a finished game, or one that does not exist: the box score page says what there is to say
  if (!hasPreview(g)) return renderBox(cid, mid);
  return GPV.render(cid, mid);
}
