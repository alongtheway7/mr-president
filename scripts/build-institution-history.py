"""Build playable country institution bands from V-Dem v16 Country-Year RData.

Usage: python scripts/build-institution-history.py path/to/vdem.RData
Requires pyreadr to read the official vdemdata R package's data file.
"""
import argparse
import json
import re
import unicodedata
from collections import defaultdict
from pathlib import Path

import pyreadr


ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'public' / 'data'
START_YEAR = 1800
END_YEAR = 2026
FIELDS = '''
country_name country_text_id year v2exnamhos v2extithos v2exnamhog v2extithog
v2exhoshog v2ex_hosw v2expathhs v2expathhg v2exfxtmhs v2exfxtmhg
v2x_regime v2lgbicam v2lgnamelo v2lgnameup v2juhcname v3lgbicam
v3lgnamelo v3lgnameup v3juhcname v2x_ex_confidence
'''.split()

# Distinct historical states stay distinct from their geographic successors.
# Modern ISO codes are used only where the atlas actually has them.
ALIASES = {
    'abyssinia': 'ETH', 'algeria-fr': 'DZA', 'algeria-france': 'DZA',
    'annam': 'VDR', 'austria-hungary': 'AUT', 'batavian-republic': 'NLD',
    'belgian-congo': 'COD', 'bokhara-khanate': 'UZB', 'britain': 'GBR',
    'british-east-india-company': 'IND', 'british-guiana': 'GUY', 'british-raj': 'IND', 'british-somaliland': 'SML',
    'burma': 'MMR', 'ceylon': 'LKA', 'czechia': 'CZE', 'czech-republic': 'CZE',
    'dahomey': 'BEN', 'democratic-republic-of-the-congo': 'COD',
    'dutch-east-indies': 'IDN', 'dutch-guiana': 'SUR', 'east-germany': 'DDR',
    'east-timor': 'TLS', 'empire-of-japan': 'JPN', 'eswatini': 'SWZ',
    'federal-republic-of-germany': 'DEU', 'french-morocco': 'MAR',
    'gambia-the': 'GMB', 'german-empire': 'DEU', 'gold-coast': 'GHA',
    'gold-coast-gb': 'GHA', 'great-britain': 'GBR', 'helvetic-republic': 'CHE',
    'imperial-japan': 'JPN', 'kingdom-of-brazil': 'BRA', 'kingdom-of-italy': 'ITA',
    'kingdom-of-the-two-sicilies': 'TWS', 'korea': 'KOR', 'malaya': 'MYS',
    'manchu-empire': 'CHN', 'muscat-and-oman': 'OMN', 'myanmar': 'MMR',
    'netherlands-indies': 'IDN', 'new-south-wales': 'AUS', 'north-macedonia': 'MKD',
    'ottoman-empire': 'TUR', 'persia': 'IRN', 'piedmont': 'SPD',
    'prussia': 'DEU', 'qing-empire': 'CHN', 'rattanakosin-kingdom': 'THA',
    'republic-of-serbia': 'SRB', 'republic-of-the-congo': 'COG',
    'russian-empire': 'RUS', 'sardinia': 'SPD', 'siam': 'THA',
    'soviet-union': 'RUS', 'swaziland': 'SWZ', 'tanzania-united-republic-of': 'TZA',
    'the-bahamas': 'BHS', 'two-sicilies': 'TWS', 'union-of-south-africa': 'ZAF',
    'united-kingdom-of-great-britain-and-ireland': 'GBR',
    'united-republic-of-tanzania': 'TZA', 'united-states': 'USA', 'ussr': 'RUS',
    'viceroyalty-of-brazil': 'BRA', 'viceroyalty-of-new-granada': 'COL',
    'viceroyalty-of-new-spain': 'MEX', 'viceroyalty-of-peru': 'PER',
    'viceroyalty-of-the-rio-de-la-plata': 'ARG', 'west-germany': 'DEU',
    'wurttemberg': 'WRG', 'zaire': 'COD', 'sultinate-of-zanzibar': 'ZZB',
}

# Keep national historical forms and territorial names within defensible dates.
# The atlas can keep depicting an extinct polity between two map references.
NAME_LIMITS = {
    'abyssinia': (1800, 1936), 'annam': (1803, 1945), 'austria-hungary': (1868, 1918),
    'batavian-republic': (1800, 1806), 'belgian-congo': (1909, 1960),
    'bokhara-khanate': (1800, 1920), 'british-east-india-company': (1800, 1858), 'british-raj': (1859, 1947),
    'dutch-east-indies': (1800, 1949), 'east-germany': (1950, 1990),
    'empire-of-japan': (1869, 1947), 'german-empire': (1872, 1918),
    'helvetic-republic': (1800, 1803), 'imperial-japan': (1869, 1947),
    'kingdom-of-brazil': (1823, 1889), 'manchu-empire': (1800, 1912),
    'ottoman-empire': (1800, 1922), 'prussia': (1800, 1871),
    'qing-empire': (1800, 1912), 'russian-empire': (1800, 1917),
    'sardinia': (1800, 1861), 'soviet-union': (1923, 1991),
    'ussr': (1923, 1991), 'viceroyalty-of-brazil': (1800, 1815),
    'viceroyalty-of-new-granada': (1800, 1819), 'viceroyalty-of-new-spain': (1800, 1821),
    'viceroyalty-of-peru': (1800, 1824), 'viceroyalty-of-the-rio-de-la-plata': (1800, 1810),
    'west-germany': (1950, 1990), 'zaire': (1972, 1997),
}

REGIMES = ['Closed autocracy', 'Electoral autocracy', 'Electoral democracy', 'Liberal democracy']
ROYAL_TITLE = re.compile(r'^(?:(?:[a-z]+ )?(?:king|queen|emperor|empress|shah|sultan|emir|amir|bey|tsar|shogun|khan|khagan|sharif|grand duke|grand duchess|duke|prince|regent|pasha|khedive|maharaja)\b|ruler of\b)', re.I)
TEMPORARY = re.compile(r'transitional|provisional|interim|caretaker', re.I)
REALM_YEARS = {
    'AUS': (1901, 2026), 'BRB': (1967, 2021), 'CAN': (1868, 2026),
    'FJI': (1971, 1987), 'GUY': (1967, 1970), 'JAM': (1963, 2026),
    'LKA': (1949, 1972), 'MLT': (1965, 1974), 'MUS': (1969, 1992),
    'NZL': (1908, 2026), 'PAK': (1948, 1956), 'PNG': (1976, 2026),
    'SLB': (1979, 2026), 'TTO': (1963, 1976),
}


def slug(name):
    normalized = unicodedata.normalize('NFKD', name).encode('ascii', 'ignore').decode()
    return re.sub(r'[^a-z0-9]+', '-', normalized.lower()).strip('-')


def label(value):
    if not isinstance(value, str):
        return None
    value = ' '.join(value.split())
    if value.casefold().strip('[]()') in {'', '-', '.', 'na', 'n/a', 'none', 'unknown', 'missing', 'no data', 'not applicable'}:
        return None
    if value.casefold().strip('[]()') == 'collective body':
        return 'Collective executive'
    return value


def integer(value):
    return int(value) if isinstance(value, (float, int)) and value == value else None


def office(row, which):
    title = label(row[f'v2extit{which}'])
    name = label(row[f'v2exnam{which}'])
    term = integer(row[f'v2exfxtm{which[0]}{which[-1]}'])
    if not title and not name:
        return None
    return [title, name, term if term and 1 <= term <= 10 else None]


def legislature(row, historical):
    ordered = ('v3', 'v2') if historical else ('v2', 'v3')
    for prefix in ordered:
        lower = label(row[prefix + 'lgnamelo'])
        upper = label(row[prefix + 'lgnameup'])
        if lower and upper and lower.casefold() != upper.casefold():
            return f'{lower} / {upper}'
        if lower or upper:
            return lower or upper
    if all(integer(row[prefix + 'lgbicam']) in (0, None) for prefix in ordered) and any(
        integer(row[prefix + 'lgbicam']) == 0 for prefix in ordered
    ):
        return 'No national legislature'
    return None


def government(code, year, row, head_state, head_government, primary, regime):
    state_path = integer(row['v2expathhs'])
    government_path = integer(row['v2expathhg'])
    state_title = head_state[0] if head_state and head_state[0] else ''
    head_title = head_government[0] if head_government and head_government[0] else ''
    title = (head_title if primary else state_title) or state_title or head_title
    confidence = row['v2x_ex_confidence']
    elected_legislature = (head_government and (government_path == 7 or confidence >= 0.5)) or (
        state_path == 6 and confidence >= 0.5
    )

    if code == 'IND' and year <= 1858:
        return 'East India Company administration'
    if code == 'IND' and year <= 1947:
        return 'British colonial administration'
    if code == 'IND' and year <= 1950:
        return 'Parliamentary dominion'
    if code == 'IND':
        return 'Federal parliamentary republic'
    realm_start, realm_end = REALM_YEARS.get(code, (0, 0))
    if realm_start <= year <= realm_end:
        return 'Federal parliamentary monarchy' if code in {'AUS', 'CAN'} else 'Constitutional monarchy'
    if code == 'FRA' and 1959 <= year:
        return 'Semi-presidential republic'
    if code == 'AFG' and 2022 <= year:
        return 'Islamic emirate'
    if code == 'IRN' and 1980 <= year:
        return 'Islamic republic'
    if code == 'ARE' and 1972 <= year:
        return 'Federation of hereditary emirates'
    if code in {'SAU', 'BRN', 'OMN', 'QAT', 'SWZ'} and (
        state_path in (3, 4) or ROYAL_TITLE.search(state_title)
    ):
        return 'Hereditary monarchy'
    if code == 'CHE' and 1849 <= year:
        return 'Federal directorial republic'
    if code == 'PRK' and 1949 <= year:
        return 'One-party socialist state'
    if code == 'KOR' and 1898 <= year <= 1910:
        return 'Korean Empire'
    if code == 'PRT' and 1977 <= year:
        return 'Semi-presidential republic'
    if code == 'TUR' and 2019 <= year:
        return 'Presidential republic'
    if code == 'AFG' and 1800 <= year <= 1973:
        return 'Constitutional monarchy' if year >= 1965 else 'Hereditary monarchy'
    if code == 'MMR' and year >= 2022:
        return 'Military government'
    if code == 'HTI' and year in (2025, 2026):
        return 'Transitional administration'

    if re.search(r'military governor|military commander|occupation authority', title, re.I):
        return 'Military occupation'
    if re.search(r'viceroy|vicerégent|colonial governor|resident[- ]general', title, re.I) or (
        government_path == 1 and primary or state_path == 1 and not primary
    ):
        return 'Colonial or externally appointed administration'
    if TEMPORARY.search(title):
        return 'Transitional administration'
    if state_path in (3, 4) or ROYAL_TITLE.search(state_title) or (
        re.search(r'governor[- ]general', state_title, re.I) and regime in (2, 3)
    ):
        if code == 'JPN' and year <= 1867:
            return 'Tokugawa shogunate'
        return 'Constitutional monarchy' if elected_legislature or regime in (2, 3) else 'Hereditary monarchy'
    if (government_path if primary else state_path) == 5:
        return 'Military government'
    if (government_path if primary else state_path) == 2 and regime == 0:
        return 'One-party state'
    if not primary and state_path == 7:
        if government_path in (6, 7) and confidence >= 0.5:
            return 'Semi-presidential republic'
        return 'Presidential republic'
    if primary and government_path == 8:
        return 'Presidential republic'
    if elected_legislature:
        return 'Parliamentary republic'
    if regime in (0, 1, 2, 3):
        return REGIMES[regime]
    return None


def build_records(frame):
    series = defaultdict(list)
    names = {}
    for row in frame[FIELDS].to_dict('records'):
        code, year = row['country_text_id'], int(row['year']) + 1
        if not START_YEAR <= year <= END_YEAR:
            continue
        names[slug(row['country_name'])] = code
        head_state, head_government = office(row, 'hos'), office(row, 'hog')
        primary = bool(head_government and (
            not head_state or (head_state[1] == 'Collective executive' and head_government[1]) or (
                integer(row['v2exhoshog']) == 0 and row['v2ex_hosw'] <= 0.5
            )
        ))
        if code == 'IND' and year <= 1947 and head_state:
            primary = False
            if 1859 <= year:
                head_state[0] = 'Viceroy and Governor-General of India'
            if year == 1947 and head_government:
                head_government[0] = 'Vice President of the Viceroy’s Executive Council'
        if code == 'DEU' and year == 1933 and head_government:
            head_government[1] = 'Kurt von Schleicher'
        regime = integer(row['v2x_regime'])
        form = government(code, year, row, head_state, head_government, primary, regime)
        if not form:
            continue
        court = label(row['v3juhcname']) or label(row['v2juhcname']) if year <= 1900 else label(row['v2juhcname'])
        payload = [form, regime, head_state, head_government, int(primary), legislature(row, year <= 1900), court]
        bands = series[code]
        if bands and bands[-1][1] == year - 1 and bands[-1][2:] == payload:
            bands[-1][1] = year
        else:
            bands.append([year, year, *payload])
    return series, names


def build_atlas_names(series, names):
    names = names | ALIASES
    regions = {}
    for entry in json.loads((DATA / 'index.json').read_text(encoding='utf-8')):
        features = json.loads((DATA / entry['file']).read_text(encoding='utf-8'))['features']
        for feature in features:
            region = feature['properties']
            if not region.get('playable'):
                continue
            key = slug(region['historicalName'])
            code = names.get(key) or region.get('isoA3')
            if code in series:
                regions[key] = [code, *NAME_LIMITS[key]] if key in NAME_LIMITS else [code]
    return dict(sorted(regions.items()))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input', type=Path)
    options = parser.parse_args()
    frame = next(iter(pyreadr.read_r(str(options.input)).values()))
    series, names = build_records(frame)
    regions = build_atlas_names(series, names)
    used_codes = {row[0] for row in regions.values()}
    bundled = {code: series[code] for code in sorted(used_codes)}
    payload = {'dataset': 'V-Dem Country-Year Full+Others v16', 'regions': regions, 'series': bundled}
    (DATA / 'institution-history.json').write_text(json.dumps(payload, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print(f'{len(regions)} atlas names, {len(bundled)} country series, {sum(map(len, bundled.values()))} ranges')


if __name__ == '__main__':
    main()
