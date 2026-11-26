"""Compile annual mutual-defense and documented dispute intervals for the game."""
import csv
import io
import json
import sys
from collections import defaultdict
from itertools import groupby
from pathlib import Path
from zipfile import ZipFile


def rows(path, basename):
    with ZipFile(path) as archive:
        name = next(name for name in archive.namelist() if name.endswith('/' + basename))
        with archive.open(name) as source:
            yield from csv.DictReader(io.TextIOWrapper(source, encoding='utf-8-sig', newline=''))


def intervals(years):
    for _, group in groupby(enumerate(sorted(years)), lambda pair: pair[1] - pair[0]):
        values = [year for _, year in group]
        yield values[0], values[-1]


def merge_defense(entries, left, right, source):
    directed = set()
    for row in entries:
        if row['defense'] != '1':
            continue
        a, b = codes.get(row[left]), codes.get(row[right])
        if a and b and a != b:
            directed.add((a, b, int(row['year'])))
    for a, b, year in directed:
        if a < b and (b, a, year) in directed:
            alliances[(a, b)].setdefault(year, source)


atop, cow, mid, state_codes = sys.argv[1:]
with open(state_codes, encoding='utf-8-sig', newline='') as file:
    codes = {row['cow_code']: row['country_short'] for row in csv.DictReader(file, delimiter='\t')
             if row['cow_code'] and row['country_short']}
codes.update({'260': 'DEU', '265': 'DDR', '365': 'RUS', '730': 'KOR', '731': 'PRK'})
alliances = defaultdict(dict)
merge_defense(rows(atop, 'atop5_1ddyr.csv'), 'stateA', 'stateB', 'ATOP')
merge_defense(rows(cow, 'alliance_v4.1_by_directed_yearly.csv'), 'ccode1', 'ccode2', 'COW')

rivalries = defaultdict(set)
for row in rows(mid, 'dyadic_mid_4.03.csv'):
    a, b = codes.get(row['statea']), codes.get(row['stateb'])
    # Code 4 denotes use of force and 5 denotes war. Display these as a game rivalry, not a declaration.
    if a and b and a != b and row['hihost'] in {'4', '5'}:
        rivalries[tuple(sorted((a, b)))].add(int(row['year']))

result = {'allies': [], 'rivals': []}
for (a, b), record in sorted(alliances.items()):
    for source in ('ATOP', 'COW'):
        for start, end in intervals(year for year, value in record.items() if value == source):
            result['allies'].append([a, b, start, end, source])
for (a, b), years in sorted(rivalries.items()):
    for start, end in intervals(years):
        result['rivals'].append([a, b, start, end])
output = Path(__file__).resolve().parents[1] / 'src' / 'historical-relations.json'
output.write_text(json.dumps(result, separators=(',', ':')) + '\n', encoding='utf-8')
print(f"{len(result['allies'])} defense intervals, {len(result['rivals'])} dispute intervals")
