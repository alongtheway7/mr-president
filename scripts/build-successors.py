"""Cuts the empires of the historical timelines along the borders that followed them.

Reads the atlas files in public/data and writes public/data/successors.json:
  { year: { countryId: [{ name, geometry }] } }
Every piece becomes a sector of its country. Needs shapely. Run from the project folder when the atlas changes.
"""
import json
from shapely.geometry import box, mapping, shape
from shapely.ops import unary_union
from shapely.validation import make_valid

CACHE = {}


def atlas(year):
    if year not in CACHE:
        with open(f'public/data/world-{year}.geojson', encoding='utf8') as file:
            CACHE[year] = {f['properties']['id']: make_valid(shape(f['geometry'])) for f in json.load(file)['features']}
    return CACHE[year]


def west(lon):
    return box(-181, -90, lon, 90)


def east(lon):
    return box(lon, -90, 181, 90)


# For each empire: pieces in order. A piece is (name, year, [ids]) or (name, area). What is left over goes to the last piece it touches.
PLAN = {
    1914: {
        'austro-hungarian-empire': [('Bohemia and Slovakia', 1920, ['czechoslovakia']), ('Galicia', 1920, ['poland']), ('Transylvania', 1920, ['romania']),
                                    ('Croatia and Bosnia', 1920, ['yugoslavia']), ('Trentino and Trieste', 1920, ['italy']), ('Hungary', 1920, ['hungary']), ('Austria', 1920, ['austria'])],
        'russian-empire': [('Russian Poland', 1938, ['poland']), ('Lithuania', 1938, ['lithuania']), ('Latvia', 1938, ['latvia']), ('Estonia', 1938, ['estonia']), ('Bessarabia', 1938, ['romania']),
                           ('Ukraine', 1994, ['ukraine']), ('Siberia', east(62)), ('Russia', None)],
        'ottoman-empire': [('Syria and Lebanon', 1920, ['syria-france']), ('Mesopotamia', 1920, ['mesopotamia-gb', 'emirate-of-bin-shal-an', 'unmapped-land']), ('Palestine', 1920, ['mandatory-palestine-gb']),
                           ('Hejaz', 1920, ['hejaz']), ('Armenian highlands', 1920, ['armenia']), ('Smyrna and Thrace', 1920, ['greece']), ('Anatolia', None)],
        'german-empire': [('Posen and West Prussia', 1920, ['poland']), ('East Prussia', 1920, ['east-prussia', 'lithuania']), ('Alsace-Lorraine', 1920, ['france']), ('Prussia', east(11)), ('Rhineland and Bavaria', None)],
    },
    1938: {
        'germany': [('Austria', 1945, ['austria']), ('Sudetenland', 1945, ['czechoslovakia']), ('Silesia and Prussia', 1945, ['poland', 'ussr']), ('Eastern Germany', 1945, ['germany-soviet']), ('Western Germany', None)],
        'poland': [('Eastern Poland', 1945, ['ussr']), ('Western Poland', west(19)), ('Central Poland', None)],
        'czechoslovakia': [('Ruthenia', 1945, ['ussr']), ('Slovakia', 1994, ['slovakia']), ('Bohemia and Moravia', None)],
        'empire-of-japan': [('Korea', 1945, ['korea-ussr', 'korea-usa']), ('Taiwan', 1945, ['taiwan']), ('Manchuria', 1945, ['manchuria', 'ussr']), ('Japan', None)],
        'romania': [('Bessarabia', 1945, ['ussr']), ('Romania', None)],
        'ussr': [('Ukraine', 1994, ['ukraine']), ('Belarus', 1994, ['byelarus']), ('Caucasus', 1994, ['georgia', 'armenia', 'azerbaijan']), ('Central Asia', 1994, ['kazakhstan', 'uzbekistan', 'turkmenistan', 'kyrgyzstan', 'tajikistan']),
                 ('Siberia', east(62)), ('Volga', east(43)), ('Moscow and Leningrad', None)],
    },
    1962: {
        'vietnam': [('North Vietnam', box(90, 17, 120, 30)), ('South Vietnam', None)],
    },
    1991: {
        'ussr': [('Estonia', 1994, ['estonia']), ('Latvia', 1994, ['latvia']), ('Lithuania', 1994, ['lithuania']), ('Belarus', 1994, ['byelarus']), ('Ukraine', 1994, ['ukraine']), ('Moldova', 1994, ['moldova']),
                 ('Georgia', 1994, ['georgia']), ('Armenia', 1994, ['armenia']), ('Azerbaijan', 1994, ['azerbaijan']), ('Kazakhstan', 1994, ['kazakhstan']), ('Uzbekistan', 1994, ['uzbekistan']),
                 ('Turkmenistan', 1994, ['turkmenistan']), ('Kyrgyzstan', 1994, ['kyrgyzstan']), ('Tajikistan', 1994, ['tajikistan']), ('Russia', None)],
        'yugoslavia': [('Slovenia', 1994, ['slovenia']), ('Croatia', 1994, ['croatia']), ('Bosnia and Herzegovina', 1994, ['bosnia-and-herzegovina']), ('Macedonia', 1994, ['macedonia']), ('Montenegro', 1994, ['montenegro']), ('Serbia', None)],
        'czechoslovakia': [('Slovakia', 1994, ['slovakia']), ('Czech Republic', None)],
    },
}
SOURCE = {1962: 1960}


def polygons(geometry, least):
    parts = [geometry] if geometry.geom_type == 'Polygon' else [g for g in getattr(geometry, 'geoms', []) if g.geom_type == 'Polygon']
    return sorted((part for part in parts if part.area >= least), key=lambda part: -part.area)


def cut(base, plan):
    left = base
    pieces = []
    for name, *rest in plan:
        if rest[0] is None:
            pieces.append([name, left])
            left = left.difference(left)
            continue
        area = rest[0] if len(rest) == 1 else unary_union([atlas(rest[0])[key] for key in rest[1] if key in atlas(rest[0])])
        missing = [] if len(rest) == 1 else [key for key in rest[1] if key not in atlas(rest[0])]
        if missing:
            print('  missing', rest[0], missing)
        part = left.intersection(area)
        left = left.difference(area)
        pieces.append([name, part])
    # Slivers between two atlases join the neighbour they share the longest border with.
    whole = max(base.area, 1)
    tidy = {name: [] for name, _ in pieces}
    crumbs = []
    for name, geometry in pieces:
        parts = polygons(geometry, 0)
        for index, part in enumerate(parts):
            (tidy[name] if index == 0 or part.area > whole * .004 else crumbs).append(part)
    for crumb in crumbs:
        near = max(tidy, key=lambda name: sum(crumb.buffer(.01).intersection(part).area for part in tidy[name]))
        touching = any(crumb.buffer(.01).intersects(part) for part in tidy[near])
        tidy[near if touching else pieces[-1][0]].append(crumb)
    result = []
    for name, _ in pieces:
        joined = unary_union(tidy[name]).buffer(0)
        parts = polygons(joined, 1e-5)
        if not parts:
            print('  empty', name)
            continue
        result.append((name, joined, parts))
    return result


output = {}
for year, empires in PLAN.items():
    output[year] = {}
    for key, plan in empires.items():
        base = atlas(SOURCE.get(year, year))[key]
        pieces = cut(base, plan)
        print(year, key, ', '.join(f'{name} {geometry.area / base.area * 100:.1f}%' for name, geometry, _ in pieces))
        output[year][key] = [{'name': name, 'geometry': {'type': 'MultiPolygon', 'coordinates': [
            [[[round(x, 3), round(y, 3)] for x, y in ring.coords] for ring in [part.exterior, *part.interiors]] for part in parts]}} for name, _, parts in pieces]

with open('public/data/successors.json', 'w', encoding='utf8') as file:
    json.dump(output, file, ensure_ascii=False, separators=(',', ':'))
