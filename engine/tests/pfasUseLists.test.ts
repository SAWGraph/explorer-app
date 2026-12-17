// Suspected PFAS-use industries (GLOSSARY.md, engine/constants/pfasUseLists.ts).
//
// The rules that are silent when wrong: a picked list that reaches no query
// (every facility comes back), a list pick that drops the picked industry codes
// (an OR read as an AND), a popup that says a facility is on no list when its
// code sits under a listed parent, and a question sentence that does not say
// the result was narrowed.
import { describe, expect, it } from 'vitest';
import { buildIndustryValues } from '../templates/facilities';
import { buildFacilitiesByIri } from '../templates/hydrate';
import { buildPfasListCountQuery } from '../templates/fusedQueries';
import { entityFor } from '../entities';
import { cacheKey } from '../cacheKey';
import {
  FALLBACK_PFAS_USE_MEMBERSHIP,
  FIO_PFAS,
  KNOWN_PFAS_USE_LISTS,
  membershipFrom,
  pfasListsForCode,
} from '../constants/pfasUseLists';
import type { AnalysisQuestion, EntityBlock } from '../types/query';

const ECOS = `${FIO_PFAS}ECOS-PFAS-IndustryCollection`;
const OLEM = `${FIO_PFAS}OLEM-PFAS-IndustryCollection`;
const facilities = entityFor('facilities');

describe('the industry match clause', () => {
  it('is unchanged for industry codes alone', () => {
    // The text every filtered question has always sent, so cached results and
    // the golden snapshot of every existing question stay put.
    expect(buildIndustryValues(['562212'], 'A')).toBe(`VALUES ?selectedIndustryA { naics:NAICS-562212 }
      FILTER(?industryCodeA = ?selectedIndustryA || EXISTS { ?industryCodeA fio:subcodeOf ?selectedIndustryA })
      `);
  });

  it('reads a list from the graph, not from a copy of its codes', () => {
    const clause = buildIndustryValues([], 'A', [ECOS]);
    expect(clause).toContain(`VALUES ?_pfasListA { <${ECOS}> }`);
    expect(clause).toContain('?_pfasListA fio:hasMember ?selectedIndustryA .');
    expect(clause).not.toContain('naics:NAICS-');
    expect(clause).toContain('FILTER(?industryCodeA = ?selectedIndustryA');
  });

  it('widens with both: codes UNION lists', () => {
    const clause = buildIndustryValues(['562212'], 'A', [ECOS, OLEM]);
    expect(clause).toMatch(/\{ VALUES \?selectedIndustryA \{ naics:NAICS-562212 \} \}\s*UNION\s*\{ VALUES \?_pfasListA/);
    expect(clause).toContain(`<${ECOS}> <${OLEM}>`);
  });

  it('is empty with neither', () => {
    expect(buildIndustryValues([], '', [])).toBe('');
    expect(buildIndustryValues(undefined, '', undefined)).toBe('');
  });

  it('refuses a list that is not an IRI', () => {
    expect(() => buildIndustryValues([], '', ['ECOS } ?x ?y ?z {'])).toThrow();
  });
});

describe('a facility side with a list picked', () => {
  const block: EntityBlock = { type: 'facilities', facilityFilters: { pfasLists: [ECOS] } };

  it('counts as filtered', () => {
    expect(facilities.isFiltered(block)).toBe(true);
  });

  it('matches on the list in discovery and in the details', () => {
    expect(facilities.bindInCell(block, '?s2', 'A')).toContain('?_pfasListA fio:hasMember ?selectedIndustryA');
    expect(buildFacilitiesByIri(['http://ex.org/f/1'], block.facilityFilters)).toContain('?_pfasList fio:hasMember ?selectedIndustry');
  });

  it('fans out: a facility on two listed codes is two rows', () => {
    expect(facilities.fansOut?.(block)).toBe(true);
  });
});

describe('the question sentence', () => {
  const say = (facilityFilters: EntityBlock['facilityFilters']): string =>
    facilities.describe({ type: 'facilities', facilityFilters }, {});

  it('names the picked lists', () => {
    expect(say({ pfasLists: [ECOS, OLEM] })).toBe('facilities in suspected PFAS-use industries (ECOS, OLEM)');
  });

  it('drops the names when every list is picked', () => {
    expect(say({ pfasLists: [...KNOWN_PFAS_USE_LISTS].reverse() })).toBe('facilities in suspected PFAS-use industries');
  });

  it('says or when industries are picked as well', () => {
    expect(say({ pfasLists: [ECOS], industryCodes: ['562212'], industryLabels: { '562212': 'Solid Waste Landfill' } })).toBe(
      'facilities in suspected PFAS-use industries (ECOS) or Solid Waste Landfill',
    );
  });

  it('reads as facilities with an industry code when Select all ticks the lists too', () => {
    const roots = ['11', '21'];
    const block: EntityBlock = { type: 'facilities', facilityFilters: { industryCodes: roots, pfasLists: KNOWN_PFAS_USE_LISTS } };
    expect(facilities.describe(block, { industries: roots.length })).toBe('facilities with an industry code');
  });

  it('names a list the app has no short name for by its graph label', () => {
    const iri = `${FIO_PFAS}NEW-PFAS-IndustryCollection`;
    expect(say({ pfasLists: [iri], pfasListLabels: { [iri]: 'A new list' } })).toBe('facilities in suspected PFAS-use industries (A new list)');
  });
});

describe('the cache key', () => {
  const q = (facilityFilters: EntityBlock['facilityFilters']): AnalysisQuestion => ({
    blockA: { type: 'samples', region: { stateCode: '23' } },
    relationship: { type: 'near', hops: 1 },
    blockC: { type: 'facilities', facilityFilters },
  });

  it('changes with the lists picked', async () => {
    expect(await cacheKey(q({ pfasLists: [ECOS] }))).not.toBe(await cacheKey(q({})));
    expect(await cacheKey(q({ pfasLists: [ECOS] }))).not.toBe(await cacheKey(q({ pfasLists: [OLEM] })));
  });

  it('ignores their order and their labels', async () => {
    expect(await cacheKey(q({ pfasLists: [ECOS, OLEM] }))).toBe(
      await cacheKey(q({ pfasLists: [OLEM, ECOS], pfasListLabels: { [ECOS]: 'x' } })),
    );
  });
});

describe('the list count query', () => {
  it('counts distinct facilities per list through the same match clause', () => {
    const sparql = buildPfasListCountQuery([ECOS, OLEM], ['23019']);
    expect(sparql).toContain('(?_pfasListP AS ?option)');
    expect(sparql).toContain('COUNT(DISTINCT ?facilityP)');
    expect(sparql).toContain('?_pfasListP fio:hasMember ?selectedIndustryP');
    expect(sparql).toContain('GROUP BY ?_pfasListP');
  });
});

describe('which lists name a code', () => {
  const short = (code: string): string[] => pfasListsForCode(code, FALLBACK_PFAS_USE_MEMBERSHIP).map((l) => l.short);

  it('finds every list a code is on, in the usual order', () => {
    expect(short('325510')).toEqual(['ECOS', 'Salvatore', 'OECA', 'OLEM', 'MN', 'OAR']);
    expect(short('http://w3id.org/fio/v1/naics#NAICS-562212')).toEqual(['ECOS', 'Salvatore', 'OECA', 'MN']);
  });

  it('counts a listed parent code for the codes under it', () => {
    // ECOS lists 48811 and 488119; the other lists 488119 alone.
    expect(short('488111')).toEqual(['ECOS']);
  });

  it('finds none for a code on no list', () => {
    expect(short('111110')).toEqual([]);
  });
});

describe('membership read from the graph', () => {
  it('drops a member that is not a NAICS code', () => {
    const m = membershipFrom([
      { list: ECOS, listLabel: 'ECOS label', code: 'http://w3id.org/fio/v1/naics#NAICS-562212' },
      { list: ECOS, listLabel: 'ECOS label', code: 'http://w3id.org/fio/v1/naics#NAICS-nan' },
    ]);
    expect(m.members[ECOS]).toEqual(['562212']);
    expect(m.lists.map((l) => [l.short, l.label])).toEqual([['ECOS', 'ECOS label']]);
  });

  it('matches the snapshot: six lists, 91 distinct codes', () => {
    expect(FALLBACK_PFAS_USE_MEMBERSHIP.lists).toHaveLength(6);
    expect(new Set(Object.values(FALLBACK_PFAS_USE_MEMBERSHIP.members).flat()).size).toBe(91);
  });
});
