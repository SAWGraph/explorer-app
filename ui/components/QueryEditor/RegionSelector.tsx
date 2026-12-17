import type { EntityType, RegionFilter } from '../../../engine/types/query';
import { ALL_US_STATES, AVAILABLE_STATE_FIPS } from '../../../engine/constants/regions';
import { townPickBlocker } from '../../../engine/towns';
import { stateHasWells } from '../../../engine/constants/wellClassifications';
import { useCounties, useTowns } from '../../hooks/useDiscoveryQueries';
import { FlatSelect } from './FlatSelect/FlatSelect';

interface RegionSelectorProps {
  value?: RegionFilter;
  onChange: (region: RegionFilter) => void;
  entityType?: EntityType;
}

export function RegionSelector({ value, onChange, entityType }: RegionSelectorProps) {
  const { data: counties = [], isLoading: countiesLoading } = useCounties(value?.stateCode);
  const countyCodes = value?.countyCodes ?? [];
  // Why this block cannot take a town (no town links for its type, or too few
  // sample points linked in its state), or null when it can.
  const townBlocker = entityType ? townPickBlocker(entityType, value?.stateCode) : null;
  const { data: towns = [], isLoading: townsLoading } = useTowns(townBlocker ? [] : countyCodes);

  // The info icon next to Type explains why Wells greys out the other states.
  const stateOptions = ALL_US_STATES.map((s) => ({
    value: s.fips,
    label: `${s.name} (${s.abbreviation})`,
    disabled: !AVAILABLE_STATE_FIPS.has(s.fips) || (entityType === 'wells' && !stateHasWells(s.fips)),
  }));

  const countyOptions = counties.map((c) => ({
    value: c.code,
    label: c.name,
  }));

  // Grouped by county; the county's own label names the group.
  const countyName = (code: string) =>
    value?.countyLabels?.[code] ?? counties.find((c) => c.code === code)?.name ?? code;
  const townOptions = towns.map((t) => ({ value: t.code, label: t.name, group: countyName(t.countyCode) }));

  return (
    <div className="region-selector">
      <div className="region-field">
        <label>State:</label>
        <FlatSelect
          options={stateOptions}
          selectedValues={value?.stateCode ? [value.stateCode] : []}
          onChange={(vals) =>
            onChange({
              ...value,
              stateCode: vals[0],
              countyCodes: undefined,
              countyLabels: undefined,
              townCodes: undefined,
              townLabels: undefined,
            })
          }
          isMulti={false}
          placeholder="Select state..."
        />
      </div>

      {value?.stateCode && (
        <div className="region-field">
          <label>County:</label>
          <FlatSelect
            options={countyOptions}
            selectedValues={value?.countyCodes ?? []}
            onChange={(vals) => {
              const labels: Record<string, string> = {};
              for (const c of counties) {
                if (vals.includes(c.code)) labels[c.code] = c.name;
              }
              // A town goes with its county: its geoId starts with the
              // county's FIPS code (2300902865 is in Hancock, 23009).
              const keptTowns = (value?.townCodes ?? []).filter((t) => vals.includes(t.slice(0, 5)));
              onChange({
                ...value,
                countyCodes: vals,
                countyLabels: vals.length ? labels : undefined,
                ...townFields(keptTowns, value?.townLabels),
              });
            }}
            isMulti={true}
            isLoading={countiesLoading}
            placeholder="All counties..."
          />
        </div>
      )}

      {countyCodes.length > 0 && (
        <div className="region-field">
          <label>Town:</label>
          <FlatSelect
            options={townOptions}
            selectedValues={townBlocker ? [] : (value?.townCodes ?? [])}
            onChange={(vals) => {
              const labels: Record<string, string> = {};
              for (const t of towns) if (vals.includes(t.code)) labels[t.code] = t.name;
              onChange({ ...value, ...townFields(vals, labels) });
            }}
            isMulti={true}
            isLoading={!townBlocker && townsLoading}
            disabled={Boolean(townBlocker)}
            placeholder={townBlocker ? 'Not available' : 'All towns...'}
          />
          {townBlocker && <p className="region-field-note">{townBlocker}</p>}
        </div>
      )}
    </div>
  );
}

// The town fields for `codes`, with their labels; both cleared when empty.
function townFields(codes: string[], labels?: Record<string, string>): Pick<RegionFilter, 'townCodes' | 'townLabels'> {
  if (!codes.length) return { townCodes: undefined, townLabels: undefined };
  const kept: Record<string, string> = {};
  for (const c of codes) if (labels?.[c]) kept[c] = labels[c];
  return { townCodes: codes, townLabels: kept };
}
