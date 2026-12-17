import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';

export interface FlatSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  group?: string;
  info?: React.ReactNode; // after the label, e.g. an InfoTip saying why the option is disabled
}

interface FlatSelectProps {
  options: FlatSelectOption[];
  selectedValues: string[];
  onChange: (values: string[]) => void;
  isMulti?: boolean;
  placeholder?: string;
  isLoading?: boolean;
  isClearable?: boolean;
  searchable?: boolean;
  // Greyed out and closed: nothing can be picked (the Town field for a type
  // with no town links).
  disabled?: boolean;
}

interface RenderEntry {
  header?: string;
  option?: FlatSelectOption;
}

// Flat list unless options carry `group`. Groups keep first-appearance order
// (options arrive pre-sorted), with "Other" pushed last.
function groupedForRender(options: FlatSelectOption[]): RenderEntry[] {
  if (!options.some((o) => o.group)) return options.map((option) => ({ option }));
  const groups = new Map<string, FlatSelectOption[]>();
  for (const o of options) {
    const g = o.group || 'Other';
    (groups.get(g) ?? groups.set(g, []).get(g)!).push(o);
  }
  const order = [...groups.keys()].sort((a, b) =>
    a === 'Other' ? 1 : b === 'Other' ? -1 : 0,
  );
  const out: RenderEntry[] = [];
  for (const g of order) {
    out.push({ header: g });
    for (const option of groups.get(g)!) out.push({ option });
  }
  return out;
}

interface DropdownPosition {
  top: number;
  left: number;
  width: number;
  direction: 'down' | 'up';
}

export function FlatSelect({
  options,
  selectedValues,
  onChange,
  isMulti = true,
  placeholder = 'Select...',
  isLoading = false,
  isClearable = true,
  searchable = true,
  disabled = false,
}: FlatSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [resizeTick, setResizeTick] = useState(0);
  const [query, setQuery] = useState('');

  const triggerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const selectedSet = useMemo(() => new Set(selectedValues), [selectedValues]);

  // Compute position as derived data
  const position: DropdownPosition | null = useMemo(() => {
    if (!isOpen || !triggerRef.current) return null;
    const rect = triggerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const direction: 'down' | 'up' = spaceBelow < 250 ? 'up' : 'down';
    return {
      top: direction === 'down' ? rect.bottom + 2 : rect.top - 2,
      left: rect.left,
      width: rect.width,
      direction,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, resizeTick]);

  // Reposition on window resize
  useEffect(() => {
    if (!isOpen) return;
    const handleResize = () => setResizeTick((t) => t + 1);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [isOpen]);

  // Close on click outside
  useEffect(() => {
    if (!isOpen) return;
    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        dropdownRef.current?.contains(target)
      )
        return;
      setIsOpen(false);
    };
    document.addEventListener('mousedown', handleMouseDown);
    return () => document.removeEventListener('mousedown', handleMouseDown);
  }, [isOpen]);

  // Close on Escape (capture phase to prevent modal from also closing)
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [isOpen]);

  // Focus search on open, clear query on close
  useEffect(() => {
    if (isOpen) {
      searchRef.current?.focus();
    } else {
      setQuery('');
    }
  }, [isOpen]);

  // Close on modal scroll
  useEffect(() => {
    if (!isOpen) return;
    const modalBody = triggerRef.current?.closest('.modal-body');
    if (!modalBody) return;
    const handleScroll = () => setIsOpen(false);
    modalBody.addEventListener('scroll', handleScroll);
    return () => modalBody.removeEventListener('scroll', handleScroll);
  }, [isOpen]);

  const handleToggleOption = useCallback(
    (value: string, disabled?: boolean) => {
      if (disabled) return;
      if (isMulti) {
        const next = new Set(selectedSet);
        if (next.has(value)) {
          next.delete(value);
        } else {
          next.add(value);
        }
        onChange(Array.from(next));
        setQuery('');
        searchRef.current?.focus();
      } else {
        onChange([value]);
        setIsOpen(false);
      }
    },
    [isMulti, selectedSet, onChange]
  );

  const handleRemoveChip = useCallback(
    (value: string) => {
      onChange(selectedValues.filter((v) => v !== value));
    },
    [selectedValues, onChange]
  );

  const handleClearAll = useCallback(() => {
    onChange([]);
  }, [onChange]);

  const chips = useMemo(() => {
    return options.filter((o) => selectedSet.has(o.value));
  }, [options, selectedSet]);

  const hasValue = chips.length > 0;

  const dropdownStyle: React.CSSProperties | undefined = position
    ? {
        position: 'fixed',
        left: position.left,
        // A narrow trigger (Type) lets the menu grow to fit its labels; a wide
        // one keeps the menu at exactly its own width.
        // ponytail: fixed 280px ceiling, measure labels if a narrow menu needs more.
        minWidth: position.width,
        maxWidth: Math.max(position.width, 280),
        zIndex: 1100,
        ...(position.direction === 'down'
          ? { top: position.top }
          : { bottom: window.innerHeight - position.top }),
      }
    : undefined;

  return (
    <div className="hs-container" ref={triggerRef}>
      <div
        className={`hs-control ${isOpen ? 'hs-control--focused' : ''} ${disabled ? 'hs-control--disabled' : ''}`}
        onClick={() => !disabled && setIsOpen((o) => !o)}
        aria-disabled={disabled || undefined}
      >
        <div className="hs-value-container">
          {!hasValue && !query && <span className="hs-placeholder">{placeholder}</span>}
          {chips.map((chip) => (
            <span key={chip.value} className="hs-chip">
              <span className="hs-chip-label">{chip.label}</span>
              {(isMulti || isClearable) && (
                <button
                  className="hs-chip-remove"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRemoveChip(chip.value);
                  }}
                  type="button"
                >
                  &times;
                </button>
              )}
            </span>
          ))}
          {searchable && (
            <input
              ref={searchRef}
              type="text"
              className="hs-inline-search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (!isOpen) setIsOpen(true);
              }}
              onFocus={() => setIsOpen(true)}
              onClick={(e) => e.stopPropagation()}
            />
          )}
        </div>
        <div className="hs-indicators">
          {hasValue && isClearable && (
            <button
              className="hs-clear"
              onClick={(e) => {
                e.stopPropagation();
                handleClearAll();
              }}
              type="button"
            >
              &times;
            </button>
          )}
          <span className="hs-separator" />
          <span className="hs-dropdown-arrow">
            <svg width="16" height="16" viewBox="0 0 20 20">
              <path d="M4.516 7.548c.436-.446 1.043-.481 1.576 0L10 11.295l3.908-3.747c.533-.481 1.141-.446 1.574 0 .436.445.408 1.197 0 1.615l-4.695 4.502c-.217.223-.502.335-.787.335s-.57-.112-.789-.335L4.516 9.163c-.408-.418-.436-1.17 0-1.615z" fill="currentColor" />
            </svg>
          </span>
        </div>
      </div>

      {isOpen &&
        createPortal(
          <div
            className="hs-dropdown"
            ref={dropdownRef}
            style={dropdownStyle}
          >
            {(() => {
              const q = query.trim().toLowerCase();
              const filtered = q
                ? options.filter((o) => o.label.toLowerCase().includes(q))
                : options;
              if (isLoading) return <div className="hs-loading">Loading…</div>;
              if (options.length === 0) return <div className="hs-empty">No options available</div>;
              if (filtered.length === 0) return <div className="hs-empty">No matches</div>;
              const selectable = filtered.filter((o) => !o.disabled);
              const allSelected =
                selectable.length > 0 && selectable.every((o) => selectedSet.has(o.value));
              const handleSelectAll = () => {
                const next = new Set(selectedSet);
                if (allSelected) {
                  for (const o of selectable) next.delete(o.value);
                } else {
                  for (const o of selectable) next.add(o.value);
                }
                onChange(Array.from(next));
                setQuery('');
                searchRef.current?.focus();
              };
              return (
                <>
                  {isMulti && (
                    <div
                      className="hs-flat-option hs-select-all"
                      onClick={handleSelectAll}
                    >
                      <input
                        type="checkbox"
                        className="hs-tree-checkbox"
                        checked={allSelected}
                        onChange={handleSelectAll}
                        onClick={(e) => e.stopPropagation()}
                      />
                      <span>{allSelected ? 'Deselect all' : 'Select all'} ({selectable.length.toLocaleString()})</span>
                    </div>
                  )}
                  {groupedForRender(filtered).map((entry) =>
                entry.header ? (
                  <div key={`__grp_${entry.header}`} className="hs-group-header">
                    {entry.header}
                  </div>
                ) : (
                  (() => {
                    const option = entry.option!;
                    const isSelected = selectedSet.has(option.value);
                    const isDisabled = option.disabled === true;
                    return (
                      <div
                        key={option.value}
                        className={`hs-flat-option${isSelected ? ' hs-flat-option--selected' : ''}${isDisabled ? ' hs-flat-option--disabled' : ''}`}
                        onClick={() => handleToggleOption(option.value, isDisabled)}
                      >
                        {isMulti && (
                          <input
                            type="checkbox"
                            className="hs-tree-checkbox"
                            checked={isSelected}
                            disabled={isDisabled}
                            onChange={() => handleToggleOption(option.value, isDisabled)}
                            onClick={(e) => e.stopPropagation()}
                          />
                        )}
                        <span>{option.label}</span>
                        {option.info}
                      </div>
                    );
                  })()
                )
              )}
                </>
              );
            })()}
          </div>,
          document.body
        )}
    </div>
  );
}
