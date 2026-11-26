"""Build the January 1 party lookup from the Leaders Global TSV and V-Dem CSV extracts."""
import csv
import json
import re
import sys
import unicodedata
from collections import defaultdict
from pathlib import Path


def slug(value):
    ascii_name = unicodedata.normalize('NFKD', value).encode('ascii', 'ignore').decode()
    return re.sub(r'[^a-z0-9]+', '-', ascii_name.lower()).strip('-')


def label(value):
    name = ' '.join(value.split())
    if name.lower() in {'', 'na', 'unknown', 'missing', 'not applicable', '-', 'n/a'}:
        return None
    if name.lower() == 'technical' or name.lower().startswith('technical ('):
        return 'Nonpartisan government'
    if name.lower() in {'independent', 'indep', 'unaffiliated'}:
        return 'Independent'
    return {
        'Conservatives': 'Conservative Party', 'Labour': 'Labour Party',
        'Come on or Let\'s go': 'Vamos',
        'Indian People\'s Party': 'Bharatiya Janata Party',
        'The Republic Onwards! / Renaissance': 'Renaissance',
        'National Regeneration Movement': 'Morena (National Regeneration Movement)',
    }.get(name, name)


root = Path(__file__).resolve().parents[1]
supplement = json.loads((root / 'scripts' / 'party-history-supplement.json').read_text(encoding='utf-8'))
parties = defaultdict(dict)
names = {}
with open(sys.argv[1], encoding='utf-8-sig', newline='') as file:
    for row in csv.DictReader(file, delimiter='\t'):
        code = row['country_short']
        names[slug(row['country'])] = code
        government = row['vdem_v2exhoshog'] != '1' and row['HoG_name']
        party = label(row['HoG_party_english'] if government else row['HoS_party_english'])
        if party:
            parties[code][int(row['year']) + 1] = (party, 'leaders-global')

with open(sys.argv[2], encoding='utf-8-sig', newline='') as file:
    for row in csv.DictReader(file):
        code = row['country_text_id']
        names[slug(row['country_name'])] = code
        state = row['v2exhoshog'] == '1.0' or not row['v2exnamhog']
        state_party = label(row['v2exparhos'])
        if float(row['v2ex_hosw'] or 0) > .5 and state_party:
            state = True
        party = state_party if state else label(row['v2expothog'])
        if party:
            parties[code][int(float(row['year'])) + 1] = (party, 'v-dem')

# January 1 bands checked against official prime-minister histories.
for code, bands in {
    'GBR': [(1800, 1801, 'Tories'), (1802, 1806, 'Tories'), (1807, 1807, 'Whigs'),
            (1808, 1809, 'Whigs'), (1810, 1830, 'Tories'), (1831, 1834, 'Whigs'),
            (1835, 1835, 'Conservative Party'), (1836, 1841, 'Whigs'),
            (1842, 1846, 'Conservative Party'), (1847, 1852, 'Whigs'),
            (1853, 1855, 'Peelite-led coalition'), (1856, 1858, 'Whigs'),
            (1859, 1859, 'Conservative Party'), (1860, 1865, 'Liberal Party'),
            (1866, 1866, 'Whigs'), (1867, 1868, 'Conservative Party'),
            (1869, 1874, 'Liberal Party'), (1875, 1880, 'Conservative Party')],
    'CAN': [(1868, 1873, 'Liberal-Conservative'), (1874, 1878, 'Liberal Party of Canada'),
            (1879, 1880, 'Liberal-Conservative')],
    'BLZ': [(2021, 2026, 'People’s United Party')],
    'BRN': [(1984, 2026, 'Nonpartisan government')],
    'BHS': [(2022, 2026, 'Progressive Liberal Party')],
}.items():
    for first, last, party in bands:
        for year in range(first, last + 1):
            parties[code][year] = (party, 'official-history')

for code, (origin, first, last) in supplement['seriesCopies'].items():
    parties[code] = {year: record for year, record in parties[origin].items() if first <= year <= last}

for code, ranges in supplement['ranges'].items():
    for first, last, party, source, *kind in ranges:
        if source not in supplement['sources']:
            raise ValueError(f'Unknown party history source {source}')
        for year in range(first, last + 1):
            parties[code][year] = (party, source, *kind)

names.update({
    'great-britain': 'GBR', 'britain': 'GBR', 'united-kingdom-of-great-britain-and-ireland': 'GBR',
    'russian-empire': 'RUS', 'ussr': 'RUS', 'soviet-union': 'RUS',
    'union-of-soviet-socialist-republics': 'RUS', 'qing-china': 'CHN', 'qing-empire': 'CHN',
    'ottoman-empire': 'TUR', 'turkiye': 'TUR', 'kingdom-of-italy': 'ITA',
    'german-empire': 'DEU', 'west-germany': 'DEU', 'east-germany': 'DDR',
    'the-bahamas': 'BHS',
})
names.update({slug(name): code for name, code in supplement['aliases'].items()})

data = root / 'public' / 'data'
index = json.loads((data / 'index.json').read_text(encoding='utf-8'))
aliases = {name: code for name, code in names.items() if code != 'USA' and parties.get(code)}
for entry in index:
    for feature in json.loads((data / entry['file']).read_text(encoding='utf-8'))['features']:
        region = feature['properties']
        if not region.get('playable'):
            continue
        name = slug(region['historicalName'])
        iso = region.get('isoA3')
        code = names.get(name) or (iso if iso in parties else None)
        if code in parties and code != 'USA':
            aliases[name] = code

series = {}
for code in sorted(set(aliases.values())):
    bands = []
    for year, details in sorted(parties[code].items()):
        if bands and bands[-1][1] == year - 1 and tuple(bands[-1][2:]) == details:
            bands[-1][1] = year
        else:
            bands.append([year, year, *details])
    series[code] = bands

payload = {
    'regions': dict(sorted(aliases.items())),
    'series': series,
    'sources': supplement['sources'],
    'identityYears': {slug(name): window for name, window in supplement['identityYears'].items()},
}
(data / 'ruling-parties.json').write_text(json.dumps(payload, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
print(f'{len(series)} country series, {len(aliases)} atlas names, {sum(len(v) for v in series.values())} ranges')
