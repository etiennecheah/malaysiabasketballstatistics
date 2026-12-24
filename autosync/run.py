#!/usr/bin/env python3
"""The watcher. One run of the `sync` workflow does, in order:

  1. If the published site was built from other inputs than the repository holds now
     (new code, new data, a bundle unpacked from inbox/), rebuild it and publish.
  2. Otherwise look at the fixture list. With a game near or under way it stays on.
     From an hour after tip-off it asks the live feed about each game every half minute,
     and the competition's schedule page every 90 seconds. When the feed says a game has
     ended it publishes that game from the feed at once: score, box score, play-by-play
     (a "quick" pass, sync.py). About ten minutes later it reads the source's own box
     score, standings, leaders and season lines, and reads the box score again 20 minutes,
     3 hours and a day after the game for the source's corrections. Every change is built,
     checked, committed and published. With nothing on, it ends within seconds.
  3. It tells the workflow whether to publish (deploy), whether to start a fresh run to
     keep watching (again) and whether something failed (fail).

Nothing is committed or published unless every check passes; a failure leaves both the
repository and the live site as they were.
"""
import datetime, hashlib, json, os, re, shutil, subprocess, sys, time, traceback, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
sys.path.insert(0, ROOT)
from store import Store, Gate, tipoff, tip, done, MYT   # noqa: E402

SITE = json.load(open(os.path.join(ROOT, 'data', 'site_config.json')))['url'].rstrip('/') + '/'
STATE = os.path.join(HERE, 'state.json')
OUT = os.path.join(ROOT, '_site')
BUILD = ['build_data.py', 'build_lineups.py', 'build_bpm.py', 'build_pbp.py', 'build_stats.py', 'build_shots.py', 'build_report.py', 'build_postgame.py', 'build_site.py']

HOLD_BEFORE = 14 * 3600      # a run that starts this close to tip-off stays on. GitHub starts the scheduled
                             # runs only every few hours, so during a tournament a run is kept alive across
                             # the night (each hands over to a fresh one when its time budget runs out)
                             # rather than hoping the timer fires before the first game of the day
RETRY_HOLD = 45 * 60         # a competition whose failed sync is due again this soon keeps the run on
POLL_FROM = 60 * 60          # no game ends sooner than an hour after tip-off
POLL_UNTIL = 4.5 * 3600      # after that it is "overdue" and looked at every half hour
OVERDUE_FOR = 48 * 3600
POLL_EVERY = 90
RECHECK_AFTER = (20 * 60, 3 * 3600, 24 * 3600)   # when a finished game is read again for the source's corrections
OVERDUE_EVERY = 25 * 60
RECENT = 3 * 86400           # a competition stays in the daily pass this long after its last game
SHOTS_EVERY = 3600          # a finished competition still missing shot charts is visited this often
DAILY_HOUR = 4               # the daily pass runs after 04:00 Malaysia time
BUDGET = int(os.environ.get('WATCH_SECONDS', 5 * 3600 + 600))
T0 = time.time()


def log(*a):
    print(datetime.datetime.now(MYT).strftime('%H:%M:%S'), *a, flush=True)


def sh(*cmd, check=True, cwd=ROOT, timeout=900):
    r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=timeout)
    if check and r.returncode:
        raise RuntimeError('%s\n%s' % (' '.join(cmd), (r.stdout + r.stderr)[-2500:]))
    return r.stdout.strip()


def output(**kw):
    p = os.environ.get('GITHUB_OUTPUT')
    for k, v in kw.items():
        log('output %s=%s' % (k, v))
        if p:
            with open(p, 'a') as f:
                f.write('%s=%s\n' % (k, v))


# ---- state -------------------------------------------------------------------------
def load_state():
    s = json.load(open(STATE)) if os.path.exists(STATE) else {}
    for k in ('pending', 'daily', 'fail', 'lines_retry', 'overdue_at', 'full', 'shots_at', 'recheck'):
        s.setdefault(k, {})
    s.setdefault('log', [])
    s['recheck'] = {m: r for m, r in s['recheck'].items() if r['at'] and time.time() - r['at'][-1] < 2 * 86400}
    return s


def save_state(s):
    s['log'] = s['log'][-40:]
    with open(STATE, 'w') as f:
        json.dump(s, f, indent=1, sort_keys=True)
        f.write('\n')


def event(s, text):
    log(text)
    s['log'].append(datetime.datetime.now(MYT).strftime('%Y-%m-%d %H:%M') + '  ' + text)


# ---- what is due --------------------------------------------------------------------
def open_comps(st=None):
    """Competitions still being played although every listed fixture is finished
    (data/open_comps.json): the organiser has not published the next games yet."""
    p = os.path.join(ROOT, 'data', 'open_comps.json')
    d = json.load(open(p)) if os.path.exists(p) else {}
    out = {k for k in d if not k.startswith('_')}
    if st is not None:            # an entry that names its final is over once that game is finished
        for k in list(out):
            fin = d[k].get('final') if isinstance(d[k], dict) else None
            c = next((c for c in st.bb['comps'] if c['id'] == k), None)
            if fin and c and any(g[0] == fin and g[1] == 'COMPLETE' for g in c['games']):
                out.discard(k)
    return out


def peek_slot(now):
    """Such a competition's schedule page is looked at for new fixtures every half hour, all day:
    organisers post a final or a play-off game a couple of hours before tip-off (the 2026 Agong Cup
    finals appeared around noon for 14:00 and 16:00), so a two-hourly look missed the start.
    Returns the number of the current half-hour slot."""
    return int(now // 1800)


def open_fixtures(st, c):
    return [g for g in c['games'] if g[1] != 'COMPLETE' and g[0] not in st.not_played]


def plan(st, state, now):
    """Which competitions need looking at now, and whether this run should stay on."""
    today = datetime.datetime.fromtimestamp(now, MYT)
    P = dict(due=[], overdue=[], daily=[], peek=[], shots=[], hold=False, next=None)
    more = open_comps(st)
    for c in st.bb['comps']:
        cid = c['id']
        opens = open_fixtures(st, c)
        if cid in more and not opens:
            P['peek'].append(cid)
        if cid in st.shot_comps and shots_missing(st, c):
            # a competition added to data/shot_comps.json after its games were played: the catch-up
            # pass in main() reads its charts a batch at a time (sync.SHOTS_BATCH), until none is missing
            P['shots'].append(cid)
        tips = [t for t in (tip(g) for g in opens) if t]
        if any(t + POLL_FROM <= now <= t + POLL_UNTIL for t in tips):
            P['due'].append(cid)
        if any(t - HOLD_BEFORE <= now <= t + POLL_UNTIL for t in tips):
            P['hold'] = True
        if any(t + POLL_UNTIL < now <= t + OVERDUE_FOR for t in tips):
            P['overdue'].append(cid)
        if not c['games']:
            # a competition added with its teams and rosters but no fixtures yet: the first
            # pass reads everything the source has (fixtures, every box score and play-by-play,
            # standings, leaders, season lines), whatever the date and however old the event
            # a failed first import is tried again when its back-off ends (or right after a bundle
            # is unpacked, which sets that to now), not only the next day: the daily mark is set
            # before the build, so a build that failed would otherwise wait until tomorrow
            f = state['fail'].get(cid)
            if state['daily'].get(cid) != today.strftime('%Y-%m-%d') or (f and f.get('next', 0) <= now):
                P['daily'].append(cid)
            continue
        last = max([t for t in (tip(g) for g in c['games'] if g[1] == 'COMPLETE') if t] or [0])
        if (opens or cid in more or now - last < RECENT) and today.hour >= DAILY_HOUR and \
                state['daily'].get(cid) != today.strftime('%Y-%m-%d'):
            # the old competitions whose only open fixtures the source never finished are not in here:
            # open_fixtures() leaves out everything listed in not_played.json
            P['daily'].append(cid)
    for mid, p in state['pending'].items():
        if now - p['since'] < 3 * 3600:
            P['hold'] = True
    for r in state['recheck'].values():
        # one due soon keeps the run on; one further off is left to the next scheduled run, and so is
        # one that has kept failing for hours
        if r['at'] and -6 * 3600 < r['at'][0] - now < 3600:
            P['hold'] = True
    for key, f in state['fail'].items():
        if key != 'build' and f.get('next', 0) - now < RETRY_HOLD and (key in more or any(
                open_fixtures(st, c) for c in st.bb['comps'] if c['id'] == key)):
            P['hold'] = True
    return P


def shots_missing(st, c):
    return any(g[1] == 'COMPLETE' and g[0] in st.boxes and g[0] not in st.not_played and not st.has_shots(g[0])
               for g in c['games'])


def just_ended(st, cids, now):
    """The competitions among `cids` with a game under way that the live feed has just finished: one
    small request per game (the feed answers in under a second)."""
    import source, livestats
    out = []
    for cid in cids:
        for g in open_fixtures(st, st.comp(cid)):
            t = tip(g)
            if t and t + POLL_FROM <= now <= t + POLL_UNTIL:
                d = livestats.load(g[0], lambda u: source.get(u, tries=1, timeout=10))
                if d and livestats.ended(d):
                    out.append(cid)
                    break
    return out


def recheck_due(state, cid, now):
    return [m for m, r in state['recheck'].items() if r['cid'] == cid and r['at'] and now >= r['at'][0]]


def note_recheck(state, st, cid, res, read_again, now):
    """A game that has just finished is read again later; one just read again drops that time."""
    for m in read_again:
        r = state['recheck'].get(m)
        if r:
            r['at'] = [t for t in r['at'] if t > now]
    games = {g[0]: g for g in st.comp(cid)['games']}
    for m in res['new_games']:
        t = tip(games[m])
        if m not in state['recheck'] and t and now - t < 86400:        # not for old games an import brings in
            state['recheck'][m] = {'cid': cid, 'at': [now + a for a in RECHECK_AFTER]}
    for m in [m for m, r in state['recheck'].items() if not r['at'] or now - r['at'][-1] > 2 * 86400]:
        state['recheck'].pop(m)


def pending_due(state, cid, now):
    box = [m for m, p in state['pending'].items() if p['cid'] == cid and p['kind'] == 'box' and now >= p['next']]
    pbp = [m for m, p in state['pending'].items() if p['cid'] == cid and p['kind'] == 'pbp' and now >= p['next']]
    return box, pbp


def note_pending(state, cid, res, now, lines=True):
    """`lines` False: a quick pass, which reads no season lines and so leaves their retry waiting."""
    for kind, key in (('box', 'box_missing'), ('pbp', 'pbp_missing')):
        for m in res[key]:
            p = state['pending'].setdefault(m, {'cid': cid, 'kind': kind, 'since': now})
            # a game missing both waits as 'box': retrying its box score reads its play-by-play too,
            # while a 'pbp' retry never asks for the box score again
            if kind == 'box' or m not in res['box_missing']:
                p['kind'] = kind
            age = now - p['since']
            p['next'] = now + (600 if age < 3 * 3600 else 3600 if age < 48 * 3600 else 86400)
    # a game whose box score is still missing (or held from the live feed) keeps waiting as 'box',
    # whatever else came in for it: finding its play-by-play must not end the wait for its box score
    for m in res['new_games']:
        if m in state['pending'] and state['pending'][m]['kind'] == 'box' and m not in res['pbp_missing'] \
                and m not in res['box_missing']:
            state['pending'].pop(m)
    for m in res['pbp_found'] + res.get('pbp_kept', []):
        if m not in res['box_missing']:
            state['pending'].pop(m, None)
    for m in [m for m, p in state['pending'].items() if now - p['since'] > 7 * 86400]:
        state['pending'].pop(m)
    if not lines:
        return
    if res['lines_failed']:
        n = state['lines_retry'].get(cid, {}).get('n', 0) + 1
        if n > 6:                                   # the daily pass re-reads every line anyway
            state['lines_retry'].pop(cid, None)
        else:
            state['lines_retry'][cid] = {'pids': res['lines_failed'], 'n': n, 'next': now + 600 * n}
    else:
        state['lines_retry'].pop(cid, None)


# ---- build, check, publish ------------------------------------------------------------
def pip_deps():
    try:
        import numpy, bs4, html5lib   # noqa: F401
        return
    except ImportError:
        pass
    pkgs = ['numpy', 'beautifulsoup4', 'html5lib']
    r = subprocess.run([sys.executable, '-m', 'pip', 'install', '-q'] + pkgs, capture_output=True, text=True)
    if r.returncode:
        sh(sys.executable, '-m', 'pip', 'install', '-q', '--break-system-packages', *pkgs)
    import site, importlib
    for p in site.getsitepackages() + [site.getusersitepackages()]:    # a user install made just now is not on the path yet
        if p not in sys.path:
            sys.path.append(p)
    importlib.invalidate_caches()


def fingerprint():
    """What the site is built from: every tracked file under assets/ and data/ plus the build scripts."""
    sh('git', 'add', '-A', 'data', 'assets')
    ls = sh('git', 'ls-files', '-s', '--', 'assets', 'data', '*.py', 'prerender.js', 'worker.js', 'wrangler.jsonc')
    return hashlib.sha256(ls.encode()).hexdigest()[:20]


def published():
    try:
        req = urllib.request.Request(SITE + 'build.json?t=%d' % time.time(), headers={'User-Agent': 'HoopStatsMY-sync/1.0'})
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.load(r)
    except Exception as e:           # no build.json yet, or the site is unreachable: build to be safe
        log('published build.json not readable: %s' % e)
        return None


KEEP_FOR = 86400              # an old build's app and data files stay on the site this long after a newer build
KEEP_NAME = re.compile(r'[a-z][a-z-]*\.[0-9a-f]{10}\.(?:js|css)$')


def fetch(url, timeout=60):
    req = urllib.request.Request(url, headers={'User-Agent': 'HoopStatsMY-sync/1.0'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        if r.status != 200:
            raise RuntimeError('%s answered %d' % (url, r.status))
        return r.read()


def keep_old_assets():
    """Every deploy replaces all of the site's files, so the app and data files of the build before
    (assets/app.<hash>.js, db.<hash>.js, the box score files...) vanished the moment a new build went
    live: up to twenty times on a tournament day, and always while games are on. A phone that had the
    page but not yet its 2-6 MB of scripts, or a tab opened earlier, then asked for a file that was
    gone: the app never started (or a page waited for its box scores for ever) and the visitor saw the
    frozen copy the server drew ("Next game", no live score) until a lucky refresh.
    So each build also carries the files of the builds of the last day, fetched from the live
    site and listed, with the time each was last current, in assets/keep.json."""
    adir = os.path.join(OUT, 'assets')
    now = int(time.time())
    keep = {f: now for f in os.listdir(adir) if KEEP_NAME.match(f)}
    try:
        old = json.loads(fetch(SITE + 'assets/keep.json?t=%d' % now, 30))
    except Exception as e:
        # the first build with this list: take the live build's files from its home page and db file
        log("assets/keep.json not readable (%s): reading the live build's files from its page" % e)
        old = {}
        try:
            html = fetch(SITE + '?t=%d' % now, 30).decode('utf-8', 'replace')
            names = set(re.findall(r'/assets/([a-z][a-z-]*\.[0-9a-f]{10}\.(?:js|css))', html))
            for n in [x for x in names if x.startswith('db.')]:
                names |= set(re.findall(r'/assets/(db-[a-z]+\.[0-9a-f]{10}\.js)', fetch(SITE + 'assets/' + n).decode('utf-8', 'replace')))
            old = {n: now for n in names}
        except Exception as e2:
            log("live build's files not readable: %s" % e2)
    carried, size = 0, 0
    for f, t in sorted(old.items()):
        if f in keep or not KEEP_NAME.match(f) or not isinstance(t, (int, float)) or now - t > KEEP_FOR:
            continue
        try:
            b = fetch(SITE + 'assets/' + f)
        except Exception as e:
            log('old file %s not carried: %s' % (f, e))
            continue
        with open(os.path.join(adir, f), 'wb') as o:
            o.write(b)
        keep[f] = int(t)
        carried += 1
        size += len(b)
    with open(os.path.join(adir, 'keep.json'), 'w') as o:
        json.dump(keep, o, sort_keys=True)
    log('kept %d files of earlier builds (%.1f MB) for pages still loading them' % (carried, size / 1e6))


def build(fp, why):
    pip_deps()
    t = time.time()
    for s in BUILD:
        sh(sys.executable, s, timeout=1200)
    shutil.rmtree(OUT, ignore_errors=True)
    # public/ (build_site.py): a page per player, competition, team and box score, the app and its data
    shutil.copytree(os.path.join(ROOT, 'public'), OUT)
    shutil.copytree(os.path.join(ROOT, 'pbp'), os.path.join(OUT, 'pbp'))
    shutil.copytree(os.path.join(ROOT, 'stats'), os.path.join(OUT, 'stats'), dirs_exist_ok=True)   # data, beside the Stats pages
    json.dump({'inputs': fp, 'built': datetime.datetime.now(MYT).strftime('%Y-%m-%d %H:%M MYT'), 'why': why,
               'commit': sh('git', 'rev-parse', 'HEAD', check=False)},
              open(os.path.join(OUT, 'build.json'), 'w'))
    if os.environ.get('GITHUB_ACTIONS'):
        keep_old_assets()
    n = sum(len(f) for _, _, f in os.walk(OUT))
    size = sum(os.path.getsize(os.path.join(d, x)) for d, _, f in os.walk(OUT) for x in f)
    log('built in %ds: %d files, %.0f MB' % (time.time() - t, n, size / 1e6))


def smoke_env():
    """The page check's browser library, installed once."""
    env = dict(os.environ)
    mods = os.path.join(os.environ.get('RUNNER_TEMP', '/tmp'), 'smoke')
    if 'NODE_PATH' not in env:
        if not os.path.exists(os.path.join(mods, 'node_modules', 'playwright-core')):
            os.makedirs(mods, exist_ok=True)
            sh('npm', 'install', '--no-save', '--no-audit', '--no-fund', '--prefix', mods, 'playwright-core', timeout=300)
        env['NODE_PATH'] = os.path.join(mods, 'node_modules')
    return env


def smoke(games=()):
    """Open the built page in a real browser: no script errors, Home and Games render,
    and each newly synced game shows its final score on its box score page."""
    env = smoke_env()
    r = subprocess.run(['node', os.path.join(HERE, 'smoke.js'), OUT] + list(games),
                       cwd=ROOT, env=env, capture_output=True, text=True, timeout=300)
    log(r.stdout.strip())
    if r.returncode:
        raise RuntimeError('page check failed\n' + (r.stdout + r.stderr)[-2500:])


def remote_head():
    out = sh('git', 'ls-remote', 'origin', 'refs/heads/main', check=False)
    return out.split()[0] if out else None


def commit(msg, paths):
    """True when what there was to commit is on main. False when the push stays refused: someone
    else committed meanwhile and the two do not fit together."""
    sh('git', 'config', 'user.name', 'github-actions[bot]')
    sh('git', 'config', 'user.email', '41898282+github-actions[bot]@users.noreply.github.com')
    sh('git', 'add', '-A', *paths)
    if not sh('git', 'status', '--porcelain', '--', *paths):
        return True
    sh('git', 'commit', '-q', '-m', msg)
    try:
        sh('git', 'push', '-q', 'origin', 'HEAD:main')
        return True
    except RuntimeError as e:
        log('push refused, putting this commit on top of the new ones: %s' % str(e).strip().splitlines()[-1])
    try:
        sh('git', 'pull', '-q', '--rebase', '--autostash', 'origin', 'main')
        sh('git', 'push', '-q', 'origin', 'HEAD:main')
        return True
    except RuntimeError as e:
        log('still refused: %s' % str(e).strip().splitlines()[-1])
        sh('git', 'rebase', '--abort', check=False)
        return False


def fail_note(state, key, msg, now, soft=False):
    """Record a failure and back off. soft = the source did not answer (try again soon);
    otherwise a check failed (try again later and later). True when the run should be
    marked failed, which is what makes GitHub send an email."""
    f = state['fail'].setdefault(key, {'n': 0})
    f['n'] += 1
    f['last'] = now
    f['msg'] = str(msg)[:600]
    f['next'] = now + (min(600, 60 * f['n']) if soft else min(6 * 3600, 300 * 2 ** min(f['n'], 7)))
    event(state, 'FAILED %s (%d): %s' % (key, f['n'], str(msg).splitlines()[0][:200]))
    return f['n'] == 5 if soft else (f['n'] == 1 or f['n'] % 12 == 0)


def full_lines_due(st, state, cid, now):
    """Every player's season line is re-read once after the latest game (the source corrects
    statistics afterwards) and otherwise once a week."""
    c = st.comp(cid)
    last = max([t for t in (tip(g) for g in c['games'] if g[1] == 'COMPLETE') if t] or [0])
    got = state['full'].get(cid, 0)
    return got < last + POLL_FROM or now - got > 7 * 86400


# ---- the run --------------------------------------------------------------------------
def main():
    state = load_state()
    head = sh('git', 'rev-parse', 'HEAD')
    if sh('git', 'log', '-1', '--format=%s', check=False) == 'unpack inbox bundle':
        # new code or data was just uploaded, often to fix exactly what failed: try those again now
        # instead of waiting out their back-off
        for key, f in state['fail'].items():
            if key != 'build':
                f['next'] = 0
    # new uploads on the YouTube channel go into data/videos.json first, so that the fingerprint sees them
    try:
        import videos
        videos.refresh(log)
    except Exception as e:           # never a reason to stop the sync
        log('videos: %s' % e)
    fp = fingerprint()
    force = os.environ.get('FORCE') == 'true'
    built = os.environ.get('BUILT') or ''
    failed = False

    # 1. is the published site behind the repository?
    pub = None if force else ({'inputs': built} if built else published())
    just = state.get('built') or {}
    if not force and (pub or {}).get('inputs') != fp and just.get('fp') == fp and time.time() - just.get('at', 0) < 1800:
        log('these inputs were built %d min ago: the publish is still on its way' % ((time.time() - just['at']) / 60))
        pub = {'inputs': fp}
    if force or pub is None or pub.get('inputs') != fp:
        f = state['fail'].get('build')
        if f and f.get('fp') == fp and not force:
            log('these inputs already failed to build: waiting for a change')
        else:
            try:
                build(fp, 'forced' if force else 'inputs changed' if pub else 'first build')
                smoke()
                state['fail'].pop('build', None)
                state['built'] = {'fp': fp, 'at': time.time()}
                save_state(state)
                commit('sync state', ['autosync/state.json'])
                output(deploy='true', again='true', built=fp, fail='false')
                return
            except Exception as e:
                failed = fail_note(state, 'build', e, time.time())
                state['fail']['build']['fp'] = fp
                print(str(e), file=sys.stderr)
                save_state(state)
                commit('sync state', ['autosync/state.json'])
                output(deploy='false', again='false', fail='true' if failed else 'false')
                return

    # 2. watch
    st = Store()
    # box scores a hand check found on the source but an import did not get (data/add_comps.json
    # "recheck_box"): queued once as missing boxes, so the ordinary retry reads them
    rc = state.setdefault('rechecked', {})
    queued_recheck = False
    for cid, mids in st.recheck_box.items():
        for m in mids:
            if m not in st.boxes and m not in state['pending'] and m not in rc:
                state['pending'][m] = {'cid': cid, 'kind': 'box', 'since': time.time() - 3 * 3600 - 1, 'next': time.time()}
                rc[m] = cid
                log('box score of %s queued for another try' % m)
                queued_recheck = True
    last_poll, peeked, again, dirty = {}, {}, False, queued_recheck
    ready = False
    while True:
        now = time.time()
        P = plan(st, state, now)
        ended = []
        if P['due']:
            try:
                pip_deps()
                if not ready:                        # install what a publish needs while the game is still on
                    ready = True
                    smoke_env()
                ended = just_ended(st, [c for c in P['due']
                                        if now >= state['fail'].get('quick:' + c, {}).get('next', 0)], now)
            except Exception as e:                   # the ordinary polls below still run
                log('live feed: %s' % e)
        todo = []                                   # (cid, kind)
        for cid in P['due']:
            if now - last_poll.get(cid, 0) >= POLL_EVERY:
                todo.append((cid, 'due'))
        for cid in P['overdue']:
            if cid not in P['due'] and now - max(last_poll.get(cid, 0), state['overdue_at'].get(cid, 0)) >= OVERDUE_EVERY:
                todo.append((cid, 'overdue'))
        slot = peek_slot(now)
        for cid in P['peek']:
            if slot is not None and peeked.get(cid) != slot and not any(t[0] == cid for t in todo):
                todo.append((cid, 'peek'))
                peeked[cid] = slot
        for cid in P['daily']:
            todo = [t for t in todo if t[0] != cid] + [(cid, 'daily')]
        for cid in P['shots']:
            if not any(t[0] == cid for t in todo) and now - state['shots_at'].get(cid, 0) >= SHOTS_EVERY:
                todo.append((cid, 'shots'))
        for cid in {p['cid'] for p in state['pending'].values() if now >= p['next']} | \
                {k for k, v in state['lines_retry'].items() if now >= v['next']}:
            if not any(t[0] == cid for t in todo) and now - last_poll.get(cid, 0) >= 600:
                todo.append((cid, 'retry'))
        for cid in {r['cid'] for r in state['recheck'].values() if r['at'] and now >= r['at'][0]}:
            if not any(t[0] == cid for t in todo):
                todo.append((cid, 'recheck'))
        todo = [(cid, 'quick') for cid in ended] + todo      # a game just over goes first

        for cid, kind in todo:
            if kind == 'shots':                      # the catch-up pass below takes these, all in one build
                continue
            fast = kind == 'quick'
            key = 'quick:' + cid if fast else cid    # a quick pass that fails must not hold up the ordinary one
            f = state['fail'].get(key)
            if f and now < f.get('next', 0):
                continue
            if not fast:
                last_poll[cid] = now
            c = st.comp(cid)
            pip_deps()
            import sync
            rb, rp = ([], []) if fast else pending_due(state, cid, now)
            rc = [] if fast else recheck_due(state, cid, now)
            full = kind == 'daily' and full_lines_due(st, state, cid, now)
            try:
                res = sync.sync_comp(st, cid, lines='all' if full else 'new', force=(kind == 'daily'), now=now,
                                     retry_box=rb, retry_pbp=rp,
                                     extra_pids=() if fast else state['lines_retry'].get(cid, {}).get('pids', ()),
                                     log=log, quick=fast, recheck=rc,
                                     # while the feed is watched, a slow schedule page may not hold the loop up
                                     sched_fetch=(lambda u: sync.source.get(u, tries=1, timeout=30)) if P['due'] else None,
                                     may_quick=now >= state['fail'].get('quick:' + cid, {}).get('next', 0))
            except (Gate, sync.source.SourceError) as e:
                failed = fail_note(state, key, e, now, soft=isinstance(e, sync.source.SourceError)) or failed
                dirty = True
                st = Store()                         # drop whatever was half applied in memory
                continue
            except Exception as e:                   # a run that dies starts no successor: note it, keep watching
                traceback.print_exc()
                failed = fail_note(state, key, '%s: %s' % (type(e).__name__, e), now) or failed
                dirty = True
                st = Store()
                continue
            if key in state['fail']:
                state['fail'].pop(key)
                dirty = True
            if full and not res['lines_failed']:
                state['full'][cid] = now
            if kind == 'overdue':
                state['overdue_at'][cid] = now
            if kind == 'daily':
                state['daily'][cid] = datetime.datetime.fromtimestamp(now, MYT).strftime('%Y-%m-%d')
                dirty = True
            before = json.dumps([state['pending'], state['lines_retry'], state['recheck']], sort_keys=True)
            note_pending(state, cid, res, now, lines=not res['quick'])
            note_recheck(state, st, cid, res, rc, now)
            dirty = dirty or before != json.dumps([state['pending'], state['lines_retry'], state['recheck']], sort_keys=True)
            if not res['changed']:
                if kind not in ('due', 'peek', 'quick'):
                    log('%s %s: nothing new' % (kind, c['name']))
                continue

            # ---- something changed: write, rebuild, check, commit, publish
            games = {g[0]: g for g in c['games']}
            what = []
            for m in res['new_games']:
                g = games[m]
                what.append('%s %s-%s %s' % (g[4], g[5], g[7], g[6]))
            for m in res['corrected']:
                g = games[m]
                what.append('correction to %s %s-%s %s' % (g[4], g[5], g[7], g[6]))
            for m in res['pbp_found']:
                if m not in res['new_games'] and m not in res['corrected']:
                    what.append('play-by-play of %s v %s' % (games[m][4], games[m][6]))
            if res.get('shots_found'):
                what.append('shot charts of %d game%s' % (len(res['shots_found']), '' if len(res['shots_found']) == 1 else 's'))
            if not what:
                what.append('fixtures, standings or season lines updated')
            msg = 'sync: %s — %s' % (c['name'], '; '.join(what))
            if remote_head() not in (None, head):
                log('the repository moved on while syncing: a fresh run starts over on the new version')
                output(deploy='false', again='true', fail='true' if failed else 'false')
                return
            try:
                st.save()
                fp2 = fingerprint()
                build(fp2, msg)
                smoke(['%s:%s' % (cid, m) for m in res['new_games'] + res['corrected']])
            except Exception as e:
                sh('git', 'reset', '-q', check=False)                    # unstage
                sh('git', 'checkout', '--', 'data', check=False)         # the three data files as committed
                for folder, mids in (('pbp_raw', res['pbp_found']), ('shots', res.get('shots_found', []))):
                    for m in mids:                                       # and the play-by-play and shot files just written
                        if not sh('git', 'ls-files', '--', 'data/%s/%s.json' % (folder, m), check=False):
                            try:
                                os.remove(os.path.join(ROOT, 'data', folder, m + '.json'))
                            except OSError:
                                pass
                failed = fail_note(state, 'quick:' + cid if res['quick'] else cid, e, now) or failed
                print(str(e), file=sys.stderr)
                save_state(state)
                commit('sync state', ['autosync/state.json'])
                output(deploy='false', again='true', fail='true' if failed else 'false')
                return
            state['fail'].pop('quick:' + cid if res['quick'] else cid, None)
            state['built'] = {'fp': fp2, 'at': time.time()}
            event(state, msg + ('' if not res['notes'] else '  [' + '; '.join(res['notes']) + ']'))
            save_state(state)
            if not commit(msg, ['data', 'autosync/state.json']):
                output(deploy='false', again='true', fail='true' if failed else 'false')
                return
            output(deploy='true', again='true', built=fp2, fail='true' if failed else 'false')
            return

        # ---- shot chart catch-up: competitions put on data/shot_comps.json after their games were
        # played. Only when nothing else changed this time round. One pass reads up to
        # sync.SHOTS_BATCH chart pages across all the competitions waiting (sync.shots_only: the
        # charts only, each checked against its box score), then one build and one commit; the
        # fresh run that follows takes the next batch.
        waiting = [cid for cid, kind in todo if kind == 'shots']
        if waiting and not P['due'] and now >= state['fail'].get('shots', {}).get('next', 0):   # never while a game is being followed
            pip_deps()
            import sync
            left, found, notes = sync.SHOTS_BATCH, [], []
            for cid in waiting:
                if left <= 0:
                    break
                try:
                    r = sync.shots_only(st, cid, limit=left, now=now, log=log)
                except Exception as e:               # one competition's trouble must not stop the others
                    log('shots %s: %s' % (cid, e))
                    continue
                if r['read'] < left:                 # it got every page it wanted: what is left failed, so it waits an hour
                    state['shots_at'][cid] = now     # (one cut short by the batch limit goes on in the next run)
                    dirty = True
                left -= r['read']
                found += [(cid, m) for m in r['shots_found']]
                notes += r['notes']
            if found:
                ncomp = len({c for c, _ in found})
                msg = 'sync: shot charts of %d game%s in %d competition%s' % (
                    len(found), '' if len(found) == 1 else 's', ncomp, '' if ncomp == 1 else 's')
                if remote_head() not in (None, head):
                    log('the repository moved on while syncing: a fresh run starts over on the new version')
                    output(deploy='false', again='true', fail='true' if failed else 'false')
                    return
                try:
                    st.save()
                    fp2 = fingerprint()
                    build(fp2, msg)
                    smoke()
                except Exception as e:
                    sh('git', 'reset', '-q', check=False)
                    sh('git', 'checkout', '--', 'data', check=False)
                    for _, m in found:                       # the chart files just written
                        if not sh('git', 'ls-files', '--', 'data/shots/%s.json' % m, check=False):
                            try:
                                os.remove(os.path.join(ROOT, 'data', 'shots', m + '.json'))
                            except OSError:
                                pass
                    failed = fail_note(state, 'shots', e, now) or failed
                    print(str(e), file=sys.stderr)
                    save_state(state)
                    commit('sync state', ['autosync/state.json'])
                    output(deploy='false', again='true', fail='true' if failed else 'false')
                    return
                state['fail'].pop('shots', None)
                state['built'] = {'fp': fp2, 'at': time.time()}
                event(state, msg + ('' if not notes else '  [' + '; '.join(notes[:12]) + (' …' if len(notes) > 12 else '') + ']'))
                save_state(state)
                if not commit(msg, ['data', 'autosync/state.json']):
                    output(deploy='false', again='true', fail='true' if failed else 'false')
                    return
                output(deploy='true', again='true', built=fp2, fail='true' if failed else 'false')
                return

        if dirty:
            save_state(state)
        if not P['hold'] and not P['due']:
            log('nothing on: %d due, %d overdue, %d waiting for late data' % (len(P['due']), len(P['overdue']), len(state['pending'])))
            break
        if time.time() - T0 > BUDGET:
            again = True
            log('time budget used: handing over to a fresh run')
            break
        rh = remote_head()
        if rh and rh != head:
            again = True
            log('the repository changed: handing over to a fresh run')
            break
        time.sleep(30)

    if dirty:
        save_state(state)
        if remote_head() in (None, head):
            commit('sync state', ['autosync/state.json'])
    output(deploy='false', again='true' if again else 'false', fail='true' if failed else 'false')


if __name__ == '__main__':
    main()
