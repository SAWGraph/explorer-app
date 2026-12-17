// CSV export (#159): one file per block, built from the rows a run already
// holds. The rules here are the ones that go wrong silently: a row per cell
// instead of per entity, a comma inside a name splitting a column, a header
// that says "target" to a user who never saw the word.
import { describe, expect, it } from 'vitest';
import { buildCsvExports } from '../export/csv';
import type { PipelineSuccess } from '../executor';
import type { AnalysisQuestion } from '../types/query';

const NOW = new Date('2026-12-17T14:02:00Z');

const FACILITIES_NEAR_SAMPLES: AnalysisQuestion = {
  blockA: { type: 'facilities' },
  relationship: { type: 'near', hops: 1 },
  blockC: { type: 'samples' },
};

const success = (blockA: PipelineSuccess['blockA'], blockC: PipelineSuccess['blockC']): PipelineSuccess => ({
  status: 'success',
  blockA,
  blockC,
  decoration: { boundaries: [], streamLines: [] },
});

// Data lines only: no BOM, no comment lines, split on CRLF.
const dataLines = (text: string): string[] =>
  text
    .replace(/^\uFEFF/, '')
    .split('\r\n')
    .filter((l) => l !== '' && !l.startsWith('#'));

const NAICS = 'http://w3id.org/fio/v1/naics#NAICS-';

describe('buildCsvExports', () => {
  it('writes one row per facility, codes joined lowest first, though the details step sends one row per code and cell', () => {
    const f = 'http://example.org/facility/1';
    const rows = [
      { facility: f, facWKT: 'POINT(-69.1 44.5)', facilityName: 'Landfill', industryCode: `${NAICS}562920`, industryName: 'Materials Recovery', s2cell: 'c1' },
      { facility: f, facWKT: 'POINT(-69.1 44.5)', facilityName: 'Landfill', industryCode: `${NAICS}562212`, industryName: 'Solid Waste Landfill ', s2cell: 'c1' },
      { facility: f, facWKT: 'POINT(-69.1 44.5)', facilityName: 'Landfill', industryCode: `${NAICS}562212`, industryName: 'Solid Waste Landfill', s2cell: 'c2' },
    ];
    const [facilities] = buildCsvExports(FACILITIES_NEAR_SAMPLES, success(rows, []), { now: NOW, computedAt: null });

    expect(dataLines(facilities.text)).toEqual([
      'iri,name,latitude,longitude,wkt,industry_codes,industry_names',
      `${f},Landfill,44.5,-69.1,POINT(-69.1 44.5),562212;562920,Solid Waste Landfill;Materials Recovery`,
    ]);
  });

  it('writes one row per sample point with the totals the run holds', () => {
    const sp = 'http://example.org/sp/7';
    const row = {
      sp, spWKT: 'POINT(-70 43)', samplePointName: 'Well 7, Gorham', resultCount: '12', sampleCount: '3',
      max: '41.5', substances: 'http://w3id.org/DSSTox/v1/DTXSID1; http://w3id.org/DSSTox/v1/DTXSID2', materials: 'Groundwater (GW)',
    };
    const [, samples] = buildCsvExports(FACILITIES_NEAR_SAMPLES, success([], [row, { ...row, s2cell: 'other' }]), { now: NOW, computedAt: null });

    expect(dataLines(samples.text)).toEqual([
      'iri,name,latitude,longitude,wkt,result_count,sample_count,max_result,substances,materials',
      `${sp},"Well 7, Gorham",43,-70,POINT(-70 43),12,3,41.5,http://w3id.org/DSSTox/v1/DTXSID1;http://w3id.org/DSSTox/v1/DTXSID2,Groundwater (GW)`,
    ]);
  });

  it('quotes quotes and newlines, and starts with a BOM so Excel reads UTF-8', () => {
    const rows = [{ facility: 'f', facWKT: 'POINT(0 0)', facilityName: 'The "Big"\nDump' }];
    const [facilities] = buildCsvExports(FACILITIES_NEAR_SAMPLES, success(rows, []), { now: NOW, computedAt: null });

    expect(facilities.text.startsWith('\uFEFF# ')).toBe(true);
    expect(facilities.text).toContain('f,"The ""Big""\nDump",0,0,POINT(0 0),,');
  });

  it('keeps a name that looks like a formula from running, and a negative number a number', () => {
    const rows = [{ facility: 'f', facWKT: 'POINT(-69 44)', facilityName: '=HYPERLINK("x")' }];
    const [facilities] = buildCsvExports(FACILITIES_NEAR_SAMPLES, success(rows, []), { now: NOW, computedAt: null });

    expect(dataLines(facilities.text)[1]).toBe(`f,"'=HYPERLINK(""x"")",44,-69,POINT(-69 44),,`);
  });

  it('leaves the WKT blank when Excel could not hold it in one cell, and fills no lat/lon for a shape', () => {
    const huge = `POLYGON((${Array.from({ length: 3000 }, (_, i) => `-69.${i} 44.${i}`).join(', ')}))`;
    expect(huge.length).toBeGreaterThan(32_767);
    const q: AnalysisQuestion = { blockA: { type: 'waterBodies' }, relationship: { type: 'near', hops: 1 }, blockC: { type: 'facilities' } };
    const [wb] = buildCsvExports(q, success([{ waterBody: 'w', wbWKT: huge, wbName: 'Lake' }], []), { now: NOW, computedAt: null });

    expect(dataLines(wb.text)[1]).toBe('w,Lake,,,,,,,');
  });

  it('names each file by entity type in the menu label, filename and header, never by target or anchor', () => {
    const files = buildCsvExports(FACILITIES_NEAR_SAMPLES, success([], []), { now: NOW, computedAt: null });

    expect(files.map((f) => f.label)).toEqual(['Facilities as CSV', 'Sample results as CSV']);
    expect(files[0].filename).toMatch(/^sawgraph_[a-z0-9-]+_facilities_2026-12-17\.csv$/);
    for (const f of files) {
      expect(f.text + f.label + f.filename).not.toMatch(/target|anchor/i);
    }
  });

  it('tells the two blocks apart when they are the same type', () => {
    const q: AnalysisQuestion = { blockA: { type: 'wells' }, relationship: { type: 'near', hops: 1 }, blockC: { type: 'wells' } };
    const files = buildCsvExports(q, success([], []), { now: NOW, computedAt: null });

    expect(files.map((f) => f.label)).toEqual(['Wells (first) as CSV', 'Wells (second) as CSV']);
    expect(new Set(files.map((f) => f.filename)).size).toBe(2);
  });

  it('heads the file with the question, when it ran, the other file and that rows are not paired', () => {
    const rows = [{ facility: 'f', facWKT: 'POINT(0 0)' }];
    const [facilities] = buildCsvExports(FACILITIES_NEAR_SAMPLES, success(rows, []), {
      now: NOW,
      computedAt: '2026-12-10T09:00:00Z',
    });
    const header = facilities.text.replace(/^\uFEFF/, '').split('\r\n').filter((l) => l.startsWith('#'));

    expect(header[0]).toBe('# SAWGraph Explorer export: facilities');
    expect(header[1]).toMatch(/^# Question: \S/);
    expect(header[2]).toBe('# Ran: 2026-12-10 09:00 UTC (from cache)');
    expect(header[3]).toBe('# 1 facility. The 0 sample results are in a separate file.');
    expect(header[4]).toBe('# Rows are not paired: this file does not say which sample each facility is related to.');
    expect(header.at(-1)).toBe("# Read with: pandas.read_csv(path, comment='#', encoding='utf-8-sig')");
  });

  it('says a fresh run is fresh, and carries the incomplete notice when part of the run failed', () => {
    const result: PipelineSuccess = {
      ...success([], []),
      partial: [{ step: 'Finding facilities', failed: ['Maine'], skipped: [] }],
    };
    const [facilities] = buildCsvExports(FACILITIES_NEAR_SAMPLES, result, { now: NOW, computedAt: null });

    expect(facilities.text).toContain('# Ran: 2026-12-17 14:02 UTC (fresh)');
    expect(facilities.text).toMatch(/# Incomplete: Showing incomplete results/);
  });
});
