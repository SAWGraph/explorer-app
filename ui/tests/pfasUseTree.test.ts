// The suspected PFAS-use group in the Industry dropdown (ui/components/QueryEditor/pfasUseTree.ts).
//
// The dropdown holds NAICS codes and list IRIs side by side; the question keeps
// them apart. A list that landed in industryCodes would reach the query as
// naics:NAICS-http://..., which matches nothing, so the side would come back
// empty with no error.
import { describe, expect, it } from 'vitest';
import { FALLBACK_PFAS_USE_MEMBERSHIP, FIO_PFAS } from '../../engine/constants/pfasUseLists';
import { PFAS_USE_GROUP, filtersFrom, pfasUseItems, selectedCodes } from '../components/QueryEditor/pfasUseTree';
import { buildTree } from '../components/QueryEditor/HierarchicalSelect/useNaicsTree';

const M = FALLBACK_PFAS_USE_MEMBERSHIP;
const ECOS = `${FIO_PFAS}ECOS-PFAS-IndustryCollection`;
const ALL = M.lists.map((list) => list.iri);

describe('picks into the question', () => {
  it('keeps codes and lists apart', () => {
    const f = filtersFrom(['562212', ECOS], { '562212': 'Solid Waste Landfill', [ECOS]: 'ECOS (state environmental agencies)' }, M);
    expect(f.industryCodes).toEqual(['562212']);
    expect(f.industryLabels).toEqual({ '562212': 'Solid Waste Landfill' });
    expect(f.pfasLists).toEqual([ECOS]);
  });

  it('reads the group as every list', () => {
    expect(filtersFrom([PFAS_USE_GROUP], {}, M).pfasLists).toEqual(ALL);
  });

  it('stores the graph label of each picked list', () => {
    expect(filtersFrom([ECOS], {}, M).pfasListLabels).toEqual({ [ECOS]: 'Industries identified by ECOS as potential PFAS users' });
  });
});

describe('the question into ticks', () => {
  it('ticks the group when every list is picked', () => {
    expect(selectedCodes({ pfasLists: ALL }, M)).toContain(PFAS_USE_GROUP);
    expect(selectedCodes({ pfasLists: [ECOS] }, M)).not.toContain(PFAS_USE_GROUP);
  });

  it('round-trips', () => {
    const filters = { industryCodes: ['325'], pfasLists: [ECOS] };
    expect(filtersFrom(selectedCodes(filters, M), {}, M)).toMatchObject(filters);
  });
});

describe('the group in the NAICS tree', () => {
  it('is one root with a child per list, the NAICS codes still nesting by prefix', () => {
    const items = [...pfasUseItems(M, true), { code: '56', label: 'Admin' }, { code: '562', label: 'Waste' }];
    const { roots } = buildTree(items);
    expect(roots.map((r) => r.code)).toEqual([PFAS_USE_GROUP, '56']);
    expect(roots[0].children.map((c) => c.code)).toEqual(ALL);
    expect(roots[1].children.map((c) => c.code)).toEqual(['562']);
  });

  it('shows no count on the group: the lists overlap', () => {
    const [group, ...lists] = pfasUseItems(M, true);
    expect(group.noCount).toBe(true);
    expect(lists.every((l) => !l.noCount)).toBe(true);
    expect(pfasUseItems(M, false).every((l) => l.noCount)).toBe(true);
  });
});
