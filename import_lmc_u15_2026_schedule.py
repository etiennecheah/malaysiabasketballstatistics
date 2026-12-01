#!/usr/bin/env python3
"""33rd MABA-MILO Lum Mun Chak Cup (National U15) 2026: the schedule and groups, before a ball is played.

Source: the organiser's schedule sheet "2026_MABA-MILO_LMC_CUP_U15_SCHEDULE.pdf" (approved by the Chief
Technical Delegate), 12-20 Dec 2026, Port Dickson and Seremban, Negeri Sembilan. 107 games: 61 group
games with their teams, then the quarter-final groups and placing games, whose teams are decided by the
results ("To be determined" here).

The MABA portal had not published the championship when this was written (only the Qualifying Round,
50457). Each competition built here carries `replacedBy`: once the portal's own Boys / Girls competition
is added to data/add_comps.json and read by the sync, build_data drops the hand-built one by itself, so
the real fixtures (with live scores and box scores) take over with no second copy left behind.

Writes data/manual_comps.json (competitions lmc-u15-2026-boys and lmc-u15-2026-girls and their teams).
Usage: python3 import_lmc_u15_2026_schedule.py
"""
import json, os

R = os.path.dirname(os.path.abspath(__file__))
D = os.path.join(R, 'data')

NAME = '33rd MABA-MILO Lum Mun Chak Cup 15 & Below National Basketball Championship 2026 (%s)'
COURT = {
    1: "Dato' Lim Lee Seng Basketball Court, Port Dickson",
    2: 'SM Chung Hua, Port Dickson',
    3: 'Karisma Arena (Main Court), Seremban',
    4: 'Karisma Arena (Training Court), Seremban',
}
TEAM = {'N.Sembilan': 'Negeri Sembilan'}
GROUPS = {
    'B': {'A': ['Johor 1', 'Penang', 'Sarawak', 'Kuala Lumpur 2', 'ATM'],
          'B': ['Selangor 1', 'Pahang', 'Melaka 1', 'Labuan', 'Kedah 2'],
          'C': ['N.Sembilan', 'Perak', 'Selangor 2', 'Kedah 1', 'Melaka 2'],
          'D': ['Kuala Lumpur 1', 'Sabah', 'Putrajaya', 'Kelantan', 'Johor 2']},
    'G': {'A': ['Selangor 1', 'Perak', 'Pahang', 'Johor 2'],
          'B': ['Kuala Lumpur', 'Kedah', 'Melaka'],
          'C': ['N.Sembilan', 'Sarawak', 'Labuan', 'Kelantan'],
          'D': ['Penang', 'Johor 1', 'Selangor 2', 'Sabah']},
}
DAYS = {'12': 'Dec 12, 2026', '13': 'Dec 13, 2026', '14': 'Dec 14, 2026', '15': 'Dec 15, 2026',
        '16': 'Dec 16, 2026', '17': 'Dec 17, 2026', '18': 'Dec 18, 2026', '19': 'Dec 19, 2026',
        '20': 'Dec 20, 2026'}

# No. | day | time | court | category (B/G + group, or B/G + round) | home | away
SCHEDULE = """
1 12 08:00 1 BB Selangor 1|Labuan
2 12 09:45 1 BC Selangor 2|Kedah 1
3 12 09:45 2 GA Pahang|Johor 2
4 12 11:30 1 BA Johor 1|ATM
5 12 11:30 2 GC Sarawak|Labuan
6 12 13:15 1 BD Johor 2|Kelantan
7 12 13:15 2 GD Johor 1|Sabah
8 12 15:00 1 BB Melaka 1|Kedah 2
9 12 15:00 2 GB Kuala Lumpur|Melaka
10 12 16:45 1 BD Putrajaya|Kuala Lumpur 1
11 12 16:45 2 GC N.Sembilan|Kelantan
12 12 18:30 1 BC N.Sembilan|Melaka 2
13 12 20:15 1 BA Sarawak|Kuala Lumpur 2
14 13 08:00 1 BB Pahang|Melaka 1
15 13 09:45 1 BB Kedah 2|Selangor 1
16 13 09:45 2 GA Johor 2|Selangor 1
17 13 11:30 1 BD Kelantan|Putrajaya
18 13 11:30 2 GA Perak|Pahang
19 13 13:15 1 BD Kuala Lumpur 1|Sabah
20 13 13:15 2 GC Kelantan|Sarawak
21 13 15:00 1 BC Melaka 2|Perak
22 13 15:00 2 GD Sabah|Penang
23 13 16:45 1 BA Kuala Lumpur 2|Johor 1
24 13 16:45 2 GD Selangor 2|Johor 1
25 13 18:30 1 BC Kedah 1|N.Sembilan
26 13 18:30 2 GC Labuan|N.Sembilan
27 13 20:15 1 BA ATM|Penang
28 14 08:00 1 BD Sabah|Putrajaya
29 14 08:00 2 BD Johor 2|Kuala Lumpur 1
30 14 09:45 1 BC Perak|Selangor 2
31 14 09:45 2 BC Melaka 2|Kedah 1
32 14 11:30 1 BB Labuan|Melaka 1
33 14 11:30 2 BB Pahang|Kedah 2
34 14 13:15 1 BA Penang|Sarawak
35 14 13:15 2 BA Kuala Lumpur 2|ATM
36 15 08:00 1 BC Kedah 1|Perak
37 15 09:45 1 BD Kuala Lumpur 1|Kelantan
38 15 09:45 2 GA Perak|Johor 2
39 15 11:30 1 BA Penang|Kuala Lumpur 2
40 15 11:30 2 GD Penang|Selangor 2
41 15 13:15 1 BD Sabah|Johor 2
42 15 13:15 2 GB Melaka|Kedah
43 15 15:00 1 BA Sarawak|Johor 1
44 15 15:00 2 GA Pahang|Selangor 1
45 15 16:45 1 BB Labuan|Pahang
46 15 16:45 2 GC N.Sembilan|Sarawak
47 15 18:30 1 BC N.Sembilan|Selangor 2
48 15 20:15 1 BB Melaka 1|Selangor 1
49 16 08:00 1 BA ATM|Sarawak
50 16 09:45 1 BD Putrajaya|Johor 2
51 16 09:45 2 GB Kedah|Kuala Lumpur
52 16 11:30 1 BC Selangor 2|Melaka 2
53 16 11:30 2 GC Kelantan|Labuan
54 16 13:15 1 BB Kedah 2|Labuan
55 16 13:15 2 GD Selangor 2|Sabah
56 16 15:00 1 BD Kelantan|Sabah
57 16 15:00 2 GA Selangor 1|Perak
58 16 16:45 1 BB Selangor 1|Pahang
59 16 16:45 2 GD Johor 1|Penang
60 16 18:30 1 BC Perak|N.Sembilan
61 16 20:15 1 BA Johor 1|Penang
62 17 08:00 1 G QF
63 17 08:00 2 B 17-20
64 17 09:45 1 G QF
65 17 09:45 2 B 17-20
66 17 11:30 1 B QF
67 17 11:30 2 G 13-15
68 17 13:15 1 B QF
69 17 13:15 2 B 13-16
70 17 15:00 1 G QF
71 17 15:00 2 B 13-16
72 17 16:45 1 G QF
73 17 16:45 2 G 9-12
74 17 18:30 1 B QF
75 17 18:30 2 G 9-12
76 17 20:15 1 B QF
77 18 08:00 1 G QF
78 18 08:00 2 B 19/20
79 18 09:45 1 G QF
80 18 09:45 2 B 17/18
81 18 11:30 1 B QF
82 18 11:30 2 B 15/16
83 18 13:15 1 B QF
84 18 13:15 2 G 13/14
85 18 15:00 1 G QF
86 18 15:00 2 B 13/14
87 18 16:45 1 G QF
88 18 16:45 2 B 9-12
89 18 18:30 1 B QF
90 18 18:30 2 B 9-12
91 18 20:15 1 B QF
92 19 09:45 4 G 11/12
93 19 10:30 3 G 5/6
94 19 11:30 4 G 9/10
95 19 12:15 3 B 5/6
96 19 13:15 4 B 11/12
97 19 14:00 3 G SF1
98 19 15:00 4 B 9/10
99 19 16:00 3 G SF2
100 19 16:45 4 G 7/8
101 19 18:00 3 B SF1
102 19 18:30 4 B 7/8
103 19 20:00 3 B SF2
104 20 08:00 3 G 3/4
105 20 10:00 3 B 3/4
106 20 12:00 3 G Final
107 20 14:00 3 B Final
"""

TBD = 'To be determined'
ORD = lambda n: '%d%s' % (n, 'th' if 11 <= n % 100 <= 13 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th'))


def round_label(code):
    if code in 'ABCD':
        return 'Group ' + code
    if code == 'QF':
        return 'Quarter-final groups (X / Y)'
    if code.startswith('SF'):
        return 'Semi-final ' + code[2:]
    if code == 'Final':
        return 'Final'
    a, b = (int(x) for x in code.replace('/', '-').split('-'))
    if '/' in code:
        return '%s place' % ORD(a) if a == 3 else '%s–%s place' % (ORD(a), ORD(b))
    return 'Classification %s–%s' % (ORD(a), ORD(b))


def clock(t):
    h, m = (int(x) for x in t.split(':'))
    return '%d:%02d %s' % (h % 12 or 12, m, 'AM' if h < 12 else 'PM')


def build():
    sex_of = {'B': 'Boys', 'G': 'Girls'}
    games = {'B': [], 'G': []}
    nos = []
    for line in SCHEDULE.strip().splitlines():
        head, _, teams = line.partition('|')
        parts = head.split()
        no, day, tm, court, cat = parts[:5]
        nos.append(int(no))
        if len(cat) == 2:                       # group game: category is sex + group
            sex, code = cat[0], cat[1]
            home = ' '.join(parts[5:])
            away = teams
            for t in (home, away):
                assert t in GROUPS[sex][code], (no, t, code)
        else:                                   # later rounds: teams decided by the results
            sex, code = cat, parts[5]
            home = away = TBD
        label = '%s · Game %s · %s' % (round_label(code), no, COURT[int(court)])
        games[sex].append(['lmc26-%03d' % int(no), 'SCHEDULED', '%s, %s' % (DAYS[day], clock(tm)), label,
                           TEAM.get(home, home), '', TEAM.get(away, away), '', 0])
    assert nos == list(range(1, 108)), nos

    # every pair in a group meets exactly once
    for sex, gs in GROUPS.items():
        for code, members in gs.items():
            pairs = sorted(frozenset((g[4], g[6])) for g in games[sex] if g[3].startswith('Group %s ·' % code))
            want = len(members) * (len(members) - 1) // 2
            assert len(pairs) == want == len(set(pairs)), (sex, code, len(pairs), want)

    M = json.load(open(os.path.join(D, 'manual_comps.json')))
    ids = {'lmc-u15-2026-boys', 'lmc-u15-2026-girls'}
    M['comps'] = [c for c in M['comps'] if c['id'] not in ids]
    M['teamReg'] = {k: v for k, v in M['teamReg'].items() if not k.startswith('lmc26')}
    heads = ['Position', '', 'Team', 'GP', 'W', 'L', 'For', 'Agst', 'GD', '%won', 'Pts']
    for sex in ('B', 'G'):
        name = sex_of[sex]
        teams = [TEAM.get(t, t) for code in 'ABCD' for t in GROUPS[sex][code]]
        tid = {t: 'lmc26%s-%s' % (sex.lower(), t.lower().replace(' ', '-')) for t in teams}
        M['teamReg'].update({tid[t]: t for t in teams})
        stand = [['Group stage — Group %s' % code, heads,
                  [[str(i + 1), '', TEAM.get(t, t), '0', '0', '0', '0', '0', '0', '0', '0']
                   for i, t in enumerate(GROUPS[sex][code])]] for code in 'ABCD']
        cid = 'lmc-u15-2026-' + name.lower()
        M['comps'].append({
            'id': cid, 'name': NAME % name, 'teams': [tid[t] for t in teams], 'stand': stand,
            'games': games[sex], 'lead': [], 'players': [], 'roster': [[tid[t], []] for t in teams],
            'standNote': ('Groups and fixtures from the organiser’s official schedule (12–20 December 2026, '
                          'Port Dickson and Seremban, Negeri Sembilan). Group tables are listed in the order the '
                          'schedule gives and fill in as results come in. Quarter-final group, semi-final, final '
                          'and placing games show “To be determined” until the group results decide the teams.'),
            # the portal's own competition replaces this one as soon as the sync reads it
            'replacedBy': {'name': r'lum mun chak.*2026', 'not': r'qualif', 'gender': 'Men' if sex == 'B' else 'Women'},
        })
        print('%s: %d games (%d group), %d teams' % (cid, len(games[sex]),
              sum(1 for g in games[sex] if g[4] != TBD), len(teams)))
    json.dump(M, open(os.path.join(D, 'manual_comps.json'), 'w'), ensure_ascii=False, indent=1)


if __name__ == '__main__':
    build()
