// @vitest-environment jsdom
//
// The Town field of the region selector (engine/towns.ts): towns of the picked
// counties, grouped by county; disabled with the reason for a block that cannot
// take a town; towns dropped with their county and with a type that cannot
// take them.
//
//   npm test
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const TOWNS = [
  { code: '2300902865', name: 'Bar Harbor town', countyCode: '23009' },
  { code: '2300947315', name: 'Mount Desert town', countyCode: '23009' },
  { code: '2300528870', name: 'Gray town', countyCode: '23005' },
];
const useTowns = vi.fn((codes: string[]) => ({ data: TOWNS.filter((t) => codes.includes(t.countyCode)), isLoading: false }));

vi.mock('../hooks/useDiscoveryQueries', () => {
  const none = () => ({ data: [], isLoading: false, isError: false, error: null });
  const counties = () => ({
    data: [
      { uri: 'h', code: '23009', name: 'Hancock County, Maine' },
      { uri: 'c', code: '23005', name: 'Cumberland County, Maine' },
    ],
    isLoading: false,
  });
  return {
    useCounties: counties,
    useTowns: (codes: string[]) => useTowns(codes),
    useWellClassifications: none,
    useOptionCounts: () => ({ data: undefined }),
    usePfasUseLists: () => ({ data: undefined }),
    usePfasListCounts: () => ({ data: undefined }),
  };
});

import { EntityBlock } from '../components/QueryEditor/EntityBlock';
import type { EntityBlock as EntityBlockType, RegionFilter } from '../../engine/types/query';

afterEach(() => {
  cleanup();
  useTowns.mockClear();
});

const HANCOCK_AND_CUMBERLAND: RegionFilter = {
  stateCode: '23',
  countyCodes: ['23009', '23005'],
  countyLabels: { '23009': 'Hancock County, Maine', '23005': 'Cumberland County, Maine' },
};

function renderBlock(block: EntityBlockType) {
  const onChange = vi.fn();
  const { container } = render(<EntityBlock label="A" value={block} onChange={onChange} />);
  const field = (name: string) =>
    [...container.querySelectorAll('.region-field')].find((f) => f.querySelector('label')?.textContent === name);
  return { onChange, container, field };
}

describe('the Town field', () => {
  it('appears only once a county is picked', () => {
    const { field } = renderBlock({ type: 'wells', region: { stateCode: '23' } });
    expect(field('Town:')).toBeUndefined();
  });

  it('lists the towns of every picked county, grouped by county', () => {
    const { field } = renderBlock({ type: 'wells', region: HANCOCK_AND_CUMBERLAND });
    fireEvent.click(field('Town:')!.querySelector('.hs-control')!);
    const headers = [...document.querySelectorAll('.hs-group-header')].map((h) => h.textContent);
    expect(headers).toEqual(['Hancock County, Maine', 'Cumberland County, Maine']);
  });

  it('stores the picked towns with their labels', () => {
    const { field, onChange } = renderBlock({ type: 'wells', region: HANCOCK_AND_CUMBERLAND });
    fireEvent.click(field('Town:')!.querySelector('.hs-control')!);
    fireEvent.click(screen.getByText('Bar Harbor town').closest('.hs-flat-option')!);
    const region = onChange.mock.calls[0][0].region as RegionFilter;
    expect(region.townCodes).toEqual(['2300902865']);
    expect(region.townLabels).toEqual({ '2300902865': 'Bar Harbor town' });
  });

  it('is disabled with the reason for water bodies, and loads no towns', () => {
    const { field } = renderBlock({ type: 'waterBodies', region: HANCOCK_AND_CUMBERLAND });
    const town = field('Town:')!;
    expect(town.querySelector('.hs-control')!.getAttribute('aria-disabled')).toBe('true');
    expect(town.textContent).toContain('Surface water bodies have no town links, so county is the finest region.');
    fireEvent.click(town.querySelector('.hs-control')!);
    expect(screen.queryByText('Bar Harbor town')).toBeNull();
    expect(useTowns).toHaveBeenLastCalledWith([]);
  });

  it('is disabled for samples in a state where most have no town link', () => {
    const { field } = renderBlock({ type: 'samples', region: { stateCode: '39', countyCodes: ['39049'] } });
    expect(field('Town:')!.querySelector('.hs-control')!.getAttribute('aria-disabled')).toBe('true');
  });

  it('is open for samples in Maine', () => {
    const { field } = renderBlock({ type: 'samples', region: HANCOCK_AND_CUMBERLAND });
    expect(field('Town:')!.querySelector('.hs-control')!.getAttribute('aria-disabled')).toBeNull();
  });
});

describe('towns go when they no longer apply', () => {
  const withTowns: EntityBlockType = {
    type: 'wells',
    region: {
      ...HANCOCK_AND_CUMBERLAND,
      townCodes: ['2300902865', '2300528870'],
      townLabels: { '2300902865': 'Bar Harbor town', '2300528870': 'Gray town' },
    },
  };

  it('removing a county drops its towns and keeps the others', () => {
    const { field, onChange } = renderBlock(withTowns);
    const hancock = [...field('County:')!.querySelectorAll('.hs-chip')].find((c) => c.textContent?.includes('Hancock'))!;
    fireEvent.click(hancock.querySelector('.hs-chip-remove')!);
    const region = onChange.mock.calls[0][0].region as RegionFilter;
    expect(region.countyCodes).toEqual(['23005']);
    expect(region.townCodes).toEqual(['2300528870']);
    expect(region.townLabels).toEqual({ '2300528870': 'Gray town' });
  });

  it('switching to a type with no town links clears the towns', () => {
    const { container, onChange } = renderBlock(withTowns);
    fireEvent.click(container.querySelector('.entity-type-selector .hs-control')!);
    fireEvent.click(screen.getByText('Surface Water').closest('.hs-flat-option')!);
    const region = onChange.mock.calls[0][0].region as RegionFilter;
    expect(region.townCodes).toBeUndefined();
    expect(region.countyCodes).toEqual(['23009', '23005']);
  });

  it('switching to another town-linked type keeps them', () => {
    const { container, onChange } = renderBlock(withTowns);
    fireEvent.click(container.querySelector('.entity-type-selector .hs-control')!);
    fireEvent.click(screen.getByText('Facilities').closest('.hs-flat-option')!);
    expect((onChange.mock.calls[0][0].region as RegionFilter).townCodes).toEqual(['2300902865', '2300528870']);
  });
});
