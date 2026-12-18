import type { EndpointKey } from '../constants/endpoints';
import type { EntityBlock, EntityType } from '../types/query';
import type { QuestionTotals } from './wording';
import type { SparqlRow } from '../types/sparql';

// Everything the engine knows about one type of entity. The stages ask this
// instead of switching on the type, so adding a type is one new module.
export interface EntityModule {
  readonly type: EntityType;
  // The plural noun with no filters applied ("surface water bodies"), shared by
  // the step labels and the question sentence so they cannot drift apart.
  readonly label: string;
  // The singular noun, for a count of one ("Links 1 sample").
  readonly singular: string;
  // A point on the map (a sample point, a facility, a well), not a surface
  // feature or an aquifer. Only point types can sit on either side of a
  // groundwater-connected question (#121).
  readonly isPoint: boolean;
  // The trace result is this entity itself (streams): a trace needs no hop from
  // a flowline onto a cell, and the question needs no separate stream layer.
  // The flowline form of the trace (binding ?ds_flowline as the entity, with
  // streamFtypeFilter) is still written in templates/fusedQueries.ts.
  readonly isFlowline: boolean;
  // How the details step loads this type.
  readonly details: DetailsLoad;
  // Which columns of a details row the CSV export writes (engine/export/csv.ts).
  readonly csv: CsvColumns;
  // Where this type's entities link to the town they sit in (a subdivision
  // link, GLOSSARY.md), so a town pick is exact: every state, only the listed
  // state FIPS codes, or absent for a type with no town links. Measured with
  // `npm run subdivision-coverage` (docs/SCHEMA.md, Subdivision link coverage).
  readonly townLinks?: 'all' | ReadonlySet<string>;
  // The variable a fused query binds this entity to, e.g. `?facilityA`.
  iriVar(suffix: string): string;
  // Binds the entity inside the S2 cell `s2Var`, with the block's filters, and
  // only entities the map can draw.
  bindInCell(block: EntityBlock, s2Var: string, suffix: string): string;
  // The type's filter dropdown, for counting each option
  // (buildOptionCountQuery, #165). Absent for a type whose dropdowns are
  // counted elsewhere (samples).
  readonly options?: OptionCounting;
  // Whether the bind can yield more than one row per entity and cell (a join
  // on a field with several values: a sample's measurements, a facility's
  // industry codes). Such a side is collapsed to one row per entity and cell
  // before it meets the other side (templates/fusedQueries.ts), so the join
  // multiplies entities, not their fields. Multi-valued fields are read only
  // by the details step.
  fansOut(block: EntityBlock): boolean;
  // The slot of the block this type's filters live in.
  readonly filterSlot: FilterSlot;
  // Whether the block narrows this type at all, read from its own slot only.
  isFiltered(block: EntityBlock): boolean;
  // The block in words, filters included ("PFOS samples", "landfill
  // facilities"), for the question sentence. `totals` lets a selection of
  // every option read as "any".
  describe(block: EntityBlock, totals?: QuestionTotals): string;
  // A check that the entity itself, not only its cell, lies in the region.
  // Absent where the cell check is enough.
  regionCheck?(suffix: string, anyOf: (variable: string) => RegionMatch): string;
}

// How one type fills a CSV export: the details-row fields that hold the
// entity's IRI, name and WKT, then its own columns in order. Each column reads
// every details row of one entity (one per cell, or per industry code), so a
// multi-valued field can be joined.
export interface CsvColumns {
  readonly iri: string;
  readonly name?: string;
  readonly wkt?: string;
  readonly columns: Readonly<Record<string, (rows: SparqlRow[]) => string>>;
}

// The last segment of a dotted local name: "...#wellUse.Domestic" → "Domestic".
export function csvTail(value: string | undefined): string {
  return value ? String(value).split('.').pop() ?? '' : '';
}

// The first details row's value of `field`, or blank.
export const csvField = (field: string) => (rows: SparqlRow[]): string => rows[0]?.[field] ?? '';

export interface OptionCounting {
  // Binds the entity inside the cell as bindInCell does when one option is
  // picked, with the option left open in `optionVar`.
  bind(s2Var: string, suffix: string, optionVar: string): string;
  // The key the dropdown stores for an option the bind found, or undefined
  // when it lists no such option. Absent: the value itself.
  key?(option: string): string | undefined;
}

export type DetailsLoad =
  // Load the IRIs discovery found, in request-size chunks.
  | { kind: 'by-iri'; endpoint: EndpointKey; buildQuery(iris: string[], block: EntityBlock): string }
  // Re-derive the entity set server-side inside one federated query, sending no
  // IRI list. Such a step cannot be sliced by IRI. Wells are the only type, and
  // the planner builds their query (buildFusedWellQuery) itself, so a second
  // type here would need its own builder first. Wells move to by-IRI in Phase 2.
  | { kind: 'rederive'; endpoint: EndpointKey };

// A region match: a VALUES line when there are several regions (else empty),
// and the term to match against (a variable or the single region IRI).
export interface RegionMatch {
  values: string;
  region: string;
}

// The region check for a type with subdivision links (GLOSSARY.md): the entity
// links to a county subdivision that rolls up to a selected region. An entity
// linked to several subdivisions (an aquifer polygon) passes when any one of
// them does.
//
// The region gets its own variable (`?_wellRegionC`), so the entity's region
// need not be the one its cell touches. Sharing ?_region lost 1 of 17,092
// wells in York, Cumberland and Androscoggin, 1 cell away (#96).
export function subdivisionRegionCheck(
  iriVar: (suffix: string) => string,
  name: string,
): NonNullable<EntityModule['regionCheck']> {
  return linkedRegionCheck(iriVar, name, '_subdivision', '+');
}

// The region check for a type whose entities link to a subdivision, a county,
// or both (facilities, #145): the linked region is the selected one or rolls
// up to it. Some facilities link to their county only, so the wells check
// (`+`, one hop or more) would drop them from their own county: 27 in Cook,
// 2 in Hennepin (2026-11-10).
export function anyRegionLinkCheck(
  iriVar: (suffix: string) => string,
  name: string,
): NonNullable<EntityModule['regionCheck']> {
  return linkedRegionCheck(iriVar, name, '_regionLink', '*');
}

function linkedRegionCheck(
  iriVar: (suffix: string) => string,
  name: string,
  linkName: string,
  hops: '+' | '*',
): NonNullable<EntityModule['regionCheck']> {
  return (suffix, anyOf) => {
    const match = anyOf(`?_${name}Region${suffix}`);
    const link = `?${linkName}${suffix}`;
    return `${match.values}${iriVar(suffix)} spatial:connectedTo ${link} .
      ${link} kwg-ont:administrativePartOf${hops} ${match.region} .`;
  };
}

// The filter slot each type reads. Any other slot a block carries is a
// leftover (an older save, a published link) and reaches no query.
export type FilterSlot =
  | 'sampleFilters'
  | 'facilityFilters'
  | 'waterBodyFilters'
  | 'wellFilters'
  | 'aquiferFilters'
  | 'streamFilters';

// Whether any of `fields` is set in the block's own slot. Only fields a query
// reads count: a label map (industryLabels, wellCategoryLabels) is display text,
// and one left after its codes were cleared used to read as a filter. The old
// rule also read the first slot it found whatever the type, so a leftover slot
// decided which side a trace started from (engine/tests/filterSlots.test.ts).
export function ownFilterSet(slot: FilterSlot, fields: string[]): (block: EntityBlock) => boolean {
  return (block) => {
    const filters = block[slot] as Record<string, unknown> | undefined;
    return fields.some((field) => {
      const value = filters?.[field];
      return Array.isArray(value) ? value.length > 0 : value != null;
    });
  };
}
