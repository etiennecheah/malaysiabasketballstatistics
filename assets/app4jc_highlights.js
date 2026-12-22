/* =========================================================================
   Highlights: videos from the SidelineHoopsMY YouTube channel, on the game
   they show (a Highlights tab beside the box score) and on the profiles of the
   players they feature. data/videos.json says which is which; build_site.py
   (load_videos) puts it in DB.videos:

   { g: { <mid>: [[id, title, date], ...] }, p: { <pid>: [...] } }

   The video stays on YouTube and plays inside the page: nothing of it is kept
   on the site. autosync/videos.py picks up new uploads.
   ========================================================================= */
const HL = (() => {
  const V = DB.videos || {}, G = V.g || {}, P = V.p || {};
  const CHANNEL = 'https://www.youtube.com/@SidelineHoops.Malaysia';
  const own = (o, k) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : null);
  const src = (id, play) => 'https://www.youtube-nocookie.com/embed/' + id + '?rel=0&playsinline=1' + (play ? '&autoplay=1' : '');
  const watch = id => 'https://www.youtube.com/watch?v=' + id;
  const frame = (id, title, play) => `<iframe src="${esc(src(id, play))}" title="${esc(title)}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>`;
  const ICON = '<svg viewBox="0 0 24 17" width="20" height="14" aria-hidden="true"><rect width="24" height="17" rx="4" fill="#f03"/><path d="M9.6 12.2V4.8l6.4 3.7z" fill="#fff"/></svg>';
  const card = ([id, title, date], on) => `<button type="button" class="hl-card${on ? ' on' : ''}" data-hl="${esc(id)}" data-title="${esc(title)}" data-date="${esc(fmtDate(date))}" aria-pressed="${on}">
      <span class="hl-thumb"><img src="https://i.ytimg.com/vi/${esc(id)}/mqdefault.jpg" alt="" width="320" height="180" loading="lazy"></span>
      <span class="hl-card-text"><b>${esc(title)}</b><small>${esc(fmtDate(date))}</small></span>
    </button>`;

  /* the first video in the player; where there are more, all of them below it to pick from */
  function view(list) {
    const [id, title, date] = list[0];
    return `<section class="card hl" aria-label="Video">
      <div class="hl-screen">${frame(id, title)}</div>
      <div class="hl-bar">
        <div class="hl-now"><h2 class="hl-title">${esc(title)}</h2>
          <p class="hl-sub"><span class="hl-date">${esc(fmtDate(date))}</span> · <a href="${CHANNEL}" target="_blank" rel="noopener">SidelineHoopsMY</a></p></div>
        <a class="hl-yt" href="${esc(watch(id))}" target="_blank" rel="noopener">${ICON}Watch on YouTube</a>
      </div>
      ${list.length > 1 ? `<div class="hl-list">${list.map((v, i) => card(v, !i)).join('')}</div>` : ''}
    </section>`;
  }

  /* Late files (ratings, the clip index, the account) redraw the page, which would put a playing video back to
     its start. Once one has been started, softRoute (app5_rest.js) leaves the page alone unless the reader acts. */
  let acted = 0;
  ['click', 'change', 'input', 'keydown'].forEach(ev => document.addEventListener(ev, () => { acted = Date.now(); }, true));
  window.addEventListener('blur', () => setTimeout(() => {          // a tap on the player moves the focus into it
    const f = document.activeElement, box = f && f.tagName === 'IFRAME' && f.closest('.hl');
    if (box) box.dataset.on = '1';
  }, 0));
  const watching = () => !!document.querySelector('.hl[data-on]') && Date.now() - acted > 1500;

  // picking another video from the list plays it in the player above
  document.addEventListener('click', e => {
    const b = e.target.closest ? e.target.closest('[data-hl]') : null;
    if (!b) return;
    const box = b.closest('.hl'), id = b.dataset.hl, title = b.dataset.title;
    box.querySelector('.hl-screen').innerHTML = frame(id, title, true);
    box.dataset.on = '1';
    box.querySelector('.hl-title').textContent = title;
    box.querySelector('.hl-date').textContent = b.dataset.date;
    box.querySelector('.hl-yt').href = watch(id);
    box.querySelectorAll('[data-hl]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
    // bring the player back into view if the pick was made from further down (the bars at the top stay put)
    const under = [...document.querySelectorAll('.nav, .pv-tabs')].reduce((low, el) =>
      (getComputedStyle(el).position === 'sticky' ? Math.max(low, el.getBoundingClientRect().bottom) : low), 0);
    const top = box.querySelector('.hl-screen').getBoundingClientRect().top;
    if (top < under) window.scrollBy({ top: top - under - 14, behavior: 'smooth' });
  });

  return { game: mid => own(G, mid), player: pid => own(P, pid), view, watching };
})();

/* the game's Highlights tab: the shared scoreboard, then the video */
function renderMatchHighlights(cid, mid) {
  const list = HL.game(mid);
  if (!list || !matchGame(cid, mid)) return renderBox(cid, mid);
  return `<div class="page gb-page gb-match">${PBX.header(Object.assign(matchInfo(cid, mid), { cid, mid, tab: 'highlights' }))}${HL.view(list)}</div>`;
}
