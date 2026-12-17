import type { SparqlRow } from './types/sparql';
import type { EntityType } from './types/query';
import { entityFor } from './entities';
import type { Industry, LatLon, MapFeature, SamplePointDetail, SampleRecord, SampleObservation } from './types/map';
import { substanceLabel } from './constants/substances';

// Exported for the CSV export, which writes latitude and longitude columns:
// coordinates flip from WKT order only here.
export function parseWKTPoint(wkt: string): LatLon | null {
  const match = wkt.match(/POINT\s*\(\s*([-\d.]+)\s+([-\d.]+)\s*\)/i);
  if (!match) return null;
  const lon = parseFloat(match[1]);
  const lat = parseFloat(match[2]);
  return [lat, lon];
}

function parseWKTLineString(wkt: string): LatLon[] | null {
  const match = wkt.match(/LINESTRING\s*\((.+)\)/i);
  if (!match) return null;
  return match[1].split(',').map((pair) => {
    const [lon, lat] = pair.trim().split(/\s+/).map(Number);
    return [lat, lon];
  });
}

function parseRing(ringStr: string): LatLon[] {
  return ringStr.split(',').map((pair) => {
    const [lon, lat] = pair.trim().split(/\s+/).map(Number);
    return [lat, lon];
  });
}

function parseWKTPolygon(wkt: string): LatLon[][] | null {
  // Anchor with (?<!MULTI) to avoid matching MULTIPOLYGON
  const match = wkt.match(/(?<!MULTI)POLYGON\s*\(\s*\((.+)\)\s*\)/i);
  if (!match) return null;
  return match[1].split(/\)\s*,\s*\(/).map(parseRing);
}

function parseWKTMultiPolygon(wkt: string): LatLon[][][] | null {
  const match = wkt.match(/MULTIPOLYGON\s*\(\s*\(\s*\((.+)\)\s*\)\s*\)/i);
  if (!match) return null;
  return match[1].split(/\)\s*\)\s*,\s*\(\s*\(/).map((polygon) =>
    polygon.split(/\)\s*,\s*\(/).map(parseRing)
  );
}

function nonNull<T>(val: T | null | undefined): val is T {
  return val != null;
}

export function transformSamplesToFeatures(rows: SparqlRow[]): MapFeature[] {
  return rows
    .filter((r) => r.spWKT)
    .map((row): MapFeature | null => {
      const coords = parseWKTPoint(row.spWKT);
      if (!coords) return null;
      return {
        id: row.sp,
        geometry: { type: 'Point', coordinates: coords },
        properties: {
          type: 'sample',
          resultCount: row.resultCount || '0',
          sampleCount: row.sampleCount || '0',
          maxConcentration: row.max || '',
          substances: row.substances || '',
          materials: row.materials || '',
          samplePointName: row.samplePointName || '',
        },
      };
    })
    .filter(nonNull);
}

// One feature per facility, with every industry code it came back with. The
// details step returns one row per code that passes the block's filter (and
// one per cell a facility touches): Indiana's dashboard question has 882 rows
// for 415 facilities. Keeping only the first row dropped the other codes, and
// coloured the marker by whichever code the server sent first, so a facility
// could change colour between runs. Codes are sorted, and the lowest one
// colours the marker.
export function transformFacilitiesToFeatures(rows: SparqlRow[]): MapFeature[] {
  const byFacility = new Map<string, { feature: MapFeature; industries: Map<string, Industry> }>();
  for (const row of rows) {
    if (!row.facWKT) continue;
    let entry = byFacility.get(row.facility);
    if (!entry) {
      const coords = parseWKTPoint(row.facWKT);
      if (!coords) continue;
      entry = {
        feature: {
          id: row.facility,
          geometry: { type: 'Point', coordinates: coords },
          properties: { type: 'facility', name: row.facilityName || '' },
        },
        industries: new Map(),
      };
      byFacility.set(row.facility, entry);
    }
    if (row.industryCode && !entry.industries.has(row.industryCode)) {
      entry.industries.set(row.industryCode, { code: row.industryCode, name: row.industryName || '' });
    }
  }
  return [...byFacility.values()].map(({ feature, industries }) => {
    const sorted = [...industries.values()].sort((a, b) => naicsCode(a.code).localeCompare(naicsCode(b.code)));
    return {
      ...feature,
      properties: {
        ...feature.properties,
        industryCode: sorted[0]?.code ?? '',
        industryName: sorted[0]?.name ?? '',
      },
      industries: sorted,
    };
  });
}

// "562212" from http://w3id.org/fio/v1/naics#NAICS-562212.
function naicsCode(iri: string): string {
  return iri.split('-').pop() ?? iri;
}

export function transformWaterBodiesToFeatures(rows: SparqlRow[]): MapFeature[] {
  // Deduplicate by water body URI. Results cached before the hydrate query
  // stopped projecting ?s2cell carry one row per S2 cell the water body
  // touches (Graham Lake: 90). Each copy became a feature with the same React
  // key, which left polygons from earlier runs on the map.
  const seen = new Set<string>();
  const features: MapFeature[] = [];

  for (const row of rows) {
    if (!row.wbWKT || seen.has(row.waterBody)) continue;
    seen.add(row.waterBody);
    const wkt = row.wbWKT;
    const props = {
      type: 'waterBody',
      name: row.wbName || 'Unknown Water Body',
      ftype: row.ftype || '',
      comid: row.comid || '',
      reachcode: row.reachcode || '',
      fcode: row.fcode || '',
    };

    const pointCoords = parseWKTPoint(wkt);
    if (pointCoords) {
      features.push({ id: row.waterBody, geometry: { type: 'Point', coordinates: pointCoords }, properties: props });
      continue;
    }

    const lineCoords = parseWKTLineString(wkt);
    if (lineCoords) {
      features.push({ id: row.waterBody, geometry: { type: 'LineString', coordinates: lineCoords }, properties: props });
      continue;
    }

    const polyCoords = parseWKTPolygon(wkt);
    if (polyCoords) {
      features.push({ id: row.waterBody, geometry: { type: 'Polygon', coordinates: polyCoords }, properties: props });
      continue;
    }

    const multiCoords = parseWKTMultiPolygon(wkt);
    if (multiCoords) {
      for (let i = 0; i < multiCoords.length; i++) {
        features.push({ id: `${row.waterBody}_${i}`, geometry: { type: 'Polygon', coordinates: multiCoords[i] }, properties: props });
      }
    }
  }

  return features;
}

export function transformWellsToFeatures(rows: SparqlRow[]): MapFeature[] {
  return rows
    .filter((r) => r.wellWKT)
    .map((row): MapFeature | null => {
      const coords = parseWKTPoint(row.wellWKT);
      if (!coords) return null;
      return {
        id: row.well,
        geometry: { type: 'Point', coordinates: coords },
        properties: {
          type: 'well',
          name: row.wellName || '',
          wellUse: row.meUse ? String(row.meUse).split('.').pop() || '' : '',
          wellType: row.meWellType ? String(row.meWellType).split('.').pop() || '' : '',
          depth: row.meDepth || row.ilDepth || '',
          overburden: row.meOverburden || '',
          owner: row.ilOwner || '',
          purpose: row.ilPurpose ? String(row.ilPurpose).split('.').pop() || '' : '',
          wellYield: row.ilYield || '',
        },
      };
    })
    .filter(nonNull);
}

export function transformFlowlinesToFeatures(rows: SparqlRow[]): MapFeature[] {
  const seen = new Set<string>();
  const features: MapFeature[] = [];
  for (const r of rows) {
    if (!r.flowlineWKT || seen.has(r.flowline)) continue;
    seen.add(r.flowline);
    const coords = parseWKTLineString(r.flowlineWKT);
    if (!coords) continue;
    features.push({
      id: r.flowline,
      geometry: { type: 'LineString', coordinates: coords },
      properties: {
        type: 'stream',
        name: r.streamName || '',
        flowType: r.fl_type || '',
        ...(r.path_length ? { pathLength: r.path_length } : {}),
      },
    });
  }
  return features;
}

export function transformRegionBoundaries(rows: SparqlRow[]): MapFeature[] {
  const features: MapFeature[] = [];

  for (const row of rows) {
    if (!row.regionWKT) continue;
    const wkt = row.regionWKT;
    const props = { type: 'regionBoundary', name: row.regionName || '' };

    const polyCoords = parseWKTPolygon(wkt);
    if (polyCoords) {
      features.push({ id: row.region, geometry: { type: 'Polygon', coordinates: polyCoords }, properties: props });
      continue;
    }

    const multiCoords = parseWKTMultiPolygon(wkt);
    if (multiCoords) {
      for (let i = 0; i < multiCoords.length; i++) {
        features.push({ id: `${row.region}_${i}`, geometry: { type: 'Polygon', coordinates: multiCoords[i] }, properties: props });
      }
    }
  }

  return features;
}

function counted(n: number, type: EntityType): string {
  const entity = entityFor(type);
  return `${n} ${n === 1 ? entity.singular : entity.label}`;
}

// The aquifers that link the two sides of a groundwater-connected question
// (#121), drawn as context. Each says how many entities of each block sit on
// it, block C first ("Links 13 samples ↔ 16 wells"): the count columns are
// named for their block (buildLinkAquifersQuery), so the labels cannot swap.
export function transformLinkAquifersToFeatures(
  rows: SparqlRow[],
  blocks: { a: EntityType; c: EntityType },
): MapFeature[] {
  const features: MapFeature[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (!row.aquiferWKT || seen.has(row.aquifer)) continue;
    seen.add(row.aquifer);
    const props = {
      type: 'linkAquifer',
      // The IRI's local name, "MGS-Aquifer.06489" from ...me_mgs_data#d.MGS-Aquifer.06489:
      // aquifers have no label in the graph.
      name: (row.aquifer.split(/[/#]/).pop() || row.aquifer).replace(/^d\./, ''),
      aquiferType: row.aquiferType || '',
      links: `Links ${counted(Number(row.countC) || 0, blocks.c)} ↔ ${counted(Number(row.countA) || 0, blocks.a)}`,
    };
    const polygon = parseWKTPolygon(row.aquiferWKT);
    if (polygon) {
      features.push({ id: row.aquifer, geometry: { type: 'Polygon', coordinates: polygon }, properties: props });
      continue;
    }
    const multi = parseWKTMultiPolygon(row.aquiferWKT);
    multi?.forEach((coordinates, i) => {
      features.push({ id: `${row.aquifer}_${i}`, geometry: { type: 'Polygon', coordinates }, properties: props });
    });
  }
  return features;
}

/**
 * Enrich existing sample MapFeatures with per-observation detail data
 * from the detail query rows.
 */
// Builds the popup body for one sample point from its observation rows.
// Fetched per sample when a popup opens (useSampleDetails) rather than for every
// sample up front, which cost 18-37MB per pipeline run.
export function buildSamplePointDetail(rows: SparqlRow[]): SamplePointDetail | null {
  if (rows.length === 0) return null;

  const samplePointName = rows[0].samplePointName || '';

  // Group by sample URI
  const bySample = new Map<string, SparqlRow[]>();
  for (const row of rows) {
    const sampleUri = row.sample || '';
    let arr = bySample.get(sampleUri);
    if (!arr) {
      arr = [];
      bySample.set(sampleUri, arr);
    }
    arr.push(row);
  }

  const samples: SampleRecord[] = [];
  let maxResult: SamplePointDetail['maxResult'] = null;

  for (const [sampleUri, sampleRows] of bySample) {
    const first = sampleRows[0];
    // One row per substance, not per observation: see SampleObservation.
    const bySubstance = new Map<string, SampleObservation>();

    for (const r of sampleRows) {
      const val = parseFloat(r.result_value);
      if (isNaN(val)) continue;

      const uri = r.substanceUri || '';
      const substance = substanceLabel({
        uri,
        shortLabel: r.substanceShortLabel,
        label: r.substanceLabel,
        paramLabel: r.substanceParamLabel,
      });

      const existing = bySubstance.get(uri);
      if (existing) {
        existing.results.push(val);
      } else {
        bySubstance.set(uri, {
          substance,
          substanceUri: uri,
          results: [val],
          unit: r.unit_sym || '',
        });
      }

      // Track overall max
      if (!maxResult || val > maxResult.value) {
        maxResult = {
          substance,
          value: val,
          unit: r.unit_sym || '',
          sampleId: first.sampleIdentifier || '',
          date: (r.date || '').slice(0, 10),
        };
      }
    }

    const observations = [...bySubstance.values()];

    samples.push({
      sampleUri,
      sampleId: first.sampleIdentifier || '',
      date: (first.date || '').slice(0, 10),
      sampleType: first.sampleType || '',
      observations,
    });
  }

  return { samplePointName, maxResult, samples };
}
