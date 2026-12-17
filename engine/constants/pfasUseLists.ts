// Suspected PFAS-use industries (GLOSSARY.md): the NAICS codes that one of six
// agencies or studies names as a potential PFAS user. The lists live in the
// FIO graph as subclasses of fio-pfas:IndustryCollectionByPFASContaminationConcern,
// each with fio:hasMember links to NAICS codes (SAWGraph/fio,
// datasets/federal/pfas-industries/). Questions match facilities against the
// graph's membership, not against the snapshot below, so a list FIO updates is
// followed without a code change.

export const FIO_PFAS = 'http://w3id.org/fio/v1/pfas#';
export const PFAS_USE_COLLECTION = `${FIO_PFAS}IndustryCollectionByPFASContaminationConcern`;

// The wording every surface uses: dropdown group, popup, tooltip, legend and
// the question sentence.
export const PFAS_USE_TERM = 'suspected PFAS-use';

export interface PfasUseList {
  iri: string;
  // The source as the popup names it ("OLEM").
  short: string;
  // The dropdown entry ("EPA OLEM (land and emergency)").
  entry: string;
  // The graph's rdfs:label, shown as the dropdown entry's tooltip.
  label: string;
}

// Short names for the six lists FIO has today, keyed by IRI. A list the graph
// gains later shows its graph label until it gets a line here.
const NAMES: Record<string, { short: string; entry: string }> = {
  [`${FIO_PFAS}ECOS-PFAS-IndustryCollection`]: { short: 'ECOS', entry: 'ECOS (state environmental agencies)' },
  [`${FIO_PFAS}Salvatore-PFAS-IndustryCollection`]: { short: 'Salvatore', entry: 'Salvatore et al. (study)' },
  [`${FIO_PFAS}OECA-PFAS-IndustryCollection`]: { short: 'OECA', entry: 'EPA OECA (enforcement)' },
  [`${FIO_PFAS}OLEM-PFAS-IndustryCollection`]: { short: 'OLEM', entry: 'EPA OLEM (land and emergency)' },
  [`${FIO_PFAS}MN-PFAS-IndustryCollection`]: { short: 'MN', entry: 'Minnesota PCA' },
  [`${FIO_PFAS}OAR-PFAS-IndustryCollection`]: { short: 'OAR', entry: 'EPA OAR (air)' },
};

export function pfasUseList(iri: string, label?: string): PfasUseList {
  const names = NAMES[iri];
  const fallback = label || iri.split('#').pop() || iri;
  return { iri, short: names?.short ?? fallback, entry: names?.entry ?? fallback, label: label || fallback };
}

// The lists, and the NAICS codes each one names.
export interface PfasUseMembership {
  lists: PfasUseList[];
  members: Record<string, string[]>;
}

// Membership from the graph's rows (buildDiscoverPfasUseListsQuery). Only
// numeric codes count: the OECA list carries a NAICS-nan member, a blank cell
// in its source sheet (2026-12-16).
export function membershipFrom(rows: { list?: string; listLabel?: string; code?: string }[]): PfasUseMembership {
  const labels = new Map<string, string | undefined>();
  const members: Record<string, string[]> = {};
  for (const row of rows) {
    if (!row.list) continue;
    if (!labels.has(row.list) || row.listLabel) labels.set(row.list, row.listLabel);
    const code = row.code?.split(/[#/]/).pop()?.replace(/^NAICS-/, '');
    if (!code || !/^\d+$/.test(code)) continue;
    const codes = (members[row.list] ??= []);
    if (!codes.includes(code)) codes.push(code);
  }
  const lists = [...labels].map(([iri, label]) => pfasUseList(iri, label));
  // The known lists in their usual order, any new one after them.
  const order = Object.keys(NAMES);
  const rank = (iri: string): number => (order.includes(iri) ? order.indexOf(iri) : order.length);
  lists.sort((a, b) => rank(a.iri) - rank(b.iri) || a.short.localeCompare(b.short));
  return { lists, members };
}

// The lists that name a facility's NAICS code. A list member matches its own
// code and every code under it, as the question's fio:subcodeOf check does:
// ECOS names 48811 (Airport Operations), which covers 488119.
export function pfasListsForCode(code: string, membership: PfasUseMembership): PfasUseList[] {
  const bare = code.split(/[#/]/).pop()?.replace(/^NAICS-/, '') ?? '';
  if (!bare) return [];
  return membership.lists.filter((list) => membership.members[list.iri]?.some((member) => bare.startsWith(member)));
}

// What the editor shows when the graph cannot be reached: the membership as
// read from fiokg on 2026-12-16 (210 rows, 91 distinct codes).
const SNAPSHOT: [string, string[]][] = [
  [`${FIO_PFAS}ECOS-PFAS-IndustryCollection`, [
    '211130', '221320', '311611', '311615', '311710', '313110', '313210', '313310', '316110', '322110',
    '322120', '322121', '322130', '323111', '323119', '325110', '325199', '325211', '325220', '325320',
    '325411', '325510', '325612', '325620', '325992', '325998', '326112', '326121', '332312', '332812',
    '332813', '334413', '336411', '336412', '336413', '337121', '48811', '488119', '561740', '562211',
    '562212', '713930', '811192', '922160', '928110',
  ]],
  [`${FIO_PFAS}Salvatore-PFAS-IndustryCollection`, [
    '313110', '313210', '313220', '313230', '313310', '313320', '314110', '314910', '316110', '322121',
    '322130', '322219', '322220', '323111', '323120', '324110', '324191', '325199', '325211', '325510',
    '325611', '325612', '325998', '326112', '326113', '332812', '332813', '332999', '333318', '334413',
    '334419', '335999', '424690', '488119', '562112', '562211', '562212', '562213', '562219',
  ]],
  [`${FIO_PFAS}OECA-PFAS-IndustryCollection`, [
    '211120', '211130', '212221', '212230', '212291', '314910', '325110', '325120', '325130', '325180',
    '325199', '325211', '325212', '325510', '325611', '325613', '325998', '327215', '327310', '331313',
    '332812', '334220', '334310', '334412', '334413', '334418', '334419', '335931', '335999', '488119',
    '562211', '562212', '562213', '562219', '811420', '928110',
  ]],
  [`${FIO_PFAS}OLEM-PFAS-IndustryCollection`, [
    '313110', '313210', '313230', '313310', '313320', '314110', '314999', '322121', '322219', '322220',
    '323111', '323120', '324110', '324191', '325193', '325199', '325220', '325510', '325611', '325612',
    '326113', '326121', '326130', '332813', '332999', '333249', '333316', '333318', '424690', '442291',
    '561740',
  ]],
  [`${FIO_PFAS}MN-PFAS-IndustryCollection`, [
    '212291', '313210', '313310', '314110', '314910', '314999', '316110', '316998', '322121', '322219',
    '322220', '323111', '323120', '324110', '324191', '325510', '325611', '325612', '326113', '332813',
    '332999', '333249', '333318', '334413', '424690', '488119', '561740', '562212', '928110',
  ]],
  [`${FIO_PFAS}OAR-PFAS-IndustryCollection`, [
    '313210', '313230', '313310', '313320', '314110', '314999', '322121', '322219', '322220', '323111',
    '323120', '324110', '324191', '325193', '325199', '325211', '325220', '325510', '325611', '325612',
    '326211', '332813', '332999', '333249', '333316', '333318', '424690', '442291', '561740',
  ]],
];

const SNAPSHOT_LABELS: Record<string, string> = {
  [`${FIO_PFAS}ECOS-PFAS-IndustryCollection`]: 'Industries identified by ECOS as potential PFAS users',
  [`${FIO_PFAS}Salvatore-PFAS-IndustryCollection`]: 'Industries identified by Salvatore et al. (2022) as potential PFAS users',
  [`${FIO_PFAS}OECA-PFAS-IndustryCollection`]:
    'Industries identified by EPA Office of Enforcement and Compliance Assurance (OECA) research as potential PFAS users',
  [`${FIO_PFAS}OLEM-PFAS-IndustryCollection`]:
    'Industries identified by EPA Office of Land and Emergency Management (OLEM) as potential PFAS users',
  [`${FIO_PFAS}MN-PFAS-IndustryCollection`]: 'Industries identified by Minnesota Pollution Control Agency as potential PFAS users',
  [`${FIO_PFAS}OAR-PFAS-IndustryCollection`]: 'Industries identified by EPA Office of Air and Radiation (OAR) as potential PFAS users',
};

export const FALLBACK_PFAS_USE_MEMBERSHIP: PfasUseMembership = {
  lists: SNAPSHOT.map(([iri]) => pfasUseList(iri, SNAPSHOT_LABELS[iri])),
  members: Object.fromEntries(SNAPSHOT),
};

// Every list the app has a name for: what "all lists" means in the question
// sentence.
export const KNOWN_PFAS_USE_LISTS: string[] = Object.keys(NAMES);
