"""Build approximate military scale factors from public COW historical data."""
import csv
import io
import json
import math
import sys
import zipfile
from pathlib import Path

with zipfile.ZipFile(sys.argv[1]) as archive:
    data = archive.read('NMCv7/NMC-v7-abridged.zip')
with zipfile.ZipFile(io.BytesIO(data)) as archive:
    rows = list(csv.DictReader(archive.read('NMC-70-abridged.csv').decode('utf-8-sig').splitlines()))

with open(sys.argv[2], encoding='utf-8-sig', newline='') as file:
    codes = {row['cow_code']: row['country_short'] for row in csv.DictReader(file, delimiter='\t') if row['cow_code'] and row['country_short']}
codes.update({'2': 'USA', '20': 'CAN', '200': 'GBR', '220': 'FRA', '255': 'DEU', '260': 'DEU', '365': 'RUS', '710': 'CHN', '740': 'JPN', '750': 'IND'})
series = {}
headcounts = {}
for row in rows:
    code = codes.get(row['ccode'])
    personnel = float(row['milper'])
    if code and personnel > 0:
        score = round(max(.65, min(1.35, .55 + .17 * math.log10(1 + personnel))), 2)
        series.setdefault(code, {})[row['year']] = score
        # NMC reports military personnel in thousands.
        headcounts.setdefault(code, {})[row['year']] = round(personnel * 1000)

target = Path(__file__).resolve().parents[1] / 'public' / 'data' / 'military-material.json'
target.write_text(json.dumps(series, separators=(',', ':'), sort_keys=True) + '\n', encoding='utf-8')
target.with_name('military-personnel.json').write_text(json.dumps(headcounts, separators=(',', ':'), sort_keys=True) + '\n', encoding='utf-8')
print(f'{len(series)} country series')
