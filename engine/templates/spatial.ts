import { PREFIXES } from '../constants/prefixes';
import { regionIri } from './fusedQueries';

export function buildRegionBoundaryQuery(regionCode: string): string {
  return `
    ${PREFIXES}
    SELECT ?region (SAMPLE(?_name) AS ?regionName) (SAMPLE(?_wkt) AS ?regionWKT) WHERE {
      ?region kwg-ont:administrativePartOf kwgr:administrativeRegion.USA.${regionCode} ;
              rdfs:label ?_name ;
              geo:hasGeometry/geo:asWKT ?_wkt .
      FILTER(STRSTARTS(STR(?region), STR(kwgr:)))
    } GROUP BY ?region
  `;
}

// The borders of the picked towns, drawn over the county outlines. Same columns
// as the county query, so one shape function reads both. 0.07 to 0.08s for one
// to three towns (live, 2026-12-16); Bar Harbor's WKT is about 12 KB.
export function buildTownBoundaryQuery(townCodes: string[]): string {
  return `
    ${PREFIXES}
    SELECT ?region (SAMPLE(?_name) AS ?regionName) (SAMPLE(?_wkt) AS ?regionWKT) WHERE {
      VALUES ?region { ${townCodes.map(regionIri).join(' ')} }
      ?region rdfs:label ?_name ;
              geo:hasGeometry/geo:asWKT ?_wkt .
    } GROUP BY ?region
  `;
}
