// @vitest-environment jsdom
//
// A filter option with no matches in the block's region stays visible but
// disabled, so the menu shows what the graphs do not cover. An option whose
// count is not known yet (still loading, or the count query failed) stays
// enabled, and an option already ticked stays clickable so it can be unticked.
// The paper describes this behaviour (ui.tex, "Dynamically populated filters").
//
//   npm test
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { SparqlRow } from '../../engine/types/sparql';

const executeSparql = vi.fn<(endpoint: string, query: string) => Promise<SparqlRow[]>>();
vi.mock('../../engine/endpoint', () => ({
  executeSparql: (endpoint: string, query: string) => executeSparql(endpoint, query),
}));

import { EntityBlock } from '../components/QueryEditor/EntityBlock';
import { encodeWellToken } from '../../engine/constants/wellClassifications';
import type { EntityBlock as EntityBlockType } from '../../engine/types/query';

const isOptionCount = (query: string) => query.includes('GROUP BY ?option');

type Answer = SparqlRow[] | Error | 'pending';
// Each query goes to the first rule whose test matches it; everything else is empty.
function answer(rules: [(endpoint: string, query: string) => boolean, Answer][]) {
  executeSparql.mockImplementation(async (endpoint, query) => {
    const rule = rules.find(([test]) => test(endpoint, query));
    if (!rule) return [];
    const [, result] = rule;
    if (result === 'pending') return new Promise<SparqlRow[]>(() => undefined);
    if (result instanceof Error) throw result;
    return result;
  });
}
const counts = (c: Record<string, number>): SparqlRow[] =>
  Object.entries(c).map(([option, count]) => ({ option, count: String(count) }));

function renderBlock(block: EntityBlockType, onChange: (next: EntityBlockType) => void = () => undefined) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { container } = render(
    <QueryClientProvider client={client}>
      <EntityBlock label="A" value={block} onChange={onChange} />
    </QueryClientProvider>,
  );
  const addFilters = screen.queryByText('+ Add Filters');
  if (addFilters) fireEvent.click(addFilters);
  const open = (selector: string, nth = 0) =>
    fireEvent.click(container.querySelectorAll(`${selector} .hs-control`)[nth]);
  return { open };
}

// The checkbox of the open dropdown's option whose label starts with `label`.
function checkbox(label: string): HTMLInputElement {
  const option = [...document.querySelectorAll('.hs-dropdown .hs-flat-option, .hs-dropdown .hs-tree-node')].find(
    (el) => el.textContent?.trim().startsWith(label),
  );
  if (!option) throw new Error(`no option "${label}"`);
  return option.querySelector('input')!;
}

const androscoggin = { stateCode: '23', countyCodes: ['23001'] };

beforeEach(() => {
  executeSparql.mockReset();
});
afterEach(cleanup);

describe('aquifer type', () => {
  it('disables an option with no aquifers in the region', async () => {
    answer([[(_e, q) => isOptionCount(q), counts({ 'coarse-grain_materials': 149 })]]);
    const { open } = renderBlock({ type: 'aquifers', region: androscoggin });
    open('.aquifer-filters');
    await screen.findByText('Sand & gravel (surficial) (149)');
    expect(checkbox('Sand & gravel').disabled).toBe(false);
    expect(checkbox('Bedrock').disabled).toBe(true);
  });
});

describe('an option the block already picked', () => {
  it('stays clickable with no matches, so it can be unticked', async () => {
    answer([[(_e, q) => isOptionCount(q), counts({ 'coarse-grain_materials': 149 })]]);
    const { open } = renderBlock({ type: 'aquifers', region: androscoggin, aquiferFilters: { aquiferTypes: ['bedrock'] } });
    open('.aquifer-filters');
    await screen.findByText('Sand & gravel (surficial) (149)');
    expect(checkbox('Bedrock').disabled).toBe(false);
  });
});

describe('counts that are not known', () => {
  it('leave every option enabled when the count query fails', async () => {
    answer([[(_e, q) => isOptionCount(q), new Error('429 Too Many Requests')]]);
    const { open } = renderBlock({ type: 'aquifers', region: androscoggin });
    open('.aquifer-filters');
    await vi.waitFor(() => expect(executeSparql.mock.calls.some(([, q]) => isOptionCount(q))).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(checkbox('Bedrock').disabled).toBe(false);
    expect(checkbox('Sand & gravel').disabled).toBe(false);
  });
});

describe('well classification', () => {
  const me = 'http://sawgraph.spatialai.org/v1/me-mgs-data#d.wellType.';
  it('disables a classification with no wells in the region', async () => {
    answer([
      [(_e, q) => isOptionCount(q), counts({ [me + 'Bedrock']: 5417 })],
      [(_e, q) => q.includes('me_mgs:ofWellType'), [{ value: me + 'Bedrock', num: '145408' }, { value: me + 'Dug', num: '900' }]],
    ]);
    const { open } = renderBlock({ type: 'wells', region: androscoggin });
    open('.well-filters');
    await screen.findByText('Bedrock (5,417)');
    expect(checkbox('Bedrock').disabled).toBe(false);
    expect(checkbox('Dug').disabled).toBe(true);
  });

  it('keeps a picked classification clickable', async () => {
    answer([
      [(_e, q) => isOptionCount(q), counts({ [me + 'Bedrock']: 5417 })],
      [(_e, q) => q.includes('me_mgs:ofWellType'), [{ value: me + 'Bedrock', num: '145408' }, { value: me + 'Dug', num: '900' }]],
    ]);
    const { open } = renderBlock({
      type: 'wells',
      region: androscoggin,
      wellFilters: { wellCategories: [encodeWellToken('meType', [me + 'Dug'])] },
    });
    open('.well-filters');
    await screen.findByText('Bedrock (5,417)');
    expect(checkbox('Dug').disabled).toBe(false);
  });
});

describe('industry tree', () => {
  const naics = (code: string) => `http://w3id.org/fio/v1/naics#NAICS-${code}`;
  const isPfasListCount = (q: string) => q.includes('?_pfasListP AS ?option');
  const industries: SparqlRow[] = [
    { code: '11', label: 'Agriculture', groupCode: '11', groupLabel: 'Agriculture' },
    { code: '21', label: 'Mining', groupCode: '21', groupLabel: 'Mining' },
  ];
  const isIndustries = (_e: string, q: string) => q.includes('?groupLabel');

  it('disables an industry with no facilities in the region', async () => {
    answer([
      [isIndustries, industries],
      [(_e, q) => isOptionCount(q), counts({ [naics('11')]: 4 })],
    ]);
    const { open } = renderBlock({ type: 'facilities', region: androscoggin });
    open('.facility-filters');
    await screen.findByText('11 - Agriculture (4)');
    expect(checkbox('11 - Agriculture').disabled).toBe(false);
    expect(checkbox('21 - Mining').disabled).toBe(true);
  });

  it('leaves industries enabled while their counts load, even once the list counts are in', async () => {
    answer([
      [isIndustries, industries],
      [(_e, q) => isPfasListCount(q), []],
      [(_e, q) => isOptionCount(q), 'pending'],
    ]);
    const { open } = renderBlock({ type: 'facilities', region: androscoggin });
    open('.facility-filters');
    await screen.findByText('21 - Mining');
    await vi.waitFor(() => expect(executeSparql.mock.calls.some(([, q]) => isPfasListCount(q))).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(checkbox('21 - Mining').disabled).toBe(false);
  });

  it('disables the suspected PFAS-use group when none of its lists has a facility in the region', async () => {
    answer([
      [isIndustries, industries],
      [(_e, q) => isPfasListCount(q), []],
      [(_e, q) => isOptionCount(q), counts({ [naics('11')]: 4 })],
    ]);
    const { open } = renderBlock({ type: 'facilities', region: androscoggin });
    open('.facility-filters');
    await screen.findByText('11 - Agriculture (4)');
    await vi.waitFor(() => expect(checkbox('Suspected PFAS-use').disabled).toBe(true));
  });

  it('select all leaves out the disabled industries', async () => {
    answer([
      [isIndustries, industries],
      [(_e, q) => isOptionCount(q), counts({ [naics('11')]: 4 })],
    ]);
    const onChange = vi.fn<(next: EntityBlockType) => void>();
    const { open } = renderBlock({ type: 'facilities', region: androscoggin }, onChange);
    open('.facility-filters');
    await screen.findByText('11 - Agriculture (4)');
    fireEvent.click(screen.getByText(/^Select all/));
    const picked = onChange.mock.calls.at(-1)![0].facilityFilters?.industryCodes;
    expect(picked).toContain('11');
    expect(picked).not.toContain('21');
  });
});

describe('surface water feature type', () => {
  const isStreamCount = (q: string) => isOptionCount(q) && q.includes('hyf:HY_FlowPath');

  it('disables a type with no features in the region', async () => {
    answer([[(_e, q) => isOptionCount(q), counts({ LakePond: 69, SwampMarsh: 12, Reservoir: 1, StreamRiver: 192 })]]);
    renderBlock({ type: 'waterBodies', region: androscoggin }).open('.surface-water-filters');
    await screen.findByText('Lake / Pond (69)');
    expect(checkbox('Stream / River').disabled).toBe(false);
    expect(checkbox('Canal / Ditch').disabled).toBe(true);
  });

  it('leaves the stream types enabled while their counts load', async () => {
    answer([
      [(_e, q) => isStreamCount(q), 'pending'],
      [(_e, q) => isOptionCount(q), counts({ LakePond: 69 })],
    ]);
    renderBlock({ type: 'waterBodies', region: androscoggin }).open('.surface-water-filters');
    await screen.findByText('Canal / Ditch');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(checkbox('Canal / Ditch').disabled).toBe(false);
  });
});

describe('substance', () => {
  const isSubstances = (q: string) => q.includes('coso:ofDatasetSubstance');
  const dtx = (id: string) => `http://w3id.org/DSSTox/v1/${id}`;
  const regional: SparqlRow[] = [
    { display_label: 'PFOA', dtxsids: dtx('DTXSID8031865'), num: '502' },
    { display_label: 'TOTAL PFOA AND PFOS', num: '475' },
  ];
  const nationwide: SparqlRow[] = [
    { display_label: 'CFC-12', num: '30197' },
    { display_label: 'PFOA', dtxsids: dtx('DTXSID8031865'), num: '40000' },
    { display_label: 'PFNS', dtxsids: dtx('DTXSID8071356'), num: '3738' },
    { display_label: 'TOTAL PFOA AND PFOS', num: '9000' },
  ];
  const optionLabels = () =>
    [...document.querySelectorAll('.hs-dropdown .hs-flat-option:not(.hs-select-all)')].map((el) => el.textContent?.trim());

  it('lists the substances not observed in the region last, disabled', async () => {
    answer([
      [(e, q) => e === 'federation' && isSubstances(q), regional],
      [(e, q) => e === 'sawgraph' && isSubstances(q), nationwide],
    ]);
    renderBlock({ type: 'samples', region: androscoggin }).open('.sample-filters');
    await screen.findByText('PFNS');
    expect(optionLabels()).toEqual(['PFOA (502)', 'TOTAL PFOA AND PFOS (475)', 'CFC-12', 'PFNS']);
    expect(checkbox('PFOA').disabled).toBe(false);
    expect(checkbox('PFNS').disabled).toBe(true);
    expect(checkbox('CFC-12').disabled).toBe(true);
  });

  it('keeps a picked substance clickable when the region never observed it', async () => {
    answer([
      [(e, q) => e === 'federation' && isSubstances(q), regional],
      [(e, q) => e === 'sawgraph' && isSubstances(q), nationwide],
    ]);
    renderBlock({
      type: 'samples',
      region: androscoggin,
      sampleFilters: { substances: [dtx('DTXSID8071356')], substanceLabels: { [dtx('DTXSID8071356')]: 'PFNS' } },
    }).open('.sample-filters');
    await screen.findByText('CFC-12');
    expect(checkbox('PFNS').disabled).toBe(false);
    expect(checkbox('CFC-12').disabled).toBe(true);
  });

  it('lists only the observed substances when the nationwide list fails', async () => {
    answer([
      [(e, q) => e === 'federation' && isSubstances(q), regional],
      [(e, q) => e === 'sawgraph' && isSubstances(q), new Error('502 Bad Gateway')],
    ]);
    renderBlock({ type: 'samples', region: androscoggin }).open('.sample-filters');
    await screen.findByText('PFOA (502)');
    expect(optionLabels()).toEqual(['PFOA (502)', 'TOTAL PFOA AND PFOS (475)']);
  });
});

describe('material type', () => {
  const isMaterials = (q: string) => q.includes('coso:sampleOfMaterialType');
  const mat = (id: string) => `http://w3id.org/sawgraph/v1/me-egad#sampleMaterialType.${id}`;
  const regional: SparqlRow[] = [{ matType: mat('GW'), label: 'GROUNDWATER', num: '8649', bucketPrio: '3' }];
  const nationwide: SparqlRow[] = [
    { matType: mat('GW'), label: 'GROUNDWATER', num: '90000', bucketPrio: '3' },
    { matType: mat('PW'), label: 'PORE WATER', num: '300', bucketPrio: '3' },
    { matType: mat('SED'), label: 'SEDIMENT', num: '2000', bucketPrio: '2' },
  ];
  const expandAll = () => {
    for (const arrow of document.querySelectorAll('.hs-dropdown button.hs-tree-arrow')) fireEvent.click(arrow);
  };

  it('lists the types never sampled in the region under their group, disabled', async () => {
    answer([
      [(e, q) => e === 'federation' && isMaterials(q), regional],
      [(e, q) => e === 'sawgraph' && isMaterials(q), nationwide],
    ]);
    const { open } = renderBlock({ type: 'samples', region: androscoggin });
    open('.sample-filters', 1);
    await screen.findByText('Solid Material');
    expandAll();
    expect(checkbox('GROUNDWATER').disabled).toBe(false);
    expect(checkbox('PORE WATER').disabled).toBe(true);
    expect(checkbox('Solid Material').disabled).toBe(true);
    expect(checkbox('SEDIMENT').disabled).toBe(true);
  });

  it('picks only the sampled types when a whole group is ticked', async () => {
    answer([
      [(e, q) => e === 'federation' && isMaterials(q), regional],
      [(e, q) => e === 'sawgraph' && isMaterials(q), nationwide],
    ]);
    const onChange = vi.fn<(next: EntityBlockType) => void>();
    const { open } = renderBlock({ type: 'samples', region: androscoggin }, onChange);
    open('.sample-filters', 1);
    await screen.findByText('Solid Material');
    fireEvent.click(checkbox('Water'));
    expect(onChange.mock.calls.at(-1)![0].sampleFilters?.materialTypes).toEqual([mat('GW')]);
  });

  it('keeps a type picked before the region changed when its group is ticked', async () => {
    answer([
      [(e, q) => e === 'federation' && isMaterials(q), regional],
      [(e, q) => e === 'sawgraph' && isMaterials(q), nationwide],
    ]);
    const onChange = vi.fn<(next: EntityBlockType) => void>();
    const { open } = renderBlock(
      { type: 'samples', region: androscoggin, sampleFilters: { materialTypes: [mat('PW')] } },
      onChange,
    );
    open('.sample-filters', 1);
    await screen.findByText('Solid Material');
    fireEvent.click(checkbox('Water'));
    expect(onChange.mock.calls.at(-1)![0].sampleFilters?.materialTypes).toEqual([mat('GW'), mat('PW')]);
  });

  it('leaves the fallback list enabled while the real one loads', async () => {
    answer([[(_e, q) => isMaterials(q), 'pending']]);
    const { open } = renderBlock({ type: 'samples', region: androscoggin });
    open('.sample-filters', 1);
    expandAll();
    expect(checkbox('Groundwater (GW)').disabled).toBe(false);
  });
});
