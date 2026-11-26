"""Match early atlas names to AIATSIS AustLang records using exact spellings and location."""

import json
import math
import re
import sys
import unicodedata
from collections import defaultdict
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def name_key(text):
    normalized = unicodedata.normalize('NFKD', text).encode('ascii', 'ignore').decode('ascii')
    return re.sub(r'[^a-z0-9]+', '', normalized.lower())


def spellings(text):
    return {name_key(name) for name in re.split(r'[,/]', text or '')} - {''}


def distance_km(x, y, point):
    return 111 * math.hypot((x - point['x']) * math.cos(math.radians((y + point['y']) / 2)), y - point['y'])


def index(source):
    by_spelling = defaultdict(list)
    for row in source['features']:
        record, point = row['attributes'], row['geometry']
        if not point:
            continue
        main = spellings(record['language_n'])
        for name in main | spellings(record['language_s']):
            by_spelling[name].append((name in main, point, record))
    return by_spelling


def lookup(region, by_spelling):
    x, y = region['centroid']
    if not region['playable'] or not (110 <= x <= 155 and -44 <= y <= -9):
        return None
    candidates = []
    for preferred, point, record in by_spelling[name_key(region['historicalName'])]:
        distance = distance_km(x, y, point)
        if distance <= 350:
            candidates.append((not preferred, distance, record['language_c'], record['language_n']))
    if not candidates:
        return None
    _, _, code, name = min(candidates)
    if not re.fullmatch(r'[A-Z][0-9]+(?:\.[0-9]+)*', code):
        return None
    return [code, name]


def main():
    source = json.loads(Path(sys.argv[1]).read_text(encoding='utf-8-sig'))
    by_spelling = index(source)
    matches = {}
    for year in (1800, 1815):
        atlas = json.loads((ROOT / 'public' / 'data' / f'world-{year}.geojson').read_text(encoding='utf-8'))
        entries = {}
        for feature in atlas['features']:
            region = feature['properties']
            matched = lookup(region, by_spelling)
            if matched:
                entries[region['id']] = matched
        matches[year] = entries
        print(f'{year}: {len(entries)} AustLang identity matches')
    path = ROOT / 'src' / 'austlang-atlas.json'
    path.write_text(json.dumps(matches, ensure_ascii=False, sort_keys=True, separators=(',', ':')) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
