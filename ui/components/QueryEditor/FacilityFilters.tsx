import { useMemo } from 'react';
import { HierarchicalSelect } from './HierarchicalSelect/HierarchicalSelect';
import type { FacilityFilters as FacilityFiltersType, RegionFilter } from '../../../engine/types/query';
import { useIndustries, useOptionCounts, usePfasListCounts, usePfasUseLists } from '../../hooks/useDiscoveryQueries';
import { FALLBACK_PFAS_USE_MEMBERSHIP } from '../../../engine/constants/pfasUseLists';
import { filtersFrom, pfasUseItems, selectedCodes } from './pfasUseTree';

interface FacilityFiltersProps {
  value?: FacilityFiltersType;
  onChange: (filters: FacilityFiltersType) => void;
  region?: RegionFilter;
}

export function FacilityFilters({ value, onChange, region }: FacilityFiltersProps) {
  const { data: industries = [] } = useIndustries();
  const { data: membership = FALLBACK_PFAS_USE_MEMBERSHIP } = usePfasUseLists();
  const listIris = useMemo(() => membership.lists.map((list) => list.iri), [membership]);
  const { data: counts } = useOptionCounts('facilities', region);
  const { data: listCounts } = usePfasListCounts(listIris, region);

  // The suspected PFAS-use group first, then the NAICS tree. With explicit
  // parents in the list buildTree keeps the order as given, so the NAICS items
  // go in parents first (shorter codes first), as it sorts them on its own.
  const items = useMemo(
    () => [
      ...pfasUseItems(membership, Boolean(listCounts)),
      ...[...industries].sort((a, b) => a.code.length - b.code.length || a.code.localeCompare(b.code)),
    ],
    [membership, listCounts, industries],
  );
  // No NAICS counts yet means no counts at all: an industry missing from a
  // partial map would read as having none and be disabled. The list entries
  // carry noCount until their own counts arrive (pfasUseItems).
  const allCounts = useMemo(
    () => (counts ? { ...counts, ...listCounts } : undefined),
    [counts, listCounts],
  );

  return (
    <div className="facility-filters">
      <div className="filter-field">
        <label>Industry (NAICS):</label>
        <HierarchicalSelect
          items={items}
          selectedCodes={selectedCodes(value, membership)}
          onChange={(codes, labels) => onChange({ ...value, ...filtersFrom(codes, labels, membership) })}
          placeholder="Any industry..."
          counts={allCounts}
        />
      </div>
    </div>
  );
}
