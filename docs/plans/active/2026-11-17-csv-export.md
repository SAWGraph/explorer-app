# Export a result as CSV

**Status**: active
**Created**: 2026-11-17
**Issue**: [#159](https://github.com/SAWGraph/explorer-app/issues/159)

## Problem

The Export menu (`ui/components/Layout/ExportDropdown.tsx`) offered only "As
JPG". A user who wants to work with the entities on the map (sort, filter,
plot, join them to other data) had no way to take them out of the app.

## Approach: the basic version

Settled in a grilling session (2026-11-16 to 2026-11-17), then cut down on
2026-12-17 to the most basic version that works: everything comes from the
rows a finished run already holds, so an export sends no query.

- **One CSV per block**, two menu items after "As JPG", in question order,
  named by entity type: "Facilities as CSV", "Sample results as CSV". When both
  blocks are the same type: "Wells (first) as CSV", "Wells (second) as CSV".
- **Disabled** while a run is in progress, before any run, and after an empty or
  failed run. A partial result can be exported.
- **Rows are not paired.** A result lists each block's entities, not which
  entity relates to which. The header says so.
- **One row per entity.** The details step repeats an entity once per S2 cell
  (and a facility once per industry code), so rows are grouped by IRI.
- **Fixed columns per type**, never per run. Every file starts with
  `iri, name, latitude, longitude, wkt`; each entity module adds its own
  (`csv` in `engine/entities/<type>.ts`).

| Type | Own columns |
| --- | --- |
| Sample results | `result_count, sample_count, max_result, substances, materials` (one row per sample point) |
| Facilities | `industry_codes, industry_names` (joined with `;`, lowest code first) |
| Wells | `me_use, me_well_type, me_depth, me_overburden, il_owner, il_depth, il_purpose, il_yield` |
| Surface water bodies | `ftype, comid, reachcode, fcode` |
| Streams and flowlines | `flow_type` |
| Ground water aquifers | `aquifer_type` (no name, no geometry: the map draws aquifers from a bundled file) |

- **Locations:** latitude and longitude for points only. WKT for every type
  that has geometry, blank when longer than Excel's cell limit (32,767
  characters).
- **File:** UTF-8 with a byte-order mark, CRLF, RFC 4180 quoting, values
  trimmed. Filename `sawgraph_<question slug>_<entity type>_<YYYY-MM-DD>.csv`.
- **Header**, each line starting with `#`:

```
# SAWGraph Explorer export: facilities
# Question: What sample results in Maine are within at most 2 miles of ... facilities?
# Ran: 2026-12-17 19:01 UTC (fresh)
# 5 facilities. The 29 sample results are in a separate file.
# Rows are not paired: this file does not say which sample each facility is related to.
# Incomplete: <the map's partial notice>     (only for a partial result)
# Read with: pandas.read_csv(path, comment='#', encoding='utf-8-sig')
```

### Code

- `engine/export/csv.ts`: `buildCsvExports(question, result, { now, computedAt })`
  returns `{ label, filename, text }` per block; `csvLabel(question, index)`
  names the menu item before any result exists.
- `ui/utils/exportCsv.ts`: Blob and link download.
- Tests: `engine/tests/csvExport.test.ts`, `ui/tests/csvExportMenu.test.tsx`.

## Left out of the basic version

- **One row per sample observation.** A run holds only per-point totals; the
  observation table is fetched one point at a time when a popup opens
  (`ui/hooks/useSampleDetails.ts`). Exporting observations means a live query
  at click time (the popup detail query, in 1,000-IRI chunks). The pipeline once
  loaded it for every point: 18 to 37 MB per run. Measure before building.
- Substance names in the samples file (it lists DSSTox IRIs, as the run holds).
- Centroids for lines and polygons, aquifer geometry from the bundled file, a
  marker for a WKT cut for length, the data version and published link in the
  header.

## Tasks

- [x] `buildCsvExports` and `csvLabel`, columns in the entity modules
- [x] Export menu items, disabled states, download
- [x] Tests, offline
- [x] Live smoke run on three dashboard questions: row counts match
      `docs/health/STATUS.md` (29 samples, 2,431 wells, 9 water bodies)
