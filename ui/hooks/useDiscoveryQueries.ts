import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { executeSparql } from '../../engine/endpoint';
import type { SparqlRow } from '../../engine/types/sparql';
import type { EntityType } from '../../engine/types/query';
import { buildOptionCountQuery, buildPfasListCountQuery } from '../../engine/templates/fusedQueries';
import { optionCountsFrom } from '../../engine/optionCounts';
import {
  buildDiscoverIndustriesQuery,
  buildDiscoverPfasUseListsQuery,
  buildDiscoverSubstancesQuery,
  buildDiscoverMaterialTypesQuery,
  buildDiscoverCountiesQuery,
  buildDiscoverTownsQuery,
  buildDiscoverIllinoisPurposesQuery,
  buildDiscoverMaineTypesQuery,
  buildDiscoverMaineUsesQuery,
} from '../../engine/templates/regions';
import { FALLBACK_NAICS, type NaicsIndustry } from '../../engine/constants/naics';
import { FALLBACK_PFAS_USE_MEMBERSHIP, membershipFrom, type PfasUseMembership } from '../../engine/constants/pfasUseLists';
import { FALLBACK_SUBSTANCES, resolveRetired, substanceKey, type Substance } from '../../engine/constants/substances';
import { FALLBACK_MATERIAL_TYPES, MATERIAL_GROUP_BY_PRIO, type MaterialType } from '../../engine/constants/materialTypes';
import {
  FALLBACK_WELL_CLASSIFICATIONS,
  WELL_GROUP_LABEL,
  encodeWellToken,
  type WellClassification,
  type WellField,
} from '../../engine/constants/wellClassifications';

export function useIndustries() {
  return useQuery<NaicsIndustry[]>({
    queryKey: ['industries'],
    queryFn: async () => {
      const rows = await executeSparql('fiokg', buildDiscoverIndustriesQuery());
      if (rows.length === 0) return FALLBACK_NAICS;
      const seen = new Set<string>();
      const result: NaicsIndustry[] = [];

      // First pass: collect unique group codes
      for (const r of rows) {
        const gc = r.groupCode;
        if (gc && !seen.has(gc)) {
          seen.add(gc);
          result.push({
            code: gc,
            label: r.groupLabel || gc,
            groupCode: gc,
            groupLabel: r.groupLabel,
          });
        }
      }

      // Second pass: collect unique individual codes
      for (const r of rows) {
        if (!seen.has(r.code)) {
          seen.add(r.code);
          result.push({
            code: r.code,
            label: r.label,
            groupCode: r.groupCode,
            groupLabel: r.groupLabel,
          });
        }
      }

      // Sort: groups first (shorter codes), then specifics
      result.sort((a, b) => a.code.length - b.code.length || a.code.localeCompare(b.code));
      return result;
    },
    staleTime: Infinity,
    retry: 1,
    placeholderData: FALLBACK_NAICS,
  });
}

// The suspected PFAS-use lists and the codes each names, once a session. The
// popup, the marker and the dropdown read it; a question matches facilities
// through the graph's membership itself. Falls back to the 2026-12-16 snapshot.
export function usePfasUseLists(): UseQueryResult<PfasUseMembership> {
  return useQuery<PfasUseMembership>({
    queryKey: ['pfasUseLists'],
    queryFn: async () => {
      const rows = await executeSparql('fiokg', buildDiscoverPfasUseListsQuery());
      const membership = membershipFrom(rows);
      return membership.lists.length ? membership : FALLBACK_PFAS_USE_MEMBERSHIP;
    },
    staleTime: Infinity,
    retry: 1,
    placeholderData: FALLBACK_PFAS_USE_MEMBERSHIP,
  });
}

interface RegionParam {
  stateCode?: string;
  countyCodes?: string[];
  townCodes?: string[];
}

// How many entities each option of a type's filter dropdown would find: in the
// region when one is picked, nationwide when none is (#165). Keyed the way the
// dropdown keys its options (optionCountsFrom). Runs once per type and region a
// session, when the dropdown mounts. A failed query leaves the dropdown working,
// with no numbers.
export function useOptionCounts(type: EntityType, region?: RegionParam): UseQueryResult<Record<string, number>> {
  const codes = regionCodes(region);
  return useQuery<Record<string, number>>({
    queryKey: ['optionCounts', type, codes?.join(',') ?? ''],
    queryFn: async () => {
      const rows = await executeSparql('federation', buildOptionCountQuery(type, codes));
      return optionCountsFrom(type, rows);
    },
    staleTime: Infinity,
    retry: 1,
  });
}

// How many facilities each suspected PFAS-use list would find in the region,
// keyed by list IRI: the numbers on the Industry dropdown's list entries. A
// failed query leaves the entries without numbers, as useOptionCounts does.
export function usePfasListCounts(listIris: string[], region?: RegionParam): UseQueryResult<Record<string, number>> {
  const codes = regionCodes(region);
  return useQuery<Record<string, number>>({
    queryKey: ['pfasListCounts', listIris.join(','), codes?.join(',') ?? ''],
    queryFn: async () => {
      const rows = await executeSparql('federation', buildPfasListCountQuery(listIris, codes));
      const counts: Record<string, number> = {};
      for (const row of rows) if (row.option && row.count) counts[row.option] = Number(row.count);
      return counts;
    },
    enabled: listIris.length > 0,
    staleTime: Infinity,
    retry: 1,
  });
}

// The selected towns, else counties, sorted so the same picks in another order
// share a cache entry, or the state; undefined with no state. The editor clears
// towns a block cannot take (townPickBlocker), so towns here always apply.
function regionCodes(region?: RegionParam): string[] | undefined {
  if (!region?.stateCode) return undefined;
  if (region.townCodes?.length) return [...region.townCodes].sort();
  return region.countyCodes?.length ? [...region.countyCodes].sort() : [region.stateCode];
}

function regionKey(region?: RegionParam): string {
  return regionCodes(region)?.join(',') ?? '';
}

// The region's own list first, as the region query orders it, then whatever
// the nationwide list has that the region lacks, marked unobserved and without
// a count. The menu shows these disabled, so users see what the region does not
// cover rather than finding it missing.
function withUnobserved<T extends { count?: number; unobserved?: boolean }>(
  observed: T[],
  all: T[],
  key: (item: T) => string,
): T[] {
  const seen = new Set(observed.map(key));
  const missing = all.filter((item) => !seen.has(key(item)));
  return [...observed, ...missing.map((item) => ({ ...item, count: undefined, unobserved: true }))];
}

function substanceFrom(r: SparqlRow): Substance {
  return {
    // ponytail: first DTXSID only; every label maps to at most one today.
    // Empty for substances with no DSSTox identifier.
    uri: r.dtxsids?.split(' ')[0] ?? '',
    label: resolveRetired(r.display_label) ?? '',
    count: r.num ? Number(r.num) : undefined,
  };
}

// A region-aware option list: nationwide with no region (the fallback when
// that comes back empty); with one, the region's own list followed by the rest
// of the nationwide list, unobserved (withUnobserved). Both queries run at
// once: the nationwide lists are small and fast (169 substances and 171
// material types, 0.2s live 2026-12-16), the region's take up to 26s. A failed
// nationwide query adds nothing.
async function regionalList<T extends { count?: number; unobserved?: boolean }>(
  region: RegionParam | undefined,
  build: (region?: RegionParam) => string,
  fromRow: (row: SparqlRow) => T,
  key: (item: T) => string,
  fallback: T[],
): Promise<T[]> {
  if (!regionKey(region)) {
    const rows = await executeSparql('sawgraph', build());
    return rows.length ? rows.map(fromRow) : fallback;
  }
  const [rows, all] = await Promise.all([
    executeSparql('federation', build(region)),
    executeSparql('sawgraph', build()).catch((): SparqlRow[] => []),
  ]);
  return withUnobserved(rows.map(fromRow), all.map(fromRow), key);
}

export function useSubstances(region?: RegionParam) {
  return useQuery<Substance[]>({
    queryKey: ['substances', regionKey(region)],
    queryFn: () => regionalList(region, buildDiscoverSubstancesQuery, substanceFrom, substanceKey, FALLBACK_SUBSTANCES),
    staleTime: Infinity,
    retry: 1,
    placeholderData: FALLBACK_SUBSTANCES,
  });
}

function materialTypeFrom(r: SparqlRow): MaterialType {
  return {
    uri: r.matType,
    label: r.label || r.matType.split(/[#/]/).pop() || r.matType,
    count: r.num ? Number(r.num) : undefined,
    group: MATERIAL_GROUP_BY_PRIO[r.bucketPrio] ?? 'Other',
  };
}

export function useMaterialTypes(region?: RegionParam) {
  return useQuery<MaterialType[]>({
    queryKey: ['materialTypes', regionKey(region)],
    queryFn: () =>
      regionalList(region, buildDiscoverMaterialTypesQuery, materialTypeFrom, (m) => m.uri, FALLBACK_MATERIAL_TYPES),
    staleTime: Infinity,
    retry: 1,
    placeholderData: FALLBACK_MATERIAL_TYPES,
  });
}

export interface Town {
  code: string;
  // "Bar Harbor town": the graph's label up to the county.
  name: string;
  countyCode: string;
}

// The towns of the picked counties, fetched when a county is picked. The
// label carries the county and state ("Bar Harbor town, Hancock County,
// Maine"); the dropdown groups by county, so only the town part is kept.
export function useTowns(countyCodes: string[]) {
  const sorted = [...countyCodes].sort();
  return useQuery<Town[]>({
    queryKey: ['towns', sorted.join(',')],
    queryFn: async () => {
      const rows = await executeSparql('spatialkg', buildDiscoverTownsQuery(sorted));
      return rows.flatMap((r): Town[] => {
        const code = r.town?.match(/geoId\/(\d+)$/)?.[1];
        const countyCode = r.county?.match(/administrativeRegion\.USA\.(\d+)$/)?.[1];
        if (!code || !countyCode) return [];
        return [{ code, name: (r.townName ?? code).split(',')[0].trim(), countyCode }];
      });
    },
    enabled: sorted.length > 0,
    staleTime: Infinity,
  });
}

export function useCounties(stateCode?: string) {
  return useQuery({
    queryKey: ['counties', stateCode],
    queryFn: async () => {
      if (!stateCode) return [];
      const rows = await executeSparql('spatialkg', buildDiscoverCountiesQuery(stateCode));
      return rows.map((r) => ({
        uri: r.county,
        name: r.countyName,
        code: r.county.split('.').pop() || '',
      }));
    },
    enabled: !!stateCode,
    staleTime: Infinity,
  });
}

function localName(uri: string): string {
  return uri.split(/[#/.]/).pop() || uri;
}

// Illinois active/plugged twins share a label once the trailing "Plugged" is
// stripped (some lack the comma, e.g. "Mine Service Plugged"). Collapse them
// into one entry whose token carries both IRIs.
function collapseIllinois(rows: SparqlRow[]): WellClassification[] {
  const byLabel = new Map<string, { uris: string[]; count: number }>();
  for (const r of rows) {
    const raw = r.label || localName(r.value);
    const label = raw.replace(/,?\s*Plugged$/i, '').trim();
    const entry = byLabel.get(label) ?? { uris: [], count: 0 };
    entry.uris.push(r.value);
    entry.count += r.num ? Number(r.num) : 0;
    byLabel.set(label, entry);
  }
  return [...byLabel.entries()]
    .sort((a, b) => b[1].count - a[1].count)
    .map(([label, { uris, count }]) => ({
      key: encodeWellToken('ilPurpose', uris),
      label,
      count,
      state: 'IL' as const,
      field: 'ilPurpose' as const,
      group: WELL_GROUP_LABEL.ilPurpose,
    }));
}

function maineEntries(
  rows: SparqlRow[],
  field: Extract<WellField, 'meType' | 'meUse'>,
): WellClassification[] {
  return rows.map((r) => ({
    key: encodeWellToken(field, [r.value]),
    label: localName(r.value),
    count: r.num ? Number(r.num) : undefined,
    state: 'ME' as const,
    field,
    group: WELL_GROUP_LABEL[field],
  }));
}

export function useWellClassifications() {
  return useQuery<WellClassification[]>({
    queryKey: ['wellClassifications'],
    queryFn: async () => {
      const [il, meType, meUse] = await Promise.all([
        executeSparql('hydrologykg', buildDiscoverIllinoisPurposesQuery()),
        executeSparql('hydrologykg', buildDiscoverMaineTypesQuery()),
        executeSparql('hydrologykg', buildDiscoverMaineUsesQuery()),
      ]);
      const merged = [
        ...collapseIllinois(il),
        ...maineEntries(meType, 'meType'),
        ...maineEntries(meUse, 'meUse'),
      ];
      return merged.length ? merged : FALLBACK_WELL_CLASSIFICATIONS;
    },
    staleTime: Infinity,
    retry: 1,
    placeholderData: FALLBACK_WELL_CLASSIFICATIONS,
  });
}
