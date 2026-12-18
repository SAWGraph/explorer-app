import { wrapUri } from './samples';

// `suffix` (default '') is appended to the SPARQL variable names so this
// fragment can be reused inside fused queries where anchor and target sides
// need disambiguated vars (e.g. '?selectedIndustryA').
//
// The selected industries are the picked codes, or the members of the picked
// suspected PFAS-use lists as the graph has them (fio:hasMember), or both
// (UNION: the two widen each other). Either way a facility's code matches a
// selected one or sits under it. Read from the graph, the lists take 0 to 4s
// more than the same 91 codes inlined, with the same rows, on statewide
// discovery (cold runs in Ohio, Minnesota and Illinois, 2026-12-17).
export function buildIndustryValues(codes?: string[], suffix = '', pfasLists?: string[]): string {
  const hasCodes = Boolean(codes?.length);
  const hasLists = Boolean(pfasLists?.length);
  if (!hasCodes && !hasLists) return '';

  const sel = `?selectedIndustry${suffix}`;
  const ic = `?industryCode${suffix}`;
  const codeValues = hasCodes ? `VALUES ${sel} { ${codes!.map((code) => `naics:NAICS-${code}`).join(' ')} }` : '';
  const listVar = `?_pfasList${suffix}`;
  const listValues = hasLists
    ? `VALUES ${listVar} { ${pfasLists!.map(listIri).join(' ')} }
      ${listVar} fio:hasMember ${sel} .`
    : '';
  const selected = hasCodes && hasLists ? `{ ${codeValues} }
      UNION
      { ${listValues} }` : codeValues || listValues;

  return `${selected}
      FILTER(${ic} = ${sel} || EXISTS { ${ic} fio:subcodeOf ${sel} })
      `;
}

// A list IRI goes into the query as <...>, so anything else is refused rather
// than inlined.
function listIri(iri: string): string {
  if (!/^https?:\/\/[^\s<>"{}|\\^`]+$/.test(iri)) throw new Error(`Not a list IRI: ${iri}`);
  return wrapUri(iri);
}
