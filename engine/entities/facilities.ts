import type { FacilityFilters } from '../types/query';
import { buildIndustryValues } from '../templates/facilities';
import { buildFacilitiesByIri } from '../templates/hydrate';
import { NAICS_SECTOR_SHORT } from '../constants/naics';
import { KNOWN_PFAS_USE_LISTS, PFAS_USE_TERM, pfasUseList } from '../constants/pfasUseLists';
import { anyRegionLinkCheck, ownFilterSet, type EntityModule } from './types';
import type { SparqlRow } from '../types/sparql';
import { LIST_THRESHOLD, namedOrCounted } from './wording';

const LABEL = 'facilities';

const iriVar = (suffix: string): string => `?facility${suffix}`;
const inCell = (s2Var: string, suffix: string): string => `${s2Var} kwg-ont:sfContains ${iriVar(suffix)} .`;
// The facility's industry, in `codeVar`: what an industry filter and the
// dropdown's counts both bind.
const ofIndustry = (suffix: string, codeVar: string): string => `${iriVar(suffix)} fio:ofIndustry ${codeVar} .
      ${codeVar} a naics:NAICS-IndustryCode .`;

export const facilities: EntityModule = {
  type: 'facilities',
  label: LABEL,
  singular: 'facility',
  isPoint: true,
  isFlowline: false,
  csv: {
    iri: 'facility',
    name: 'facilityName',
    wkt: 'facWKT',
    columns: {
      industry_codes: (rows) => industries(rows).map((i) => naicsCode(i.code)).join(';'),
      industry_names: (rows) => industries(rows).map((i) => i.name.trim()).join(';'),
    },
  },
  details: {
    kind: 'by-iri',
    endpoint: 'federation',
    buildQuery: (iris, block) => buildFacilitiesByIri(iris, block.facilityFilters),
  },
  // 99.9% of facilities link to their town in every selectable state (2026-11-07).
  townLinks: 'all',
  iriVar,
  // With no industry filter every facility counts, coded or not: about three
  // of every four have no NAICS code (Cumberland: 603 with a code of 2,203,
  // 2026-11-16, #145). The geometry is required because the details step
  // cannot draw a facility without one (Cumberland: 2,595 without the check).
  bindInCell(block, s2Var, suffix) {
    const filters = block.facilityFilters as FacilityFilters | undefined;
    if (!filters?.industryCodes?.length && !filters?.pfasLists?.length) {
      return `${inCell(s2Var, suffix)}
      ${iriVar(suffix)} a fio:Facility ; geo:hasGeometry ?_facilityGeom${suffix} .`;
    }
    return `${inCell(s2Var, suffix)}
      ${ofIndustry(suffix, `?industryCode${suffix}`)}
      ${buildIndustryValues(filters.industryCodes, suffix, filters.pfasLists)}`;
  },
  // As the filtered bind above: a picked industry reads no geometry. The
  // dropdown keys industries by bare code.
  options: {
    bind: (s2Var, suffix, optionVar) => `${inCell(s2Var, suffix)}
      ${ofIndustry(suffix, optionVar)}`,
    key: (iri) => iri.split(/[#/]/).pop()?.replace(/^NAICS-/, '') || undefined,
  },
  // A facility has one row per industry code that passes the filter. A full
  // 6-digit code matches itself only, so those sides are one row per facility
  // already (landfills and DoD sites nationwide: 5,922 rows for 5,908); a
  // shorter code matches every code under it (5622 nationwide: 13,413 rows for
  // 6,372). With no filter the bind reads no industry, so it is one row per
  // facility and cell (Cumberland: 2,203 for 2,203). Collapsing a side that
  // does not fan out only costs: the two Maine wells dashboard questions'
  // discovery went from 6s to
  // 20s, where Cook's sector-coded side went from 12.5s to 4.2s (2026-11-06).
  //
  // A region fans out too: the region check matches a facility once for each
  // linked region in the selected one, usually its subdivision and its county
  // (Cook: 80,145 rows for 40,299 facilities, 2026-11-16).
  fansOut: (block) => {
    if (block.region?.countyCodes?.length || block.region?.stateCode) return true;
    const filters = block.facilityFilters as FacilityFilters | undefined;
    // A list member can be a 5-digit code (ECOS names 48811), and a code on
    // several picked lists is selected once per list.
    if (filters?.pfasLists?.length) return true;
    return (filters?.industryCodes ?? []).some((code) => code.length < 6);
  },
  filterSlot: 'facilityFilters',
  isFiltered: ownFilterSet('facilityFilters', ['industryCodes', 'pfasLists']),
  describe(block, totals) {
    const codes = block.facilityFilters?.industryCodes ?? [];
    const labels = block.facilityFilters?.industryLabels ?? {};
    const lists = block.facilityFilters?.pfasLists ?? [];
    // Every industry picked. Not the bare 'facilities': with no filter the
    // map also shows facilities with no code, and this does not (#145).
    // Compare pre-dedupe so all 20 NAICS roots still trigger this even
    // though Manufacturing/Retail/Transportation dedupe to fewer short labels.
    // Lists picked as well ("Select all" ticks them too) add nothing to that.
    if (codes.length && totals?.industries !== undefined && topLevelCodes(codes).length === totals.industries) {
      return `${LABEL} with an industry code`;
    }
    if (lists.length) return describePfasUse(lists, block.facilityFilters?.pfasListLabels ?? {}, codes, labels);
    if (codes.length) {
      return namedOrCounted(industryNames(codes, labels), LABEL, ', ', (n) => `in ${n} industries`);
    }
    return LABEL;
  },
  // The cell check alone let in facilities from the next county (#145,
  // measured in docs/DEBUGGING.md).
  regionCheck: anyRegionLinkCheck(iriVar, 'facility'),
};

// Only top-level codes: no code is a prefix of another in the set.
function topLevelCodes(codes: string[]): string[] {
  const codeSet = new Set(codes);
  return codes.filter((code) => {
    for (let len = 1; len < code.length; len++) {
      if (codeSet.has(code.substring(0, len))) return false;
    }
    return true;
  });
}

// The picked industries by name: curated short sector names first, then the
// official label, each name once.
function industryNames(codes: string[], labels: Record<string, string>): string[] {
  const names = new Set<string>();
  for (const code of topLevelCodes(codes)) names.add(NAICS_SECTOR_SHORT[code] ?? labels[code] ?? code);
  return [...names];
}

// "facilities in suspected PFAS-use industries (ECOS, OLEM)", without the
// names when every known list is picked, and "or ..." for industries picked
// alongside: the two widen each other.
function describePfasUse(
  lists: string[],
  listLabels: Record<string, string>,
  codes: string[],
  labels: Record<string, string>,
): string {
  const all = KNOWN_PFAS_USE_LISTS.every((iri) => lists.includes(iri)) && lists.length === KNOWN_PFAS_USE_LISTS.length;
  const names = lists.map((iri) => pfasUseList(iri, listLabels[iri]).short);
  const listed = `${LABEL} in ${PFAS_USE_TERM} industries${all ? '' : ` (${names.join(', ')})`}`;
  const others = industryNames(codes, labels);
  if (!others.length) return listed;
  return `${listed} or ${others.length > LIST_THRESHOLD ? `${others.length} other industries` : others.join(', ')}`;
}

// A facility's industry codes, once each (the details step repeats a facility
// per code and per cell), lowest code first as the popup lists them.
function industries(rows: SparqlRow[]): { code: string; name: string }[] {
  const byCode = new Map<string, string>();
  for (const r of rows) if (r.industryCode && !byCode.has(r.industryCode)) byCode.set(r.industryCode, r.industryName ?? '');
  return [...byCode]
    .map(([code, name]) => ({ code, name }))
    .sort((a, b) => naicsCode(a.code).localeCompare(naicsCode(b.code)));
}

// "562212" from http://w3id.org/fio/v1/naics#NAICS-562212.
const naicsCode = (iri: string): string => iri.split('-').pop() ?? iri;
