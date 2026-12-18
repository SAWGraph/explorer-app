import L from 'leaflet';
import { FACILITY_DEFAULT, FACILITY_STROKE_DEFAULT, PFAS_USE_BADGE } from './mapColors';

export interface LayerConfig {
  key: string;
  label: string;
  defaultVisible: boolean;
  legendSvg: string;
  // Static overlays (e.g. precomputed aquifer boundaries) self-load and are
  // always offered in the panel, independent of query results.
  static?: boolean;
}

export const LAYER_REGISTRY: LayerConfig[] = [
  {
    key: 'samples',
    label: 'Samples',
    defaultVisible: true,
    legendSvg:
      '<svg width="16" height="16" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="#f1a340" stroke="#b35806" stroke-width="1.5"/></svg>',
  },
  {
    key: 'facilities',
    label: 'Facilities',
    defaultVisible: true,
    legendSvg:
      '<svg width="16" height="16" viewBox="0 0 16 16"><rect x="2" y="2" width="12" height="12" rx="1.5" fill="#cb181d" stroke="#7a0e11" stroke-width="2"/></svg>',
  },
  {
    key: 'waterBodies',
    label: 'Surface Water Bodies',
    defaultVisible: true,
    legendSvg:
      '<svg width="16" height="16" viewBox="0 0 16 16"><polygon points="8,1 15,14 1,14" fill="#a6bddb" stroke="#045a8d" stroke-width="2"/></svg>',
  },
  {
    key: 'wells',
    label: 'Wells',
    defaultVisible: true,
    legendSvg:
      '<svg width="16" height="16" viewBox="0 0 16 16"><circle cx="8" cy="8" r="5" fill="#74a9cf" stroke="#045a8d" stroke-width="2"/></svg>',
  },
  {
    key: 'streams',
    label: 'Streams',
    defaultVisible: true,
    legendSvg:
      '<svg width="16" height="16" viewBox="0 0 16 16"><line x1="1" y1="12" x2="8" y2="4" stroke="#1b6d9e" stroke-width="2.5" stroke-linecap="round"/><line x1="8" y1="4" x2="15" y2="8" stroke="#1b6d9e" stroke-width="2.5" stroke-linecap="round"/></svg>',
  },
  {
    key: 'regionBoundaries',
    label: 'Region Boundaries',
    defaultVisible: false,
    legendSvg:
      '<svg width="16" height="16" viewBox="0 0 16 16"><rect x="2" y="2" width="12" height="12" rx="1" fill="none" stroke="#4a5568" stroke-width="2" stroke-dasharray="3,2"/></svg>',
  },
  {
    // Only on a run with towns picked. On by default, unlike the county
    // outlines: it shows where the town filter's edge is.
    key: 'townBoundaries',
    label: 'Town Borders',
    defaultVisible: true,
    legendSvg:
      '<svg width="16" height="16" viewBox="0 0 16 16"><rect x="2" y="2" width="12" height="12" rx="1" fill="none" stroke="#2d3748" stroke-width="2.5"/></svg>',
  },
  {
    // Only on a groundwater-connected result: the aquifers that link its sides.
    key: 'linkAquifers',
    label: 'Linking Aquifers',
    defaultVisible: true,
    legendSvg:
      '<svg width="16" height="16" viewBox="0 0 16 16"><rect x="2" y="2" width="12" height="12" rx="1" fill="#74a9cf" fill-opacity="0.25" stroke="#1b6d9e" stroke-width="2"/></svg>',
  },
  {
    key: 'aquiferBoundaries',
    label: 'Aquifers (extent)',
    defaultVisible: false,
    static: true,
    legendSvg:
      '<svg width="16" height="16" viewBox="0 0 16 16"><rect x="2" y="2" width="12" height="12" rx="1" fill="#74a9cf" fill-opacity="0.4" stroke="#1b6d9e" stroke-width="1.5"/></svg>',
  },
];

export function getDefaultVisibility(): Record<string, boolean> {
  const vis: Record<string, boolean> = {};
  for (const entry of LAYER_REGISTRY) {
    vis[entry.key] = entry.defaultVisible;
  }
  return vis;
}

// --- Icon factories ---

const squareIconCache = new Map<string, L.DivIcon>();

export function createSquareIcon(color: string, strokeColor?: string, pfasUse = false): L.DivIcon {
  const stroke = strokeColor ?? color;
  const cacheKey = `${color}|${stroke}|${pfasUse}`;
  const cached = squareIconCache.get(cacheKey);
  if (cached) return cached;

  const square = `<rect x="1" y="1" width="12" height="12" rx="1.5" fill="${color}" stroke="${stroke}" stroke-width="2" fill-opacity="0.7"/>`;
  // A suspected PFAS-use facility carries a badge on the square's top-right
  // corner. The icon grows to 16px to fit it, with the square where it was,
  // so the marker's point does not move.
  const icon = pfasUse
    ? L.divIcon({
        className: '',
        iconSize: [16, 16],
        iconAnchor: [7, 9],
        popupAnchor: [0, -9],
        html: `<svg width="16" height="16" viewBox="0 -2 16 16">${square}${PFAS_USE_BADGE_SVG}</svg>`,
      })
    : L.divIcon({
        className: '',
        iconSize: [14, 14],
        iconAnchor: [7, 7],
        popupAnchor: [0, -7],
        html: `<svg width="14" height="14" viewBox="0 0 14 14">${square}</svg>`,
      });

  squareIconCache.set(cacheKey, icon);
  return icon;
}

const PFAS_USE_BADGE_SVG = `<circle cx="12.5" cy="1.5" r="2.6" fill="${PFAS_USE_BADGE.fill}" stroke="${PFAS_USE_BADGE.ring}" stroke-width="1.2"/>`;

// The legend line for the badge: a facility square with it.
export const PFAS_USE_LEGEND_SVG = `<svg width="16" height="16" viewBox="0 -2 16 16"><rect x="1" y="1" width="12" height="12" rx="1.5" fill="${FACILITY_DEFAULT}" stroke="${FACILITY_STROKE_DEFAULT}" stroke-width="2"/>${PFAS_USE_BADGE_SVG}</svg>`;

export const triangleIcon = L.divIcon({
  className: '',
  iconSize: [14, 14],
  iconAnchor: [7, 7],
  popupAnchor: [0, -7],
  html: '<svg width="14" height="14" viewBox="0 0 14 14"><polygon points="7,1 13,13 1,13" fill="#a6bddb" stroke="#045a8d" stroke-width="2" fill-opacity="0.6"/></svg>',
});
