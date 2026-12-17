import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMap } from 'react-leaflet';
import L from 'leaflet';
import { LAYER_REGISTRY, PFAS_USE_LEGEND_SVG } from './layerStyles';
import { usePfasUseLists } from '../../hooks/useDiscoveryQueries';
import { facilityPfasLists } from './facilityIndustry';
import type { MapLayerData } from '../../hooks/useMapLayers';

interface LayerPanelProps {
  visibility: Record<string, boolean>;
  onToggle: (key: string) => void;
  layers: MapLayerData;
  defaultOpen: boolean;
}

export function LayerPanel({ visibility, onToggle, layers, defaultOpen }: LayerPanelProps) {
  const map = useMap();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const Control = L.Control.extend({
      onAdd() {
        const div = L.DomUtil.create('div', 'custom-layer-panel');
        L.DomEvent.disableClickPropagation(div);
        L.DomEvent.disableScrollPropagation(div);
        containerRef.current = div;
        setReady(true);
        return div;
      },
      onRemove() {
        containerRef.current = null;
        setReady(false);
      },
    });

    const control = new Control({ position: 'topright' });
    control.addTo(map);

    return () => {
      control.remove();
    };
  }, [map]);

  // How many facilities on the map carry the suspected PFAS-use badge.
  const { data: membership } = usePfasUseLists();
  const pfasUseCount = useMemo(
    () => (membership ? (layers.facilities ?? []).filter((f) => facilityPfasLists(f, membership).length > 0).length : 0),
    [layers.facilities, membership],
  );

  const visibleEntries = LAYER_REGISTRY.filter(
    (entry) => entry.static || (layers[entry.key as keyof MapLayerData] || []).length > 0,
  );

  if (!ready || !containerRef.current || visibleEntries.length === 0) return null;

  return createPortal(
    // Native disclosure: only the header toggles it, so clicks on the
    // checkboxes below can never close the panel.
    <details open={defaultOpen}>
      <summary className="custom-layer-panel__toggle">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M12 2L2 7l10 5 10-5-10-5z" />
          <path d="M2 17l10 5 10-5" />
          <path d="M2 12l10 5 10-5" />
        </svg>
        <span className="custom-layer-panel__title">Map Layers</span>
      </summary>
      <div className="custom-layer-panel__body">
        {visibleEntries.map((entry) => {
          // Static overlays (aquifers) aren't in the result set — no count.
          const count = entry.static
            ? null
            : (layers[entry.key as keyof MapLayerData] || []).length;
          return (
            <Fragment key={entry.key}>
            <label className="custom-layer-panel__row">
              <input
                type="checkbox"
                checked={!!visibility[entry.key]}
                onChange={() => onToggle(entry.key)}
              />
              <span
                className="custom-layer-panel__swatch"
                dangerouslySetInnerHTML={{ __html: entry.legendSvg }}
              />
              <span className="custom-layer-panel__label">
                {entry.label}{count !== null ? ` (${count})` : ''}
              </span>
            </label>
            {entry.key === 'facilities' && pfasUseCount > 0 && (
              <div className="custom-layer-panel__key">
                <span className="custom-layer-panel__swatch" dangerouslySetInnerHTML={{ __html: PFAS_USE_LEGEND_SVG }} />
                <span>On a suspected PFAS-use list ({pfasUseCount})</span>
              </div>
            )}
            </Fragment>
          );
        })}
      </div>
    </details>,
    containerRef.current,
  );
}
