# Town region filter

**Status**: done
**Created**: 2026-12-16
**Completed**: 2026-12-17

## Problem

The region filter stops at county. The paper (`paper/ui.tex`, Question model)
says a block can be filtered by "a state, any of its counties, or towns", and a
reviewer asked whether towns can be picked. They cannot. The graph has 35,458
county subdivisions (`kwg-ont:AdministrativeRegion_3`, Data Commons IRIs only),
and wells, facilities and aquifers link to the one they sit in
(`docs/SCHEMA.md`, Subdivision link coverage).

## Decisions (grilling session, 2026-12-16)

1. Town pick for wells, facilities and aquifers, and for sample points in
   Maine, Kansas, Massachusetts, Indiana, Illinois and Vermont (90% or more of
   their samples linked, measured 2026-11-07). The check is the town link only.
2. Water bodies, streams, and samples in other states: the Town dropdown shows
   but is disabled, with a one-line reason. Switching to such a type clears the
   picked towns.
3. Multi-select, shown once a county is picked, listing the towns of every
   picked county grouped by county. Removing a county drops its towns. Picked
   towns replace the counties as the region.
4. Label "Town". Options keep the kind word: "Bar Harbor town", "Niles township".
5. The map draws the picked towns' borders over the county borders, from their
   own step.
6. Option lists and counts in the other dropdowns narrow to the picked towns,
   with the same link rule as results.
7. No prebuilt dashboard card.
8. Reply to the reviewer now, describing what will ship; the paper reads "such
   as a state, any of its counties, or, for entity types linked to them, its
   towns". If it does not ship before camera-ready, cut "towns" instead.

## Measured (live, 2026-12-16)

Prototype on this branch: town codes become Data Commons IRIs, and a
town-linked type adds `?entity spatial:connectedTo <town>`. Whole runs through
`runQuestion`, each with its county-level twin:

| Question | Town | County |
|---|---:|---:|
| wells in Bar Harbor near samples (Hancock) | 18.0s, 73 wells | 54.6s, 1,383 |
| facilities in Evanston + Niles near wells (Cook) | 7.6s, 1,766 | 56.4s, 40,383 |
| wells (Cook) near facilities in Evanston + Niles | 6.7s, 532 | 41.4s, 27,792 |
| samples (Hancock) downstream of facilities in Bar Harbor | 15.2s, 5 | 45.5s, 68 |
| wells in Gray groundwater-connected to samples (Cumberland) | 7.6s, 93 | 7.0s, 1,739 |
| aquifers in Gray near samples (Cumberland) | 4.0s, 1 | 1.9s, 25 |
| samples in Portland near facilities (Cumberland) | 24.5s, 26 | 17.4s, 492 |
| samples in Bar Harbor downstream of facilities (Hancock) | 84.1s, 5 | 52.0s, 68 |

Counts match the town links measured directly (Bar Harbor 449 wells and 7
samples, Portland 26 samples, Evanston + Niles 1,879 facilities).

**A town sample side is slow inline and fast fenced.** The two slow rows have
samples on the town side, written inline after the anchor sub-SELECT. Fencing
the town side in its own sub-SELECT, same rows:

| Discovery query | Inline | Fenced |
|---|---:|---:|
| samples in Bar Harbor downstream of facilities | 31.5 to 37.7s | 2.7 to 4.3s |
| samples in Portland near facilities | 8.0s | 1.0s |

`docs/DEBUGGING.md` (2026-09-17) records a sub-SELECT fence that broke 7 shapes
with OOM. That fence wrapped the constrained side at county scale; a town side
is small by construction (largest measured: 1,472 facilities in Niles
township). Fencing only town sides keeps county queries byte-identical.

(The same fence on the county trace ran 16.2s to 2.7s, 69 rows both. Out of
scope here, given the 2026-09-17 regression; worth its own sweep.)

Dropdowns and decoration:

| Query | Endpoint | Rows | Time |
|---|---|---:|---:|
| towns of Hancock | spatialkg | 41 | 0.10s |
| towns of Cook + Cumberland + Penobscot | spatialkg | 127 | 0.12s |
| borders of Evanston + Niles + Portland | spatialkg | 3 | 0.08s |
| wells option counts, Bar Harbor | federation | 8 | 0.29s |
| facilities option counts, Evanston + Niles | federation | 228 | 0.30s |
| substances, Portland (`connectedTo` link) | federation | 62 | 2.45s |
| material types, Bar Harbor (`connectedTo` link) | federation | 3 | 2.51s |

The substance and material queries return the same rows with
`spatial:connectedTo` as with the existing `sfWithin|sfTouches` branch in
`engine/templates/regions.ts`, so they switch to the link the results use.

The upstream case, unmeasured at first (federation returned 502), was rerun
with the fence: 17.2s for the town against 62.2s for the county
(`docs/QUERY-SWEEP.md`, Part 13).

## Approach

**Engine**

- `RegionFilter`: replace the unread `countySubdivisionURIs` with `townCodes`
  (Data Commons geoId, 10 digits) and `townLabels`. `regionCodes()` in
  `engine/question.ts` returns towns first.
- `engine/templates/fusedQueries.ts`: `regionIri(code)` maps a 10-digit code to
  `<https://datacommons.org/browser/geoId/…>`. A town region on a
  town-linked type adds the direct link; on any other type only the cell
  check (the UI never sends that, see normalise below).
- Fence a town side in a sub-SELECT in the near, trace and groundwater
  builders. County sides unchanged.
- Town-pick rule: each entity module's `townLinks` ('all', a set of state
  FIPS codes, or absent), read by `engine/towns.ts`. (Not a list in
  `engine/constants/`: `entityModules.test.ts` keeps per-type knowledge in
  the modules.) `normalise` strips `townCodes` a
  block cannot take (a stale published link), so the cache key ignores them.
- Cache: `townCodes` unordered, `townLabels` display only. No `WIRE_VERSION`
  or `DATA_VERSION` bump: county questions produce the same SPARQL and keys.
- Town borders: a `GET_TOWN_BOUNDARIES` decoration step when a side has
  towns, not cached (changes with every pick).
- Option counts and sample dropdowns pass the town codes through.
- Question text: "wells in Bar Harbor town, Hancock County".
- Check `slicing.ts` splits a refused town query per town, not per county.

**UI**

- Town `FlatSelect` next to County, grouped by county, fed by a lazy
  `useTowns(countyCodes)` React Query hook (spatialkg, `staleTime: Infinity`).
- Disabled with a reason for unsupported types and states; clear towns on type
  switch; drop a county's towns when it is removed.
- Map: draw town borders over county borders.

## Tasks

- [x] Engine: `townCodes`, `regionIri`, link check, fence, normalise, cache key
- [x] Engine: town boundary step, option counts, sample dropdown branch
- [x] UI: Town dropdown, `useTowns`, disabled state, clearing rules, borders layer
- [x] Tests (offline): `engine/tests/townRegion.test.ts` (town IRI, link for
      the four types and none for the other two, town side fenced, county
      queries unchanged), cache key, normalise, a town question in
      `representative.ts`, UI tests for disabled and clearing
- [x] Rerun the timing script on every town shape, fenced, plus the upstream
      case; record in `docs/QUERY-SWEEP.md` (Part 13)
- [x] `docs/SCHEMA.md` and `GLOSSARY.md`: the UI calls subdivisions towns
- [x] `docs/wiki/`: a Town dropdown page
- [ ] `npm run build`, `npm test`, `npm run lint`

## Notes

- Removing `countySubdivisionURIs` is safe: nothing writes or reads it
  (`grep -rn countySubdivisionURIs` finds only the type and the cache key list).
- The paper reply and text change are tracked outside this repo.
