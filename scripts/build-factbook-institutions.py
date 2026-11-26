"""Build a smaller historical fallback from archived CIA World Factbook fields.

Usage: python scripts/build-factbook-institutions.py path/to/working-directory
Public data is fetched only for atlas names lacking a V-Dem series in the
corresponding year. The working directory stores the original responses.
"""
import argparse
import json
import re
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import unicodedata
from urllib.parse import quote
from urllib.request import Request, urlopen


DATA = Path(__file__).resolve().parents[1] / 'public' / 'data'
ARCHIVE = 'https://worldfactbookarchive.org/api'
FIELDS = {
    'government': 'Government type', 'executive': 'Executive branch',
    'legislature': 'Legislative branch', 'court': 'Judicial branch',
}
ALIASES = {
    'gambia-the': 'gambia', 'ivory-coast': 'cote-d-ivoire',
    'macedonia': 'north-macedonia', 'netherlands-antilles': 'netherlands-antilles',
    'saint-barthelemy': 'saint-barthelemy', 'saint-martin': 'saint-martin',
    'saint-vincent-and-the-grenadines': 'saint-vincent-and-the-grenadines',
    'the-bahamas': 'bahamas-the', 'trinidad': 'trinidad-and-tobago',
    'united-republic-of-tanzania': 'tanzania',
    'united-states-virgin-islands': 'virgin-islands', 'vatican': 'holy-see-vatican-city',
}
MONTHS = dict(zip('january february march april may june july august september october november december'.split(), range(1, 13)))
OFFICE = re.compile(
    r'^(Prime Minister|President of the Executive Council|President of the Government|'
    r'Chairman of the Government|Head of Government|'
    r'Governor[- ]General|Chief Executive|Chief Minister|High Commissioner|'
    r'Captain[s]? Regent|Governor|President|Premier|Sultan|King|Queen|'
    r'Emperor|Prince|Pope|President[- ]elect)\b\s+(.+)', re.I
)
TERMINATOR = re.compile(r'\s+(?:\((?:since|acting since|elected|appointed|assumed)\b|represented by\b)', re.I)
APPOINTMENT = re.compile(r'\((?:since|acting since|elected|appointed|assumed)\s+(?:(\d{1,2})\s+)?(?:(\w+)\s+)?(\d{4})\)', re.I)


def slug(value):
    normalized = unicodedata.normalize('NFKD', value).encode('ascii', 'ignore').decode()
    return re.sub(r'[^a-z0-9]+', '-', normalized.lower()).strip('-')


def load_cache(cache, name, endpoint):
    path = cache / (name + '.json')
    if not path.is_file():
        request = Request(ARCHIVE + endpoint, headers={'User-Agent': 'Mr President historical institutions data build'})
        with urlopen(request, timeout=40) as response:
            received = json.load(response)
        path.write_text(json.dumps(received, ensure_ascii=False), encoding='utf-8')
    return json.loads(path.read_text(encoding='utf-8'))


def targets(metadata, vdem):
    by_iso = {country['ISOAlpha3']: country['LinkCode'] for country in metadata if country.get('ISOAlpha3')}
    by_name = {slug(country['CanonicalName']): country['LinkCode'] for country in metadata}
    aliases = {}
    index = json.loads((DATA / 'index.json').read_text(encoding='utf-8'))
    for i, entry in enumerate(index):
        first = max(1991, entry['year'])
        last = index[i + 1]['year'] - 1 if i + 1 < len(index) else 2026
        if first > last:
            continue
        features = json.loads((DATA / entry['file']).read_text(encoding='utf-8'))['features']
        for feature in features:
            props = feature['properties']
            if not props.get('playable'):
                continue
            key = slug(props['historicalName'])
            band = vdem['regions'].get(key)
            if band and any(a <= first and b >= last for a, b in coverage_windows(vdem['series'][band[0]])):
                continue
            code = by_iso.get(props.get('isoA3')) or by_name.get(ALIASES.get(key, key))
            if code:
                aliases[key] = code
    return aliases


def coverage_windows(bands):
    windows = []
    for first, last, *_ in bands:
        if windows and first == windows[-1][1] + 1:
            windows[-1][1] = last
        else:
            windows.append([first, last])
    return windows


def clean(text, limit=210):
    value = ' '.join(text.split()).strip(' ;.')
    if not value or value.casefold() in {'-', 'no data', 'none available', 'na', 'n/a', 'unknown'}:
        return None
    if len(value) > limit:
        return None
    return value[0].upper() + value[1:]


def normalize_name(name):
    return ' '.join(word.title() if len(word) > 3 and word.isupper() else word for word in name.split())


def executive(content, year):
    offices = {}
    for slot, tag in [('state', 'chief of state'), ('government', 'head of government')]:
        match = re.search(fr'{tag}\s*(?::|--|\|)\s*([^|]+)', content, re.I)
        if not match:
            continue
        value = match[1].strip()
        appointment = APPOINTMENT.search(value)
        info = OFFICE.match(TERMINATOR.split(value, maxsplit=1)[0].strip(' ;'))
        if not info:
            continue
        name = None
        if appointment and int(appointment[3]) <= year:
            month = MONTHS.get((appointment[2] or '').lower(), 12)
            day = int(appointment[1]) if appointment[1] else 28
            if day <= 31 and (int(appointment[3]), month, day) <= (year, 1, 1):
                name = clean(normalize_name(re.sub(r'\s+of (?:the )?(?:United Kingdom|Netherlands|United States)$', '', info[2], flags=re.I)), 100)
        title = clean(info[1], 70)
        offices[slot] = [title, name, None]
    return offices


def government_type(content):
    first = re.split(r'\||\bnote:', content, flags=re.I)[0]
    return clean(first)


def democratic_style(government):
    text = government.casefold()
    if any(marker in text for marker in ['one-party', 'military dictatorship', 'absolute monarchy', 'ecclesiastical elective monarchy']):
        return False
    if any(marker in text for marker in ['parliamentary democracy', 'parliamentary republic', 'constitutional monarchy']):
        return True
    return None


def branch(content, kind):
    text = re.split(r'\|\s*', content)[0]
    if kind == 'legislature':
        text = re.sub(r'^(?:(?:legislature name|description):\s*|(?:uni|bi)cameral\s+)', '', text, flags=re.I)
        text = re.split(r'\s+(?:consists of|\(\d+ seats|elections:)', text, flags=re.I)[0]
    else:
        text = re.sub(r'^highest courts?(?:\(s\))?:\s*', '', text, flags=re.I)
        text = re.split(r'\s*(?:;|\(consists|\(sits|\bchief of state\b)', text, flags=re.I)[0]
    return clean(text)


def convert(fields):
    by_year = defaultdict(dict)
    for field, entries in fields.items():
        for entry in entries:
            by_year[int(entry['Year']) + 1].setdefault(field, []).append(entry['Content'])
    bands = []
    for year, entry in sorted(by_year.items()):
        government = next(filter(None, map(government_type, entry.get('government', []))), None)
        if not government:
            continue
        offices = executive(' | '.join(entry.get('executive', [])), year)
        legislature = next(filter(None, (branch(value, 'legislature') for value in entry.get('legislature', []))), None)
        court = next(filter(None, (branch(value, 'court') for value in entry.get('court', []))), None)
        payload = [government, democratic_style(government), offices.get('state'), offices.get('government'), legislature, court]
        if bands and bands[-1][1] == year - 1 and bands[-1][2:] == payload:
            bands[-1][1] = year
        else:
            bands.append([year, year, *payload])
    return bands


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('cache', type=Path)
    args = parser.parse_args()
    cache = args.cache
    cache.mkdir(parents=True, exist_ok=True)
    metadata = load_cache(cache, 'country-list', '/countries')
    expected = {item['LinkCode']: item['CanonicalName'] for item in metadata}
    regions = targets(metadata, json.loads(
        (DATA / 'institution-history.json').read_text(encoding='utf-8')
    ))

    def read_country(code):
        responses = {key: load_cache(cache, f'{code}-{key}', f'/field/{code}/{quote(field)}') for key, field in FIELDS.items()}
        if any(response.get('country') != expected[code] for response in responses.values()):
            print(f'Skipped {expected[code]} because the archive identifier resolved to another entity')
            return code, []
        raw = {key: response['series'] for key, response in responses.items()}
        return code, convert(raw)

    with ThreadPoolExecutor(max_workers=4) as executor:
        series = dict(executor.map(read_country, sorted(set(regions.values()))))
    regions = {key: reg for key, reg in sorted(regions.items()) if series[reg]}
    (DATA / 'factbook-institutions.json').write_text(
        json.dumps({'regions': regions, 'series': series}, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8'
    )
    print(f'{len(regions)} atlas names, {sum(bool(v) for v in series.values())} country series, {sum(map(len, series.values()))} ranges')


if __name__ == '__main__':
    main()
