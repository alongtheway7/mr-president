"""Build public civic survey aggregates from locally downloaded source CSVs and tables."""

import csv
import hashlib
import io
import json
import re
import sys
import unicodedata
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]

CSV_SERIES = {
    'self-reported-trust-attitudes': ('social-trust', 'Trust in others', 'ivs'),
    'how-important-family-is-to-people-in-life': ('family-importance', 'Very important', 'ivs'),
    'share-people-trust-science': ('science-trust', 'Trust science', 'wellcome-2020'),
}
NAME_CODES = {
    'Bosnia Herzegovina': 'BIH', 'Congo, Rep.': 'COG', 'Northern Cyprus': 'OWID_CYN',
    'Northern Ireland': 'GB-NIR', 'The Gambia': 'GMB', 'UAE': 'ARE', 'UK': 'GBR', 'USA': 'USA',
}
FAVORABLE = {'A lot', 'Some'}


def normalize(name):
    ascii_name = unicodedata.normalize('NFKD', name).encode('ascii', 'ignore').decode('ascii')
    return re.sub(r'[^a-z0-9]+', '-', ascii_name.lower()).strip('-')


def workbook_sheets(archive):
    relations = {child.attrib['Id']: child.attrib['Target'] for child in
                 ElementTree.fromstring(archive.read('xl/_rels/workbook.xml.rels'))}
    workbook = ElementTree.fromstring(archive.read('xl/workbook.xml'))
    for sheet in workbook.findall('.//{*}sheet'):
        key = next(value for key, value in sheet.attrib.items() if key.endswith('}id'))
        target = relations[key]
        yield sheet.attrib['name'], target.lstrip('/') if target.startswith('/') else f'xl/{target}'


def strings(archive):
    return [''.join(node.itertext()) for node in ElementTree.fromstring(archive.read('xl/sharedStrings.xml'))]


def sheet_rows(archive, path, shared_strings):
    with archive.open(path) as source:
        for _, node in ElementTree.iterparse(source, events=('end',)):
            if not node.tag.endswith('}row'):
                continue
            cells = {}
            for cell in node:
                column = cell.attrib['r'].rstrip('0123456789')
                if column not in 'ABCDE' or len(column) != 1:
                    continue
                value = cell.findtext('{*}v')
                if value is not None and cell.attrib.get('t') == 's':
                    value = shared_strings[int(value)]
                cells[column] = value
            yield cells
            node.clear()


def wellcome_2018(path):
    questions = {'Q11B': 'government-confidence', 'Q12': 'science-trust'}
    counts = {}
    with ZipFile(path) as archive:
        sheet = dict(workbook_sheets(archive))['Question breakdown data']
        for row in sheet_rows(archive, sheet, strings(archive)):
            question, response, value = row.get('B'), row.get('D'), row.get('E')
            if question in questions and response in FAVORABLE and value is not None:
                counts.setdefault((row['A'], questions[question]), {})[response] = float(value)
    for (country, metric), values in counts.items():
        if FAVORABLE <= values.keys():
            yield country, metric, sum(values.values()), None


def wellcome_2025(path):
    questions = {'WP19990': 'government-confidence', 'WP19996': 'science-trust'}
    with ZipFile(path) as tables:
        for filename in sorted(tables.namelist()):
            if 'crosstabs_' not in filename.lower():
                continue
            with ZipFile(io.BytesIO(tables.read(filename))) as archive:
                shared_strings = strings(archive)
                for country, sheet in workbook_sheets(archive):
                    if 'cover sheet' in country.lower():
                        continue
                    counts = {}
                    for row in sheet_rows(archive, sheet, shared_strings):
                        question, response, value, n = (row.get(key) for key in 'BCDE')
                        if question in questions and response and value not in (None, 'Not collected') and n not in (None, 'Not collected'):
                            counts.setdefault(questions[question], {})[response] = (float(value), int(float(n)))
                    for metric, values in counts.items():
                        n = sum(result[1] for result in values.values())
                        if n and FAVORABLE <= values.keys() and abs(sum(result[0] for result in values.values()) - 100) < .5:
                            yield country, metric, sum(values[label][0] for label in FAVORABLE), n


def main():
    folder = Path(sys.argv[1])
    identity = json.loads((ROOT / 'src/profile-facts.json').read_text(encoding='utf-8'))['codes']
    identity.update({normalize(name): code for name, code in NAME_CODES.items()})
    records = {}
    names = {}

    def add(code, country, metric, year, value, source, scope=None, n=None):
        if not (code in {'OWID_KOS', 'OWID_CYN', 'GB-NIR'} or re.fullmatch(r'[A-Z]{3}', code)):
            raise ValueError(f'Unknown survey identity for {country}: {code}')
        if not 0 <= value <= 100:
            raise ValueError(f'Invalid share in {country}, {metric}, {year}: {value}')
        names[normalize(country)] = code
        series = records.setdefault(code, {}).setdefault(metric, {})
        if year in series:
            raise ValueError(f'Duplicate survey result in {country}, {metric}, {year}')
        observation = [year, round(value, 1), source]
        if scope or n:
            observation.extend((scope, n))
        series[year] = observation

    for slug, (metric, column, source) in CSV_SERIES.items():
        with (folder / f'{slug}.csv').open(encoding='utf-8-sig', newline='') as file:
            for row in csv.DictReader(file):
                if not row[column]:
                    continue
                country = row['Entity']
                code = row['Code'] or identity.get(normalize(country), '')
                add(code, country, metric, int(row['Year']), float(row[column]), source,
                    row.get(f'{column} (Annotations)') or None)

    for year, file, reader in [(2018, 'wellcome-2018.xlsx', wellcome_2018), (2025, 'wellcome-2026.zip', wellcome_2025)]:
        for country, metric, value, n in reader(folder / file):
            scope = 'Online panel, mainland China' if country == 'China' and year == 2025 else None
            add(identity.get(normalize(country), ''), country, metric, year, value, f'wellcome-{year}', scope, n)

    files = [*[f'{slug}.csv' for slug in CSV_SERIES], 'wellcome-2018.xlsx', 'wellcome-2026.zip']
    hashes = {name: hashlib.sha256((folder / name).read_bytes()).hexdigest() for name in files}
    data = {'names': names, 'records': {
        code: {metric: [series[year] for year in sorted(series)] for metric, series in metrics.items()}
        for code, metrics in records.items()
    }, 'sourceHashes': hashes}
    output = ROOT / 'src/civic-beliefs.json'
    output.write_text(json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(',', ':')) + '\n', encoding='utf-8')
    print(f'Built {sum(len(series) for metrics in records.values() for series in metrics.values())} observations for {len(records)} survey areas.')


if __name__ == '__main__':
    main()
