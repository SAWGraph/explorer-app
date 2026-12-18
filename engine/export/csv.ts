// CSV export of a finished run (#159): one file per block, built only from the
// rows the run already holds, so it needs no query. Rows are not paired: a
// result lists each block's entities, not which entity relates to which.
//
// Which columns each type writes lives in its module (engine/entities/, csv).
// Target and anchor are planner roles (GLOSSARY.md) and never reach the file:
// each block is named by its entity type.
import type { PipelineSuccess } from '../executor';
import type { AnalysisQuestion, EntityBlock, EntityType } from '../types/query';
import type { SparqlRow } from '../types/sparql';
import { entityFor } from '../entities';
import { generateQuestion } from '../questionGenerator';
import { partialNotice } from '../errors';
import { parseWKTPoint } from '../shape';

export interface CsvFile {
  // The Export menu item, e.g. "Facilities as CSV".
  label: string;
  filename: string;
  text: string;
}

export interface CsvExportOptions {
  now: Date;
  // When the cached result was computed; null for a fresh run.
  computedAt: string | null;
}

// Excel's limit for one cell. A longer WKT is left blank rather than cut.
const EXCEL_CELL_LIMIT = 32_767;

const COMMON = ['iri', 'name', 'latitude', 'longitude', 'wkt'] as const;

// Blank for a line or polygon: it has no single point to name.
function pointLatLon(wkt: string): [string, string] {
  const p = wkt ? parseWKTPoint(wkt) : null;
  return p ? [String(p[0]), String(p[1])] : ['', ''];
}

// Trimmed: some graph labels end in a space ("Fertilizer (Mixing Only)
// Manufacturing "), which a spreadsheet keeps and a filter then misses.
//
// A text value starting with =, +, - or @ runs as a formula in Excel and
// Sheets, so it gets a leading apostrophe. Numbers (a negative longitude) are
// left alone.
function cell(raw: string): string {
  const trimmed = raw.trim();
  const value = /^[=+\-@]/.test(trimmed) && !Number.isFinite(Number(trimmed)) ? `'${trimmed}` : trimmed;
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

// One line per entity, in the order the run returned them.
function entityRows(type: EntityType, rows: SparqlRow[]): string[][] {
  const cols = entityFor(type).csv;
  const byIri = new Map<string, SparqlRow[]>();
  for (const r of rows) {
    const iri = r[cols.iri];
    if (!iri) continue;
    const group = byIri.get(iri);
    if (group) group.push(r);
    else byIri.set(iri, [r]);
  }
  return [...byIri].map(([iri, group]) => {
    const first = group[0];
    const wkt = cols.wkt ? first[cols.wkt] ?? '' : '';
    const [lat, lon] = pointLatLon(wkt);
    return [
      iri,
      cols.name ? first[cols.name] ?? '' : '',
      lat,
      lon,
      wkt.length > EXCEL_CELL_LIMIT ? '' : wkt,
      ...Object.values(cols.columns).map((column) => column(group)),
    ];
  });
}

function slug(text: string, max: number): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, max)
    .replace(/-$/, '');
}

// "2026-12-17 14:02 UTC"
function utc(iso: string | Date): string {
  const d = new Date(iso);
  return `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)} UTC`;
}

const capitalise = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

// "first"/"second" when both blocks are the same type, so their files differ.
function position(question: AnalysisQuestion, index: 0 | 1): 'first' | 'second' | null {
  if (question.blockA.type !== question.blockC.type) return null;
  return index === 0 ? 'first' : 'second';
}

// The Export menu item for block A (0) or block C (1). The menu shows it
// before any result exists, so it reads only the question.
export function csvLabel(question: AnalysisQuestion, index: 0 | 1): string {
  const block = index === 0 ? question.blockA : question.blockC;
  const pos = position(question, index);
  return `${capitalise(entityFor(block.type).label)}${pos ? ` (${pos})` : ''} as CSV`;
}

// One CSV per block, block A first, the order of the question sentence.
export function buildCsvExports(
  question: AnalysisQuestion,
  result: PipelineSuccess,
  options: CsvExportOptions,
): CsvFile[] {
  const blocks: { block: EntityBlock; rows: SparqlRow[] }[] = [
    { block: question.blockA, rows: result.blockA },
    { block: question.blockC, rows: result.blockC },
  ];
  const sentence = generateQuestion(question);
  const ran = options.computedAt
    ? `# Ran: ${utc(options.computedAt)} (from cache)`
    : `# Ran: ${utc(options.now)} (fresh)`;
  const incomplete = partialNotice(result, question);
  const lines = blocks.map(({ block, rows }) => entityRows(block.type, rows));

  return blocks.map(({ block }, i) => {
    const other = blocks[1 - i].block;
    const entity = entityFor(block.type);
    const otherEntity = entityFor(other.type);
    const index = i === 0 ? 0 : 1;
    const pos = position(question, index);
    const count = lines[i].length;
    const header = [
      `# SAWGraph Explorer export: ${entity.label}`,
      `# Question: ${sentence}`,
      ran,
      `# ${count} ${count === 1 ? entity.singular : entity.label}. The ${lines[1 - i].length} ${otherEntity.label} are in a separate file.`,
      `# Rows are not paired: this file does not say which ${otherEntity.singular} each ${entity.singular} is related to.`,
      ...(incomplete ? [`# Incomplete: ${incomplete}`] : []),
      "# Read with: pandas.read_csv(path, comment='#', encoding='utf-8-sig')",
    ];
    const columns = [...COMMON, ...Object.keys(entity.csv.columns)];
    const body = [columns, ...lines[i]].map((row) => row.map(cell).join(','));
    const date = options.now.toISOString().slice(0, 10);
    const typeSlug = slug(entity.label, 40) + (pos ? `-${pos}` : '');

    return {
      label: csvLabel(question, index),
      filename: `sawgraph_${slug(sentence, 60)}_${typeSlug}_${date}.csv`,
      text: `\uFEFF${[...header, ...body].join('\r\n')}\r\n`,
    };
  });
}
