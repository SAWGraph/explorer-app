import type { FacilityFilters } from '../../../engine/types/query';
import type { PfasUseMembership } from '../../../engine/constants/pfasUseLists';
import type { TreeItem } from './HierarchicalSelect/useNaicsTree';

// The suspected PFAS-use lists as a group at the top of the Industry dropdown
// (GLOSSARY.md). The dropdown holds NAICS codes and list IRIs side by side; the
// question keeps them apart (industryCodes, pfasLists), and the two widen each
// other.
export const PFAS_USE_GROUP = 'pfas-use';

const isList = (code: string): boolean => code.startsWith('http://') || code.startsWith('https://');

// The group and one entry per list, parents first. Without counts yet the
// entries show none rather than reading as empty.
export function pfasUseItems(membership: PfasUseMembership, haveCounts: boolean): TreeItem[] {
  if (!membership.lists.length) return [];
  return [
    {
      code: PFAS_USE_GROUP,
      label: `Suspected PFAS-use industries (any of ${membership.lists.length} lists)`,
      title: 'Industries that an agency or study names as a potential PFAS user, as the FIO graph lists them',
      labelOnly: true,
      noCount: true,
    },
    ...membership.lists.map((list) => ({
      code: list.iri,
      label: list.entry,
      title: list.label,
      parent: PFAS_USE_GROUP,
      labelOnly: true,
      noCount: !haveCounts,
    })),
  ];
}

// What the dropdown shows as ticked: the codes, the lists, and the group when
// every list is picked.
export function selectedCodes(filters: FacilityFilters | undefined, membership: PfasUseMembership): string[] {
  const lists = filters?.pfasLists ?? [];
  const all = membership.lists.length > 0 && membership.lists.every((list) => lists.includes(list.iri));
  return [...(filters?.industryCodes ?? []), ...lists, ...(all ? [PFAS_USE_GROUP] : [])];
}

// The dropdown's picks back into the question's two fields. The group stands
// for every list.
export function filtersFrom(
  codes: string[],
  labels: Record<string, string>,
  membership: PfasUseMembership,
): Pick<FacilityFilters, 'industryCodes' | 'industryLabels' | 'pfasLists' | 'pfasListLabels'> {
  const industryCodes: string[] = [];
  const industryLabels: Record<string, string> = {};
  const pfasLists = new Set<string>();
  for (const code of codes) {
    if (code === PFAS_USE_GROUP) membership.lists.forEach((list) => pfasLists.add(list.iri));
    else if (isList(code)) pfasLists.add(code);
    else {
      industryCodes.push(code);
      if (labels[code]) industryLabels[code] = labels[code];
    }
  }
  const pfasListLabels: Record<string, string> = {};
  for (const list of membership.lists) if (pfasLists.has(list.iri)) pfasListLabels[list.iri] = list.label;
  return { industryCodes, industryLabels, pfasLists: [...pfasLists], pfasListLabels };
}
