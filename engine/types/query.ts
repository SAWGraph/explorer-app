// The complete state of an analysis question
export interface AnalysisQuestion {
  blockA: EntityBlock;
  relationship: SpatialRelationship;
  blockC: EntityBlock;
}

export type EntityType =
  | 'samples'
  | 'facilities'
  | 'waterBodies'
  | 'wells'
  | 'aquifers'
  | 'streams';

export interface EntityBlock {
  type: EntityType;
  region?: RegionFilter;
  sampleFilters?: SampleFilters;
  facilityFilters?: FacilityFilters;
  waterBodyFilters?: WaterBodyFilters;
  wellFilters?: WellFilters;
  aquiferFilters?: AquiferFilters;
  streamFilters?: StreamFilters;
}

export interface RegionFilter {
  stateCode?: string;
  countyCodes?: string[];
  countyLabels?: Record<string, string>; // code → name for display
  // Towns (county subdivisions, GLOSSARY.md) by Data Commons geoId, e.g.
  // '2300902865' for Bar Harbor. When set they replace countyCodes as the region.
  townCodes?: string[];
  townLabels?: Record<string, string>; // code → name for display
}

export interface SampleFilters {
  substances?: string[];
  substanceLabels?: Record<string, string>; // uri → display label
  materialTypes?: string[];
  materialTypeLabels?: Record<string, string>; // uri → display label
  minConcentration?: number;
  maxConcentration?: number;
  unit?: string;
  includeNondetects?: boolean;
}

export interface FacilityFilters {
  industryCodes?: string[];
  industryLabels?: Record<string, string>; // code → label for display
  // Suspected PFAS-use lists by IRI (engine/constants/pfasUseLists.ts). A
  // facility matches when its industry is on any of them or among
  // industryCodes: the two widen each other.
  pfasLists?: string[];
  pfasListLabels?: Record<string, string>; // IRI → graph label, for a list the app has no name for
}

export interface WaterBodyFilters {
  waterTypes?: string[];
  ftypes?: string[];
}

export interface StreamFilters {
  ftypes?: string[];
}

export interface WellFilters {
  // Encoded category tokens: `${field}||${iri1} ${iri2} ...`
  // where field is 'ilPurpose' | 'meType' | 'meUse'. See wellClassifications.ts.
  wellCategories?: string[];
  wellCategoryLabels?: Record<string, string>; // token → display label
}

// Canonical aquifer-type kinds ('surficial' | 'bedrock'), each mapped to the
// raw (inconsistent) source vocabulary in the query builder.
export interface AquiferFilters {
  aquiferTypes?: string[];
}

export interface SpatialRelationship {
  // groundwaterConnected: both sides sit on the same aquifer (GLOSSARY.md).
  type: 'near' | 'downstream' | 'upstream' | 'within' | 'groundwaterConnected';
  hops?: number;
  // Cumulative flowpath length cutoff (km) for downstream/upstream traces.
  // Undefined = unbounded transitive closure, the original behavior.
  maxDistanceKm?: number;
}
