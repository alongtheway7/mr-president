"""Build country facts from locally downloaded source files. See docs/institutions-sources.md."""

import argparse
import csv
import hashlib
import io
import json
import re
import unicodedata
import zipfile
from collections import defaultdict
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]

# Keep historical series separate from the states that succeeded them.
FORMER_CODES = {
    'Czechoslovakia': 'OWID_CZS', 'East Germany': 'OWID_GDR', 'West Germany': 'OWID_GFR',
    'USSR': 'OWID_USS', 'Yugoslavia': 'OWID_YGS',
}
NAME_ALIASES = {
    'Bahamas, The': 'BHS', 'Burma': 'MMR', 'Cape Verde': 'CPV', 'Cabo Verde': 'CPV',
    'Congo': 'COG', 'Congo Brazzaville': 'COG', 'Congo (Brazzaville)': 'COG',
    'Congo, Dem. Rep.': 'COD', 'Congo (Kinshasa)': 'COD', 'Congo, Democratic Republic': 'COD',
    'Czech Republic': 'CZE', 'Democratic Republic of Congo': 'COD', 'DR Congo': 'COD',
    'East Timor': 'TLS', 'Eswatini': 'SWZ', 'Gambia, The': 'GMB', 'Hong Kong SAR, China': 'HKG',
    'Iran, Islamic Rep.': 'IRN', 'Ivory Coast': 'CIV', 'Cote d’Ivoire': 'CIV',
    'Korea, Dem. Rep.': 'PRK', 'Korea, Rep.': 'KOR', 'Lao PDR': 'LAO', 'Macao SAR, China': 'MAC',
    'Micronesia (Federated States of)': 'FSM', 'Micronesia, Fed. Sts.': 'FSM',
    'Northern Macedonia': 'MKD', 'Macedonia': 'MKD', 'North Macedonia': 'MKD',
    'Palestinian territories': 'PSE', 'State of Palestine': 'PSE', 'Republic of the Congo': 'COG',
    'Russian Federation': 'RUS', 'Serbia and Montenegro': 'OWID_YGS', 'Slovak Republic': 'SVK',
    'South Korea': 'KOR', 'South Vietnam': 'VDR', 'North Vietnam': 'VNM-NORTH',
    'Swaziland': 'SWZ', 'Syria': 'SYR', 'Taiwan': 'TWN', 'Timor Leste': 'TLS',
    'Turkey': 'TUR', 'Türkiye': 'TUR', 'United States of America': 'USA', 'Viet Nam': 'VNM',
    'West Bank and Gaza': 'PSE', 'Yemen, Rep.': 'YEM', 'Zaire': 'COD',
    **FORMER_CODES,
}
COW_OVERRIDES = {
    '2': 'USA', '200': 'GBR', '220': 'FRA', '255': 'DEU', '260': 'OWID_GFR', '265': 'OWID_GDR',
    '315': 'OWID_CZS', '345': 'OWID_YGS', '365': 'RUS', '678': 'YEM-NORTH', '679': 'YEM', '680': 'YEM-SOUTH',
    '710': 'CHN', '713': 'TWN', '732': 'KOR', '731': 'PRK', '816': 'VNM-NORTH', '817': 'VDR',
}
WRP_GROUPS = {
    'chrstgenpct': ('Christianity', ('chrstcatpct', 'chrstorthpct', 'chrstprotpct', 'chrstangpct')),
    'islmgenpct': ('Islam', ('islmsunpct', 'islmshipct', 'islmibdpct')),
    'judgenpct': ('Judaism', ()), 'budgenpct': ('Buddhism', ()), 'hindgenpct': ('Hinduism', ()),
    'sikhgenpct': ('Sikhism', ()), 'shntgenpct': ('Shinto', ()), 'taogenpct': ('Daoism', ()),
    'jaingenpct': ('Jainism', ()), 'confgenpct': ('Confucian traditions', ()),
    'zorogenpct': ('Zoroastrianism', ()), 'bahgenpct': ('Baháʼí Faith', ()),
    'anmgenpct': ('Traditional religions', ()), 'nonreligpct': ('Religiously unaffiliated', ()),
    'syncgenpct': ('Syncretic traditions', ()), 'othrgenpct': ('Other religions', ()),
}
DENOMINATIONS = {
    'chrstcatpct': 'Catholic Christianity', 'chrstorthpct': 'Orthodox Christianity',
    'chrstprotpct': 'Protestant Christianity', 'chrstangpct': 'Anglican Christianity',
    'islmsunpct': 'Sunni Islam', 'islmshipct': 'Shia Islam', 'islmibdpct': 'Ibadi Islam',
}
PEW_GROUPS = {
    'Christians': 'Christianity', 'Muslims': 'Islam', 'Religiously_unaffiliated': 'Religiously unaffiliated',
    'Buddhists': 'Buddhism', 'Hindus': 'Hinduism', 'Jews': 'Judaism', 'Other_religions': 'Other religions',
}
# These Pew rows rely on World Religion Database estimates instead of nationally
# representative composition data. See Pew's source appendix and methodology.
PEW_WRD_ONLY = {
    'AFG', 'CUB', 'DJI', 'DZA', 'ERI', 'ESH', 'GLP', 'GUF', 'GUM', 'LBY', 'MAR', 'MRT', 'MTQ', 'MYT',
    'NCL', 'PRK', 'PYF', 'REU', 'SLB', 'SOM', 'SSD', 'SYR', 'YEM',
}
UNCLASSIFIED_RELIGION_GROUPS = {'Other religions', 'Traditional religions', 'Syncretic traditions'}
CHAT_SIGNALS = {
    'rail': (1825, 0, ('railline',)), 'telegraph': (1837, 0, ('telegram',)),
    'steel': (1856, 0, ('steel_acidbess', 'steel_basicbess', 'steel_bof', 'steel_eaf', 'steel_ohf')),
    'electricity': (1882, 0, ('elecprod',)), 'radio': (1895, 0, ('radio',)),
    'aviation': (1903, 0, ('aviationpkm', 'aviationtkm')), 'computers': (1946, 0, ('computer',)),
    'internet': (1991, 0, ('internetuser',)),
}


def normalized(name):
    ascii_name = unicodedata.normalize('NFKD', name).encode('ascii', 'ignore').decode('ascii')
    return re.sub(r'[^a-z0-9]+', '-', ascii_name.lower()).strip('-')


def rows(path, delimiter=','):
    with path.open(encoding='utf-8-sig', newline='') as source:
        yield from csv.DictReader(source, delimiter=delimiter)


def number(value):
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0


def admitted(code):
    return bool(re.fullmatch(r'[A-Z]{3}|OWID_KOS', code)) or code in FORMER_CODES.values()


def population(path):
    by_code = defaultdict(dict)
    codes_by_name = {}
    for row in rows(path):
        code, name = row['Code'], row['Entity']
        if not admitted(code):
            continue
        codes_by_name[normalized(name)] = code
        year = int(row['Year'])
        value = row['Population'] or row['Population (projections) (Projected)']
        if 1800 <= year <= 2100 and value:
            by_code[code][year] = round(float(value))
    return by_code, {**codes_by_name, **{normalized(name): code for name, code in NAME_ALIASES.items()}}


def religious_record(source, shares, limitation=None):
    ranked = sorted(shares, key=lambda item: item[2], reverse=True)
    if not ranked or ranked[0][2] <= 0:
        return None
    family, label, share = ranked[0]
    communities = [label for _, label, share in ranked if share >= .01] or [label]
    if not limitation and not .97 <= sum(share for _, _, share in ranked) <= 1.03:
        limitation = 'The recorded groups do not cover a comparable full population.'
    if not limitation and share > .5 and family in UNCLASSIFIED_RELIGION_GROUPS:
        limitation = 'The largest reported group combines several traditions.'
    percentage = round(100 * share, 1)
    if not limitation and share > .5 and percentage == 50:
        limitation = 'The largest group is approximately half the population.'
    if limitation:
        return [source, communities, 'limited', None, None, limitation]
    if share > .5:
        return [source, communities, 'majority', family, percentage]
    return [source, communities, 'mixed']


def religion(folder, leaders, codes):
    data = defaultdict(dict)
    cow = {row['cow_code']: row['country_short'] for row in rows(leaders, '\t') if row['cow_code'] and row['country_short']}
    cow.update(COW_OVERRIDES)
    for row in rows(folder / 'religion.csv'):
        year = int(row['year'])
        code = cow.get(row['state'])
        if code == 'RUS' and year < 1992:
            code = 'OWID_USS'
        if code == 'VNM-NORTH' and year >= 1976:
            code = 'VNM'
        if not code:
            continue
        shares = []
        for column, (family, subdivisions) in WRP_GROUPS.items():
            share = number(row[column])
            label = family
            if subdivisions:
                preferred = max(subdivisions, key=lambda subdivision: number(row[subdivision]))
                if share and number(row[preferred]) >= .75 * share:
                    label = DENOMINATIONS[preferred]
            shares.append((family, label, share))
        limitation = None
        if code == 'PRK' or row['reliabilevel'] not in ('High', 'Medium'):
            limitation = 'The historical estimates have limited reliability.'
        if row['dualrelig'] == '1':
            limitation = 'The estimate includes overlapping religious affiliations.'
        found = religious_record('World Religion Project', shares, limitation)
        if found:
            data[code][year] = found

    with zipfile.ZipFile(folder / 'pew.zip') as archive:
        filename = next(name for name in archive.namelist() if name.endswith('(percentages).csv'))
        with archive.open(filename) as source:
            for row in csv.DictReader(io.TextIOWrapper(source, encoding='utf-8-sig')):
                code = codes.get(normalized(row['Country']))
                if not code or row['Level'] != '1':
                    continue
                year = int(row['Year'])
                limitation = 'Population estimates rely on the World Religion Database.' if code in PEW_WRD_ONLY or (code == 'COM' and year == 2020) else None
                found = religious_record('Pew Research Center', ((label, label, number(row[column]) / 100) for column, label in PEW_GROUPS.items()), limitation)
                if found:
                    data[code][year] = found
    return data


def indicator_rows(path):
    for row in rows(path):
        if admitted(row['Code']):
            value = next((value for column, value in row.items() if column not in ('Entity', 'Code', 'Year') and value), None)
            if value is not None:
                yield row['Code'], int(row['Year']), float(value)


def adoption(folder, codes):
    records = defaultdict(dict)

    def mark(code, tech, year, source):
        current = records[code].get(tech)
        if current is None or year < current[0]:
            records[code][tech] = [year, source]

    for row in rows(folder / 'chat.csv'):
        code = codes.get(normalized(row['country_name']))
        if not code:
            continue
        year = int(row['year'])
        for tech, (gate, threshold, columns) in CHAT_SIGNALS.items():
            if year >= gate and any(number(row[column]) > threshold for column in columns):
                mark(code, tech, year, 'CHAT')

    for tech, indicator, threshold, gate, source in (
        ('internet', 'internet', 1, 1991, 'ITU'),
        ('sanitation', 'sanitation', 30, 1850, 'WHO/UNICEF JMP'),
        ('renewables', 'wind', .5, 2000, 'Ember/OWID'),
        ('renewables', 'solar', .5, 2000, 'Ember/OWID'),
    ):
        for code, year, value in indicator_rows(folder / f'{indicator}.csv'):
            if year >= gate and value >= threshold:
                mark(code, tech, year, source)
    return records


def series(values):
    return [[year, value] for year, value in sorted(values.items())]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source_folder', type=Path)
    parser.add_argument('leaders_tsv', type=Path)
    args = parser.parse_args()
    folder = args.source_folder
    populations, codes = population(folder / 'population.csv')
    religions = religion(folder, args.leaders_tsv, codes)
    technology = adoption(folder, codes)
    agriculture = defaultdict(dict)
    for code, year, value in indicator_rows(folder / 'agriculture.csv'):
        agriculture[code][year] = round(value, 1)

    compact_population = {}
    for code, values in populations.items():
        start, end = min(values), max(values)
        compact_population[code] = [start, [values.get(year) for year in range(start, end + 1)]]

    filenames = ['agriculture.csv', 'chat.csv', 'internet.csv', 'pew.zip', 'population.csv', 'religion.csv', 'sanitation.csv', 'solar.csv', 'wind.csv']
    source_hashes = {name: hashlib.sha256((folder / name).read_bytes()).hexdigest() for name in filenames}
    source_hashes['leaders.tsv'] = hashlib.sha256(args.leaders_tsv.read_bytes()).hexdigest()
    output = {'codes': codes, 'population': compact_population, 'religion': {code: series(values) for code, values in religions.items()},
              'technology': technology, 'agriculture': {code: series(values) for code, values in agriculture.items()}, 'sourceHashes': source_hashes}
    (ROOT / 'src' / 'profile-facts.json').write_text(json.dumps(output, ensure_ascii=False, sort_keys=True, separators=(',', ':')) + '\n', encoding='utf-8')
    print(f'{len(populations)} population, {len(religions)} religion, {len(technology)} technology, {len(agriculture)} agriculture series')


if __name__ == '__main__':
    main()
