// @vitest-environment jsdom
//
// The Export menu's CSV items (#159): one per block, named by entity type, and
// usable only once a run has a finished answer. A CSV of an empty or failed
// run would be a file of headers that reads as "nothing found".
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { PipelineResult } from '../../engine/executor';

const download = vi.hoisted(() => ({ downloadCsv: vi.fn() }));
vi.mock('../utils/exportCsv', () => download);

import { useQueryStore } from '../store/queryStore';
import { ExportDropdown } from '../components/Layout/ExportDropdown';

const initial = useQueryStore.getState();
const SUCCESS: PipelineResult = {
  status: 'success',
  blockA: [{ facility: 'http://example.org/f/1', facWKT: 'POINT(-69 44)', facilityName: 'Landfill' }],
  blockC: [],
  decoration: { boundaries: [], streamLines: [] },
};
const EMPTY: PipelineResult = { status: 'empty', failedAtStep: 0, message: 'nothing' };

beforeEach(() => {
  useQueryStore.setState(initial, true);
  useQueryStore.setState({
    question: { blockA: { type: 'facilities' }, relationship: { type: 'near', hops: 1 }, blockC: { type: 'samples' } },
  });
  download.downloadCsv.mockReset();
});
afterEach(cleanup);

const openMenu = () => {
  render(<ExportDropdown />);
  fireEvent.click(screen.getByRole('button', { name: 'Export' }));
};

describe('CSV items in the Export menu', () => {
  it('downloads the clicked block as CSV after a successful run', () => {
    useQueryStore.setState({ pipelineResult: SUCCESS });
    openMenu();
    fireEvent.click(screen.getByRole('button', { name: 'Facilities as CSV' }));

    expect(download.downloadCsv).toHaveBeenCalledTimes(1);
    const file = download.downloadCsv.mock.calls[0][0];
    expect(file.filename).toMatch(/_facilities_\d{4}-\d{2}-\d{2}\.csv$/);
    expect(file.text).toContain('http://example.org/f/1,Landfill,44,-69');
  });

  it.each([
    ['no run yet', { pipelineResult: null }],
    ['an empty run', { pipelineResult: EMPTY }],
    ['a run in progress', { pipelineResult: SUCCESS, isRunning: true }],
  ])('disables both CSV items with %s', (_name, state) => {
    useQueryStore.setState(state);
    openMenu();

    for (const name of ['Facilities as CSV', 'Sample results as CSV']) {
      expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(true);
    }
  });
});
