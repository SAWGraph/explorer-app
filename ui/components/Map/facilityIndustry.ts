import type { MapFeature } from '../../../engine/types/map';
import { pfasListsForCode, type PfasUseList, type PfasUseMembership } from '../../../engine/constants/pfasUseLists';

// What a facility with no NAICS code shows as its industry. With no industry
// filter the map includes them, about three of every four facilities (#145).
// A link to a code the graph does not type as a NAICS industry code (an older
// NAICS version, a sector) counts as no code too.
export const UNKNOWN_INDUSTRY = 'Unspecified or Unknown';

// Every industry the facility came back with, by name, for one line of text
// (the hover tooltip, the list of facilities on a shared point).
export function industryNames(feature: MapFeature): string {
  const names = feature.industries?.length
    ? feature.industries.map((i) => i.name).filter(Boolean).join(', ')
    : String(feature.properties.industryName || '');
  return names || UNKNOWN_INDUSTRY;
}

// Every NAICS code the facility came back with: a feature shaped before codes
// were combined carries only the one in its properties.
function industryCodes(feature: MapFeature): string[] {
  if (feature.industries?.length) return feature.industries.map((i) => i.code);
  return feature.properties.industryCode ? [String(feature.properties.industryCode)] : [];
}

// The suspected PFAS-use lists that name any of the facility's industries: what
// its marker badge and tooltip line say.
export function facilityPfasLists(feature: MapFeature, membership: PfasUseMembership): PfasUseList[] {
  const found = new Set<PfasUseList>();
  for (const code of industryCodes(feature)) for (const list of pfasListsForCode(code, membership)) found.add(list);
  return membership.lists.filter((list) => found.has(list));
}

// "Suspected PFAS-use: 4 of 6 lists"
export function pfasUseSummary(onLists: number, totalLists: number): string {
  return `Suspected PFAS-use: ${onLists} of ${totalLists} ${totalLists === 1 ? 'list' : 'lists'}`;
}
