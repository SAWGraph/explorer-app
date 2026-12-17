import { PREFIXES } from '../constants/prefixes';
import type {
  FacilityFilters,
  StreamFilters,
  WaterBodyFilters,
} from '../types/query';
import { wrapUri } from './samples';
import { buildIndustryValues } from './facilities';

export {
  buildSampleRetrievalByIriQuery as buildSamplesByIri,
  buildSampleDetailByIriQuery as buildSampleDetailsByIri,
} from './downstreamSamples';

export function buildFacilitiesByIri(
  facilityIris: string[],
  filters?: FacilityFilters,
): string {
  const vals = facilityIris.map(wrapUri).join(' ');

  // With a filter only matching codes load (picked codes or listed ones), and
  // for industry codes alone the text is the one every filtered question has
  // always sent. Without one a facility with no NAICS
  // code still loads, with no industry (#145).
  if (filters?.industryCodes?.length || filters?.pfasLists?.length) {
    return `
    ${PREFIXES}
    SELECT DISTINCT ?facility ?facWKT ?facilityName ?industryCode ?industryName ?s2cell WHERE {
      VALUES ?facility { ${vals} }
      ?s2cell kwg-ont:sfContains ?facility ;
              rdf:type kwg-ont:S2Cell_Level13 .
      ?facility fio:ofIndustry ?industryCode ;
                geo:hasGeometry/geo:asWKT ?facWKT ;
                rdfs:label ?facilityName .
      ?industryCode a naics:NAICS-IndustryCode ;
                    rdfs:label ?industryName .
      ${buildIndustryValues(filters.industryCodes, '', filters.pfasLists)}
    }
  `;
  }

  return `
    ${PREFIXES}
    SELECT DISTINCT ?facility ?facWKT ?facilityName ?industryCode ?industryName ?s2cell WHERE {
      VALUES ?facility { ${vals} }
      ?s2cell kwg-ont:sfContains ?facility ;
              rdf:type kwg-ont:S2Cell_Level13 .
      ?facility geo:hasGeometry/geo:asWKT ?facWKT ;
                rdfs:label ?facilityName .
      OPTIONAL { ?facility fio:ofIndustry ?industryCode .
        ?industryCode a naics:NAICS-IndustryCode ;
                      rdfs:label ?industryName . }
    }
  `;
}

export function buildWaterBodiesByIri(
  waterBodyIris: string[],
  filters?: WaterBodyFilters,
): string {
  let filterClauses = '';
  if (filters?.ftypes?.length) {
    const ftypeValues = filters.ftypes.map((f) => `"${f}"`).join(' ');
    filterClauses += `?waterBody nhdplusv2:hasFTYPE ?ftype .\n      `;
    filterClauses += `VALUES ?ftype { ${ftypeValues} }\n      `;
  }
  const vals = waterBodyIris.map(wrapUri).join(' ');

  // ?s2cell is matched, not projected. Projecting it returned one row per cell
  // the water body touches, each repeating the full polygon: 1272 rows and
  // 19.2MB of WKT for 234 water bodies (Hancock County, ME), where 0.8MB is
  // unique. Nothing reads the column.
  return `
    ${PREFIXES}
    SELECT DISTINCT ?waterBody ?wbWKT ?wbName ?ftype ?comid ?reachcode ?fcode WHERE {
      VALUES ?waterBody { ${vals} }
      ?s2cell spatial:connectedTo ?waterBody ;
              rdf:type kwg-ont:S2Cell_Level13 .
      ?waterBody rdf:type hyf:HY_WaterBody ;
                 geo:hasGeometry/geo:asWKT ?wbWKT .
      OPTIONAL { ?waterBody schema:name ?wbName . }
      OPTIONAL { ?waterBody nhdplusv2:hasFTYPE ?ftype . }
      OPTIONAL { ?waterBody nhdplusv2:hasCOMID ?comid . }
      OPTIONAL { ?waterBody nhdplusv2:hasReachCode ?reachcode . }
      OPTIONAL { ?waterBody nhdplusv2:hasFCODE ?fcode . }
      ${filterClauses}
    }
  `;
}

// Column names match buildFusedFlowlineQuery so transformFlowlinesToFeatures
// consumes either one unchanged.
export function buildStreamsByIri(streamIris: string[], filters?: StreamFilters): string {
  let filterClauses = '';
  if (filters?.ftypes?.length) {
    const ftypeValues = filters.ftypes.map((f) => `"${f}"`).join(' ');
    filterClauses = `VALUES ?fl_type { ${ftypeValues} }`;
  }
  const vals = streamIris.map(wrapUri).join(' ');

  return `
    ${PREFIXES}
    SELECT DISTINCT ?flowline ?flowlineWKT ?fl_type ?streamName WHERE {
      VALUES ?flowline { ${vals} }
      ?flowline rdf:type hyf:HY_FlowPath ;
                geo:hasGeometry/geo:asWKT ?flowlineWKT ;
                nhdplusv2:hasFTYPE ?fl_type .
      OPTIONAL { ?flowline rdfs:label ?streamName }
      ${filterClauses}
    }
  `;
}
