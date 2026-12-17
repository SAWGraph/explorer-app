// @vitest-environment jsdom
//
// A facility's popup lists every industry code it came back with, one line
// each. It used to show only the first row's code (engine/shape.ts kept the
// first row per facility and dropped the others).
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { MapFeature } from '../../engine/types/map';
import { FALLBACK_PFAS_USE_MEMBERSHIP } from '../../engine/constants/pfasUseLists';

// Offline: the suspected PFAS-use membership is the snapshot, as the editor
// shows it when fiokg cannot be reached.
vi.mock('../hooks/useDiscoveryQueries', () => ({ usePfasUseLists: () => ({ data: FALLBACK_PFAS_USE_MEMBERSHIP }) }));

import { MapPopupContent } from '../components/Map/MapPopup';

afterEach(cleanup);

const NAICS = 'http://w3id.org/fio/v1/naics#NAICS-';
const feature: MapFeature = {
  id: 'http://w3id.org/fio/v1/epa-frs-data#d.FRS-Facility.110000338855',
  geometry: { type: 'Point', coordinates: [44.3, -69.7] },
  properties: { type: 'facility', name: 'Augusta Landfill', industryCode: `${NAICS}562212`, industryName: 'Solid Waste Landfill' },
  industries: [
    { code: `${NAICS}562212`, name: 'Solid Waste Landfill' },
    { code: `${NAICS}928110`, name: 'National Security' },
  ],
};

it('lists every industry code of a facility, one line each', () => {
  render(<MapPopupContent feature={feature} />);
  expect(screen.getByText('Solid Waste Landfill (NAICS 562212)')).toBeTruthy();
  expect(screen.getByText('National Security (NAICS 928110)')).toBeTruthy();
});

it('still shows the one code of a feature shaped before codes were combined', () => {
  const old: MapFeature = { id: feature.id, geometry: feature.geometry, properties: feature.properties };
  render(<MapPopupContent feature={old} />);
  expect(screen.getByText('Solid Waste Landfill (NAICS 562212)')).toBeTruthy();
});

// With no industry filter the map shows facilities with no NAICS code (#145).
it('says the industry is unspecified or unknown for a facility with no code', () => {
  const noCode: MapFeature = {
    id: 'http://w3id.org/fio/v1/epa-frs-data#d.FRS-Facility.110000568840',
    geometry: { type: 'Point', coordinates: [43.8, -70.5] },
    properties: { type: 'facility', name: 'SEBAGO LAKE WATER TREATMENT FACILITY', industryCode: '', industryName: '' },
    industries: [],
  };
  render(<MapPopupContent feature={noCode} />);
  expect(screen.getByText('Industry')).toBeTruthy();
  expect(screen.getByText('Unspecified or Unknown')).toBeTruthy();
});

// Paper Q1 asks of every facility a question returns: is its industry
// suspected of PFAS use? The popup answers under each code, naming the lists.
it('names the suspected PFAS-use lists under each industry that is on one', () => {
  render(<MapPopupContent feature={feature} />);
  // Landfills are on four of the six lists, national security on three.
  expect(screen.getByText('Suspected PFAS-use: 4 of 6 lists (ECOS, Salvatore, OECA, MN)')).toBeTruthy();
  expect(screen.getByText('Suspected PFAS-use: 3 of 6 lists (ECOS, OECA, MN)')).toBeTruthy();
});

it('says nothing about PFAS use for an industry on no list', () => {
  const farm: MapFeature = {
    ...feature,
    industries: [{ code: `${NAICS}111110`, name: 'Soybean Farming' }],
  };
  render(<MapPopupContent feature={farm} />);
  expect(screen.getByText('Soybean Farming (NAICS 111110)')).toBeTruthy();
  expect(screen.queryByText(/Suspected PFAS-use/)).toBeNull();
});
