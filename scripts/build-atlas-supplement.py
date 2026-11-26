"""Rebuild dated atlas supplements and optionally import the 1970 reference.

Run node scripts/history.mjs before building from clean sources. This optional
atlas maintenance command requires Shapely 2.1 and leaves all base assets intact.
"""

import json
import re
from argparse import ArgumentParser
from math import hypot
from pathlib import Path
from unicodedata import normalize

from shapely.geometry import LineString, MultiPolygon, shape
from shapely.geometry.polygon import orient
from shapely.ops import linemerge, split, unary_union


DATA = Path(__file__).resolve().parents[1] / "public" / "data"
MINNESOTA = "University of Minnesota, Historical National Boundaries"
MINNESOTA_LICENSE = "CC-BY-3.0-US"
MINNESOTA_NAMES = {
    "Congo DRC": "Democratic Republic of the Congo",
    "Mongolian Republic": "Mongolia",
    "Soviet Union": "USSR",
    "Southern Yemen": "South Yemen",
}
POST_SOVIET_REGIONS = {
    "armenia": "ARM", "azerbaijan": "AZE", "byelarus": "BLR", "estonia": "EST",
    "georgia": "GEO", "kazakhstan": "KAZ", "kyrgyzstan": "KGZ", "latvia": "LVA",
    "lithuania": "LTU", "moldova": "MDA", "russia": "RUS", "tajikistan": "TJK",
    "turkmenistan": "TKM", "ukraine": "UKR", "uzbekistan": "UZB",
}


def read(filename):
    return json.loads((DATA / filename).read_text(encoding="utf-8"))


def feature(collection, feature_id):
    return next(item for item in collection["features"] if item["id"] == feature_id)


def region(feature_id, name):
    return {
        "type": "Feature", "id": feature_id,
        "properties": {"id": feature_id, "name": name, "historicalName": name, "sovereign": name, "playable": True},
    }


def extend_endpoint(endpoint, adjacent, distance=0.5):
    """Continue the source line far enough to cross the older external outline."""
    dx, dy = endpoint[0] - adjacent[0], endpoint[1] - adjacent[1]
    length = hypot(dx, dy)
    return (endpoint[0] + distance * dx / length, endpoint[1] + distance * dy / length)


def store_shape(item, boundaries, iso, year):
    parts = [boundaries] if boundaries.geom_type == "Polygon" else list(boundaries.geoms)
    coordinates = []
    for part in parts:
        polygon = orient(part, sign=-1)
        rings = [polygon.exterior, *polygon.interiors]
        coordinates.append([[[round(x, 4), round(y, 4)] for x, y in ring.coords] for ring in rings])
    centroid = max(parts, key=lambda part: part.area).centroid
    item["geometry"] = {"type": "MultiPolygon", "coordinates": coordinates}
    item["properties"].update(isoA3=iso, centroid=[round(centroid.x, 4), round(centroid.y, 4)], sourceYear=year)


def write_reference(collection, year, base_year, label, source="Historical Basemaps", license_name="GPL-3.0-only"):
    filename = f"world-{year}.geojson"
    collection["metadata"].update(sourceYear=year, referenceYear=base_year, source=source,
                                  referenceLabel=label, license=license_name)
    (DATA / filename).write_text(json.dumps(collection, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return {
        "year": year, "referenceYear": base_year, "file": filename, "source": source,
        "license": license_name,
        "countries": sum(item["properties"]["playable"] for item in collection["features"]),
        "label": label,
    }


def import_1970(path):
    source = json.loads(path.read_text(encoding="utf-8"))
    modern = {item["id"]: item["properties"] for item in read("world-modern-expanded.geojson")["features"]}
    features = []
    ids = set()
    for item in source["features"]:
        name = item["properties"]["NAME"].strip()
        name = MINNESOTA_NAMES.get(name, name)
        if name == "Antarctica":
            result = region("unmapped-land", "Unmapped land")
            result["properties"]["playable"] = False
        else:
            slug = normalize("NFKD", name).encode("ascii", "ignore").decode("ascii")
            result = region(re.sub(r"[^a-z0-9]+", "-", slug.lower()).strip("-"), name)
        region_id = result["id"]
        if not region_id or region_id in ids:
            raise ValueError(f"Missing or duplicate 1970 region ID for {name}.")
        ids.add(region_id)
        geometry = shape(item["geometry"])
        if geometry.geom_type not in {"Polygon", "MultiPolygon"} or not geometry.is_valid:
            raise ValueError(f"Invalid 1970 geometry for {name}.")
        store_shape(result, geometry, modern.get(region_id, {}).get("isoA3"), 1970)
        result["properties"].pop("sovereign")
        result["properties"]["borderPrecision"] = 1
        features.append(result)
    if len(features) != 236 or not {"ussr", "north-vietnam", "south-vietnam", "north-yemen", "south-yemen"} <= ids:
        raise ValueError("The normalized University of Minnesota 1970 roster differs from the reviewed layer.")
    return {
        "type": "FeatureCollection", "features": features,
        "metadata": {"revision": "10.13020/146x-1412", "referenceOnly": True},
    }


def add_bangladesh(base, year):
    pakistan = feature(base, "pakistan")
    historical_pakistan = shape(pakistan["geometry"])
    eastern = [part for part in historical_pakistan.geoms if part.bounds[0] > 85]
    western = [part for part in historical_pakistan.geoms if part.bounds[2] < 85]
    if not eastern or not western or len(eastern) + len(western) != len(historical_pakistan.geoms):
        raise ValueError("Expected Pakistan to contain two disjoint groups of land.")
    bangladesh = region("bangladesh", "Bangladesh")
    store_shape(bangladesh, MultiPolygon(eastern), "BGD", year)
    store_shape(pakistan, MultiPolygon(western), "PAK", year)
    base["features"].append(bangladesh)


def reunify_vietnam(base):
    parts = [shape(feature(base, name)["geometry"]) for name in ("north-vietnam", "south-vietnam")]
    united = unary_union(parts)
    if not united.is_valid or abs(sum(part.area for part in parts) - united.area) > 1e-8:
        raise ValueError("North and South Vietnam do not form a valid union.")
    vietnam = region("vietnam", "Vietnam")
    store_shape(vietnam, united, "VNM", 1977)
    base["features"] = [item for item in base["features"] if item["id"] not in {"north-vietnam", "south-vietnam"}]
    base["features"].append(vietnam)


def minnesota_references(base):
    original = write_reference(base, 1970, 1970, "1970 border reference · University of Minnesota", MINNESOTA, MINNESOTA_LICENSE)
    add_bangladesh(base, 1972)
    after_bangladesh = write_reference(base, 1972, 1970, "1970 borders with independent Bangladesh", MINNESOTA, MINNESOTA_LICENSE)
    reunify_vietnam(base)
    after_vietnam = write_reference(base, 1977, 1970, "1970 borders with Bangladesh and reunified Vietnam", MINNESOTA, MINNESOTA_LICENSE)
    return [original, after_bangladesh, after_vietnam]


def reunify_germany(base, later):
    east = shape(feature(base, "east-germany")["geometry"])
    west = shape(feature(base, "west-germany")["geometry"])
    germany = feature(later, "germany")
    united = east.union(west)
    # Check the two 1960 halves against the independent 1994 reference.
    if not united.is_valid or united.symmetric_difference(shape(germany["geometry"])).area > united.area * 0.002:
        raise ValueError("The reunified border differs unexpectedly from the 1994 Germany reference.")
    store_shape(germany, united, "DEU", 1991)
    base["features"] = [f for f in base["features"] if f["id"] not in {"east-germany", "west-germany"}]
    base["features"].append(germany)
    return write_reference(base, 1991, 1960, "1960 borders with reunified Germany")


def dissolve_soviet_union(base, later):
    historical_ussr = shape(feature(base, "ussr")["geometry"])
    successors = [feature(later, region_id) for region_id in POST_SOVIET_REGIONS]
    shapes = [shape(region["geometry"]) for region in successors]
    combined = unary_union(shapes)
    if abs(sum(region.area for region in shapes) - combined.area) > 1e-8:
        raise ValueError("The Soviet successor polygons overlap.")
    if historical_ussr.symmetric_difference(combined).area > historical_ussr.area * 0.002:
        raise ValueError("The Soviet successor polygons differ unexpectedly from the 1960 outline.")
    for region in successors:
        region["properties"].update(isoA3=POST_SOVIET_REGIONS[region["id"]], sourceYear=1992)
        if region["id"] == "byelarus":
            region["id"] = "belarus"
            region["properties"].update(id="belarus", name="Belarus", historicalName="Belarus", sovereign="Belarus")
    base["features"] = [f for f in base["features"] if f["id"] != "ussr"]
    base["features"].extend(successors)
    return write_reference(base, 1992, 1960, "1960 borders with reunified Germany and post-Soviet states")


def split_sudan():
    old = read("world-2010.geojson")
    modern = read("world-modern-expanded.geojson")
    historical_sudan = feature(old, "sudan")
    south_sudan = feature(modern, "south-sudan")
    original = shape(historical_sudan["geometry"])
    north = shape(feature(modern, "sudan")["geometry"])
    south = shape(south_sudan["geometry"])
    border = linemerge(north.boundary.intersection(south.boundary))
    if border.geom_type != "LineString":
        raise ValueError("Expected one continuous Sudan–South Sudan border.")
    points = list(border.coords)
    cutter = LineString([
        extend_endpoint(points[0], points[1]), *points, extend_endpoint(points[-1], points[-2]),
    ])
    pieces = sorted(split(original, cutter).geoms, key=lambda piece: piece.intersection(south).area, reverse=True)
    if len(pieces) != 2:
        raise ValueError("The historical Sudan boundary did not partition into exactly two territories.")
    new_south, new_north = pieces
    if new_south.intersection(south).area < south.area * 0.95 or new_north.intersection(north).area < north.area * 0.95:
        raise ValueError("The split moved too far from the source country shapes.")
    if new_south.union(new_north).symmetric_difference(original).area >= 1e-8:
        raise ValueError("The split modified the 2010 outer boundary.")
    store_shape(historical_sudan, new_north, "SDN", 2012)
    store_shape(south_sudan, new_south, "SSD", 2012)
    old["features"].append(south_sudan)
    return write_reference(old, 2012, 2010, "2010 borders with South Sudan split", "Historical Basemaps and Natural Earth 5.1.2")


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--umn-1970", type=Path, help="Cleaned, simplified official University of Minnesota 1970 GeoJSON")
    args = parser.parse_args()
    cold_war = read("world-1960.geojson")
    after_cold_war = read("world-1994.geojson")
    add_bangladesh(cold_war, 1991)
    supplements = [reunify_germany(cold_war, after_cold_war), dissolve_soviet_union(cold_war, after_cold_war), split_sudan()]
    if args.umn_1970:
        supplements.extend(minnesota_references(import_1970(args.umn_1970)))
    elif (DATA / "world-1970.geojson").exists():
        supplements.extend(minnesota_references(read("world-1970.geojson")))
    filenames = {entry["file"] for entry in supplements}
    index = [entry for entry in read("index.json") if entry["file"] not in filenames]
    index.extend(supplements)
    index.sort(key=lambda entry: entry["year"])
    (DATA / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
