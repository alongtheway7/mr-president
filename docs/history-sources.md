# Historical map sources and limitations

The bundled maps are references for gameplay, not authoritative territorial claims.

## Historical Basemaps

- Creator: André Ourednik and contributors.
- Source: https://github.com/aourednik/historical-basemaps
- Pinned revision: `4b5039e50d8d2464b065bd76ad6086cd4597108d`.
- License: GNU GPL version 3. The complete upstream license is shipped at `/data/historical-basemaps-LICENSE.txt`. The attributed normalized data remains under that license. This is isolated map data; preserve the license, attribution and source import script when redistributing it.
- Included snapshots: 1800, 1815, 1878, 1880, 1900, 1914, 1920, 1930, 1938, 1945, 1960, 1994, 2000, 2010.
- The upstream author explicitly calls the dataset a work in progress. It combines states, dependencies and cultural regions; these categories must not be presented as equally independent historical sovereign states.
- Blank names are retained as unplayable land. Repeated exact names are merged into a MultiPolygon. Other names are preserved, including source terminology. `sovereign` preserves upstream authority information where present; it is not independently verified.
- Coordinates are rounded to four decimal places. Label anchors use the centroid of the largest polygon after antimeridian unwrapping. These are visual anchors, not capitals.

## Modern map

- Source: Natural Earth vector, release `v5.1.2`, Admin 0 Countries.
- New modern worlds use the [1:50m reference](https://github.com/nvkelso/natural-earth-vector/blob/v5.1.2/geojson/ne_50m_admin_0_countries.geojson) with 205 playable regions. It includes 29 small states omitted from the previous map, including Singapore, Bahrain, Malta and Vatican City.
- Existing worlds keep the [1:110m reference](https://github.com/nvkelso/natural-earth-vector/blob/v5.1.2/geojson/ne_110m_admin_0_countries.geojson) with 176 playable regions. The smaller-state expansion applies when a modern world is created.
- Terms: https://www.naturalearthdata.com/about/terms-of-use/
- License: public domain. Natural Earth explicitly disclaims accuracy, currency and fitness for particular purposes.
- The index's 2026 slots identify modern gameplay references. Disputed territory depictions and generalized coastlines follow Natural Earth. The atlas retains previously playable dependencies and disputed regions alongside sovereign states.

## Year-selection contract

`public/data/index.json` lists each reference year, file, source, license, and number of playable regions. Filenames distinguish references that share a year. New worlds use the latest reference at or before the starting year or the expanded modern reference from 2020 onward. The UI identifies the border reference separately from the start year. For example, an 1820 world uses the 1815 border reference. The index year 2026 denotes the modern game slot and the Natural Earth release identifies the data.

## Dated border supplements

Starts from 1970 through 1990 use Kropelnicki, Johnson, Kne and Lindberg's 1970 layer in the University of Minnesota's *Historical National Boundaries* dataset. It depicts North and South Vietnam and East and West Germany separately. The layer contains both countries and dependencies. We cleaned and simplified topology and normalized the names. The 1972 supplement makes East Pakistan an independent Bangladesh following secession in 1971. The 1977 supplement combines the Vietnamese outlines as the first January start following formal reunification in July 1976. Other boundaries and labels in these supplements use the 1970 reference. [University of Minnesota source and terms](https://www.arcgis.com/sharing/rest/content/items/6b836b2859194fdfa156458f2d2842e9/info/metadata/metadata.xml?format=default&output=html) · [Bangladesh independence](https://history.state.gov/milestones/1969-1976/south-asia) · [United Nations Viet Nam reunification record](https://digitallibrary.un.org/record/3979563?ln=en).

The January 1991 reference merges the East and West German outlines in the 1960 map following reunification on 3 October 1990. January starts in 1992 and 1993 also use the 15 post-Soviet country outlines from the 1994 map in place of the USSR. The 1991 and 1992 references keep Bangladesh independent using the eastern part of the 1960 Pakistan outline. The sources generalize the boundaries, including where the 1994 outlines meet retained 1960 neighbors and the base contains later political configurations such as its portrayal of several former colonies. [German Unification Treaty chronology](https://www.bundesregierung.de/breg-de/schwerpunkte/deutsche-einheit/einigungsvertrag-353970) · [United Nations archival record of the former Soviet republics](https://ask.un.org/faq/378083).

South Sudan formally seceded on 9 July 2011. A January 2011 start uses the original 2010 map. January starts from 2012 to 2019 use the 2010 map with a separate South Sudan. The supplement takes the generalized internal boundary from Natural Earth 5.1.2 and extends its ends to meet the 2010 Sudan outline. It retains the other regions from Historical Basemaps under GPL-3.0-only. The map label identifies the 2010 reference and the one border change. [United Nations independence record](https://www.un.org/en/about-us/member-states/south-sudan).

After the world starts, borders follow gameplay. The game must not forcibly replay historical territorial changes over player-owned countries.

## GeoJSON contract

Each file is a GeoJSON FeatureCollection. Every named playable region has `feature.id` and `properties.id` as a stable, name-based lowercase slug, plus `name`, `historicalName`, `sovereign`, `isoA3` (modern where available), `centroid: [longitude, latitude]`, `sourceYear`, `borderPrecision`, `playable: true`. Geometry is always MultiPolygon. Background polygons use `id: "unmapped-land"`, `playable: false`.

Rebuild with `node scripts/history.mjs`. It pins revisions, downloads public data, writes the base references, emits the index, and preserves upstream attribution and license. Use `node scripts/history.mjs --modern-only` to rebuild only the two Natural Earth references. Run `python scripts/build-atlas-supplement.py` with Shapely 2.1 to rebuild the dated supplements.

For a fresh 1970 source import, download the official [1970 layer GeoJSON](https://services.arcgis.com/8df8p0NlLFEShl0r/ArcGIS/rest/services/Historic_National_Boundaries_NEW/FeatureServer/2/query?where=1%3D1&outFields=NAME&returnGeometry=true&outSR=4326&geometryPrecision=4&f=geojson). The reviewed download has SHA-256 `17e4a3bbc00772bf17d0eba5f7566ae016645961ee265ce97c5af89d4767c52c`. Normalize it with Mapshaper 0.6.113, then supply the cleaned output to Python.

```text
mapshaper raw-1970.geojson -clean overlap-rule=min-area gap-fill-area=0 -simplify weighted 15% keep-shapes -o cleaned-1970.geojson format=geojson precision=0.0001
python scripts/build-atlas-supplement.py --umn-1970 cleaned-1970.geojson
```

## Not yet established by these sources

These maps do not supply country-specific technology adoption, leaders, religions, parties, economic systems or constitutional powers. Those require independently curated scenario data. A global invention date alone does not establish when a particular country adopted a technology. Do not label generated default statistics or generic country models as verified historical facts.

## Leaders and rivals

`src/leaders-record.json` holds heads of state and government since 1800, election candidates, parties and life dates from [Wikidata](https://www.wikidata.org/), released under CC0. The office that counts in each year follows the V-Dem record already used for institutions, and V-Dem names fill years Wikidata does not date. `scripts/leaders-by-hand.mjs` holds corrections. Present-day leaders were compared with Wikipedia's list of current heads of state and government on 22 December 2026. Famous people in `src/figures.mjs` were chosen by hand.
