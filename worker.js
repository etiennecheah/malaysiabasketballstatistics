// Some addresses the app shows have no file of their own: a player's Clips tab, a game's play-by-play,
// the live screen, a team under a second id. Cloudflare answered them with 404.html, so a shared link had
// no preview and search engines skipped it.
//
// Only a request that matches no file reaches this script (see wrangler.jsonc): every page that has a
// file is served exactly as before. It answers with the nearest page that does exist, status 200, under
// the tab's own title and address, and the app then draws the tab from the address. What it cannot
// answer (a typo, a private page) still gets 404.html.

const PLAYER_TABS = { overview: 'Overview', stats: 'Stats', log: 'Game log', adv: 'Advanced', splits: 'Splits', shots: 'Shot map', clips: 'Clips', report: 'Report', highlights: 'Highlights' };
const GAME_TABS = { preview: 'Preview', box: 'Box Score', pbp: 'Play-by-play', manalysis: 'Team Analysis', shots: 'Shot Chart', postgame: 'Post Game Report', wp: 'Win Probability', highlights: 'Highlights' };
const TEAM_TABS = { overview: 'Overview', results: 'Results', players: 'Players', roster: 'Roster' };
const SCHEDULE_TABS = { results: 'Results', upcoming: 'Upcoming' };
const MBL_TABS = { games: 'Games', standings: 'Standings', leaders: 'Leaders', teams: 'Teams', players: 'Players', records: 'Records', milestones: 'Milestones', analysis: 'Analysis' };

// The browser protections _headers gives the files (build_site.py), for whatever this script answers too:
// no other site may show a page of this one in a frame.
const GUARD = {
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Content-Security-Policy': "frame-ancestors 'self'",
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};
function guarded(res) {
  const headers = new Headers(res.headers);
  for (const k in GUARD) headers.set(k, GUARD[k]);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

export default {
  async fetch(request, env) {
    if (request.method === 'GET' || request.method === 'HEAD') {
      try {
        const res = await answer(request, env);
        if (res) return guarded(res);
      } catch (e) {
        // whatever goes wrong here, the visitor still gets what the static files would have sent
        console.error('no-file address ' + request.url + ': ' + (e && e.message));
      }
    }
    return guarded(await env.ASSETS.fetch(request));
  },
};

const own = (list, key) => Object.prototype.hasOwnProperty.call(list, key);
const decode = s => { try { return decodeURIComponent(s); } catch (e) { return s; } };
const esc = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const meta = (html, name) => { const m = html.match(new RegExp('<meta (?:property|name)="' + name + '" content="([^"]*)"')); return m ? m[1] : ''; };
const setMeta = (html, name, value) => html.replace(new RegExp('(<meta (?:property|name)="' + name + '" content=")[^"]*"'), (m, head) => head + value + '"');
// 'Name — Stats & Career' -> 'Name'
const subject = title => (title.lastIndexOf(' — ') > 0 ? title.slice(0, title.lastIndexOf(' — ')) : title);

let map = null;   // link-map.json (written by prerender.js), read once per running copy of the script
async function linkMap(env, url) {
  if (!map) {
    const r = await env.ASSETS.fetch(new URL('/link-map.json', url));
    if (r.status !== 200) return { games: {}, alias: {}, teams: {}, comps: {} };
    map = await r.json();
  }
  return map;
}

const path = parts => '/' + parts.map(encodeURIComponent).join('/') + '/';

// the page the site has at /a/b/c/, or null
async function page(env, url, parts) {
  const r = await env.ASSETS.fetch(new URL(path(parts), url));
  return r.status === 200 ? r : null;
}

// the address moved: a merged player, a second team id
const moved = (url, parts) => Response.redirect(new URL(path(parts.filter(Boolean)) + url.search, url).href, 301);

// The page `res` under the address that was asked for: `title` turns its title into the new one, `desc`
// (if given) makes a new description from it. Its canonical link still names the page itself, so search
// results keep one entry for it.
async function shown(request, url, res, title, desc) {
  let html = await res.text();
  const was = meta(html, 'og:title'), name = title(was);
  if (desc) { const d = desc(was); html = setMeta(setMeta(html, 'description', d), 'og:description', d); }
  html = html.replace(/<title>[^<]*<\/title>/, () => '<title>' + name + ' | HoopStatsMY</title>');
  // on the site's own address (the page's), whichever host this request came in on
  const address = new URL(url.pathname.replace(/\/*$/, '/'), meta(html, 'og:url') || url).href;
  html = setMeta(setMeta(html, 'og:title', name), 'og:url', esc(address));
  const headers = new Headers(res.headers);
  headers.delete('content-length');
  headers.delete('etag');
  return new Response(request.method === 'HEAD' ? null : html, { status: 200, headers });
}

async function answer(request, env) {
  const url = new URL(request.url);
  const parts = url.pathname.split('/').filter(Boolean).map(decode);
  const [a, b, c, d, e] = parts, n = parts.length;
  // the page at `route` shown under this address, or null when the site has no such page
  const tab = async (route, title) => {
    const res = await page(env, url, route);
    return res && shown(request, url, res, title);
  };
  // a game with no box score (to be played, on now): the schedule, named after the game
  const fixture = async (cid, mid, label) => {
    const { games } = await linkMap(env, url);
    if (!own(games, mid) || String(games[mid][0]) !== String(cid)) return null;
    const res = await page(env, url, ['c', cid, 'schedule']);
    if (!res) return null;
    const teams = esc(games[mid][1] + ' v ' + games[mid][2]);
    return shown(request, url, res, () => teams + ' — ' + label, was => teams + ', ' + subject(was) + '.');
  };

  if (a === 'p' && (n === 2 || (n === 3 && own(PLAYER_TABS, c)))) {
    const res = n === 3 ? await tab(['p', b], t => subject(t) + ' — ' + PLAYER_TABS[c]) : null;
    if (res) return res;
    const { alias } = await linkMap(env, url);   // merged into another record since the link was made
    return own(alias, b) ? moved(url, ['p', alias[b], c]) : null;
  }
  if (a === 'c' && n === 4 && own(GAME_TABS, c)) {
    // a preview whose game has been played has no file any more: on to the box score
    if (c === 'preview' && await page(env, url, ['c', b, 'box', d])) {
      return Response.redirect(new URL(path(['c', b, 'box', d]) + url.search, url).href, 302);
    }
    // the box score of a game to be played is its preview; the other tabs borrow the box score page
    const res = c === 'box' ? await tab(['c', b, 'preview', d], t => t) : await tab(['c', b, 'box', d], t => subject(t) + ' — ' + GAME_TABS[c]);
    return res || fixture(b, d, GAME_TABS[c]);
  }
  if ((a === 'watch' || a === 'live') && n === 2) {
    const { games } = await linkMap(env, url);
    if (!own(games, b)) return null;
    const cid = String(games[b][0]), label = a === 'watch' ? 'Watch' : 'Live';
    return (await tab(['c', cid, 'box', b], t => subject(t) + ' — ' + label)) ||
      (await tab(['c', cid, 'preview', b], t => subject(t) + ' — ' + label)) || fixture(cid, b, label);
  }
  if (a === 'c' && n === 4 && c === 'schedule' && own(SCHEDULE_TABS, d)) {
    return tab(['c', b, 'schedule'], t => subject(t) + ' — ' + SCHEDULE_TABS[d]);
  }
  if (a === 'c' && c === 'team' && (n === 4 || (n === 5 && own(TEAM_TABS, e)))) {
    const res = n === 5 ? await tab(['c', b, 'team', d], t => t + ' · ' + TEAM_TABS[e]) : null;
    if (res) return res;
    // a standings table or a career path may name the club by a second id: send it to the listed one
    const { teams, comps } = await linkMap(env, url);
    const main = own(teams, d) && own(comps, b) ? comps[b].find(t => teams[t] === teams[d]) : null;
    return main && String(main) !== d ? moved(url, ['c', b, 'team', main, e]) : null;
  }
  if (a === 't' && n === 3 && own(TEAM_TABS, c)) return tab(['t', b], t => subject(t) + ' — ' + TEAM_TABS[c]);
  if (a === 'mbl' && n === 2 && own(MBL_TABS, b)) return tab(['mbl'], t => t + ' · ' + MBL_TABS[b]);
  if (a === 'help' && n === 3) return tab(['help', b], t => t);
  if (a === 'compare' && (n === 2 || n === 3)) {
    if (b === 'lineups') return n === 3 ? tab(['compare', 'lineups'], t => t) : null;
    const names = [];   // 'A vs B', from the two players' own pages
    for (const pid of parts.slice(1)) {
      const res = await page(env, url, ['p', pid]);
      if (!res) return null;
      names.push(subject(meta(await res.text(), 'og:title')));
    }
    return tab(['compare'], () => names.join(' vs ') + ' — Compare');
  }
  return null;
}
