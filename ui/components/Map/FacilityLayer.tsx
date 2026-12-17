import { useMemo } from 'react';
import { LayerGroup, Marker, Popup, Tooltip } from 'react-leaflet';
import type { MapFeature } from '../../../engine/types/map';
import type { LatLngExpression } from 'leaflet';
import { PointPopupContent, StackedTooltipNote } from './StackedPopup';
import { stacksById } from './stackedPoints';
import { facilityPfasLists, industryNames, pfasUseSummary } from './facilityIndustry';
import { usePfasUseLists } from '../../hooks/useDiscoveryQueries';
import { createSquareIcon } from './layerStyles';
import { INDUSTRY_COLOR_MAP, INDUSTRY_STROKE_MAP, FACILITY_DEFAULT, FACILITY_STROKE_DEFAULT } from './mapColors';

interface FacilityLayerProps {
  features: MapFeature[];
}

function getNaicsPrefix(feature: MapFeature): string {
  const code = String(feature.properties.industryCode || '');
  const lastPart = code.split('/').pop() || '';
  return lastPart.replace(/^NAICS-/, '').slice(0, 4);
}

function getColor(feature: MapFeature): string {
  return INDUSTRY_COLOR_MAP[getNaicsPrefix(feature)] || FACILITY_DEFAULT;
}

function getStroke(feature: MapFeature): string {
  return INDUSTRY_STROKE_MAP[getNaicsPrefix(feature)] || FACILITY_STROKE_DEFAULT;
}


export function FacilityLayer({ features }: FacilityLayerProps) {
  const stacks = useMemo(() => stacksById(features), [features]);
  // Which suspected PFAS-use lists name each facility's industries: the badge
  // on its square and a line in its tooltip.
  const { data: membership } = usePfasUseLists();
  const pfasLists = useMemo(
    () => new Map(features.map((f) => [f.id, membership ? facilityPfasLists(f, membership) : []])),
    [features, membership],
  );

  return (
    <LayerGroup>
      {features.map((f) => {
        const stack = stacks.get(f.id) ?? [f];
        const lists = pfasLists.get(f.id) ?? [];
        return (
          <Marker
            key={f.id}
            position={f.geometry.coordinates as LatLngExpression}
            icon={createSquareIcon(getColor(f), getStroke(f), lists.length > 0)}
          >
            <Popup maxWidth={600}>
              <PointPopupContent feature={f} stack={stack} />
            </Popup>
            <Tooltip>
              <strong>{f.properties.name || 'Facility'}</strong>
              <div>{industryNames(f)}</div>
              {lists.length > 0 && membership && <div>{pfasUseSummary(lists.length, membership.lists.length)}</div>}
              <StackedTooltipNote stack={stack} />
            </Tooltip>
          </Marker>
        );
      })}
    </LayerGroup>
  );
}
