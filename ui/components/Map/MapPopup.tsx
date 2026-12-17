import { useEffect, type ReactNode } from 'react';
import { useMap } from 'react-leaflet';
import { Popup as LeafletPopup } from 'leaflet';
import type { MapFeature, SamplePointDetail, SampleRecord } from '../../../engine/types/map';
import { useSampleDetails } from '../../hooks/useSampleDetails';
import { useQueryStore } from '../../store/queryStore';
import { UNKNOWN_INDUSTRY } from './facilityIndustry';
import { PfasUseLine } from './PfasUseLine';
import { safeHref } from '../../utils/safeHref';

interface IriLinkProps {
  iri: string;
  children: ReactNode;
}

// Every link built from result data goes through here: a published view's
// result is whatever its publisher uploaded (#155). An IRI that safeHref
// refuses renders as the same text with no link.
function IriLink({ iri, children }: IriLinkProps) {
  const href = safeHref(iri);
  if (!href) return <span>{children}</span>;
  return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
}

interface MapPopupProps {
  feature: MapFeature;
  // True once this feature's popup is open. Sample observation rows are fetched
  // on open rather than for every sample up front — see useSampleDetails.
  isOpen?: boolean;
}

// Wraps the sample popup so the fetch only starts when the popup is open.
function SamplePopup({ feature, isOpen }: { feature: MapFeature; isOpen: boolean }) {
  const question = useQueryStore((s) => s.question);
  const sampleFilters =
    question.blockA.type === 'samples'
      ? question.blockA.sampleFilters
      : question.blockC.sampleFilters;
  const { data, isLoading, isError } = useSampleDetails(feature.id, isOpen, sampleFilters);
  const props = feature.properties;
  const map = useMap();

  // Leaflet measures a popup once, when it opens (react-leaflet calls
  // instance.update() on popupopen and never again). Our rows arrive after
  // that, so the first open is sized and anchored for the placeholder and the
  // real content spills out of the box. Opening it a second time looks fine
  // only because React Query already has the rows. Re-measure when they land.
  useEffect(() => {
    if (!data) return;
    map.eachLayer((layer) => {
      if (layer instanceof LeafletPopup) layer.update();
    });
  }, [data, map]);

  if (data) {
    return (
      <SampleDetailPopup
        id={feature.id}
        detail={data}
        resultCount={props.resultCount}
        sampleCount={props.sampleCount}
      />
    );
  }

  return (
    <div className="map-popup">
      <table className="popup-table">
        <tbody>
          {props.sampleCount && (
            <tr>
              <td className="popup-label">Samples</td>
              <td>{props.sampleCount}</td>
            </tr>
          )}
          <tr>
            <td className="popup-label">Results</td>
            <td>{props.resultCount}</td>
          </tr>
          {props.maxConcentration && (
            <tr>
              <td className="popup-label">Max</td>
              <td>{props.maxConcentration}</td>
            </tr>
          )}
          {props.substances && (
            <tr>
              <td className="popup-label">Substances</td>
              <td>{String(props.substances).split('; ').slice(0, 3).join(', ')}</td>
            </tr>
          )}
          {props.materials && (
            <tr>
              <td className="popup-label">Materials</td>
              <td>{props.materials}</td>
            </tr>
          )}
        </tbody>
      </table>
      <div className="popup-detail-status">
        {isLoading && 'Loading measurements…'}
        {isError && 'Could not load measurements for this sample point.'}
      </div>
    </div>
  );
}

function SampleDetailPopup({
  id,
  detail,
  resultCount,
  sampleCount,
}: {
  id: string;
  detail: SamplePointDetail;
  resultCount?: string | number;
  sampleCount?: string | number;
}) {
  return (
    <div className="map-popup sample-detail-popup">
      <strong className="sample-popup-title">{detail.samplePointName || 'Sample Point'}</strong>

      {id && (
        <div className="sample-section-field">
          <span className="sample-field-label">Sample Point URI</span>:{' '}
          <IriLink iri={id}>{id}</IriLink>
        </div>
      )}

      {(resultCount || sampleCount) && (
        <div className="sample-section-field">
          {sampleCount && (
            <>
              <span className="sample-field-label">Samples</span>: {sampleCount}
            </>
          )}
          {resultCount && sampleCount && ' · '}
          {resultCount && (
            <>
              <span className="sample-field-label">Results</span>: {resultCount}
            </>
          )}
        </div>
      )}

      {detail.maxResult && (
        <div className="sample-popup-max">
          Max: <span style={{ fontWeight: 600 }}>{detail.maxResult.substance}</span>: {detail.maxResult.value} {detail.maxResult.unit}
          {detail.maxResult.sampleId && (
            <span className="sample-popup-max-source">
              {' '}(from {detail.maxResult.sampleId}{detail.maxResult.date ? ` ${detail.maxResult.date.slice(0, 4)}` : ''})
            </span>
          )}
        </div>
      )}

      <div className="sample-popup-samples">
        {detail.samples.map((sample, i) => (
          <SampleSection key={sample.sampleUri || i} sample={sample} />
        ))}
      </div>
    </div>
  );
}

function SampleSection({ sample }: { sample: SampleRecord }) {
  return (
    <div className="sample-section">
      {sample.sampleUri && (
        <div className="sample-section-field">
          <span className="sample-field-label">Sample URI</span>: <IriLink iri={sample.sampleUri}>{sample.sampleUri.split('#').pop()}</IriLink>
        </div>
      )}
      {sample.sampleId && (
        <div className="sample-section-field">
          <span className="sample-field-label">Sample ID</span>: {sample.sampleId}
        </div>
      )}
      {sample.date && (
        <div className="sample-section-field">
          <span className="sample-field-label">Date</span>: {sample.date}
        </div>
      )}
      {sample.sampleType && (
        <div className="sample-section-field">
          <span className="sample-field-label">Sample Type</span>: {sample.sampleType}
        </div>
      )}
      {sample.observations.length > 0 && (
        <table className="sample-obs-table">
          <thead>
            <tr>
              <th>Substance</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            {sample.observations.map((obs) => (
              <tr key={obs.substanceUri}>
                <td>{obs.substance}</td>
                <td>{obs.results.join(', ')} {obs.unit}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// The FRS registry id out of a facility IRI, e.g.
// http://w3id.org/fio/v1/epa-frs-data#d.FRS-Facility.110000344681 -> 110000344681.
//
// Matched strictly rather than by taking the last dot-separated segment. The
// graph also holds d.Record.<PROGRAM>.<id> entities under fio:ofIndustry whose
// trailing segment is a program id, not a registry id, and a loose split would
// build a confident link to the wrong FRS page. Those records carry no geometry
// so they never reach a popup today, but this is now the only link here and
// there is no second link to fall back to.
function frsRegistryId(uri: string): string | null {
  const match = uri.match(/#d\.FRS-Facility\.(\d+)$/);
  return match ? match[1] : null;
}

function frsUrl(registryId: string): string {
  return `https://frs-public.epa.gov/ords/frs_public2/fii_query_detail.disp_program_facility?p_registry_id=${registryId}`;
}

function extractIlWellId(uri: string): string | null {
  const match = uri.match(/ISGS-Well\.(\d{12})/);
  return match ? match[1] : null;
}

export function MapPopupContent({ feature, isOpen = true }: MapPopupProps) {
  const props = feature.properties;

  if (props.type === 'sample') {
    return <SamplePopup feature={feature} isOpen={isOpen} />;
  }

  if (props.type === 'facility') {
    // EPA FRS is the only link in this popup, by request: the w3id.org/fio IRIs
    // resolve to raw ontology terms, which is not what someone clicking a
    // facility in a map popup is after. The facility name carries the link and
    // the NAICS code is plain text.
    const registryId = frsRegistryId(feature.id);
    const label = `${props.name || 'Facility'}${registryId ? ` (${registryId})` : ''}`;
    // Every code the facility came back with; a feature shaped before codes
    // were combined carries only the one in its properties.
    const industries =
      feature.industries ??
      (props.industryCode ? [{ code: String(props.industryCode), name: String(props.industryName || '') }] : []);
    return (
      <div className="map-popup">
        <table className="popup-table">
          <tbody>
            <tr>
              <td className="popup-label">Facility</td>
              <td>
                {registryId ? (
                  <a href={frsUrl(registryId)} target="_blank" rel="noopener noreferrer">
                    {label}
                  </a>
                ) : (
                  label
                )}
              </td>
            </tr>
            <tr>
              <td className="popup-label">Industry</td>
              <td>
                {industries.length === 0 && UNKNOWN_INDUSTRY}
                {industries.map((industry) => (
                  <div key={industry.code}>
                    <span>{industry.name || 'Industry'} (NAICS {industry.code.split('-').pop()})</span>
                    <PfasUseLine code={industry.code} />
                  </div>
                ))}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    );
  }

  if (props.type === 'waterBody') {
    return (
      <div className="map-popup">
        <table className="popup-table">
          <tbody>
            <tr>
              <td className="popup-label">Name</td>
              <td>{props.name || 'Surface Water Body'}</td>
            </tr>
            {props.ftype && (
              <tr>
                <td className="popup-label">Type</td>
                <td>{props.ftype}</td>
              </tr>
            )}
            {props.comid && (
              <tr>
                <td className="popup-label">COMID</td>
                <td>{props.comid}</td>
              </tr>
            )}
            {props.reachcode && (
              <tr>
                <td className="popup-label">Reach code</td>
                <td>{props.reachcode}</td>
              </tr>
            )}
            {props.fcode && (
              <tr>
                <td className="popup-label">FCODE</td>
                <td>{props.fcode}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    );
  }

  if (props.type === 'well') {
    const ilId = extractIlWellId(feature.id);
    return (
      <div className="map-popup">
        <table className="popup-table">
          <tbody>
            <tr>
              <td className="popup-label">Name</td>
              <td>{props.name || 'Well'}</td>
            </tr>
            {props.wellType && (
              <tr>
                <td className="popup-label">Type</td>
                <td>{props.wellType}</td>
              </tr>
            )}
            {props.wellUse && (
              <tr>
                <td className="popup-label">Use</td>
                <td>{props.wellUse}</td>
              </tr>
            )}
            {props.purpose && (
              <tr>
                <td className="popup-label">Purpose</td>
                <td>{props.purpose}</td>
              </tr>
            )}
            {props.owner && (
              <tr>
                <td className="popup-label">Owner</td>
                <td>{props.owner}</td>
              </tr>
            )}
            {props.depth && (
              <tr>
                <td className="popup-label">Depth</td>
                <td>{props.depth} ft</td>
              </tr>
            )}
            {props.overburden && (
              <tr>
                <td className="popup-label">Overburden</td>
                <td>{props.overburden} ft</td>
              </tr>
            )}
            {props.wellYield && (
              <tr>
                <td className="popup-label">Yield</td>
                <td>{props.wellYield}</td>
              </tr>
            )}
            {ilId && (
              <tr>
                <td className="popup-label">Details</td>
                <td>
                  <a href={`https://data.prairie.illinois.edu/GEOPROD/water_summary.aspx?api10=${ilId.slice(0, 10)}&wo=${ilId.slice(10)}`}
                    target="_blank" rel="noopener noreferrer">Data Summary Sheet</a>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    );
  }

  if (props.type === 'stream') {
    return (
      <div className="map-popup">
        <table className="popup-table">
          <tbody>
            <tr>
              <td className="popup-label">Name</td>
              <td>{props.name || 'Stream'}</td>
            </tr>
            {props.flowType && (
              <tr>
                <td className="popup-label">Type</td>
                <td>{props.flowType}</td>
              </tr>
            )}
            {props.pathLength && (
              <tr>
                <td className="popup-label">Flow distance</td>
                <td>{Number(props.pathLength).toFixed(1)} km</td>
              </tr>
            )}
            {feature.id && (
              <tr>
                <td className="popup-label">Flowline</td>
                <td><IriLink iri={feature.id}>{feature.id}</IriLink></td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    );
  }

  if (props.type === 'linkAquifer') {
    return (
      <div className="map-popup">
        <table className="popup-table">
          <tbody>
            <tr>
              <td className="popup-label">Aquifer</td>
              <td>{props.name || 'Aquifer'}</td>
            </tr>
            {props.aquiferType && (
              <tr>
                <td className="popup-label">Type</td>
                <td>{props.aquiferType}</td>
              </tr>
            )}
            <tr>
              <td colSpan={2}>{props.links}</td>
            </tr>
          </tbody>
        </table>
      </div>
    );
  }

  if (props.type === 'regionBoundary') {
    return (
      <div className="map-popup">
        <table className="popup-table">
          <tbody>
            <tr>
              <td className="popup-label">Name</td>
              <td>{props.name || 'Region'}</td>
            </tr>
          </tbody>
        </table>
      </div>
    );
  }

  return null;
}
