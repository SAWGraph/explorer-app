import { PREFIXES } from '../constants/prefixes';
import { regionIri } from './fusedQueries';
import { PFAS_USE_COLLECTION } from '../constants/pfasUseLists';

export function buildDiscoverCountiesQuery(stateCode: string): string {
  return `
    ${PREFIXES}
    SELECT DISTINCT ?county ?countyName WHERE {
      ?county kwg-ont:administrativePartOf kwgr:administrativeRegion.USA.${stateCode} ;
              rdfs:label ?countyName .
      FILTER(STRSTARTS(STR(?county), STR(kwgr:)))
    } ORDER BY ?countyName
  `;
}

// The towns (county subdivisions) of the picked counties, for the Town
// dropdown. Only Data Commons IRIs exist for them (docs/SCHEMA.md). 0.10s for
// Hancock's 41, 0.12s for the 127 of Cook, Cumberland and Penobscot (live,
// 2026-12-16).
export function buildDiscoverTownsQuery(countyCodes: string[]): string {
  return `
    ${PREFIXES}
    SELECT ?town ?townName ?county WHERE {
      VALUES ?county { ${countyCodes.map(regionIri).join(' ')} }
      ?town kwg-ont:administrativePartOf ?county ;
            rdf:type kwg-ont:AdministrativeRegion_3 ;
            rdfs:label ?townName .
    } ORDER BY ?townName
  `;
}

export function buildDiscoverIndustriesQuery(): string {
  return `
    ${PREFIXES}
    SELECT DISTINCT ?code ?label ?groupCode ?groupLabel WHERE {
      ?industryCode a naics:NAICS-IndustryCode ;
          rdfs:label ?label ;
          fio:subcodeOf ?group .
      ?group rdfs:label ?groupLabel .
      BIND(REPLACE(STR(?industryCode), STR(naics:NAICS-), "") AS ?code)
      BIND(REPLACE(STR(?group), STR(naics:NAICS-), "") AS ?groupCode)
    } ORDER BY ?groupCode ?code
  `;
}

// The suspected PFAS-use lists and the NAICS codes each names (210 rows from
// fiokg, 2026-12-16). Feeds the Industry dropdown's list entries and the
// facility popup and marker; questions read the membership in their own query.
export function buildDiscoverPfasUseListsQuery(): string {
  return `
    ${PREFIXES}
    SELECT ?list ?listLabel ?code WHERE {
      ?list rdfs:subClassOf <${PFAS_USE_COLLECTION}> ;
            fio:hasMember ?code .
      OPTIONAL { ?list rdfs:label ?listLabel }
    }
  `;
}

export interface DiscoveryRegion {
  stateCode?: string;
  countyCodes?: string[];
  townCodes?: string[];
}

// A sample point in the region. Picked towns check the point's own town link,
// the rule results use (engine/templates/fusedQueries.ts): same rows as the
// sfWithin|sfTouches form this branch used to have, 2.4 to 2.5s for Portland
// and Bar Harbor (live, 2026-12-16).
function buildSamplePointRegionPattern(region?: DiscoveryRegion): string {
  if (!region?.stateCode) return '';
  if (region.townCodes?.length) {
    return `
      VALUES ?_region { ${region.townCodes.map(regionIri).join(' ')} }
      ?sp spatial:connectedTo ?_region .
    `;
  }
  const codes = region.countyCodes?.length ? region.countyCodes : [region.stateCode];
  const values = codes.map(regionIri).join(' ');
  return `
      ?sp spatial:connectedTo ?_region .
      ?_region rdf:type kwg-ont:AdministrativeRegion_3 ;
               kwg-ont:administrativePartOf+ ?_regionRoot .
      VALUES ?_regionRoot { ${values} }
  `;
}

// Starts from each dataset's own substance term, so substances with no DSSTox
// identifier are listed too; those come back with an empty ?dtxsids.
export function buildDiscoverSubstancesQuery(region?: DiscoveryRegion): string {
  const regionPattern = buildSamplePointRegionPattern(region);
  const spType = regionPattern ? '?sp rdf:type coso:SamplePoint .' : '';
  return `
    ${PREFIXES}
    SELECT ?display_label
      (GROUP_CONCAT(DISTINCT STR(?substance); separator=" ") AS ?dtxsids)
      (SUM(?count) AS ?num)
    WHERE {
      SELECT ?cv ?substance
        (COUNT(DISTINCT ?observation) AS ?count)
        (SAMPLE(COALESCE(?short_label, ?label, ?cv_label)) AS ?display_label)
      WHERE {
        ${spType}
        ${regionPattern}
        ?observation a coso:ContaminantObservation ;
                     ${regionPattern ? 'coso:observedAtSamplePoint ?sp ;' : ''}
                     coso:ofDatasetSubstance ?cv .
        OPTIONAL { ?cv comptox:sameAsDSSToxSubstance ?substance .
                   OPTIONAL { ?substance rdfs:label ?label }
                   OPTIONAL { ?substance skos:altLabel ?short_label } }
        OPTIONAL { ?cv rdfs:label ?cv_label }
      }
      GROUP BY ?cv ?substance
    } GROUP BY ?display_label
    ORDER BY DESC(?num)
  `;
}

// Priority VALUES: each material type is bucketed into the most specific of the four
// direct coso:MaterialSample subclasses. The data isn't perfectly disjoint (~11 material
// types are sampled under >1 bucket), so MIN(?prio) resolves ties: Biota > Solid > Water > Air.
const MATERIAL_BUCKET_VALUES = `
    OPTIONAL {
      ?sample rdf:type ?bucketClass .
      VALUES (?bucketClass ?prio) {
        (coso:BiotaSample 1)
        (coso:SolidMaterialSample 2)
        (coso:WaterSample 3)
        (coso:AirSample 4)
      }
    }`;

export function buildDiscoverMaterialTypesQuery(region?: DiscoveryRegion): string {
  const regionPattern = buildSamplePointRegionPattern(region);
  if (!regionPattern) {
    return `
      ${PREFIXES}
      SELECT ?matType (SAMPLE(?_label) AS ?label) (COUNT(DISTINCT ?observation) AS ?num) (MIN(?prio) AS ?bucketPrio) WHERE {
        ?observation rdf:type coso:ContaminantObservation ;
                     coso:analyzedSample ?sample .
        ?sample coso:sampleOfMaterialType ?matType .
        ${MATERIAL_BUCKET_VALUES}
        OPTIONAL { ?matType rdfs:label ?_label . }
        FILTER(STRSTARTS(STR(?matType), "http://w3id.org/"))
      } GROUP BY ?matType
      ORDER BY DESC(?num) ?label
    `;
  }
  return `
    ${PREFIXES}
    SELECT ?matType (SAMPLE(?_label) AS ?label) (COUNT(DISTINCT ?observation) AS ?num) (MIN(?prio) AS ?bucketPrio) WHERE {
      ?sp rdf:type coso:SamplePoint .
      ${regionPattern}
      ?observation rdf:type coso:ContaminantObservation ;
                   coso:observedAtSamplePoint ?sp ;
                   coso:analyzedSample ?sample .
      ?sample coso:sampleOfMaterialType ?matType .
      ${MATERIAL_BUCKET_VALUES}
      OPTIONAL { ?matType rdfs:label ?_label . }
      FILTER(STRSTARTS(STR(?matType), "http://w3id.org/"))
    } GROUP BY ?matType
    ORDER BY DESC(?num) ?label
  `;
}

// Well classification discovery (Approach B), all on the hydrologykg endpoint.
// Illinois wells carry a purpose (with rdfs:label); Maine wells carry a
// construction type and a use (no labels; derive from the URI local name).
export function buildDiscoverIllinoisPurposesQuery(): string {
  return `
    ${PREFIXES}
    SELECT ?value (SAMPLE(?l) AS ?label) (COUNT(DISTINCT ?well) AS ?num) WHERE {
      ?well rdf:type il_isgs:ISGS-Well ; il_isgs:wellPurpose ?value .
      OPTIONAL { ?value rdfs:label ?l . }
    } GROUP BY ?value ORDER BY DESC(?num)
  `;
}

export function buildDiscoverMaineTypesQuery(): string {
  return `
    ${PREFIXES}
    SELECT ?value (COUNT(DISTINCT ?well) AS ?num) WHERE {
      ?well rdf:type me_mgs:MGS-Well ; me_mgs:ofWellType ?value .
    } GROUP BY ?value ORDER BY DESC(?num)
  `;
}

export function buildDiscoverMaineUsesQuery(): string {
  return `
    ${PREFIXES}
    SELECT ?value (COUNT(DISTINCT ?well) AS ?num) WHERE {
      ?well rdf:type me_mgs:MGS-Well ; me_mgs:hasUse ?value .
    } GROUP BY ?value ORDER BY DESC(?num)
  `;
}
