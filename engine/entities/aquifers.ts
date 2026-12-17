import type { AquiferFilters } from '../types/query';
import { AQUIFER_TYPE_VALUES, buildAquifersByIri } from '../templates/aquifers';
import { csvTail, ownFilterSet, subdivisionRegionCheck, type EntityModule } from './types';

const LABEL = 'ground water aquifers';

// Each raw aquiferType value, to the dropdown option that covers it.
const AQUIFER_OPTION_OF: Record<string, string> = Object.fromEntries(
  Object.entries(AQUIFER_TYPE_VALUES).flatMap(([option, raws]) => raws.map((raw) => [raw, option])),
);

const iriVar = (suffix: string): string => `?aquifer${suffix}`;
const inCell = (s2Var: string, suffix: string): string => `${s2Var} spatial:connectedTo ${iriVar(suffix)} .
      ${iriVar(suffix)} rdf:type gwml2:GW_Aquifer .`;
// One kind selected reads as an adjective ("bedrock ground water aquifers").
const KIND_WORDS: Record<string, string> = {
  surficial: 'sand & gravel',
  bedrock: 'bedrock',
};

function aquiferTypeFilter(filters: AquiferFilters | undefined, suffix: string): string {
  const kinds = filters?.aquiferTypes;
  if (!kinds?.length) return '';
  const vals = kinds
    .flatMap((k) => AQUIFER_TYPE_VALUES[k] ?? [])
    .map((v) => `"${v}"`);
  if (!vals.length) return '';
  return `?aquifer${suffix} saw_water:aquiferType ?aqType${suffix} .
      VALUES ?aqType${suffix} { ${vals.join(' ')} }`;
}

export const aquifers: EntityModule = {
  type: 'aquifers',
  label: LABEL,
  singular: 'aquifer',
  isPoint: false,
  isFlowline: false,
  // The map draws aquifers from a bundled file, not the result: no geometry.
  csv: {
    iri: 'aquifer',
    columns: { aquifer_type: (rows) => csvTail(rows[0]?.aquiferType) },
  },
  details: {
    kind: 'by-iri',
    endpoint: 'hydrologykg',
    buildQuery: (iris) => buildAquifersByIri(iris),
  },
  // Every aquifer links to each town it lies in (8,441 of 8,441, 2026-11-07).
  townLinks: 'all',
  iriVar,
  bindInCell(block, s2Var, suffix) {
    const typeFilter = aquiferTypeFilter(block.aquiferFilters, suffix);
    return `${inCell(s2Var, suffix)}
      ${typeFilter}`;
  },
  // The bind finds raw aquiferType values; each dropdown option covers several.
  options: {
    bind: (s2Var, suffix, optionVar) => `${inCell(s2Var, suffix)}
      ${iriVar(suffix)} saw_water:aquiferType ${optionVar} .`,
    key: (raw) => AQUIFER_OPTION_OF[raw],
  },
  // The bind alone is one row per entity and cell (measured in Maine,
  // 2026-11-06). The region check is not: it joins the aquifer to each of its
  // subdivisions in the region. Collapsed first, Hancock "samples downstream
  // of aquifers" (10 km) took 2s; uncollapsed, 34s (2026-11-10).
  fansOut: (block) => Boolean(block.region?.countyCodes?.length || block.region?.stateCode),
  filterSlot: 'aquiferFilters',
  isFiltered: ownFilterSet('aquiferFilters', ['aquiferTypes']),
  describe(block) {
    const kinds = block.aquiferFilters?.aquiferTypes ?? [];
    // None or both selected: the bare label.
    if (kinds.length === 1 && KIND_WORDS[kinds[0]]) {
      return `${KIND_WORDS[kinds[0]]} ${LABEL}`;
    }
    return LABEL;
  },
  // The cell check alone let in aquifers from the next county (#144, measured
  // in docs/DEBUGGING.md). An aquifer links to every subdivision it lies
  // within, overlaps or contains, so "in the region" means any overlap: one
  // that crosses the county line counts in both counties.
  regionCheck: subdivisionRegionCheck(iriVar, 'aquifer'),
};
