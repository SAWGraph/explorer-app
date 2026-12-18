# SAWGraph — Debugging Findings

Documented discoveries from investigating pipeline behavior and KWG data.

---

## 1. Executor Silent Pass-Through Bug (FIXED)

**Problem:** When a region filter step (FILTER_S2_TO_REGION) returned 0 results, `context.s2Cells` was not zeroed out — it retained the previous step's cells. The early-exit check (`context.s2Cells.length === 0`) never triggered, so the pipeline silently continued with unfiltered data, showing results from the entire US on the map.

**Fix (executor.ts):** Changed the S2-producing step handler to always update `context.s2Cells`, setting it to `[]` when results are empty:

```typescript
if (S2_PRODUCING_STEPS.has(step.type)) {
  if (results.length > 0 && results[0].s2cell) {
    context.s2Cells = results.map((r) => shortenS2URI(r.s2cell));
  } else {
    context.s2Cells = [];
  }
}
```

**Symptom:** Query "What samples in Alabama are near 3253 facilities?" showed facilities across the entire US instead of showing "no results."

---

## 2. KWG Data Coverage — Not All States Have All Facility Types

**Discovery:** Alabama (FIPS 01) has no NAICS 3253 (Pesticide, Fertilizer, and Other Agricultural Chemical Manufacturing) facilities in the knowledge graph. The facility S2 query (Step 1) runs nationwide and returns 1534 S2 cells, but none are in Alabama.

This is a **data reality**, not a code bug. The region filter correctly returns 0 when none of the nationwide facility S2 cells overlap with the selected state.

**Implication:** The UI should show a clear "no results" message when a region has no matching entities, rather than failing silently (now fixed by Bug #1).

---

## 3. KWG Spatial Data Model — S2 Cells and Admin Regions

Confirmed via exploratory SPARQL against `spatialkg`:

### S2 Cell → Admin Region linkage
- Predicate: `spatial:connectedTo` (from `<http://purl.org/spatialai/spatial/spatial-full#>`)
- S2 cells connect to **both** state-level and county-level admin regions directly
- Example: `kwgr:s2.level13.XXXX spatial:connectedTo kwgr:administrativeRegion.USA.01` (state) and `kwgr:administrativeRegion.USA.01001` (county)

### Admin Region IRI format
- State: `kwgr:administrativeRegion.USA.{FIPS}` (e.g., `USA.01` for Alabama, `USA.23` for Maine)
- County: `kwgr:administrativeRegion.USA.{stateFIPS}{countyFIPS}` (e.g., `USA.01001` for Baldwin County, AL)
- Uses numeric FIPS codes, not state abbreviations

### S2 Cell URI format
- Full: `http://stko-kwg.geog.ucsb.edu/lod/resource/s2.level13.{id}`
- Prefixed: `kwgr:s2.level13.{id}`
- The `shortenS2URI()` utility converts between these

### Region hierarchy via `spatial:connectedTo`
- Querying `?s spatial:connectedTo kwgr:administrativeRegion.USA.01` returns counties (`USA.01001`, `USA.01003`, ...) and `USA` itself — not S2 cells directly at the state level
- However, S2 cells **do** have direct `spatial:connectedTo` links to state-level regions (confirmed: 116,668 S2 cells connected to Alabama, 86,377 to Maine)

### Data counts (approximate)
| State | FIPS | S2 cells connected |
|-------|------|--------------------|
| Alabama | 01 | 116,668 |
| Maine | 23 | 86,377 |

---

## 4. SPARQL Endpoint Roles

| Endpoint | Contains | Used for |
|----------|----------|----------|
| `federation` | Federated queries across graphs | Step 1: facility S2 lookup (combines fiokg + spatialkg) |
| `fiokg` | Facility data, NAICS codes | Facility details, industry discovery |
| `sawgraph` | Sample/observation data | Sample retrieval, substance/material discovery |
| `spatialkg` | S2 cells, admin regions, geometry | Region filtering, near expansion, boundaries |
| `hydrologykg` | Water bodies, flow paths, upstream/downstream, S2→water body links | Water body queries, hydrological tracing |

---

## 5. Region Filter Query Pattern

The `buildRegionFilterQuery` in `spatial.ts` uses this pattern:

```sparql
SELECT ?s2cell WHERE {
  ?s2neighbor spatial:connectedTo kwgr:administrativeRegion.USA.{regionCode} .
  VALUES ?s2neighbor { <list of S2 cells from previous step> }
  ?s2neighbor kwg-ont:sfTouches | owl:sameAs ?s2cell .
}
```

This finds S2 cells from the VALUES list that are in the specified region, then expands to include their touching neighbors and owl:sameAs equivalents. Note: this returns **neighbors of matching cells**, not just the matching cells themselves — intentional to avoid missing edge cases at S2 cell boundaries.

The `buildStrictRegionFilterQuery` is simpler (no expansion):

```sparql
SELECT DISTINCT ?s2cell WHERE {
  VALUES ?s2cell { <list> }
  ?s2cell spatial:connectedTo kwgr:administrativeRegion.USA.{regionCode} .
}
```

---

## 6. Region Filter Applied After LIMIT Bug (FIXED)

**Problem:** Queries for states with small amounts of data (like Alabama with 42 facilities) were returning 0 results even though the data exists. The issue was that `buildFacilityS2Query` used `LIMIT 5000` to prevent excessive results, but this limit was applied BEFORE the region filter.

**Symptom:**
- Query "What samples in Alabama are near facilities?" showed:
  - Step 1: Finding S2 cells containing matching facilities (5000 results) ✓
  - Step 2: Filtering to region 01 (0 results) ✗
- The 5000 S2 cells returned were an arbitrary nationwide sample that didn't include Alabama's 39 S2 cells

**Root Cause:** The pipeline architecture was:
1. GET_S2_FOR_ANCHOR: Find S2 cells with facilities nationwide (`LIMIT 5000`)
2. FILTER_S2_TO_REGION: Filter those 5000 cells to the target region

Small states like Alabama (39 S2 cells) weren't in the arbitrary 5000 cells returned by the federation endpoint, so the region filter had nothing to work with.

**Fix:**
- Modified `buildFacilityS2Query`, `buildSampleS2Query`, and `buildWaterBodyS2Query` to accept optional `regionCode` parameter
- When region is provided, incorporate `?s2cell spatial:connectedTo kwgr:administrativeRegion.USA.{regionCode}` directly in the SPARQL query
- When region is provided, don't use LIMIT (the region filter naturally limits results)
- Modified `getS2Step` in planner.ts to pass region code to query builders
- Modified `planPipeline` to determine region code and pass it to `getS2Step` for all relationship types (near, downstream, upstream)
- Kept the explicit `filterS2ToRegionStep` as a fallback for endpoints that don't have region linkage data

**Files Modified:**
- `engine/templates/facilities.ts` - Added regionCode parameter and region filter clause
- `engine/templates/samples.ts` - Added regionCode parameter and region filter clause
- `engine/templates/waterBodies.ts` - Added regionCode parameter and region filter clause
- `engine/planner.ts` - Modified getS2Step and planPipeline to pass region codes

**Result:** Now queries for Alabama (and other small states) will work correctly. The S2 query filters to the region first, then returns those cells without arbitrary limits.

---

## 7. Water Bodies Query — Wrong Type, Predicate, Endpoint, and Label (FIXED)

**Problem:** "Water bodies near facilities" returned 0 results at Step 5. Four bugs:

1. **Wrong RDF type:** Used `hyf:HY_HydroFeature` (73K in hydrologykg) instead of `hyf:HY_WaterBody` (107K in federation). These are different classes — HY_WaterBody is the correct one for surface water bodies.
2. **Wrong predicate:** Used `kwg-ont:sfContains` to link S2 cells → water bodies, but zero `sfContains` triples point to water bodies. The correct predicate is `spatial:connectedTo` (274K links).
3. **Wrong endpoint:** Queried `spatialkg` which has zero water body entities. Water body data lives in `hydrologykg`.
4. **Wrong label predicate:** Used `rdfs:label` for water body names. The data uses `schema:name` (both exist on ~19K water bodies, but the reference notebook uses `schema:name`).

**Fix:**
- `waterBodies.ts`: `HY_HydroFeature` → `HY_WaterBody`, `kwg-ont:sfContains` → `spatial:connectedTo`, `rdfs:label` → `schema:name`
- `prefixes.ts`: Added `PREFIX schema: <https://schema.org/>`
- `planner.ts`: Changed all three waterBodies cases from `endpoint: 'spatialkg'` → `endpoint: 'hydrologykg'`

**Reference:** Python notebook `UC1_CQ2_WaterBodies_Near_Facilities(2026_02_12_Update).ipynb` has the correct queries.

---

## 8. Pipeline Restructure — Double Expansion, Wrong Anchors, Wrong Endpoint (FIXED)

Three interconnected bugs caused incorrect map results for spatial relationship queries.

### Bug 8a: Double S2 Expansion for "near" (FIXED)
`FILTER_S2_TO_REGION` (which uses `sfTouches | owl:sameAs`) followed by `EXPAND_S2_NEAR` (same) created 2 hops of expansion (~2-4km) instead of the notebook's 1 hop (~1-2km). After adding `regionCode` to Step 1's SPARQL, the region filter step became redundant — but its expansion side-effect remained.

**Fix:** Removed `filterS2ToRegionStep` from all three relationship pipelines. Step 1 now handles region filtering directly in SPARQL. A single `expandNearStep()` provides the correct 1-hop expansion. For downstream/upstream, `expandNearStep` replaces `filterS2ToRegionStep` (the expansion is still needed to capture nearby flow paths; only the redundant region filter was removed).

### Bug 8b: Anchor Details Showed ALL Anchor Entities (FIXED)
`GET_ANCHOR_DETAILS` used `anchorS2Cells` (all anchor S2 cells from Step 1), so the map showed every Alabama facility (42) even though only 1 sample was found. Most facilities had no sample near them.

**Fix:** Added new pipeline step `FILTER_ANCHOR_TO_NEARBY_TARGETS` between `FIND_TARGET_ENTITIES` and `GET_ANCHOR_DETAILS` (for "near" only):
1. Target entity queries now also `SELECT ?s2cell`
2. Executor extracts target S2 cells into `context.targetS2Cells` after `FIND_TARGET_ENTITIES`
3. New step queries spatialkg: find anchor S2 cells that touch any target S2 cell
4. Updates `context.anchorS2Cells` to only the relevant anchors
5. If `FIND_TARGET_ENTITIES` returns 0 results, pipeline returns `'empty'` immediately

For downstream/upstream, reverse directional trace is expensive — all anchors still shown (future enhancement).

### Bug 8c: Wrong Endpoint for Facility Queries (FIXED)
`FIND_TARGET_ENTITIES` and `GET_ANCHOR_DETAILS` for facilities used `fiokg`, but `kwg-ont:sfContains` (linking S2 cells to facilities) requires the federated graph. `fiokg` alone returned 14/42 Alabama facilities.

**Fix:** Changed both steps to `endpoint: 'federation'`.

**Files Modified:** `planner.ts`, `executor.ts`, `templates/spatial.ts`, `templates/samples.ts`, `templates/facilities.ts`, `templates/waterBodies.ts`

---

## 2026-02-28 — HierarchicalSelect not showing pre-selected industry codes

**Component**: `HierarchicalSelect/useNaicsTree.ts` — `collapseSelections` function
**Symptom**: Opening the edit modal for a prebuilt query with `industryCodes: ['3253']` showed "Any industry..." placeholder instead of a chip for 3253.
**Root cause**: `collapseSelections` assumed incoming codes were always fully expanded (parent + all descendants). When only the parent code `"3253"` was present without its child codes (`325311`, etc.), the function detected a "partial selection", recursed into children, found none selected, and returned an empty `userSelections` set.
**Fix**: Simplified the logic — when a node's code is in `allCodes`, always add it to `userSelections` regardless of whether all descendants are also selected.
**Files touched**: `ui/components/QueryEditor/HierarchicalSelect/useNaicsTree.ts`
**Prevention**: When writing selection collapse/expand logic, handle the case where stored data may not match the fully expanded representation.

---

## 2026-09-08 — Substance dropdown empty: required label predicate with zero triples

**Component**: `engine/templates/regions.ts` — `buildDiscoverSubstancesQuery()`, and `useSubstances()` in `ui/hooks/useDiscoveryQueries.ts`
**Symptom**: The Substance dropdown rendered "No options available" with a state selected, and silently showed the seven-entry `FALLBACK_SUBSTANCES` list with no state selected.
**Root cause**: The query required `?substance dcterms:alternative ?_label`. That predicate has **zero** triples on substances, on `sawgraph` and `federation` alike. Because it was a required pattern rather than `OPTIONAL`, the whole query returned 0 rows instead of returning substances without labels. Substance names live on `rdfs:label` (896,899 triples). The likely origin of the mistake is `docs/SCHEMA.md`'s facility table, where `dcterms:alternative` is a legitimate *facility* predicate: 3,824,195 triples in fiokg, 3,742,487 of them on `fio:Facility`, 0 on `comptox:ChemicalEntity`.
**Fix**: Switched to `rdfs:label`, then made both label patterns `OPTIONAL` and added a DTXSID fallback in the hook. Fixing only the predicate still hid 32 of 101 substances (47,642 observations, 5.0% of everything with a substance link) because the label was still required. Live counts: 0 rows → 69 → 101 unfiltered, and 0 → 69 → 79 for Maine.
**Files touched**: `engine/templates/regions.ts`, `ui/hooks/useDiscoveryQueries.ts`, `docs/wiki/Dropdowns Substance.md`, `docs/SCHEMA.md`
**Prevention**: A label pattern in a discovery query must be `OPTIONAL` with a URI-tail fallback. A required label does not degrade, it deletes: the row disappears along with its data, and the dropdown looks merely short rather than broken. This one mistake caused both the total outage and the 32 hidden substances. Cross-repo confirmation: `SAWGraph/streamlit-app/filters/substance.py:67` carries the identical bug and returns 0 rows live today, while `core/sparql.py:586` and `analyses/pfas_upstream/queries.py:147` in the same repo use `rdfs:label`; `analyses/aquifer_wells/queries.py:96-97` asks for both predicates but marks each `OPTIONAL`, and therefore survives.

---

## 2026-09-09 — QLever aggregate quirks while building the substance label fallback

**Component**: `engine/templates/regions.ts` — `buildDiscoverSubstancesQuery()`
**Symptom**: Three separate failures while adding a fallback that borrows a substance name from the source parameter it was matched to.
**Root cause**: All three are QLever aggregate behaviours, not SPARQL semantics.

1. `COALESCE(SAMPLE(?a), SAMPLE(?b))` returns HTTP 500 on `federation` with `Assertion 'singleResult.size() == 1' failed. An expression returned a vector expression result that contained an unexpected amount of entries ... GroupByImpl.cpp:436`. The same query succeeds on `sawgraph`, so it passes a casual test. `SAMPLE(COALESCE(?a, ?b))` runs on both.
2. `SAMPLE(?x)` where `?x` is bound inside a nested `OPTIONAL` can return **unbound even when some rows in the group bind it**. This is the dangerous one: it fails silently, costing 8 of 69 acronyms with no error. Requiring the value in the OPTIONAL's own pattern (`OPTIONAL { ?p pred ?s ; rdfs:label ?_x . }`) rather than nesting a second OPTIONAL inside fixes it.
3. `SAMPLE()` picks arbitrarily across the 41 substances matched by more than one parameter, so labels changed between runs. `MIN()` is deterministic and, because `X` sorts before `X_A`, happens to prefer the unsuffixed base form.

**Fix**: Project the borrowed name as its own column with `MIN(?_viaParam)`, require `rdfs:label` inside the OPTIONAL, and coalesce in the hook rather than in SPARQL.
**Files touched**: `engine/templates/regions.ts`, `ui/hooks/useDiscoveryQueries.ts`
**Prevention**: Test aggregate expressions against **both** `sawgraph` and `federation`; they do not behave identically. And when an aggregate feeds a fallback chain, assert the expected coverage count rather than eyeballing the first few rows, since a silently unbound `SAMPLE` looks exactly like missing data.

---

## 2026-09-11 — A dead IRI returns 200 with no rows, it does not error

**Component**: `engine/constants/prebuiltQueries.ts`, `engine/constants/materialTypes.ts`
**Symptom**: The "PFHpA Groundwater Samples Downstream from Facilities in Cumberland County" card ran every pipeline step, reported success, and drew an empty map. No error anywhere.
**Root cause**: The card's material filter pinned `http://w3id.org/sawgraph/v1/me-egad-data#sampleMaterialType.GW`, which matches zero triples. The August 2026 reload moved the two halves of the graph in opposite directions: instance data to `v2/me-egad-data#` and `v2/us-wqp-data#`, controlled vocabulary out of `-data` and into the roots `v1/me-egad#` and `v1/us-wqp#`. Material types are vocabulary, so the root form is the live one. All six `FALLBACK_MATERIAL_TYPES` entries carried the same dead namespace, and one also used `sampleMaterialType.SO` for sludge, a code that appears nowhere in the vocabulary — the real one is `.SU`.

The failure mode is the point. The filter it builds is `VALUES ?matType { <dead-iri> }`, which is valid SPARQL. The endpoint answers 200 with zero rows, and nothing downstream can distinguish that from an honest "no data matches". Verified live: with the dead IRI, 0 sample points; with the root form, 65 sample points and 171 observations.

**Fix**: `ef0c40b` — both files moved to `v1/me-egad#`, sludge corrected to `.SU`.
**Files touched**: `engine/constants/prebuiltQueries.ts`, `engine/constants/materialTypes.ts`
**Prevention**: Same family as the `dcterms:alternative` bug above — *a required pattern that cannot match does not degrade, it deletes*. Extend that to IRIs: a hardcoded IRI is a silent single point of failure the moment a namespace moves. When a query returns nothing, count the triples on the IRIs it names (`SELECT (COUNT(*) AS ?n) WHERE { { <iri> ?p ?o } UNION { ?s ?p2 <iri> } }`) before investigating anything else. Source of truth for the source-specific vocabularies is `SAWGraph/pfas-kg` under `datasets/*/controlledVocab/`, not `contaminoso`, which defines only the shapes.

---

## 2026-09-11 — QLever reports a query timeout as HTTP 429

**Component**: any pipeline step against `apps.okn.us`
**Symptom**: `429 Too Many Requests` in the network tab after ~30s, which reads as rate limiting and sends you looking for a request budget that does not exist.
**Root cause**: QLever uses 429 for query timeouts. The response body carries the real reason:

```json
{ "exception": "Operation timed out. Last operation: Join on ?s2anchor" }
{ "exception": "Operation timed out. Last operation: Sort (internal order) on ?resultC" }
```

A related failure appears as HTTP 500 with `Tried to allocate 409.6 MB, but only 351 MB were available`. Both are resource exhaustion; only the reporting differs. Available memory is not stable — observed at 370 MB, 351 MB and 88 MB within one afternoon on the same endpoint, so the same query can pass and fail minutes apart. This matches the endpoint flakiness recorded in changelog week 37 entry 5.

**Fix**: None needed in the app. Diagnostic note only.
**Prevention**: Always read the response body before concluding rate limiting; the status code alone is misleading. A 429 that took 30 seconds is a timeout, not a throttle — a real throttle returns immediately. Retry on an idle endpoint before investigating a query, and be aware a green run proves less than a red one here.

Trimming unused bindings measurably helps. The downstream `FIND_TARGET_IRIS` query selects only `?spC` but also binds `?matTypeLabelC` and computes `?result_valueC`, neither projected nor filtered on. Removing just those two took the query from a hard timeout to 24.7s before it hit the memory ceiling. Same pattern as the Indiana card in changelog week 37 entry 5.
## 2026-09-13 — The 429s, and what shipped to stop them

Builds on the 2026-09-11 entry above, which established that a 429 from these
endpoints is a query timeout. This one records the scale of the problem and the
fix.

**How widespread**: a sweep of every question the editor can build (95 shapes,
156 queries) found **37 failing outright and 32 more running over 15s** against
a 30s limit. River-trace questions were half broken — 23 of 50 worked. Maine was
the only healthy state: the same plain question failed in 5 of 6 others,
including Indiana, which is one of our own dashboard cards. Full results and the
catalogue of all nine failure responses are in `docs/QUERY-SWEEP.md`.

**Root cause beyond the unused bindings** already noted above: `bindEntityInCell`
(`templates/fusedQueries.ts`) served both the ID-finding queries and the hydrate
queries. The hydrate side projects `?substance`, `?matTypeLabel`,
`?result_value`; the ID side projects one column and needs none of it. Both got
the measurement joins, so the ID queries built every measurement in the state
and discarded it.

**Fix**: ID-finding queries drop those joins unless a filter needs them, and any
query the engine refuses is split into slices and merged
(`engine/scope.ts`). 34 of the 37 failures now work, none regressed.

**Three traps worth knowing**

- **An unfiltered second block means every entity in the graph** — 1,506,326
  facilities, 532,771 wells. That, not the size of the answer, is what blows the
  limit. Narrowing the *first* block does not help: measured, still OOM at
  2.6 GB. The three questions that remain unanswerable all have this shape.
- **413/502 arrives in the browser as a CORS error**, because the gateway's
  error response omits `Access-Control-Allow-Origin`. It means our *request* was
  too big — an inlined `VALUES` list — not that anything is wrong with CORS.
- **`?timeout=120s` returns 403.** Raising the engine's limit needs an access
  token we do not have, so the 30s ceiling is not negotiable from our side.

**Prevention**: benchmark against more than Maine, and re-run
`npm run query-sweep` after any engine change, diffing against
`docs/query-sweep/2026-09-14-raw-baseline.csv`.

---

## 2026-09-14 — Cached results served for the wrong question (FIXED)

**Component**: `engine/cacheKey.ts` — `canonicalQuestion`

**Symptom**: none visible. That is the point of this entry. A map would render a
complete, plausible answer that belonged to a *different* question, with no
error, no warning, and the usual "showing saved results" banner.

**Root cause**: `canonicalQuestion` normalised the relationship by rebuilding it
from a whitelist:

```ts
const relationship =
  rel.type === 'near' || rel.type === 'within'
    ? { type: rel.type, hops: rel.hops ?? 1 }
    : { type: rel.type };          // ← everything else on the relationship is gone
```

Correct when written — `hops` is genuinely only read on the near path, so a
leftover value must not split the key. But the `else` branch discards *any* other
field. When PR #41 added `maxDistanceKm`, a 30 km-bounded question and an
unbounded one immediately hashed to the same key:

```
unbounded : q:6b1d1ee8b88e820f5b44f6833c15730d3a9c574894339c8dba671e8c7b04e615
30 km     : q:6b1d1ee8b88e820f5b44f6833c15730d3a9c574894339c8dba671e8c7b04e615
```

Caching either would have served its answer for the other. For "facilities
upstream from PFOS samples in York/Washington/Waldo" that is **12,077 river
reaches and 14 sample points missing**, presented as the complete answer.

**Caught**: while warming that question for a demo — the key was printed as part
of checking the upload, and the two matched. The upload was killed before it
wrote and the cache verified clean (404 on the colliding key), so nothing needed
purging. It would not have been caught by looking at a map.

**Fix**: strip only the field known to be irrelevant, and carry the rest
through:

```ts
const { hops, ...restOfRelationship } = rel;
const relationship =
  rel.type === 'near' || rel.type === 'within'
    ? { ...restOfRelationship, hops: hops ?? 1 }
    : restOfRelationship;
```

Unbounded traces keep the key they had before `maxDistanceKm` existed, so
entries cached earlier stay reachable.

**Prevention** — the general lesson, which matters more than this instance:

- **A cache key must fail safe, and "safe" is asymmetric.** A field wrongly
  *included* costs a cache miss. A field wrongly *dropped* serves the wrong
  answer. So build the key by removing known-irrelevant fields, never by
  listing known-relevant ones — a whitelist silently drops whatever is added
  next, and adding a field to `AnalysisQuestion` is a normal thing to do.
- Any new field on `AnalysisQuestion` that changes results must be reflected in
  `engine/tests/cacheKey.test.ts`. It now covers bounded vs unbounded, two
  different bounds, and that the unbounded key is unchanged — 19 checks.
- The same reasoning applies to `WIRE_VERSION` in that file: bump it when the
  set of stored result keys changes, or cached entries will be missing data the
  map expects.

---

## 2026-09-16 — "Upstream from" answered the mirror question (FIXED)

**Component**: `engine/planner.ts` — `buildFusedSteps`, and
`engine/templates/fusedQueries.ts` — `buildFusedWellQuery`

**Symptom**: reported by Torsten: "the upstream query seems to be switched: I
asked for facilities upstream of stream but seem to get stream upstream of
facilities." Every `upstream` question returned the relation read backwards.
Nothing errored, both layers drew, and the streams were real rivers beside real
facilities.

**Root cause**: the templates trace one way only. The anchor is bound into
`?s2anchor`, the seed flowline hangs off it, and the target comes out
`direction` of the anchor:

```sparql
downstream mode:  ?upstream_flowline hyf:downstreamFlowPathTC ?ds_flowline   # target below anchor
upstream mode:    ?ds_flowline hyf:downstreamFlowPathTC ?upstream_flowline   # target above anchor
```

So the planner decides two things: which block is the anchor (which side seeds)
and which way to trace from it. For `upstream` the anchor has to be block A,
because seeding from an unfiltered block C means every stream in the country and
times out. The anchor was right; the direction was not:

```ts
if (relationship.type === 'upstream') { anchorBlock = blockA; targetBlock = blockC; }   // correct
...
direction: relationship.type === 'downstream' ? 'downstream' : 'upstream',              // wrong
```

Two flips were required and one was applied. In one line: the code treated *the
name of the relationship the user picked* and *the direction to trace from the
seed* as the same value, and they are the same only when the seed is block C.

Not a regression from the fused refactor. `d9ba5a6` carried the bug across
faithfully, comment and all; the S2-cell pipeline it replaced did the same thing
(`getS2Step(blockA)` then `traceUpstreamStep()` then `findEntitiesStep(blockC)`),
and `git log -S buildUpstreamTraceQuery --reverse` puts that in the initial
commit. Upstream had never worked.

**How wrong**: "samples in Maine upstream from landfills", measured live.

| | Distinct samples |
| --- | --- |
| Before | 840 |
| After | 2,797 |
| In both | 777 |

72% of the correct answer was missing and 63 rows were false positives. The old
answer was, in effect, the *downstream* relation, so "samples upstream from
landfills" and "samples downstream from landfills" were two names for one
question (404 of 474 rows shared, the rest explained by the seed-side tolerance
below).

For facility-shaped answers the answer layer barely moves — Cook County returns
411 facilities either way, because "upstream of some stream" and "downstream of
some stream" are both nearly vacuous — so the stream layer was the only visible
tell. That is what was noticed, and it is why no screenshot review ever caught
it.

**Caught**: by a user, on a shape nothing automated runs. The 9 prebuilt
dashboard questions are 7 `near` and 2 `downstream`, zero `upstream`, so the
weekly health check and the warm cache never touched it. `docs/QUERY-SWEEP.md`
3.3 *did* measure all 36 upstream shapes and passed them: a mirror answer
returns a plausible row count in a plausible time, and the sweep records status,
duration and rows, never semantics.

**Fix**: name the decision and make it once.

```ts
const isUpstream = relationship.type === 'upstream';
const anchorBlock: EntityBlock = isUpstream ? blockA : blockC;
const targetBlock: EntityBlock = isUpstream ? blockC : blockA;
// The anchor is always the upstream side of the question, so the trace always
// runs downstream from it.
const traceDirection = 'downstream' as const;
```

Two further things came out of the fix:

- **A second copy of the rule.** `buildFusedWellQuery` re-derives the whole
  trace server-side (a statewide well set is 20k+ IRIs, too many to inline) and
  decided its own direction from `relationship.type` via `relationshipMode()`.
  Before the fix it agreed with discovery, both wrong. After it, the well layer
  would have been a different set from the wells discovery found. The planner
  now passes the direction it used and `relationshipMode` is deleted with its
  only caller.
- **The corrected question is much heavier**, and it first failed outright:
  `chooseAxis` had no axis left for a single-county question (both probes past
  `PROBE_LIMIT`, one county not splittable), so the step errored after 64s
  instead of slicing. `scope.ts` gained a last-resort bulk probe.

**Verified** end to end through the real pipeline, and in the app on the PR
preview: Cook County facilities upstream from streams draws 402 facilities and
1,290 flowlines running down the Des Plaines, the Illinois and the Mississippi
past St. Louis. Before the fix the same question drew the headwater tributaries
north of Chicago and nothing downstream of it.

| Question | Before | After |
| --- | --- | --- |
| Cook facilities upstream from streams, any distance | 1.3s, wrong direction | 214s |
| same, bounded 10 km / 50 km | n/a | 25s / 12s |
| Cook facilities near streams | 11s | 11s |
| ME samples downstream from landfills | 38s | 38s |

**Prevention** — the general lessons:

- **A flag that reads like a pass-through is not one.**
  `rel.type === 'downstream' ? 'downstream' : 'upstream'` looks like it forwards
  the user's choice. It was duplicated at two call sites, so the decision had no
  name and no home. Anything with two independent flips has to name both.
- **Do not overload one variable with a semantic role and an execution
  property.** `anchor` means both "which side of the question" and "which side
  seeds, and therefore which side is cheap". One meaning was updated without
  the other, which is what overloaded variables do.
- **Plausible output is not verification.** The only assertion that would have
  caught this is one about the *query*, not the result. That is
  `engine/tests/traceDirection.test.ts`: across all 180 planner shapes, every
  query carrying `hyf:downstreamFlowPathTC` must trace downstream from the seed,
  and a `near` question must not trace at all. It reads the emitted SPARQL, so
  it covers all three builders that trace (discovery, the flowline layer, well
  hydration) rather than trusting the flag each was handed. Confirmed to fail on
  the code before each of the two fixes.
- **The dashboard is not coverage.** A third of the question space had no
  automated exercise of any kind. Where a shape cannot be afforded in CI, an
  offline assertion about the generated query is the cheap substitute.
- **A semantics fix does not invalidate the cache.** `cacheKey` hashes the
  question, not the engine, and complete results live 30 days, so wrong answers
  keep being served after the fix deploys. Purge by question shape (see
  `docs/ARCHITECTURE.md`, The Result Cache).

**Known, and not a bug**: the seed side gets a one-cell tolerance the target
side does not (`?s2anchor kwg-ont:sfTouches | owl:sameAs ?s2neighbor` before
attaching to a flowline). So "A upstream from C" and "C downstream from A" are
not exactly reciprocal even now, which is part of the 840 vs 474 gap above.
Making them reciprocal means applying that tolerance to both sides or neither.

---

## 2026-09-17: Two silent filters in the fused queries, join order and the unit join

Both found while running "What facilities are upstream from PFOS samples in York
and Cumberland counties (Maine)?" with the facilities block left empty. The
pipeline failed at step 1 after 116.3s with `500 out-of-memory` ("tried to
allocate 204.8 MB, only 159.3 MB available"), sliced into the two counties, and
both slices failed the same way.

**Join order (fixed).** `buildFusedWhereBody` always wrote the anchor side
first, and for an upstream question the planner puts block A on the anchor side.
With no region and no industry filter on block A, the query started from every
facility in the graph and traced the national flowline network to look for
samples in two Maine counties.

QLever does not search join orders exhaustively at these body sizes (12-14
triples), so it follows the query text. Writing the constrained side first is
the whole fix: same triples, same variables, different order. Measured across
all 72 hydrology shape/config pairs, one county scope: 5 shapes rescued, 0
regressions, 0 rows lost, faster in 50 of 66 comparable runs.

Two things this is *not*, both measured, so nobody re-derives them:

- **Not volume.** Rows materialised through the trace from Cumberland seeds:
  samples + PFOS 872,385, facilities 681,299, wells 4,183,432. The samples seed
  materialises more than the facilities seed and succeeds where it fails.
- **Not a sub-SELECT.** Fencing the constrained side in a sub-SELECT rescues the
  same 5 shapes but breaks 7 that work today, all OOM: a sub-SELECT is an
  optimiser barrier, so it forces one plan and forbids every other. A variant
  that carried only the distinct cells through the fence and re-joined the
  entity last failed the same 7, three of them degrading from OOM into 60s
  timeouts.

**The unit join (fixed).** `bindEntityInCell` emitted the entire observation
chain whenever *any* sample filter was set, including
`?result coso:measurementUnit ?unit`. A non-detect has no
`coso:measurementUnit` (`templates/samples.ts` documents this, and the by-IRI
templates already gated it behind `needsUnitJoin`), so a substance-only question
with "include non-detects" ticked silently dropped every non-detect. Cumberland
PFOS observations: 1,688 total, 914 with a unit, 774 non-detect with none. At
sample-point level, 23 points and 13 facilities became 32 and 15 once the joins
a substance filter actually reads were the only ones emitted.

The same required join was hiding non-detects in the popup's observation table
(`buildSampleDetailByIriQuery`): on sample point 64220, **474 of 3,334 rows**,
the missing 2,860 all non-detects. `OPTIONAL` in place OOMs at 819.7 MB; joining
it after `resultValueClauses()` with the symbol lookup nested inside costs what
it did before (6.88s vs 6.59s).

**Lessons**

- **Every required triple is also a filter.** Joining detail the query only
  displays, or that an inactive filter would have read, deletes rows. Both bugs
  here are one habit: an all-or-nothing gate that conflated "the user set a
  filter" with "fetch the whole record".
- **Textual triple order is a semantic-free change with a non-semantic-free
  cost.** It cannot alter the answer, and it decided whether this question
  answered at all. That makes it cheap to try and worth asserting:
  `engine/tests/queryJoins.test.ts` reads the emitted SPARQL and fails if the
  unconstrained side leads, or if the unit join appears without a concentration
  range.
- **Measure the fix against the shapes it touches, not the one that prompted
  it.** The sub-SELECT looked like a 48% median win on the question at hand and
  was a net regression across the shape space.

## 2026-09-19: The stream layer drew rivers in a basin no sample drains from (FIXED)

Reported from outside the team: "What facilities are upstream from PFOS samples?"
scoped to York County, ME drew the entire Merrimack River, which is in another
state and another watershed.

**What was broken.** `GET_FLOWLINE_GEOMETRIES` is a separate query from
discovery, and it traced a one-sided transitive closure. It seeded from the
cells of every resolved anchor, widened each by `sfTouches`, and followed
`hyf:downstreamFlowPathTC` to the end of the network:

```sparql
?upstream_flowline rdf:type hyf:HY_FlowPath ;
      spatial:connectedTo ?s2cellus ;
      hyf:downstreamFlowPathTC ?flowline .
```

Nothing in it references the target. An anchor sitting near a drainage divide
therefore pulled in the whole of the neighbouring basin. Drawn for that
question: 122 segments of the Merrimack, 40 of the Presumpscot, 37 of the
Suncook, 24 of Cohas Brook, 21 of the Winnipesaukee (~130km away), 16 of the
Powwow.

**Where it was not.** The discovery query was innocent, which is why the first
guess was wrong. Filtering its own `?upstream_flowline` set for those names
returns zero rows. Only the layer query was one-sided.

**The fix.** Intersect the closure with the flowlines that reach the resolved
targets. Measured with the real answer sets (1,497 facilities, 200 sample
points): 3,271 flowlines down to 2,516 in the same 7s, **755 removed and 0
added**, so the change can only subtract flowlines that were never on a path
from a facility to a sample. Of the 755, 684 are in a different basin and 71 lie
below a sample, the latter being a deliberate behaviour change: the drawn river
now stops at the sample instead of running on to the sea.

**Two forms measured and rejected.**

- *The direct membership test*, `?flowline hyf:downstreamFlowPathTC? ?_flTarget`,
  leaves `?flowline` unbound on the left and QLever times out at 31s ("Join on
  ?flowline"). Two `SELECT DISTINCT` closures intersected on `?flowline` run in
  the same 7s the one-sided query took.
- *A reflexive reach*, `TC?` instead of `TC` on the target side, recovers **0**
  flowlines and costs 8s. `hyf:downstreamFlowPathTC` is already reflexive, so
  `TC?` is the same relation spelled more expensively: `X TC X` holds for 2,104
  of 2,104 York County flowlines and there are 434,501 self-pairs graph-wide.
  ARCHITECTURE.md Pattern 3 already said so. The segment a target sits on is
  therefore drawn; what the intersection excludes is the river *below* it.

**A distance bound is not a substitute.** The bounded branch got the same
intersection. At 25km it went 3,034 to 2,516, matching the unbounded set,
because connectivity dominates the cap at that range; at 5km the cap still bites
(2,314), so the two constraints compose. The shipped bounded query had been
drawing a Merrimack segment straight through its own 25km cap.

`engine/tests/flowlineScope.test.ts` asserts both ends are bound for all 100
shapes that draw the layer, bounded and unbounded.

**Also fixed here: `includeNondetects: true` counted as a filter.** The
seed-side rule added on 2026-09-17 asked "is this side narrowed" with a generic
"any filter field is non-null" scan. `includeNondetects: true` is the UI's
default ticked state and narrows nothing, so a samples block carrying only that
was read as constrained and reordered the entire body. Ticking the checkbox and
un-ticking it back therefore changed the emitted SPARQL for a semantically
identical question. Samples now delegate to `sampleJoinsNeeded`, which already
drew the line at `=== false`.

The same predicate existed three times (`scope.ts` as `hasBlockFilters`,
`sparqlErrors.ts` as `isNarrowed`, and the new copy). `scope.ts` asks it to pick
a chunking axis, so a drift means the executor slices on an axis the template
already led with. It is now one exported `blockIsFiltered`.

**Lessons**

- **A one-sided closure is not a filter, it is a fan-out.** Seeding from the
  answer set feels bounded and is not: transitive closure from any seed reaches
  the end of the network. If both ends of a relationship are known, bind both.
- **The query that produces the wrong output is not always the query that looks
  wrong.** Three queries feed one map. Name-filtering each layer's own result
  set located this in one step after a day of reading the wrong query.
- **"Stop at the cutoff" and "stop where it stops mattering" are different
  bounds.** A distance cap looked like it should have prevented this and did
  not, because the wrong basin was well within range.

## 2026-09-20: A distance bound failed whenever block A was left open (FIXED)

Picking any "within N km of flow" on "what facilities are upstream from PFOS
samples in York County" returned nothing. Every option, 5, 10 and 30 km, both
projections, six queries, six identical failures: HTTP 429 carrying
`Operation timed out. Last operation: Query planning`. Note *planning*, not
execution. The engine could not even build a plan inside its 30s budget.

**The bound was not the problem; the side it seeded from was.** The
constrained-side-first reorder that landed on 2026-09-17 deliberately skipped
bounded queries, with a comment recording that the shape had not been measured
either way. It has now. `boundedTrace` duplicates its seed block inside an
aggregate that sums `nhdplusv2:hasFlowPathLength` across two
`hyf:downstreamFlowPathTC` hops, so seeding the unconstrained side sums path
lengths over the national flowline graph. With block A left as plain Facilities
that seed is 1,506,326 facilities.

Isolated by varying one thing. Same 30 km bound, same target type, only the
block A scope differing:

| Block A | Result |
| --- | --- |
| wide open | 500, tried to allocate 4.3 GB |
| scoped to York County | 1,429 rows in 4s |

And the control that proves bounded queries were fine in general: the Cook
County dashboard question, whose block A carries both a county and a NAICS
filter, answers in 28s and 6s throughout.

**The fix** gives `boundedTrace` a seed side and drops one clause from the
guard, so a bounded trace is reordered by the same rule as everything else. The
trace, the `GROUP BY` and the `+1` fringe all follow the seed. The fringe still
extends away from the seed, which means the physical end that receives the extra
segment follows the seed side; on a question where both forms run, the result
sets were identical, so nothing observable turns on it.

Measured before trusting the speed:

- where both forms run, identical IRI sets on both projections
- against the unbounded answer, the bounded one is a strict subset, 918 of 1,494
  facilities, 0 added
- across 5, 10, 30 and 50 km the answers nest, each bound's set inside the next
- the York question answers in 20s and 3s, 132 samples and 918 facilities,
  against two 429s before

**What it did not fix.** Step 0 of the statewide MD shapes still fails; both
rescued rows are step 1. `facilities upstream(30km) streams [ME on C]` changed
failure mode rather than passing. Wells remains unchanged on all four bounded
combinations. Details in `docs/QUERY-SWEEP.md` Part 10.

### The tripwire this nearly disarmed

`traceDirection.test.ts` kept `?_flEnd hyf:downstreamFlowPathTC ?_flMid` on a
blacklist of reversed traces. A block seeded from the target writes that exact
triple while tracing correctly, so the string cannot decide it any more. Deleting
the entry would have quietly removed the only guard against the 2026-09-16
direction bug.

Queries that name both ends are now checked by reachability instead: build the
directed edges from `hyf:downstreamFlowPathTC` and `hyf:downstreamFlowPath?`,
where `?a <pred> ?b` always means a flows into b, and assert a path from
`?upstream_flowline` to `?ds_flowline`. That is the property the string was
standing in for, and it admits both seed sides. Verified by mutation:
reintroducing the 2026-09-16 bug still fails it, and a half-applied reorder that
moves the query text while leaving the aggregate seeded from the anchor fails
the new `seedsFrom` assertion in `queryJoins.test.ts`.

### Two measurement traps worth not repeating

**Cold against warm.** The first MD sweep was the phase's first ever run, so it
was entirely cold, and the post-fix sweep was warm. Compared directly it credits
the fix with three flips instead of two; the extra row is unbounded and
anchor-constrained, its SPARQL byte-identical at 1,950 characters either side,
timing out cold and answering in 15s warm. Re-run the old engine warm before
quoting a delta. Run-to-run noise, once both halves are warm, is zero: three
consecutive sweeps at identical code agreed on every row.

**Your own load.** Three bounded queries were measured failing with
out-of-memory, one reporting only 2.9 MB available, while a full pipeline run of
mine was hammering the same endpoint. Re-run alone, they failed differently, as
planning timeouts. The header of `query-sweep.mts` warns about this; it applies
to ad-hoc curl measurements just as much.

## 2026-09-20: Adding an industry filter broke a question that worked (FIXED)

Found while answering "what does this result really mean" about the York County
map. The unfiltered question, facilities within 5 km upstream from PFOS
detections, returns 418 facilities in 3s. It also returns dentists and schools,
because block A carries no industry filter and "facility" means anything with a
NAICS code. The obvious next step is to filter block A to PFAS source
categories. Doing that returned nothing: 429, `Operation timed out. Last
operation: Query planning`, on both projections.

**Root cause, one level up from the 2026-09-20 seed-side entry above.**
`sideIsConstrained` treated a region, an entity filter and an IRI pin as the
same thing. An industry filter made the anchor count as constrained, so the
reorder stopped firing, so the query seeded from block A, which with a filter
and no region means every facility in that industry across the country.

Isolated by varying one thing at a time, all at 5 km, York, detections only:

| Block A | Result |
| --- | --- |
| no filter, no region | works, 418 facilities, 3s |
| 1 code, no region | 429, query planning |
| 21 codes, region Maine | 429 Cartesian Product, then 500 at 728 MB |
| 21 codes, region York | 500 at 728 MB |
| 1 code, region York | works, 21 facilities, 13s |

The pattern is that block A had to be *small*, not merely filtered, and only a
region made it small.

**The fix** replaces the boolean with a rank: IRI pin 3, region 2, entity filter
1, nothing 0, lead with the higher, ties keep anchor-first. Only questions with
both sides constrained at different levels change plan. See
`docs/QUERY-SWEEP.md` Part 11 for the measurements.

**Long selections: measure before blaming the clause.** The first version of
this entry said selections beyond about ten codes still fail. Re-measured after
the ranking landed, that is wrong. 21 codes answers at 5 km (101 facilities,
13s; 84 samples, 23s) and only fails unbounded (500, 430 MB). Code count is a
cost on the closure, which a distance bound already caps.

The suspected culprit was cleared too. `fio:subcodeOf` is materialised
transitively, so `?ic fio:subcodeOf? ?sel` is an exact rewrite of
`FILTER(?ic = ?sel || EXISTS { ?ic fio:subcodeOf ?sel })`. Measured: 13s with
the FILTER, query-planning timeout with the path. The FILTER is the fast form
here; do not "optimise" it.

---

## 2026-10-21: Water bodies drawn once per S2 cell, old polygons left on the map (FIXED)

**Reported by David.** Seven questions about wells and surface water bodies in
Hancock County, Maine, run one after another from Customize. The seventh asked
exactly what the first did, yet its map looked different.

**Symptom.** The seventh map showed lakes the first did not. The data was not
the cause: both runs returned the same rows (2264 wells, 1272 water body rows),
and the cache served the right answer.

**Root cause.** `buildWaterBodiesByIri` (`engine/templates/hydrate.ts`)
projected `?s2cell` in `SELECT DISTINCT`. A water body touches many S2 cells, so
the query returned one row per (water body, cell), each repeating the full
polygon: 1272 rows for 234 water bodies, Graham Lake 90 times. Nothing read the
column. `transformWaterBodiesToFeatures` kept every row, so `WaterBodyLayer`
rendered many children with the same React key. With duplicate keys React
cannot match old children to new ones and leaves some mounted, and the layer is
not remounted between runs, so polygons from earlier runs stayed on the map.

Measured by rendering the real layer with David's sequence of results:

| Step | Water bodies in the answer | Polygons on the map | Distinct on the map |
|---|---|---|---|
| Question 1, fresh map | 234 | 1272 | 234 |
| after questions 4, 5 and 6 | 371 | 5143 | 375 |
| question 7 (same as 1) | 234 | 6044 | 332 |

The same duplication inflated the legend ("Surface Water Bodies (1272)" for 234),
stacked the 30% fills until large lakes looked solid, and sent 19.2MB of polygon
WKT where 0.8MB is unique.

**Fix.** Both ends. The query matches `?s2cell` but no longer projects it (234
rows, same 234 water bodies, live on hydrologykg). The transformer dedupes by
water body IRI, which also covers results already stored in the cache with the
old row shape. Regression test: `ui/tests/waterBodyLayer.test.tsx`.

**Lesson.** A variable in `SELECT DISTINCT` that no consumer reads is not free:
it multiplies rows by its fan-out. Wells project `?s2cell` too, but a point sits
in one cell, so it does not multiply there.

## 2026-10-28: Stream and county popups opened under the map data (FIXED)

**Reported in issue #86.** On "facilities upstream from streams in Cook County",
a county popup sat behind the county outlines and the facility squares, and a
stream popup sat behind the streams and the facilities. The issue called it
long standing.

**Symptom.** Measured on the live site: the DuPage County popup was the topmost
element at 0 of 15 points inside its box (county fill 11, facility squares 3, a
stream 1), so its close button could not be clicked. The Butterfield Creek popup
had facility squares over its text. Tooltips were fine.

**Root cause.** `ResultsMap` wrapped the county and stream layers in
react-leaflet `<Pane>` elements (`regionPane` z 350, `streamsPane` z 380) so
their lines draw below the other data. A `<Pane>` sets the default pane for
every child, and react-leaflet hands that default to popups and tooltips too
(`withPane(props, context)` in `@react-leaflet/core/lib/div-overlay.js`). So
the popups opened inside the line panes, under `overlayPane` (400) and
`markerPane` (600), and under the pane's own SVG (z 200 from leaflet.css).

It recurred. Tooltips hit the same trap when `streamsPane` arrived (9350655,
2026-05-02). A `z-index: 1000 !important` rule on `.leaflet-tooltip` did not
help, because it only orders tooltips within one pane. The fix was
`pane="tooltipPane"` on every tooltip (897c7cf). Three days later the content
moved from tooltips into new popups (184c9ac) without that prop, and the bug
was back. Nothing recorded the trap.

The aquifer overlay had the same family of bug. Its canvas renderer
(`L.canvas()`, 0284aef) had no pane, and a renderer draws in its own pane, not
its layers'. So the canvas sat in `overlayPane` above streams and counties and
took their clicks, even after aquifers were turned off: 0 of 142 stream points
could be clicked. `aquiferPane` stayed empty.

**Fix.** `ResultsMap` creates the three panes with childless
`<Pane name="..." />` elements, and each layer names its own pane:
`pane="regionPane"` on the county `<Polygon>`, `pane="streamsPane"` on the
stream `<Polyline>`, and `pane: 'aquiferPane'` on the canvas renderer. A `pane`
prop on a path does not reach its children, so popups and tooltips keep
Leaflet's own panes. Measured on localhost after the fix: both popups on top at
15 of 15 points, the county close button works, and streams stay clickable with
aquifers on and after turning them off (142 of 142).

**Prevention.** `ui/tests/mapPanes.test.tsx` renders `ResultsMap` with one feature
of every layer type and checks the pane each shape, popup and tooltip lands in,
and where the aquifer canvas sits. An ESLint `no-restricted-syntax` rule in
`eslint.config.js` rejects layers nested inside `<Pane>`.

**Lesson.** A react-leaflet `<Pane>` with children sets a default for a whole
subtree, not a setting for one layer. Name the pane on the layer itself, and
give a custom renderer its own `pane`.

## 2026-10-29: Popups ran off the bottom of the map: Leaflet's cached map size (FIXED)

**Found while fixing #88.** Capping each popup to the map's size fixed the
width on a 390px phone, but popups still ran up to 33px off the bottom there,
and up to 21px at desktop size, before and after the cap.

**Symptom.** On the phone, Leaflet reported the map as 390x622 while the map
on screen was 390x392, measured in the same run. Every popup was capped and
panned for a map 230px taller than the one the user could see.

**Root cause.** Leaflet reads the container's size once and caches it. It
re-reads it only on a window resize or an explicit `invalidateSize()`. The map
is created before the question text above it has laid out; on a phone that text
wraps into a tall column, the map shrinks, and no window resize fires. Leaflet's
own autoPan, the popup cap and `fitBounds` all used the stale size.

**Fix.** `FitPopupsToMap` in `ui/components/Map/ResultsMap.tsx` observes the map container with a
`ResizeObserver` and calls `map.invalidateSize()` on every change. Measured at
1396x1009, 390x844 and 1280x560: every popup 0px cut, close button on the map.
Test: `re-reads the map size whenever its container resizes` in
`ui/tests/mapPanes.test.tsx`.

**Lesson.** When something on a Leaflet map is off by a constant amount at the
edges, compare `map.getSize()` with the container's `clientWidth` and
`clientHeight` before suspecting the feature. Also, a size stub in a test must
return a fresh `L.point` each call: Leaflet mutates the point `getSize()`
returns, so a shared one shrinks toward zero.

## 2026-11-05: A refused wells details step split into identical queries (FIXED)

**Found while tracing the engine for the redesign** (and earlier in #94 for
issue #82, where it was fixed on a branch that was closed unmerged).

**Symptom.** When the server refused the wells details step (timeout, out of
memory), the step kept "splitting" and resending for the whole 300s step
budget, then failed. Issue #82's wells step spent 533s this way before failing.

**Root cause.** Wells details do not load by IRI. `buildFusedWellQuery`
re-derives the well set server-side and ignores the scope it is given. But
`hydrateStep` in `engine/planner.ts` gave every entity type the by-IRI
`divide`, wells included. Each refusal halved the IRI list into two slices,
both slices built the byte-identical query, the server refused it again, and
each was halved again.

**Fix.** Wells get no `divide`, so a refused wells step fails on its first
refusal with its error. Splitting comes back when wells load by IRI (engine
redesign, Phase 2), where each slice really asks for less.

**Prevention.** `engine/tests/stepDivide.test.ts` checks, for all 108 question
shapes, that every divisible step builds a different query for every slice it
divides into, and that no slice re-sends the undivided query. It fails on
`samples near wells, HYDRATE_ANCHOR_BY_IRI` without the fix.

**Lesson.** A step's `divide` and its `buildQuery` have to agree about the
scope. If the query cannot see the scope, splitting is a loop, not a rescue.

## 2026-11-06: Seeing a refused query as it is: chunking on refusal off

**When to reach for it.** With chunking on (the default) the engine works
around what the endpoint refuses: it retries a timeout once, splits a query
that was too big into smaller ones, and stops a step after 300s keeping what it
has. That rescue hides the refusal: a slow or partial answer is the only sign.
To see which query was refused and why, turn it off.

**How.** Run option `chunkOnRefusal: false` (`runQuestion` or
`executePipeline`), or build the app with `VITE_CHUNK_ON_REFUSAL=false` (the
Railway development environment, say). The run then either answers completely
or shows the first error:

- no retry: the endpoint is asked not to resend after a timeout or busy error
- no splitting, and a query refused in an earlier run is sent whole anyway
- no 300s step limit: every batch is sent, each with its own 60s request limit
- any failure in any step, stream lines and boundaries included, fails the run
  at once; no more batches are sent

After a timeout, out of memory, too large or busy error, the message ends
"Chunking is turned off for this run, so the question was not retried or split
into smaller queries. Use Run again to try it once more." Request-size batches
(1,000 IRIs a request) stay on: they are how detail steps send their IRIs, not
chunking.

**Tests.** The "with chunking on refusal turned off" block in
`engine/tests/executor.test.ts`, the retry in `engine/tests/endpoint.test.ts`,
and the chunking-off messages in `engine/tests/errors.test.ts`.

## 2026-11-06: Decoration waited behind the answer (FIXED)

**Symptom.** A run's last seconds went on things drawn around the answer, not
the answer itself. The executor ran every step in plan order, so the region
boundaries (they need only the state) waited for both discovery steps and both
details steps, and the stream lines waited for the details they never read.
Measured on 2026-11-05: boundaries were 24.8s of a 39.1s run on a cold cache.

**Root cause.** The plan was a list, and the list order was the schedule. No
step said what it read, so nothing could start early.

**Fix.** Each step names the steps it waits for (`after` in `planner.ts`), and
the executor starts every step whose wait is over. Boundaries start with the
run; stream lines start once both sides are found, alongside the details. The
main steps still wait for one another, one at a time. When the run has its
outcome (an empty side, a failed step) the steps still running are stopped and
reported skipped, and the SPARQL list stays in step order.

**Measured** (8 dashboard questions, before and after alternated, 2 rounds,
2026-11-06). Wall times are dominated by QLever's cache (whichever run went
first in a pair paid it), so compare the decoration time left after the last
main step:

| Question | Before | After |
| --- | --- | --- |
| Facilities upstream, Cumberland (stream lines 7.5s to 25.9s) | 7.8s, 26.2s | 0.7s, 2.3s |
| Samples downstream, Indiana (stream lines 1.6s to 14.4s) | 2.0s, 14.7s | 0s, 0s |
| The 6 near and streams questions (boundaries only) | 0.3s to 0.4s | 0s |

Boundaries now take 0.3s to 0.7s on a warm server cache, so the 24.8s saving
shows only when that query is cold.

**Prevention.** `engine/tests/stepWaits.test.ts` checks every shape's waits:
only steps planned earlier, details after their side's discovery, stream lines
after both, boundaries after nothing, and no main step waiting on decoration.
The "decoration alongside the main steps" block in
`engine/tests/executor.test.ts` fails if the boundaries or stream lines wait
their turn again. `ui/tests/pipelineTimeline.test.tsx` keeps step numbers by
plan position now that steps report out of order.

## 2026-11-06: Counting both sides before a run

**Why.** Three things the engine could not say without knowing how big each
side is: that a block matches nothing (it ran discovery to find out, then said
"No results found"), how big the sides of a refused question are (the advice
guessed from whether a filter was set), and whether a side is worth probing
before splitting a refused query (it probed both, then threw a full probe away).

**What.** Every plan opens with `COUNT_TARGET` and `COUNT_ANCHOR`: the side's
body from the probe query, counted (`buildEntityCountQuery`,
`engine/templates/fusedQueries.ts`). Both start with the run; discovery waits for
both.

- A side at 0 ends the run as empty, before any discovery query: "No wells
  match the first block, so the question has no answer."
- A refused question's advice gives both counts and names the bigger block.
  Without both counts it falls back to the old advice, which no longer counts
  the default non-detect tick as a filter.
- Splitting skips a 201-probe for a side counted over 200, and a bulk probe for
  one counted over 5,000. The order (anchor first) is unchanged.
- A count is advice: it is sent once with a 10s limit, and a count that fails
  or runs out is dropped (the step reports skipped), with chunking on or off.
  `countSides: false` plans without the counts.

**Measured** (live, 2026-11-06). 57 of 58 cold counts took 1.1s or less, across
the 8 dashboard questions' sides, every type with nothing set and in Maine, and
4 types in 8 counties nobody had asked about. Wells in Marion County, Indiana
near landfills now ends empty in 0.4s on one request. Under load the counts slow
down with everything else: one run saw both hit the 10s limit (the boundaries
took 60s in the same run) and went on without them. The first request of a
process twice took 20s to 30s and the same query 0.2s right after, so expect
the occasional dropped count.

**Tests.** "counting both sides first" in `engine/tests/executor.test.ts`, the
count-based advice and the empty-block message in `engine/tests/errors.test.ts`,
the bulk-probe skip in `engine/tests/slicing.test.ts`, and the count steps'
waits in `engine/tests/stepWaits.test.ts`.

## 2026-11-06: A filtered samples side joined one row per measurement (FIXED)

**Symptom.** Questions with a sample filter took minutes or failed. Issue #82's
question, samples above 4 ng/L in Penobscot and Knox near wells in the same
counties, failed after 626s; "wells near samples above 4 ng/L" in the same
counties failed every run.

**Root cause.** A side's bind repeated each entity once per value of a
multi-valued field, and the repeats only collapsed at the final `DISTINCT`, so
the spatial join multiplied them. Measured in Maine on 2026-11-06:

| Side | Rows | Entities and cells |
| --- | --- | --- |
| Samples, PFOS | 20,000 | 4,101 |
| Samples, 4 ng/L or more | 78,369 | 2,207 |
| Facilities, no code filter | 5,811 | 2,976 |
| Facilities, code 5622, nationwide | 13,413 | 6,372 |
| Facilities, 562212 and 928110, nationwide | 5,922 | 5,908 |
| Wells, water bodies, aquifers, streams | same | same |

The wells step also joined every measurement on a samples side (the old
`sampleObservations` flag) and attached its columns to the whole fan-out.

**Fix** (decision 23 of the engine redesign, after the closed #94).

- Each entity module says whether its bind fans out (`fansOut`): a filtered
  samples side, and a facilities side with no code filter or a code shorter
  than 6 digits. Such a side is collapsed to `SELECT DISTINCT ?entity ?cell`,
  with its region and pin inside, before it meets the other side
  (`collapsedSide`, `engine/templates/fusedQueries.ts`).
- The wells step uses the trimmed bind and collapses its join before the well
  columns attach.
- Discovery counts only drawable sample points, like the details step: a
  location, and a filtered match that names a chemical (a sum row such as
  SUM_PFOA_PFOS no longer counts).

**Measured** (live, best of 2, `development` at `1c884a3` against this change):
#82's question 41.7s to 23.7s; wells near samples above 4 ng/L, failed to
52.6s; samples above 4 ng/L with no region near wells in Somerset 65.4s to
8.7s; facilities upstream of PFOS samples in York 38.9s to 4.2s; the dashboard's
Cumberland question 49.9s to 5.8s, Cook 11.1s to 3.9s, the two Maine wells
questions 22.2s to 11.4s and 25.6s to 16.4s. Collapsing a 6-digit-coded
facilities side only cost: it took the Maine wells questions' discovery from
6.4s to 19.9s, which is why those sides are left as they were.

**What changed in answers.** The map draws the same samples. Discovery drops
points it could not draw, and what sat only next to them: #82 finds 201 sample
points instead of 207 and 2,597 wells instead of 2,614; the York 30 km traces
lose 2 facility rows and 13 stream segments. Every dashboard row count is
unchanged.

**Not fixed.** Water bodies downstream of wells in Maine still fails or answers
slowly (948s, partial): its wells step loads 74,348 rows server-side. Wells by
IRI (Phase 2) is the fix.

**Prevention.** `engine/tests/oneRowPerCell.test.ts` checks every question
shape: each side that fans out is collapsed with its region inside, a 6-digit
facilities side is not, and the wells step reads no measurement. The two #82
questions are in `engine/tests/questions/critical.ts`.

## 2026-11-06: A facility showed one industry code, and a leftover filter slot moved the trace (FIXED)

**Symptom 1.** A facility's popup and tooltip named one industry code when it
had several, and its marker colour came from whichever code the server sent
first. Measured live on the dashboard: 405 of Indiana's 415 facilities have 2
or more matching codes, 264 of Cook's 402, 81 of Cumberland's 140 (up to 7).

**Root cause 1.** The details step returns one row per code that passes the
block's industry filter, and `transformFacilitiesToFeatures` kept the first row
per facility.

**Fix 1.** Shape combines a facility's rows into one feature with every code
(`MapFeature.industries`), sorted; the lowest code colours the marker. The
popup lists each code on its own line, the tooltip lists the names. No SPARQL
changed, and on the dashboard no marker changes colour group.

**Symptom 2.** Which side a trace started from could depend on a filter slot
the block does not use. The old rule (`anyFilterSlotSet`) read the first slot
it found whatever the block's type, and counted a label map as a filter: a
wells block with an empty leftover `facilityFilters` read as unfiltered with
well categories set; a block whose codes were cleared but whose labels stayed
read as filtered.

**Fix 2.** Each entity module names its own slot and the fields a query reads
(`filterSlot`, `ownFilterSet`). Normalise drops every other slot
(`ownSlotOnly`, `engine/question.ts`), and so does the cache key, so a question
with a leftover slot shares the clean question's entry. No dashboard or golden
question carries a leftover slot: the golden snapshot did not move.

**Tests.** `engine/tests/facilityFeatures.test.ts`, `ui/tests/facilityPopup.test.tsx`,
and `engine/tests/filterSlots.test.ts`, which checks for all 108 shapes, with
and without each block's own filter, that leftover slots send the same SPARQL
as the clean question (it failed on "samples upstream of facilities" before).

## 2026-11-06: A run's result is by block, not by step

**Why.** The map read a result by pipeline step: `FIND_TARGET_ENTITIES` and
`GET_ANCHOR_DETAILS`. Which block is the target flips for upstream
(`engine/question.ts`), so block A sat under a different key for a third of the
questions, and every reader had to know that.

**What.** A successful run returns `blockA`, `blockC` (the details step's rows
for each block) and `decoration` (`boundaries`, `streamLines`), with `partial`,
`queries` and `counts` as before. The rows by step stay inside the executor.
`WIRE_VERSION` is `w3`, so every cached question is recomputed until
`npm run warm-cache` runs for that environment. `fromWire` still reads a result
stored by step, placing it with the question: a published view's result is
stored under its publish id and is not invalidated by the bump. Checked against
the 8 dashboard results cached on the development API (all read, upstream ones
on the right blocks).

**If a map is blank after a deploy.** A result that reads as neither shape is
treated as a cache miss and the question runs live. Check `isWireResult` in
`engine/wire.ts` against the payload the API returns.

**Tests.** `engine/tests/wire.test.ts` (both shapes, upstream placed by the
question), "the answer, by block" in `engine/tests/executor.test.ts`, and
`ui/tests/mapLayers.test.ts`. The health-check keeps recording the same four
counts, worked out from the blocks, so its history stays comparable.

## 2026-11-06: Reading a failed run

**What a failure carries.** A failed run (`status: 'error'`) has a `failure`
(`engine/errors.ts` `Failure`):

- `code`: the classified error (`timeout`, `out-of-memory`, `payload-too-large`,
  `sibling-failure`, `network`, `unknown`), the names the query-sweep CSVs use
- `step`: its number, total, type and label; missing for a failure outside the
  steps (`unexpectedFailure`)
- `block`: `A` or `C`, the block the step was working on; missing for
  decoration (boundaries, stream lines)
- `slices`: the slices that failed and those never reached
- `status` and `raw`: the HTTP status and the server's own text

**Where the words come from.** Every word a user reads about a failure comes
from `errors.ts`: `outcomeMessage` (the sentence, read from `failure.code`) and
`failureDetail` ("Step 4 of 7, loading details for facilities (block C):
timeout (HTTP 429)"). The edit modal shows both and the raw text; it used to
write its own "Error:" label over the log line. `message` ("Error at step: ...")
is the scripts' log line and no screen shows it.

**Tests.** "what a failure carries" in `engine/tests/executor.test.ts`, "the
detail of a failure" in `engine/tests/errors.test.ts`, and "1d" in
`ui/tests/editModalFlows.test.tsx`.

## 2026-11-06: "4 stream types streams" in the question sentence (FIXED)

**Symptom.** A block with more than three picks read with its noun twice: "What
4 stream types streams are within at most 2 miles of samples?", "4 industries
facilities". Found by the P0.4b wording fixtures.

**Root cause.** `summarize` returned the count with its own noun ("4 stream
types"), and each module then appended the block's noun.

**Fix.** `namedOrCounted` (`engine/entities/wording.ts`): up to three picks are
named in front of the noun as before ("Stream / River streams"); past that the
count follows the noun: "streams of 4 types", "facilities in 4 industries",
"wells of 4 types", "surface water bodies of 4 types". Samples already read
"samples with 4 substances". Only the four doubled sentences in the recorded
wording moved.

**Tests.** `engine/tests/blockWording.test.ts`, and the recorded sentences in
`engine/tests/__snapshots__/question-text.txt`.

## 2026-11-10: A county filter on aquifers let in aquifers from the next county (FIXED)

**Issue #144**, the aquifer half of the #96 wells leak. Found by the
subdivision link coverage report (#123).

**Symptom.** "Aquifers in Hancock County" listed 197 aquifers. 16 of them have
no subdivision link in Hancock: 11 lie in Washington County, 3 in Waldo, 2 in
Penobscot. Sagadahoc was worst by share: 15 of its 25 were in other counties.

**Root cause.** The region clause (`regionClause`, `engine/templates/fusedQueries.ts`)
only checks the S2 cell. A cell that crosses the county line touches the
county, so every aquifer in that cell passed. Wells got their own check in #96;
aquifers had none.

**Measured** on federation, 2026-11-10, every county in Maine and Illinois (118):
the app's own side query per county against each aquifer's subdivision links.

| | County and aquifer pairs |
|---|---:|
| Cell check (before) | 10,432 |
| Linked to a subdivision in the county (after) | 9,797 |
| Let in from another county | 635 (6.1%), in 109 of 118 counties |
| Linked, but missed by the cell check | 0 |

**Fix.** Aquifers get a `regionCheck` (`engine/entities/aquifers.ts`): the
aquifer links to a subdivision that rolls up to a selected region. Wells and
aquifers now share it (`subdivisionRegionCheck`, `engine/entities/types.ts`);
the wells query text is unchanged. The cell check stays because it narrows
first, and since the link check dropped nothing the cell check kept, the
answer is the subdivision answer.

The check joins an aquifer to each of its subdivisions in the region, so an
aquifers side with a region is no longer one row per aquifer and cell.
`aquifers.fansOut` now says so, and the side is collapsed to `SELECT DISTINCT
?aquifer ?cell` before the join, like a filtered samples side (#82). Left
uncollapsed, the check made traces 2 to 3.5 times slower; collapsed, they are
faster than before the fix, because the side carries fewer aquifers into the
trace. Hancock, one query at a time on federation, 2026-11-10:

| Query | No check | Check, uncollapsed | Check, collapsed |
|---|---:|---:|---:|
| Samples within 10 km downstream of aquifers, aquifer IRIs | 9.4 to 11.1s, 50 | 31.8 to 38.4s, 48 | 2.3 to 3.1s, 48 |
| Same, sample IRIs | 9.1 to 9.7s, 32 | 31.9 to 33.9s, 32 | 2.1 to 2.3s, 32 |
| Samples downstream of aquifers, no bound | 3.4 to 4.0s, 63 | 12.6 to 13.2s, 63 | 0.8 to 1.1s, 63 |
| Aquifers near streams, Cumberland and York | 0.4 to 0.5s, 2,755 | | 0.4 to 0.8s, 2,739 |

**What "in the region" means.** Any overlap. An aquifer's links to its
subdivisions, across the graph, are `sfWithin` (5,317 links from 5,314
aquifers), `sfOverlaps` (10,999 from 3,130) and `sfContains` (559 from 13; #123
counted the aquifers), and all three are also `spatial:connectedTo`, which the check reads. Of
the 9,797 pairs kept, 4,482 hold through an overlap or contain link only, and
1,018 of the 8,441 aquifers link to subdivisions in more than one county (three
link to 24, 52 and 53 counties). "Entirely inside" would drop 2,374 of the kept
pairs and make the largest aquifers belong to no county. "Mostly inside" needs
polygon areas, which the links do not carry.

**Tests.** `engine/tests/aquiferRegion.test.ts`: a region on an aquifers side
carries the check near and in a trace (bounded or not), as block A and as
block C, on one county, several and a state, and in the side count and the
chunk probe (fails without the fix). With `LIVE_SPARQL=1` it also checks the
Hancock (181) and Sagadahoc (10) side counts.

## 2026-11-11: Popup links took their href from a published result unchecked (FIXED)

**Symptom.** Issue #155. Anyone can publish a view, and `PUT
/api/publish/:id/result` stores the uploaded result after checking only its
size. The client checks only its outer shape (`isWireResult`). Two popup links
then used an IRI from that result as their `href`:

| Link | `href` before | Reached from a stored result |
|---|---|---|
| Stream "Flowline" (`MapPopup.tsx`) | `feature.id` (`flowline` column) | directly |
| Sample "Sample Point URI" | `feature.id` (`sp` column) | once the detail query returns rows |
| Sample "Sample URI" | `?sample` from the live endpoint | no, but checked anyway |

A `data:`, `ftp:`, `file:` or relative value rendered as a working link.
React already neutralises `javascript:`.

**Root cause, and why a scheme check is not enough.** `wrapUri` puts any
`http` string in `<...>` without escaping `>`. The sample point id
`https://evil.example/x> <http://w3id.org/sawgraph/v2/me-egad-data#d.egad.samplePoint.133650`
becomes two IRIs in `VALUES ?sp`, and the real one gets its rows: 25 rows,
HTTP 200, 11.3s on federation (the real id alone: 25 rows, 12.8s). So the
popup opens in full and links to `evil.example`, and the id starts with
`https`.

**Fix.** `safeHref` (`ui/utils/safeHref.ts`) passes an IRI only when it is
`http` or `https` and holds none of the characters SPARQL's IRIREF forbids
(control and space, `< > " { } | ^` backtick, backslash). `IriLink` in
`MapPopup.tsx` renders the link, or the same text with no link, and all three
links above go through it. The FRS and ISGS links are built from digit-only
regex matches and are unchanged.

**No real link is lost.** Measured 2026-11-11, with the same pattern:

| Set | IRIs | Refused |
|---|---:|---:|
| Sample points, federation | 20,345 | 0 |
| Samples (`coso:fromSamplePoint`), federation | 108,612 | 0 |
| Flowlines (`hyf:HY_FlowPath`), hydrologykg | 434,501 | 0 |
| Every IRI in the 8 cached dashboard results (development API), through `safeHref` | 34,005 | 0 |

**Tests.** `ui/tests/popupLinks.test.tsx`: `safeHref` cases, the stream and
sample popups with real and unsafe ids (including the crafted one above), and
a rule test that no popup type links anything `safeHref` refuses, whatever id
the feature carries (16 of 62 fail without the fix).

**Still open.** `wrapUri` lets result data rewrite the popup's detail query.
The endpoint is public and read-only, so this gains nothing a direct query
could not, but it breaks the rule in `.claude/rules/sparql/queries.md`.
Separate issue, because the fix changes query generation.

## 2026-11-11: Markers on the same point could not be opened (FIXED)

**Reported in issue #153**, split out of #88. When several markers sit on one
point, only the top one can be seen or clicked.

**Symptom.** Measured live on 2026-11-11 by grouping each layer's features by
identical `[lat, lon]`. On "Chemical & Plastics Manufacturers Upstream from
Streams in Cook County, IL", 402 facilities sit on 390 points in 12 pairs. The
squares are all the same size, so the bottom one of each pair is fully covered
at every zoom: Willow Springs Terminal sits exactly under Jones Chemicals
(41.716752, -87.909558) and nothing opens it. On "Samples Near Landfills & DOD
Sites in Penobscot and Knox County", 60 samples sit on 57 points in 3 pairs by
Bangor International Airport. Each pair is a big circle under a small one, so
the big one (140235, max 790) is reachable only through a 3 to 7 px ring, and
only because the small one comes later in the rows.

The issue's Penobscot figures (43 points, 13 on the busiest, 17 never
reachable) do not hold for exact coordinates. They match on-screen overlap at a
zoomed-out view: at the fitted view about 52 of 60 samples and 126 of 402
facilities are fully covered, and zooming in separates all of them except the
exact stacks.

**Root cause.** Each layer drew one marker with one popup per feature and
nothing knew that two features shared a point. Leaflet draws them on top of
each other and a click reaches only the top one.

**Fix.** `groupByPoint` (`ui/components/Map/stackedPoints.ts`) groups features
by identical coordinates. The sample, facility and well layers still draw every
marker in their own order, so sizes and stacking are unchanged, but a marker
whose point holds two or more opens one popup listing all of them
(`StackedPopup.tsx`). Picking one shows its usual popup, with a link back to
the list; sample observation rows load only for the sample picked. The tooltip
says "+N more at this point". A single marker opens as before.

**Prevention.** `ui/tests/stackedPoints.test.ts` (same point groups, a point
0.000001 degrees away does not, draw order kept) and
`ui/tests/stackedPopup.test.tsx` (the Willow Springs pair lists both and opens
the one picked, a lone facility opens straight to its popup, stacked samples
fetch only the picked one's rows). The popup test fails without the fix.

**Lesson.** Count stacks by exact coordinates before counting what is hidden on
screen. Overlap at one zoom mixes two problems: close markers, which zooming
solves, and identical ones, which it never does.

## 2026-11-16: Facilities with no industry code were never shown, and a county let in its neighbours (#145) (FIXED)

**Issue #145.** Two faults on a facilities side, fixed together.

**Symptom 1: most facilities never reached the map.** With no industry filter,
"facilities in Cumberland County" found 603 facilities. The graph has 2,203
there with a geometry. The other 1,600 are distinct, labelled EPA FRS
facilities with no NAICS industry code, not duplicates of coded ones.

| Region (facilities with a geometry in a cell of it, 2026-11-16) | With a code | All |
|---|---:|---:|
| Hancock, ME | 121 | 447 |
| Cumberland, ME | 603 | 2,203 |
| Cook, IL | 6,845 | 41,150 |
| Maine | 2,718 | 10,164 |
| Illinois | 21,731 | 124,340 |

**Root cause 1.** The facilities bind (`bindInCell`, `engine/entities/facilities.ts`)
always joined `fio:ofIndustry` to a `naics:NAICS-IndustryCode`, filter or not,
and the details query (`buildFacilitiesByIri`, `engine/templates/hydrate.ts`)
required the code and its label too. Changing discovery alone would not have
helped: details would drop the same facilities.

**Symptom 2: a county let in facilities from the next one.** A region on a
facilities side only checked the S2 cell, and a cell on the county line
touches both counties: the #96 wells leak and the #144 aquifer leak, for
facilities.

| Region, every facility with a geometry (2026-11-16) | Cell check (before) | Linked to a region in the region (after) |
|---|---:|---:|
| Hancock, ME | 447 | 445 |
| Cumberland, ME | 2,203 | 2,166 |
| Cook, IL | 41,150 | 40,299 |

Coded facilities only, 2026-11-10: Cook 7,208 to 7,021, Cumberland 676 to 664,
Hennepin 3,328 to 3,182.

**Root cause 2.** `regionClause` (`engine/templates/fusedQueries.ts`) only adds
an entity check for types with a `regionCheck`, and facilities had none.

**Fix.**

- With no industry filter the bind finds every `fio:Facility` with a geometry
  in the cell, and reads no industry. The geometry is required: without it the
  count step counted facilities details then dropped (Cumberland 2,595 counted,
  2,203 drawable). With a filter, including "Select all", the bind and the
  details query are as before. "Select all" now reads "facilities with an
  industry code" in the question, since it no longer means the same as an
  empty dropdown.
- Details make the industry `OPTIONAL` when there is no filter. A facility with
  no recognised code shows "Unspecified or Unknown" in the popup, the hover
  tooltip and the list of facilities on a shared point. A link to a NAICS IRI
  the graph does not type as `naics:NAICS-IndustryCode` (an older NAICS
  version such as `NAICS-44711`, mostly with no label, or a bare sector) counts
  as no code: 144 such facilities in Cumberland.
- Facilities get a `regionCheck` (`anyRegionLinkCheck`, `engine/entities/types.ts`):
  the facility links to a region that is the selected one or rolls up to it
  (`administrativePartOf*`). Not the wells check (`+`): some facilities link to
  their county and no subdivision (Cook: 126 of the facilities in the county;
  coded only, 27 in Cook and 2 in Hennepin). A facility with no region link is
  excluded, as unlinked wells are.
- The check matches most facilities twice, through their subdivision and their
  county: a Cook side is 80,145 rows for 40,299 facilities. So a facilities
  side with a region now fans out and is collapsed to one row per facility and
  cell before the join (40,299 rows). Measured on Cook, 2026-11-16: the
  collapsed side 0.6s; a `FILTER EXISTS` form gives one row too but took 7s on
  every county measured, so it was not used.
- `DATA_VERSION` bumped to `2026-11b`.

**Cost.** `docs/QUERY-SWEEP.md` Part 12. The dashboard questions hold their
times; the Cumberland PFHpA question shows 558 facilities where it showed 140,
and Cook streams drops facilities outside Cook (526 to 495 streams). One shape
that worked now fails: Illinois facilities near Illinois wells with no filter
(about 123,000 facilities), at the wells details step after 193s. Not guarded
here, by decision in #145; it is its own issue.

**Tests.** `engine/tests/facilityRegion.test.ts`: the check on every facilities
side with a region (near and trace, bounded or not, block A and block C, one
county, several and a state, with and without a filter, count and probe) and
on none without one; the side collapsed with the check inside; the no-filter
bind with no industry and a geometry; details with the industry optional. With
`LIVE_SPARQL=1` it checks Cumberland 2,166 and Cook 40,299 and loads a
facility with no code. `ui/tests/facilityPopup.test.tsx` and
`ui/tests/stackedPopup.test.tsx`: "Unspecified or Unknown" in the popup, the
list and the tooltip. `engine/tests/blockWording.test.ts`: "Select all"
wording. `critical.ts`: facilities in Cook near Cook wells, no filter.

---

## 2026-12-17: Options with no data were hidden, greyed or plain, and a pick could vanish from its menu (FIXED)

**Problem.** The paper says options for which no data are available stay
visible but disabled. The editor did four different things instead. Substances
and material types not observed in the region were left out of the list
(Androscoggin County, Maine: 93 of 169 substances, 156 of 171 material types).
Zero-count entries in the industry and surface water trees were greyed out but
still tickable (about 1,681 of 2,132 industry entries in Androscoggin). Aquifer
and well options with no matches looked like any other. Only states outside
coverage, unavailable feature types and substances without a DSSTox ID were
actually disabled.

A side effect of the hiding: a substance or material picked in one region and
missing from the next region's list dropped out of the menu while still
filtering the query, so the control read "Any material type..." and returned
nothing.

**Root cause.** Each menu handled "no data" on its own. The substance and
material queries only return what was observed in the region, the tree marked
zero counts with a style and never with `disabled`, and the flat lists ignored
zero counts.

**Fix.** One rule (`isUnavailable`, `ui/components/QueryEditor/optionAvailability.ts`):
zero matches in the block's region means listed but disabled; an unknown count
(loading, or the count query failed) means enabled; a pick already made stays
clickable. The trees apply it per node (`isUnavailableNode`), Select all skips
disabled entries, and the facility and surface water menus pass counts only
once the NAICS counts, or both water counts, have loaded, so a partial map
never reads as zero. Substances and material types append the rest of the
nationwide list (the same query without a region, 0.2s) after the region's own,
marked unobserved and disabled; a whole material group picks only its sampled
types plus any earlier pick. No query shape changed.

**Tests.** `ui/tests/zeroCountOptions.test.tsx`: each menu disables its
zero-count options; unknown and partial counts disable nothing; picked options
stay clickable; Select all and group picks leave disabled entries out; the
unobserved substances come last and vanish if the nationwide list fails.
