"""New uploads of the SidelineHoopsMY YouTube channel -> data/videos.json.

The channel's public feed lists its latest 15 videos. Each one not in the file yet is added with its title
and upload date only; build_site.py (load_videos) then matches it to a game or to players. The sync run
calls refresh() before it takes the fingerprint of the site's inputs, so a new upload is built and published
by that same run. refresh() never raises: the sync must not stop because YouTube did not answer."""
import datetime, json, os, urllib.request
from xml.etree import ElementTree

CHANNEL = 'UCFm3Lxd4m27Am9uqcuRjRqg'
FEED = 'https://www.youtube.com/feeds/videos.xml?channel_id=' + CHANNEL
PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'data', 'videos.json')
MYT = datetime.timezone(datetime.timedelta(hours=8))
NS = {'a': 'http://www.w3.org/2005/Atom', 'yt': 'http://www.youtube.com/xml/schemas/2015'}


def latest():
    req = urllib.request.Request(FEED, headers={'User-Agent': 'HoopStatsMY-sync/1.0'})
    with urllib.request.urlopen(req, timeout=30) as r:
        root = ElementTree.fromstring(r.read())
    out = []
    for e in root.findall('a:entry', NS):
        vid = e.findtext('yt:videoId', '', NS)
        title = e.findtext('a:title', '', NS).strip()
        when = datetime.datetime.fromisoformat(e.findtext('a:published', '', NS).replace('Z', '+00:00'))
        if vid and title:
            out.append({'id': vid, 'date': when.astimezone(MYT).strftime('%Y-%m-%d'), 'title': title})
    return out


def refresh(log=print):
    try:
        with open(PATH, encoding='utf-8') as f:
            data = json.load(f)
        have = {v.get('id') for v in data['videos']}
        new = [v for v in latest() if v['id'] not in have]
        if not new:
            log('videos: nothing new on the channel')
            return
        rows = ',\n'.join('  ' + json.dumps(v, ensure_ascii=False) for v in new + data['videos'])   # newest first
        text = '{\n "how": %s,\n "videos": [\n%s\n ]\n}\n' % (json.dumps(data.get('how', ''), ensure_ascii=False), rows)
        with open(PATH, 'w', encoding='utf-8', newline='\n') as f:
            f.write(text)
        log('videos: %d new: %s' % (len(new), '; '.join(v['title'] for v in new)))
    except Exception as e:
        log('videos: not read this time (%s)' % e)
