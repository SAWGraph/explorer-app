# Query sweep: what the Explorer can ask, and what happens when it does

**Baseline measured**: 2026-09-13, against the live `apps.okn.us` endpoints
**Re-measured after Phases 1 + 2**: 2026-09-14 (Part 6)
**Raw data**: [`query-sweep/`](./query-sweep/) — one row per query executed, importable into a spreadsheet
**Harness**: [`engine/scripts/query-sweep.mts`](../engine/scripts/query-sweep.mts) — re-run it and diff the CSV after any engine change

This is the reference sheet. Every claim here is a measurement, not an estimate.
Where something is an estimate, it says so.

> **How sweeps run from 2026-11.** The harness now runs every shape through the
> real engine, one CSV row per request sent, with `QUERY_SWEEP_CHUNKING=off`
> (default) or `on`. Off sends each query once, whole: no retry, no splitting,
> no 300s step limit, and each request capped at 60s (the old raw mode used its
> own loop and 45s). On is what the app does, so its extra rows are the probes
> and slices the rescue added. Error kinds are the engine's (`timeout`,
> `out-of-memory`, `payload-too-large`, `sibling-failure`, `network`), not the
> older names below (`timeout-30s`, `engine-oom`, `client-timeout-45s`). The
> first chunking-off sweep on the new harness is the new baseline; the 2026-09
> sweeps stay as history and do not diff row for row against it.
>
> **Run sweeps in CI, not on a laptop.** A sweep takes 1 to 2 hours and needs a
> machine that stays awake: a Mac sleeping overnight stretched the 60s request
> timer into 10 to 17 minutes per request and ruined two baseline attempts.
> `.github/workflows/query-sweep.yml` runs it on GitHub: push
> `git push origin development:sweep/chunking-off` (or `sweep/chunking-on`) and it
> sweeps that commit, then opens a PR with the CSV and the index.

> **Reading the baseline (Part 3):** those numbers are the *pre-Phase-1/2*
> behaviour, kept as the benchmark to measure against. They are no longer what
> the app does today — see **Part 6** for what changed and what did not.

---

## Part 1 — How to read this

Each row is one question a user can build in the editor. For each we record:
what it asks, how big the answer is, whether it works today, and if not, which
error comes back.

**Status values:**

| Status | Meaning |
| --- | --- |
| ✅ works | Returns results reliably |
| ⚠️ fragile | Returns results, but takes >15s — close enough to the 30s limit that a slow day breaks it |
| ❌ broken | Fails every time, or nearly every time |
| ⬜ n/a | The pipeline never issues this query for this shape |

"Cold" means the graph engine's internal cache is empty for that query. "Warm"
means the same query ran recently. The gap is large — often 20x — so both are
recorded where known.

---

## Part 2 — The query space

A question is three choices (`engine/types/query.ts`):

```
[ Block A: what you want to see ]  →  [ relationship ]  →  [ Block C: what it relates to ]
```

**Block A and Block C** — 6 entity types each
(`ui/components/QueryEditor/EntityTypeSelector.tsx`):
samples, facilities, surface water bodies, wells, aquifers, **streams**.

**Relationship** — 3 kinds
(`ui/components/QueryEditor/RelationshipSelector.tsx`):

- **Near**, with 5 distances: 0, ~1, ~2, ~3, ~4 miles (S2-cell hops)
- **Downstream of** (follows rivers), optionally bounded by **distance in km**
- **Upstream from** (follows rivers), same optional bound

> **The measured baseline in Part 3 predates two of these.** `streams` as an
> entity type and the `maxDistanceKm` bound on traces both arrived with PR #41
> on 2026-09-14. No row below exercises either, so the sheet covers 95 of the
> shapes the editor offered *then*, not the larger space it offers now. The
> distance bound is characterised separately in Part 8.

That's **6 × 6 × 7 = 252 shapes** before distance bounds, filters or regions.
On top of that:

- **Region**: none, one of 13 states (`engine/constants/regions.ts:8-22`), or any
  set of counties within a state
- **Filters per entity type**: substance, material type, concentration range,
  include/exclude non-detects (samples); NAICS industry codes at any depth
  (facilities); FTYPE (water bodies); category (wells); type (aquifers)

The `within` relationship exists in the type definition (`types/query.ts:59`)
but the editor never offers it, so no query in this sheet uses it.

---

## Part 3 — Results

**156 queries executed, covering 95 of the 175 shapes the editor can express.**
Every shape below was run once against the live endpoints in a single sweep on
2026-09-13.

**What is and is not covered** — so nobody reads this as exhaustive:

| Dimension | Covered | Not covered |
| --- | --- | --- |
| Entity pairs × relationship | **all 75** (25 pairs × near-1 / downstream / upstream) | — |
| Near distances 0, 2, 3, 4 | 20 of 100 (5 representative pairs) | the other 80 combinations |
| States | 6 of 13 (IL, IN, MA, NH, AL, VT) | AZ, AR, KS, MN, OH, SC |
| Filters | 8 cases, all on one base shape | filter × shape interactions |
| Region scope | none / state / 1 county / 3 counties | arbitrary multi-county selections |
| Dashboard queries | all 8, every step | — |

The gaps are deliberate: the 80 missing combinations are near-distance variants
of pairs whose hop-1 behaviour is already recorded, and distance cost is
characterised separately in 3.4. Fill them by adding pairs to phase M4 in
`engine/scripts/query-sweep.mts` if a question there ever matters.

| | Runs | Worked | of which slow (>15s) | Failed |
| --- | --- | --- | --- | --- |
| Near, 1 hop — all 25 entity pairs | 25 | 24 | 3 | **1** |
| Downstream — all 25 pairs | 25 | 10 | 6 | **15** |
| Upstream — all 25 pairs | 25 | 13 | 7 | **12** |
| Distance sweep (0, 2, 3, 4 hops) | 20 | 17 | 5 | **3** |
| 8 dashboard queries (every step) | 40 | 40 | 5 | 0 |
| Statewide downstream, 6 states | 6 | 1 | 1 | **5** |
| No region at all | 3 | 2 | 1 | **1** |
| Filters | 8 | 8 | 3 | 0 |
| County-scoped | 4 | 4 | 1 | 0 |
| **TOTAL** | **156** | **119** | **32** | **37** |

**Headlines:**

1. **Roughly a quarter of the query space fails outright** (37 of 156).
2. **River-trace questions are the problem: only 23 of 50 work** (downstream
   10/25, upstream 13/25). "Near" is mostly healthy at 24/25.
3. **Maine is the healthy state.** For the same plain question — "samples
   downstream of facilities" — **5 of 6 other states fail**, including Indiana,
   which is one of our own dashboard queries.
4. **All 8 dashboard queries pass**, but 4 of 8 take 30–67 seconds end to end,
   and one returns 0 results.
5. **A further 32 queries are slow enough to be at risk** — >15s against a 30s
   limit. These are the ones that flip between working and failing depending on
   the engine's cache.

**Important caveat about repeatability.** These are single runs. The engine's
cache makes the same query 10–20x faster when warm, so a ⚠️ can become a ❌ on
a cold cache and vice versa. Observed directly: "samples near facilities,
3 hops" failed with a timeout earlier in the day and passed at 20.9s during
this sweep. **Treat ⚠️ as "fails sometimes" and ✅ above ~10s as "fragile".**

Failure breakdown: 20 × timeout at 30s, 15 × engine out-of-memory,
2 × cancelled sort. See Part 4 for what each means.

### 3.1 Near, ~1 mile — every entity pair

| Block A ↓ / Block C → | Samples | Facilities | Water bodies | Wells | Aquifers |
| --- | --- | --- | --- | --- | --- |
| **Samples** | ❌ 32.4s timeout-30s | ⚠️ 15.2s (2273) | ✅ 1.7s (2199) | ✅ 5.1s (4279) | ✅ 1.6s (2759) |
| **Facilities** | ⚠️ 16.3s (1358) | ✅ 2.3s (2976) | ✅ 0.9s (1591) | ✅ 2.8s (2900) | ✅ 1.6s (1728) |
| **Water bodies** | ⚠️ 24.7s (591) | ✅ 1.0s (1015) | ✅ 1.5s (6612) | ✅ 3.6s (3553) | ✅ 2.2s (3165) |
| **Wells** | ✅ 2.4s (14897) | ✅ 1.7s (25668) | ✅ 3.1s (52861) | ✅ 2.5s (83038) | ✅ 1.2s (40080) |
| **Aquifers** | ✅ 6.2s (899) | ✅ 0.9s (1504) | ✅ 0.6s (3712) | ✅ 5.3s (3659) | ✅ 0.7s (4972) |

### 3.2 Downstream of — every entity pair

| Block A ↓ / Block C → | Samples | Facilities | Water bodies | Wells | Aquifers |
| --- | --- | --- | --- | --- | --- |
| **Samples** | ✅ 9.8s (3214) | ✅ 12.1s (2412) | ⚠️ 19.8s (2610) | ❌ 34.6s timeout-30s | ⚠️ 25.4s (2741) |
| **Facilities** | ⚠️ 17.4s (1657) | ❌ 30.1s engine-oom | ❌ 29.2s engine-oom | ❌ 31.2s timeout-30s | ❌ 30.4s engine-oom |
| **Water bodies** | ✅ 10.9s (1511) | ❌ 32.3s timeout-30s | ⚠️ 28.6s (6095) | ❌ 32.9s timeout-30s | ❌ 30.1s engine-oom |
| **Wells** | ⚠️ 24.2s (28920) | ❌ 30.3s timeout-30s | ❌ 30.7s timeout-30s | ❌ 30.7s timeout-30s | ❌ 35.3s engine-oom |
| **Aquifers** | ✅ 13.0s (2599) | ⚠️ 28.4s (3242) | ❌ 31.9s engine-oom | ❌ 30.8s timeout-30s | ❌ 30.9s engine-oom |

### 3.3 Upstream from — every entity pair

> **These 25 numbers measured the wrong question, and are kept only as a
> record.** Until 2026-09-16 every `upstream` shape traced the relation
> backwards (`docs/DEBUGGING.md`, 2026-09-16), so each cell below is the time
> and row count for the *mirror* question. Status and timing do not carry over:
> the corrected direction is materially more expensive when block C is
> unfiltered. See Part 9. Every `near` and `downstream` number in this document
> is unaffected.

| Block A ↓ / Block C → | Samples | Facilities | Water bodies | Wells | Aquifers |
| --- | --- | --- | --- | --- | --- |
| **Samples** | ✅ 13.1s (3221) | ✅ 13.7s (2739) | ✅ 13.5s (6072) | ⚠️ 24.3s (47730) | ✅ 12.6s (4650) |
| **Facilities** | ⚠️ 24.3s (3195) | ❌ 31.6s timeout-30s | ❌ 23.3s engine-oom | ❌ 32.1s timeout-30s | ❌ 27.8s engine-oom |
| **Water bodies** | ✅ 8.9s (3064) | ✅ 13.0s (2770) | ⚠️ 20.1s (6504) | ⚠️ 28.1s (51437) | ⚠️ 15.5s (4764) |
| **Wells** | ❌ 36.1s timeout-30s | ❌ 31.3s timeout-30s | ❌ 29.9s engine-oom | ❌ 31.3s timeout-30s | ❌ 28.4s engine-oom |
| **Aquifers** | ⚠️ 23.2s (2935) | ⚠️ 17.1s (1919) | ❌ 18.0s engine-oom | ❌ 32.4s timeout-30s | ❌ 25.9s timeout-sort-estimate |


### 3.4 Distance (depth) sweep — Maine

| Question | Status | Time | Result |
| --- | --- | --- | --- |
| samples near(0) facilities [ME] | ✅ | 0.7s | 985 rows |
| samples near(0) wells [ME] | ✅ | 0.4s | 3254 rows |
| wells near(0) facilities [ME] | ✅ | 0.5s | 5462 rows |
| waterBodies near(0) facilities [ME] | ✅ | 0.3s | 352 rows |
| samples near(0) waterBodies [ME] | ✅ | 0.3s | 709 rows |
| samples near(2) facilities [ME] | ✅ | 6.5s | 3061 rows |
| samples near(2) wells [ME] | ✅ | 11.9s | 4438 rows |
| wells near(2) facilities [ME] | ⚠️ | 18.9s | 45280 rows |
| waterBodies near(2) facilities [ME] | ✅ | 6.7s | 1628 rows |
| samples near(2) waterBodies [ME] | ✅ | 10.6s | 3120 rows |
| samples near(3) facilities [ME] | ⚠️ | 20.9s | 3734 rows |
| samples near(3) wells [ME] | ⚠️ | 21.9s | 4500 rows |
| wells near(3) facilities [ME] | ⚠️ | 16.4s | 59773 rows |
| waterBodies near(3) facilities [ME] | ✅ | 8.6s | 2245 rows |
| samples near(3) waterBodies [ME] | ❌ | 30.7s | **timeout-30s** |
| samples near(4) facilities [ME] | ✅ | 14.7s | 4100 rows |
| samples near(4) wells [ME] | ⚠️ | 25.6s | 4521 rows |
| wells near(4) facilities [ME] | ❌ | 33.3s | **timeout-30s** |
| waterBodies near(4) facilities [ME] | ❌ | 24.4s | **timeout-sort-estimate** |
| samples near(4) waterBodies [ME] | ✅ | 3.4s | 4242 rows |

### 3.5 Same question, different states — "samples downstream of facilities", no filters

| State | Status | Time | Result |
| --- | --- | --- | --- |
| Illinois | ❌ | 31.0s | **timeout-30s** |
| Indiana | ❌ | 31.2s | **timeout-30s** |
| Massachusetts | ❌ | 23.3s | **engine-oom** |
| New Hampshire | ❌ | 32.1s | **timeout-30s** |
| Alabama | ❌ | 21.7s | **engine-oom** |
| Vermont | ⚠️ | 20.8s | 17 rows |

### 3.6 Region scope — smallest to largest

| Scope | Status | Time | Result |
| --- | --- | --- | --- |
| samples near(1) facilities [1 county (Cumberland)] | ✅ | 0.8s | 430 rows |
| samples near(1) facilities [3 counties] | ✅ | 1.4s | 1048 rows |
| samples downstream facilities [1 county (Cumberland)] | ✅ | 11.3s | 339 rows |
| samples downstream facilities [3 counties] | ⚠️ | 15.0s | 902 rows |
| samples near facilities [NO REGION] | ✅ | 1.4s | 4770 rows |
| samples downstream facilities [NO REGION] | ❌ | 37.3s | **engine-oom** |
| wells near facilities [NO REGION] | ⚠️ | 21.6s | 219026 rows |

### 3.7 Filters — all applied to Maine

| Filter | Status | Time | Result |
| --- | --- | --- | --- |
| substance filter (PFOS) | ⚠️ | 16.1s | 1375 rows |
| material filter (GW) | ✅ | 1.0s | 0 rows |
| concentration range 10-1000 | ✅ | 13.3s | 944 rows |
| exclude non-detects | ✅ | 1.5s | 1892 rows |
| substance + downstream | ⚠️ | 27.9s | 1406 rows |
| NAICS 2-digit (whole sector 31) | ✅ | 11.6s | 334 rows |
| aquifer type filter | ⚠️ | 30.0s | 2759 rows |
| waterbody ftype filter | ✅ | 2.0s | 1583 rows |

### 3.8 The 8 dashboard queries — full pipeline, every step

| Dashboard query | Steps | Slowest step | Total | Status |
| --- | --- | --- | --- | --- |
| Samples Near Agricultural Chemical Facilities in Maine | 6 | GET_REGION_BOUNDARIES 25.5s | 62.7s | ⚠️ |
| Samples Near Landfills & DOD Sites in Penobscot and Knox County | 6 | GET_SAMPLE_DETAILS 9.7s | 15.4s | ✅ |
| Surface Water Bodies Near Landfills & DOD Sites in Penobscot and Knox County | 5 | HYDRATE_TARGET_BY_IRI 27.5s | 30.8s | ⚠️ |
| Samples Downstream of Waste Treatment Facilities in Indiana | 7 | GET_FLOWLINE_GEOMETRIES 22.5s | 67.2s | ⚠️ |
| Maine Private Wells Near Landfills & DoD Sites | 5 | HYDRATE_TARGET_BY_IRI 13.4s | 18.8s | ✅ |
| Maine Private Wells Near Wastewater Treatment Facilities | 5 | HYDRATE_TARGET_BY_IRI 9.9s | 13.4s | ✅ |
| Maine Private Wells Near Airports & Air Transportation Sites (AFFF) | 5 | HYDRATE_TARGET_BY_IRI 10.9s | 14.4s | ✅ |
| PFHpA Groundwater Samples Downstream from Facilities in Cumberland County (returns 0 results) | 1 | FIND_TARGET_IRIS 2.1s | 2.1s | ✅ |

---

## Part 4 — Error catalogue

Every distinct failure observed, what it actually means, and why it happens.
The user sees one message for all of them: **"Something went wrong. You can edit
the question and try again."** That single message is itself part of the
problem — it hides which of these nine cases occurred.

### 1. `429 Too Many Requests` — "Operation timed out"

```json
{ "exception": "Operation timed out. Last operation: Join on ?s2neighbor" }
```

**What it really is:** not rate limiting. QLever, the graph engine, stops any
query that exceeds **30 seconds** and reports that stop with the 429 status
code. The `Last operation` field names whichever join it was working on when
the clock ran out. Observed variants: `Join on ?s2neighbor`, `Join on
?ds_flowline`, `Join on ?spC`, `Join on ?flowline`, `Join on ?s2anchor`,
`OptionalJoin on ?substanceUri`, `Exists Join`, `Query planning`, `Sort
(internal order)`.

**Why:** the query asks for more work than fits in 30 seconds. Confirmed it is
not throttling by sending 8 simultaneous requests — all 8 returned 200.

**Confusing detail:** these 429 responses are large (323 KB, 375 KB, 996 KB
observed) because the error body echoes the entire query back. A big response
body on a "Too Many Requests" error is what made this look like something else.

### 2. `429` — "Sort operation was canceled"

```
Sort operation was canceled, because time estimate exceeded remaining time by a factor of N
```

**What it really is:** the same 30-second limit, caught earlier. QLever
estimated the sort would not finish in the time left and gave up rather than
burning the remaining budget.

### 3. `500` — "Tried to allocate X, but only Y were available"

Observed: 80.2 MB, 310.4 MB, 825.6 MB, **3.2 GB**, **3.3 GB**.

**What it really is:** the engine ran out of memory building an intermediate
result. Not our browser, not the network — the server.

**Why:** an intermediate join result is enormous, even when the final answer is
small. The Illinois example is the clearest: a query returning **0 rows** tried
to allocate 3.3 GB along the way.

### 4. `500` — "Waited for a result from another thread which then failed"

**What it really is:** a secondary symptom, not a root cause. QLever shares
sub-computations between queries; this query was waiting on a shared piece that
failed for one of the reasons above. Retrying often gives the real error.

### 5. `413 Payload Too Large` — appears in the browser as a CORS error

**What it really is:** the request we sent was too big — a `VALUES` clause with
~20,000 well IRIs, about 1.5 MB (documented in commit `ebc6dda`).

**Why it looks like CORS:** the gateway's 413 response has no
`Access-Control-Allow-Origin` header, so the browser refuses to show it and
reports a CORS failure instead. This misdirection cost real debugging time.

**Current ceiling:** `federation` accepted a 1.9 MB body in testing today, so
this limit is per-endpoint (it bit `hydrologykg`) rather than global.

### 6. `502 Bad Gateway`

Same cause as 413 on a different endpoint — an oversized POST body from inlined
IRI lists. Recorded in the code comment at
`engine/templates/fusedQueries.ts:251`.

### 7. `403 Forbidden` — on `?timeout=120s`

**What it really is:** QLever lets a client request a longer timeout, but only
with an access token. We don't have one, so the 30-second limit is currently not
raisable from our side.

### 8. Client-side: `Bad control character in string literal in JSON`

Observed at byte positions 4,194,053 and 12,582,605 of large responses.

**What it really is:** a truncated response body. The server stopped mid-JSON
and our `response.json()` choked on the fragment. Seen only when several large
queries ran at once, so it is likely server-side memory pressure rather than a
client bug — but it means a very large response can fail *after* a successful
200 status.

### 9. What the user sees

**Baseline:** all eight surfaced as the same red card — nothing distinguished
"this question is too big" from "the server had a bad moment, press retry".

**Now:** classified in `engine/errors.ts` and shown per kind. A
`sibling-failure` says to just run it again; a network error says to check the
connection; a timeout or out-of-memory offers the lever that applies to the
question being asked (see Part 8.1) rather than one fixed sentence.

A partial result — some slices answered, some not — names the slices that
failed, because a count alone leaves the user guessing which part of the map is
missing.

---

## Part 5 — Why these happen (four root causes)

Every error above traces back to one of four things:

**A. The work is unbounded.** *(addressed in Phase 2 — bounded by splitting)* A single query carries the whole river-network
closure (`hyf:downstreamFlowPathTC`) or a whole-state spatial join. Cost scales
with how much data exists in the state, not with what the user asked to see.
There is no `LIMIT`, no chunk, no budget anywhere in the pipeline.
→ Causes errors 1, 2, 3, 4.

**B. One code path serves two different needs.** *(fixed 2026-09-13)* `bindEntityInCell`
(`fusedQueries.ts`, added in `d9ba5a6` on 2026-05-30) is used both by queries
that need measurement columns and by queries that only need a list of IDs. Both
got the measurement joins. The ID queries were building every chemical
measurement in the state and throwing it away.
→ Caused errors 1 and 3 on every downstream question. Partially fixed 2026-09-13.

**C. A false choice between two bad options.** *(dissolved — chunks are small enough to inline, so neither horn applies)* Either inline the IRI list into
the request (risks errors 5 and 6) or re-derive the set inside the query (risks
errors 1–4). The project has swung between these twice. Neither reuses work,
which is the actual problem.

**D. Nothing remembers anything.** *(partly addressed — session cache for boundaries and probes; the shared server cache is Phase 3, still outstanding)* The same query costs 26.5s cold and 1.5s
warm. Every user and every page reload races the same cold cache. We control no
cache of our own.
→ Turns a fast query into a slow one, and a slow one into error 1.

---

## Part 6 — After Phases 1 and 2 (measured 2026-09-14)

Phases 1 and 2 of
[the execution plan](./plans/done/2026-09-13-query-execution-architecture.md)
are implemented: the pipeline no longer fetches popup detail up front, and any
query the engine refuses is split into slices that fit and merged back together.

### 6.1 Re-measured shapes

| Shape | Baseline (Part 3) | Now | Note |
| --- | --- | --- | --- |
| ME samples ↓ airports | 21.2s warm, fails cold | **16.1–16.7s warm** | 1,172 → 999 rows, unchanged |
| ME samples ~ airports | 12.8s | same counts (515 / 45) | 18 MB detail payload gone |
| **samples ~ samples [ME]** | ❌ 32.4s timeout | ✅ **86.3s** | hydration split into 5 slices |
| **IL samples ↓ airports** | ❌ 500 OOM @ 16s | ✅ **218s** | 4 discovery slices; 1 flowline slice reported as partial |
| ME samples ↓ 83,038 wells | ❌ 429 @ 42s | ✅ via county slices | 16 slices, 6.3–7.5s each |
| **facilities ↓ facilities [ME]** | ❌ 500 OOM, 5.9 GB | ❌ **still fails**, ~2.5 min | see 6.3 |
| **wells ↓ facilities [ME]** | ❌ 429 @ 30s | ❌ **still fails**, ~3 min | see 6.3 |

Per-step, "ME samples downstream of airports", two sequential warm passes:

```
Finding samples downstream of facilities             4,391ms   1,172 rows
Finding facilities with samples downstream of them  4,283ms     190 rows
Loading downstream stream geometries                1,070ms   4,661 rows
Loading details for samples                         6,257ms     999 rows
Loading details for facilities                        579ms     190 rows
Loading region boundaries                             135ms      16 rows
TOTAL 16.7s   (second pass 16.1s)
```

`GET_SAMPLE_DETAILS` is absent — that step alone was 18–37 MB and 15–26s.

**1,172 found vs 999 shown is not a discrepancy.** 173 of those sample points
have no contaminant observations recorded, and hydration only emits rows for
points with at least one measurement. Identical before and after chunking; the
merge is exact.

### 6.2 What splitting costs

Slices run sequentially — the endpoint serialises them anyway — so a heavily
split question is slower in wall-clock than a question that fits whole, and its
first run is slower than the old *failure*. What it buys is an answer where
there was none, plus a bounded, honest outcome when even slices cannot finish.

Two mechanisms exist to keep that bounded:

- **Per-step budget, 120s.** Without it a step whose slices all fail keeps
  subdividing — observed past 400s. Per step rather than per pipeline, so a
  slow-but-progressing question (Illinois, ~3.5 min overall) still completes.
- **Partial results.** Slices that fail are reported in the UI
  (`PartialResultsNotice`) rather than silently dropped.

### 6.3 The two shapes that still fail, and why

Block A = facilities (or wells) in Maine, **Downstream of**, Block C =
facilities with **no filter and no region**. The generated `FIND_TARGET_IRIS`
leaves the anchor side completely unconstrained:

```sparql
?s2anchor kwg-ont:sfContains ?facilityA .        # ← no region, no filter
?facilityA fio:ofIndustry ?industryCodeA .
...
?upstream_flowline hyf:downstreamFlowPathTC ?ds_flowline .   # full river closure
?s2target spatial:connectedTo kwgr:administrativeRegion.USA.23 .
```

Leaving Block C's region blank means "downstream of any facility anywhere", and
that is a very large anywhere:

```
ALL facilities in the graph: 1,506,326
ALL wells in the graph:        532,771
```

So the query traces the river network from 1.5 million facilities and intersects
the result with Maine. Splitting cannot rescue it: neither entity side is
enumerable under the probe limit, and a single county still exceeds the engine's
budget.

**What actually helps — measured, not assumed:**

| Change | Result |
| --- | --- |
| Block C region = Maine | ✅ 338s, partial — 119 targets, 574 anchors |
| Block C industry filter (landfills) | ✅ 262s, partial — 274 targets, 27 anchors |
| **Block A narrowed to one county** | ❌ **no help** — 500 OOM, 2.6 GB |

The last row matters for the UI copy: narrowing the *first* block, the intuitive
"look at a smaller area" move, changes nothing, because the cost lives entirely
on the unconstrained second block. The error message names Block C for that
reason.

### 6.4 Still outstanding

- **Phase 3** — server-side execution with a shared Postgres cache. Everything
  in 6.1 is measured cold-per-session; the cache is what turns a 16s repeat into
  an instant one, and what makes a 218s Illinois answer a one-time cost.
- **Not re-measured:** the full 156-query sweep has not been re-run since the
  change. Only the shapes in 6.1 were checked. Re-run
  `engine/scripts/query-sweep.mts` before treating Part 3 as superseded.
- **The okn.us asks** (access token to raise the 30s limit; a materialized
  downstream relation) would remove the ceiling that everything here works
  around.

---

## Part 7 — Full verification sweep (2026-09-14)

The whole sweep re-run through the real engine (`QUERY_SWEEP_MODE=engine`), so
splitting, merging, partial results and the step budget were all exercised —
not just the raw SPARQL. Raw data: `docs/query-sweep/2026-09-14-engine.csv`.

**124 shapes compared. Of the 37 that failed at baseline, 34 now work. No
regressions.**

| Outcome | Count |
| --- | --- |
| Fixed | **34** |
| Still failing | **3** |
| Regressions | **0** |
| Unchanged, working | 85 |

### 7.1 The 3 that still fail

Every one leaves the **second block** completely unconstrained, which is what
drives the cost — not the size of the answer.

| Shape | What it asks | Failure |
| --- | --- | --- |
| `samples near(3) waterBodies [ME]` | within 3 miles of *any* water body in the graph | OOM, 1.4 GB |
| `facilities ↓ facilities [ME]` | downstream of *all 1,506,326* facilities | no response in 60s |
| `samples ↓ facilities [NO REGION]` | the above with no region on either side | OOM, 2.6 GB |

Constraining the second block fixes them (measured in 6.3). Narrowing the
*first* block does not — the cost is not there.

### 7.2 Small questions stay fast

| Shape | Time | Rows |
| --- | --- | --- |
| 1 county, near 1 mile | 0.8s | 430 |
| 3 counties, near 1 mile | 1.4s | 1,048 |
| 1 county, downstream | 12.2s | 339 |
| 0-mile radius, any pair | 0.3–0.8s | — |
| 2-mile radius | 6–19s | up to 45,280 |

Note `wells near(2) facilities`: **45,280 rows in 18.8s**. Large answers are
fine. Unbounded *search spaces* are not.

### 7.3 Dashboard queries — all 8 pass, 3 materially faster

| Query | Before | After |
| --- | --- | --- |
| Samples Near Agricultural Chemical Facilities | 62.7s | **33.4s** |
| Surface Water Bodies Near Landfills & DOD | 30.8s | **24.1s** |
| Samples Near Landfills & DOD (Penobscot/Knox) | 15.4s | **10.6s** |
| Samples Downstream of Waste Treatment (Indiana) | 67.2s | 70.8s |
| Maine Private Wells × 3 | 13–19s | 13–23s |
| PFHpA Groundwater Samples (Cumberland) | 2.1s, empty | 2.4s, **still empty** |

The speed-ups are the deleted `GET_SAMPLE_DETAILS` step. PFHpA returning nothing
is unchanged and unrelated to performance — a data or query-correctness issue
that deserves its own investigation.

### 7.4 Three defects the sweep exposed, and fixed

**A missing client timeout.** `executeSparql` had no `AbortController`, so a
stalled endpoint blocked indefinitely — single requests recorded at **959s and
1,918s**. The per-step budget could not help, because it is checked *between*
slices. Worse, a hang never becomes a classified error, so the query never
split: three shapes recorded as "still failing" were only hanging, and all three
work now (`facilities upstream facilities` → 224s, 2,813 rows, complete). A 60s
cap now reports a stall as a timeout, which is splittable.

**Two budget rules, both wrong, in opposite directions.** Budgeting *elapsed*
time killed runs that were succeeding: `wells near(4)` had 13 of 16 county
slices working and was cut off at 120s for being big. Budgeting only *wasted*
time then broke the opposite case: Illinois has slices that fail slowly before
the ones that succeed, so it gave up before reaching the answer. Both are gone.
One rule remains — every slice is attempted, only the 300s step total is
bounded. Both cases now complete: Illinois 248s, `wells near(4)` 283s with
69,127 rows and nothing missing.

**"Failed" and "skipped" were the same number.** A slice the engine refused and
a slice never attempted were both reported as "too large". They need opposite
advice — narrow the question vs. just run it again — and are now tracked and
worded separately.

### 7.5 The recorded CSV is older than the counts above

`query-sweep/2026-09-14-engine.csv` was captured *before* the budget fix, and
the gap is wider than it first looked. **The file has 9 error rows; the table
above says 3.** Both are honest about the moment they describe — the counts came
from the code as it stands, the CSV from the code a few commits earlier — but
only one of them is re-derivable, and it is not the table.

Six of those nine are known to have been fixed by changes made after the
capture:

| Shape in the CSV | Why it is stale |
| --- | --- |
| `samples ↓ facilities [17]` (Illinois) | the budget fix; 7.4 records it completing in 248s |
| five `upstream` shapes | two of them hung for 1918s and 959s, which the 60s client cap in `endpoint.ts` now prevents |

The `partialSlices` numbers are pessimistic for the same reason: they count
slices skipped by a rule that has since been replaced. `wells near(4)` went from
11 missing to **0** when re-measured.

**What to do about it:** run a fresh engine sweep (~95 min) and let the new
dated file supersede this one. Until then, treat the table as current and the
CSV as an artefact of 2026-09-14. This is precisely the confusion the per-sweep
file naming and the generated index in `query-sweep/README.md` exist to prevent
from recurring — a sweep is now stamped with its own commit, and the index shows
what moved between one sweep and the next.

---

## Part 7.6 — The 2026-09-14 re-sweep, and why it is unusable

A full engine sweep was run overnight to supersede 7.5's stale CSV. It is kept
as `query-sweep/2026-09-14-engine-contaminated-9128aa9.csv` — named for what it
is, so nobody reads its 29 failures as measurements. What went wrong is worth
recording, because it is a trap anyone re-running this will hit.

**The step ceiling did not hold, and one phase ate eight hours.** M4 (the
multi-hop distance sweep) spent 484 minutes on 20 queries, 16 of which failed:

| Shape | Recorded |
| --- | --- |
| `waterBodies near(2) facilities [ME]` | 2095s |
| `samples near(3) waterBodies [ME]` | 2074s |
| `wells near(3) facilities [ME]` | 2048s |

`STEP_CEILING_MS` is 300s and these are single-step runs, so the expected bound
is ~300s plus one in-flight slice. Recorded time equals wall-clock time for
every phase, so these are genuine elapsed seconds, not a suspended process.
**Cause not yet established.** `divide()` issuing its own probe queries after the
ceiling check accounts for roughly 11 minutes per iteration, not 35.

**Everything after M4 inherited a degraded endpoint.** M5 failed two *dashboard*
questions at 1101s and 490s which `health/history.jsonl` records succeeding at
14s and 19s the evening before. Once a phase runs away, every later phase is
measuring our own load — exactly what the harness header warns about.

**Two mechanical faults, both fixed:**

- Engine mode crashed on its first query: the progress line still referenced
  `partialSlices`, removed when the count was split into failed/skipped. Engine
  mode had been unusable since that commit, which is why 7.5's CSV could never
  have been refreshed.
- The sweep split across two files. `runAt` is UTC and the runner logs local
  time, so a sweep starting at 19:21 local crossed UTC midnight at phase M3 and
  began writing to the next day's filename. Fix: the runner computes
  `QUERY_SWEEP_OUT` once and exports it, so every phase shares one path.

**Before re-running:** find out why the ceiling misses, run under
`caffeinate -i` or in Actions rather than on a laptop, and treat any phase that
exceeds its expected bound as a reason to stop the sweep rather than push on —
a runaway phase invalidates everything after it.

---

## Part 8 — Distance-bounded traces (2026-09-14)

PR #41 added an optional `maxDistanceKm` to downstream and upstream questions:
the trace sums `nhdplusv2:hasFlowPathLength` over the segments between seed and
candidate and drops anything past the budget, then extends one segment further
so the drawn path does not stop mid-channel.

Measured on "facilities upstream from PFOS samples in York, Washington and Waldo
counties" — the question that prompted this, because its map covered most of
southern Maine in river lines:

| Bound | Time | Reaches | Facilities | Samples | Payload |
| --- | --- | --- | --- | --- | --- |
| none | 109s | 15,782 | 616 | 372 | 22.3 MB |
| **30 km** | 99s | **3,705** | **616** | 358 | **7.1 MB** |
| 10 km | 52s | 1,684 | 554 | 287 | 4.6 MB |

**30 km removes 77% of the river reaches while keeping every facility**, and
brings the payload under the 25 MB cache limit. It is not free: 14 sample points
disappear, and at 10 km, 62 facilities and 85 samples do. A bound answers a
different question — "within this distance" — rather than rendering the same
answer more legibly.

Note the time barely moves at 30 km. The engine still computes the closure and
then filters on summed length; the saving is in what is transferred and drawn.
Only 10 km meaningfully cuts runtime.

**Reliability caveat, worth knowing before relying on it.** The same 30 km
question ran 99s complete in one hour and 361s *partial* (2 slices missing) in
the next, with no code change between. Distance bounds reduce volume; they do
not make a heavy trace dependable.

### 8.1 Which slice failed, and what actually rescues it

The 361s partial run above is worth following, because it is the case the
error copy was getting wrong. Running each county on its own:

| County | Result |
| --- | --- |
| York | ❌ 429 timeout at 72s |
| Washington | ✅ 7s — 16 samples |
| Waldo | ✅ 23s — 177 samples |

York is the dense corner of the state, so it carries the most facilities and the
busiest river network. Not missing data: York holds 361 PFOS sample points.

What rescues it, measured on York alone:

| Change | Result |
| --- | --- |
| 30 km, no Block A filter | ❌ 429 timeout at 64s |
| **10 km** | ✅ **145 samples in 25s** |
| 30 km, Block A = landfills | ⬜ *empty* in 3s |

Two things follow, and both are now encoded in `adviceForOversizedQuestion`
(`engine/errors.ts`):

- **A shorter distance is the lever that works here** — and it was the one the
  old message never mentioned. It said to add a filter or region to the second
  block, which on this question already had a substance and three counties.
- **A filter is not automatically good advice.** It makes a query cheap by
  asking for less, and here it turned a timeout into an empty result: a missing
  answer traded for no answer.

The slice labels themselves used to read `area 1`, `area 2` — `chooseAxis` held
the county codes and discarded the identity. They now carry the county name, so
a partial result says *York County, Maine* rather than *1 too large*.

**A trap to avoid when measuring this.** The landfill run above returns
`status: 'empty'`, which is a valid answer. The first pass of this test counted
it as a failure and reported all three variants as broken. Any script that
treats `status !== 'success'` as an error will draw the same wrong conclusion.

### What was tried and rejected: trimming by connectivity

The original goal was to keep only the reaches that actually connect a matched
facility to a matched sample — bounding by *terminus* rather than by distance.
That was measured and **does not work**:

| Query | Result |
| --- | --- |
| current (no terminus) | 16s, 4,661 reaches |
| terminus-bounded | **429 timeout at 70s** |

Adding a second `hyf:downstreamFlowPathTC` join — a 408M-triple relation —
exceeds what the endpoint will do, even with all 1,172 target IRIs pinned in a
`VALUES` block. `maxDistanceKm` is the trimming mechanism that exists.

If anyone revisits this: the remaining untested idea is applying the terminus
constraint only on the *distance-bounded* path, where `boundedTrace` has already
cut the candidate set before the second join runs. That would only help
questions that set a distance.

### Useful facts established while measuring

- **`hyf:downstreamFlowPathTC` is reflexive** — `<X> hyf:downstreamFlowPathTC <X>`
  returns a row. A zero-or-one path (`?`) after it is redundant.
- **`A TC B` means B is downstream of A.** Three Penobscot headwater reaches at
  ~46.1°N had successors averaging 0.73–0.79° south (seaward) and predecessors
  immediately upslope.
- **The network contains genuine two-way connectivity.** Testing linked pairs
  returned *both* directions true for every pair sampled, and not because the
  reaches coincided (0 of 50 shared one). Braided channels mean "is A upstream
  of B" has no clean yes/no answer — so do not use a single pair to reason about
  trace direction.

---

## Part 9 — The corrected upstream direction (2026-09-16)

Upstream questions traced the relation backwards from the first commit until
2026-09-16. The root cause, the size of the error and the guard that now
prevents it are in `docs/DEBUGGING.md` (2026-09-16); this part is what the fix
costs to run, since that is what this document is for.

### 9.1 What it costs

Measured end to end through the real pipeline, Cook County, IL, NAICS 325 + 326:

| Question | Before (wrong direction) | After |
| --- | --- | --- |
| facilities upstream from streams, any distance | 1.3s | **214s**, 411 facilities + 1,290 flowlines |
| facilities upstream from streams, 50 km | n/a | 12s, 411 facilities |
| facilities upstream from streams, 10 km | n/a | 25s, 393 facilities |
| facilities near streams (control) | 11s | 11s |
| ME samples downstream from landfills (control) | 38s | 38s |

The asymmetry is real and worth understanding before reading Part 3.3 as a
baseline. The old direction, from Cook County, asked "what drains *into* these
facilities", which in a headwater county is a small set. The corrected direction
asks "what do they drain into", and from Chicago that is the Illinois River, the
Mississippi and everything to the Gulf: 1,290 reaches. Same engine, same
question shape, 150x the work.

**A distance bound is the practical answer**, not a tidier rendering of the same
thing. At 50 km the answer is the same 411 facilities in an eighth of the time,
because the facility set is almost insensitive to the bound: nearly every
facility near a stream is upstream of *something*. Unbounded upstream against an
unfiltered block C is close to a vacuous question with a very expensive answer.

### 9.2 It first failed rather than ran slowly

The corrected query timed out at 64s and the run errored, because
`chooseAxis` had nothing left to slice: both probes were past `PROBE_LIMIT`
(411 facilities, and streams are unbounded), and the question was already scoped
to a single county, which cannot be split. `slicing.ts` now probes the filtered
side once more at a much higher limit and chunks it (25 per slice, 17 slices).
That is what turns the 64s failure into the 214s answer above.

This is the fourth axis, and it only engages when the other three have declined,
so no shape that already worked can slow down.

### 9.3 Part 3.3 needs re-measuring

All 25 upstream rows in the last sweep (`docs/query-sweep/2026-09-14-engine.csv`)
measured the mirror question, as does every upstream shape the editor can build
(36 of them, including streams as a block type, which the sweep does not cover). Expect the re-sweep to move them: shapes with an
unfiltered block C get more expensive, and some that passed will not. The 72
`near` and `downstream` shapes should be unchanged, which is the useful control
when reading the diff.

### 9.4 How the trace direction was verified

Not by reasoning about a pair of linked reaches. The note at the end of Part 8
is right that braided channels make a single pair useless for that.

NHD flowline geometries are digitised from upstream to downstream, so the
orientation can be read off the coordinates directly: for `?a hyf:downstreamFlowPath ?b`
on `hydrologykg`, a's last coordinate is exactly b's first coordinate.

```
comid/1001 -> comid/1005    a_end == b_start: true    a_start == b_end: false
```

So `A TC B` means B is downstream of A, as the predicate name says, and as Part
8 already concluded by a different route. This is the cheaper check to repeat if
it is ever in doubt again.

## Part 10: Flow-distance bounds and the seed side (2026-09-20)

Until this date the harness never swept the flow-distance bound at all.
`maxDistanceKm` appeared zero times in `engine/scripts/query-sweep.mts`, `mk()` had no
distance parameter, and M4, which the header called a distance sweep, sweeps the
`near` relationship's hop distance in miles instead. The only bounded shape the
matrix ever ran was one dashboard prebuilt inside M5.

There was a second gap behind that one. `mk()` attached the region to block A
unconditionally, and for an upstream question the planner maps block A to the
anchor, so the anchor was always the constrained side. The join order that only
fires when the *target* is narrowed was unreachable from this harness, and so
was every bounded question that leaves block A wide open, which is the shape
users build.

Phase MD closes both: four shapes, each bounded and unbounded, with the region
on block A and on block C, on both discovery steps. 32 rows.

### 10.1 What the bound was doing

Every bounded shape whose constrained side was the target failed, and the bound
was the thing breaking it. `boundedTrace` embeds its seed inside an aggregate
that sums path lengths across two closure hops, so seeding the wide-open side
sums them over the national flowline graph, all 1,506,326 facilities. The
failure is a 30s timeout in *query planning*, before execution starts, or a 4.3
GB allocation failure.

The isolating measurement, same bound, same target type, only the block A scope
differing:

| Block A | Result |
| --- | --- |
| wide open | 500, tried to allocate 4.3 GB |
| scoped to York County | 1,429 rows in 4s |

### 10.2 Before and after, warm against warm

`ec221d9` seeds the bounded block from whichever side is constrained, the same
rule the unbounded path already followed.

| | pre-fix warm | post-fix warm |
| --- | ---: | ---: |
| MD rows passing | 12/32 | **14/32** |

| Row | Before | After |
| --- | --- | --- |
| `facilities upstream(30km) samples [ME on C] step1` | out of memory | **3,213 rows, 17s** |
| `samples downstream(30km) facilities [ME on A] step1` | out of memory | **3,213 rows, 15s** |
| all 8 bounded rows constrained on the anchor | unchanged | unchanged |

0 regressed, and no row-count drift on any row that passed both times. Three
consecutive post-fix sweeps agree on every row, so run-to-run noise on this
phase is zero.

### 10.3 Three things this phase says that a spot check did not

**Step 0 of both fixed shapes still fails.** The fix lands on step 1 both times.
MD runs statewide Maine with no filters, where the samples projection is the
heavier half; the York County question that prompted the work passes both steps
in 20s and 3s. So "bounded upstream questions work now" is false as a general
claim, and the honest one is that the bound no longer fails *because* block A is
open.

**`facilities upstream(30km) streams [ME on C]` did not start passing.** It
changed failure mode, from a timeout to an out-of-memory on step 0 and to a
sort-estimate timeout on step 1.

**Wells is unchanged on all four bounded combinations**, as it was before, for
the reasons in Part 9 and W38 entry 12.

### 10.4 The cold-cache trap, which cost three extra sweeps

The first MD sweep was the first ever run of the phase, so every query in it
missed the engine's cache, and the sweep taken after the fix was warm. Compared
directly, that credits the fix with three flips instead of two. The extra one is
`facilities upstream samples [ME on A] step1`, which is unbounded and
anchor-constrained: the reorder cannot reach it, and its generated SPARQL is
byte-identical at 1,950 characters either side of the fix. It times out cold and
answers in 15s warm.

The header of `query-sweep.mts` has always said results are cache-sensitive.
This is what ignoring it looks like in practice: a plausible number, in the
right direction, that attributes a cache effect to a code change. The pre-fix
engine was re-run warm into `2026-09-20-raw-e84a11f.csv`, and that file, not the
cold one, is the before-half of 10.2. The cold sweep carries a `.note` saying so.

## Part 11: Narrowness is a ranking, not a boolean (2026-09-20)

Part 10 made the distance bound work when block A is left open. Putting an
industry filter on block A broke it again, and for a reason one level up from
the seed side.

`sideIsConstrained` answered yes for a region, a filter or an IRI pin alike. An
industry filter therefore made the anchor "constrained", the reorder stopped
firing, and the query seeded from block A again. Only now block A meant every
facility in that industry nationwide rather than every facility in the graph,
which is smaller and still far too large to seed an aggregate from.

### 11.1 What it cost

"What facilities are within 5 km upstream from PFOS samples", York County,
detections only, block A carrying no region:

| Block A | Before | After |
| --- | --- | --- |
| no filter | 418 facilities, 3s | unchanged |
| 1 code, unbounded | 429, query planning | 35 facilities, 16s |
| 1 code, 5 km | 429, query planning | 22 facilities, 8s |
| 8 codes, 5 km | 429, query planning | **88 facilities, 3s** |
| 8 codes, unbounded | 429, query planning | 192 facilities, 15s |

Adding a filter to a working question made it fail. That is the shape of the
report: a user narrowing a result set that was too broad, and getting nothing.

### 11.2 The rank

    3  an IRI pin. The executor chose this slice; re-seeding discards it.
    2  a region. Bounded by geography at any level, and indexed for.
    1  an entity filter only. Selective in kind, unbounded in extent.
    0  nothing.

The body leads with the higher rank, and ties keep the anchor-first order. So
this only changes questions where both sides are constrained at *different*
levels; everything where one side was constrained and the other was not keeps
the plan it had. Of the 375 shapes in `scripts/__snapshots__/query-shapes.txt`,
2 move, both variants with a region on one side and a bare filter on the other.

### 11.3 What it does not fix

**Long industry selections fail only without a bound.** An earlier draft of
this part said 21 codes fails outright. Re-measured after the ranking landed,
that is wrong: the code count only matters when the trace is unbounded.

| Codes | 5 km | Unbounded |
| ---: | --- | --- |
| 1 | 22 facilities, 8s | 35 facilities, 16s |
| 8 | 88 facilities, 3s | 192 facilities, 15s |
| 21 | 101 facilities, 13s | 500, out of memory at 430 MB |

Which is what a bound is for: the unbounded form walks the whole closure from
every matched facility, so more codes means more seeds and more work, while the
bounded form caps it. A long selection is a reason to set a distance, not a
reason to shorten the list.

**A rewrite of the industry clause was tried and rejected.** The obvious suspect
was `FILTER(?ic = ?sel || EXISTS { ?ic fio:subcodeOf ?sel })`, evaluated per
selected code and duplicated inside the bounded aggregate. `fio:subcodeOf` is
materialised transitively (`325110` is a direct subcode of `32`, `325` and
`3251`), so `?ic fio:subcodeOf? ?sel` says exactly the same thing as a
zero-or-one path. It is slower, not faster: the 21-code bounded query answers in
13s with the FILTER and times out in query planning with the path. Leave the
clause alone.

**One dashboard question changes plan.** `samples-downstream-waste-indiana`
scopes samples to Indiana and filters block C to NAICS 5622 with no region, so
its anchor is nationwide and its target is one state. Both orders were measured
before accepting the change: identical answers, 136 samples and 415 facilities
either way, and the reordered form is no slower at 13s and 2s against 16s and
3s.

## Part 12: Facilities with no industry filter (2026-11-16, #145)

A facilities side with no industry filter now finds every facility with a
geometry, coded or not, about four to six times as many as before
(`docs/DEBUGGING.md`, 2026-11-16). A facilities side with a region also gains
the facility's own region check and is collapsed to one row per facility and
cell. Measured through `runQuestion`, one question at a time, no result cache.

### 12.1 Questions with no industry filter

| Question | Before | After |
|---|---|---|
| Cumberland upstream PFHpA (dashboard) | 15 to 25s, 140 facilities shown | 18 to 19s, 558 |
| Cook facilities near Cook samples | 2.7s, 172 | 18s, 1,084 (most of the extra time was the sample details step) |
| Maine facilities near Maine samples | 27s, 1,370 | 30s, 5,349 |
| No region, near Cumberland samples | 17s, 290 (count step 459,877) | 19s, 1,023 (count step 2,993,126 in 3.9s) |
| Cook facilities near Cook wells | 40s, 6,845 facilities, 6.6MB facility details | 73s and 137s on two runs, 41,150 facilities, 52MB in all |
| **Illinois facilities near Illinois wells** | **61s, success**, 37,201 facility rows, 192,845 well rows, 180MB in all | **fails after 193s at "Loading details for wells"**, 108MB fetched by then |

The Illinois shape is the worst one the change reaches, and it breaks. Before,
it carried about 22,000 coded facilities; now about 123,000. No size guard was
added: the decision in #145 was to record it here and treat it as its own
issue. Narrowing it to a county, or picking any industry, avoids it.

### 12.2 Dashboard questions

`npm run health-check`, two runs on the change against the last four
`development` runs (`docs/health/history.jsonl`). The first run had a reordered
(not changed) facility details query on the filtered questions; the second had
the text restored, so only the Cumberland PFHpA and Cook streams questions send
different SPARQL from `development`.

| Question | `development` | Run 1 | Run 2 | Rows (FIND_TARGET, anchor details) |
|---|---|---:|---:|---|
| Cumberland upstream PFHpA | 28.6 to 197s | 17.5s | 114s | 49, 265 to 58, 669: no filter, so facilities with no code join |
| Cook chemical and plastics upstream of streams | 47.6 to 56.9s | 53.2s | 25.1s | 526, 732 to 495, 706: the region check drops facilities outside Cook |
| Penobscot and Knox landfills and DoD near samples | 11.9 to 60s | 18.6s | 17.1s | unchanged |
| Indiana waste downstream | 34.1 to 46.1s | 35.3s | 41.1s | unchanged |
| Maine agricultural chemicals near samples | 5.5 to 10.2s | 19.5s | 9.4s | unchanged |
| Penobscot and Knox water bodies | 2.1 to 2.5s | 4.4s | 2.1s | unchanged |
| Maine wells near landfills and DoD | 11.1 to 16.9s | 30.4s | 16.1s | unchanged |
| Maine wells near wastewater plants | 7.9 to 13.7s | 17.9s | 13.5s | unchanged |

The run 1 slowdowns did not repeat once the text matched `development` again.
The Cumberland question swings widely on `development` too (28.6 to 197s).

## Part 13: Town regions (2026-12-16)

A block can name towns (county subdivisions) instead of counties, for the types
that link to their town (`engine/towns.ts`). A town region binds the cell to the
town's Data Commons IRI and checks the entity's own link
(`?entity spatial:connectedTo <town>`), and the town side is fenced in its own
sub-SELECT. County queries are byte-identical to before (the golden file gained
only the two new town questions).

### 13.1 Why the fence

Written inline, like a county side, a town side of samples was slower than the
county question. Discovery query alone, same rows:

| Discovery query | Inline | Fenced |
|---|---:|---:|
| samples in Bar Harbor downstream of facilities (Hancock) | 31.5 to 37.7s | 2.7 to 4.3s |
| samples in Portland near facilities (Cumberland) | 8.0s | 1.0s |

Part 6 and `docs/DEBUGGING.md` (2026-09-17) record a fence around the
constrained side that broke 7 county shapes with OOM, so only town sides are
fenced. The same fence on the county trace above ran 16.2s to 2.7s with the same
69 rows; that is not adopted here and needs its own sweep.

### 13.2 Whole runs, fenced

Through `runQuestion`, county twin first then town, no result cache, live on
2026-12-16, from a scratch script (not kept in the repo).

| Question | County | Town |
|---|---:|---:|
| wells in Bar Harbor near samples (Hancock) | 39.5s, 1,383 wells | 7.2s, 73 |
| samples in Portland near facilities (Cumberland) | 19.4s, 492 samples | 8.9s, 26 |
| facilities in Evanston + Niles near wells (Cook) | 28.9s, 40,383 | 5.5s, 1,766 |
| wells (Cook) near facilities in Evanston + Niles | 34.1s, 27,792 | 5.1s, 532 |
| aquifers in Gray near samples (Cumberland) | 30.9s, 25 | 4.2s, 1 |
| samples in Bar Harbor downstream of facilities (Hancock) | 68.6s, 68 | 24.5s, 5 |
| samples in Bar Harbor within 10 km downstream (Hancock) | 385.4s, 68 | 29.6s, 5 |
| samples (Hancock) downstream of facilities in Bar Harbor | 57.7s, 68 | 12.2s, 5 |
| facilities (Hancock) upstream of samples in Bar Harbor | 62.2s, 380 | 17.2s, 40 |
| wells in Gray groundwater-connected to samples (Cumberland) | 20.2s, 1,739 | 23.5s, 93 |

Every town question succeeded. Unfenced, the Bar Harbor downstream question took
84.1s and the Portland one 24.5s. Town counts match the links measured directly:
Bar Harbor 449 wells and 7 samples, Portland 26 samples, Evanston + Niles 1,879
facilities.

The county bounded trace (385.4s, 319.7s of it in one discovery step) is not
touched by this change; it is the Part 10 shape on a cold server.

### 13.3 Dropdowns and decoration

| Query | Endpoint | Rows | Time |
|---|---|---:|---:|
| towns of Hancock | spatialkg | 41 | 0.10s |
| towns of Cook + Cumberland + Penobscot | spatialkg | 127 | 0.12s |
| borders of Evanston + Niles + Portland | spatialkg | 3 | 0.08s |
| wells option counts, Bar Harbor | federation | 8 | 0.29s |
| facilities option counts, Evanston + Niles | federation | 228 | 0.30s |
| substances, Portland | federation | 62 | 2.45s |
| material types, Bar Harbor | federation | 3 | 2.51s |
