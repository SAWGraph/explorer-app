import { useState, useRef, useEffect } from 'react';
import { exportMapAsJpg } from '../../utils/exportMap';
import { downloadCsv } from '../../utils/exportCsv';
import { useQueryStore } from '../../store/queryStore';
import { buildCsvExports, csvLabel } from '../../../engine/export/csv';

export function ExportDropdown() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const question = useQueryStore((s) => s.question);
  const result = useQueryStore((s) => s.pipelineResult);
  const provenance = useQueryStore((s) => s.resultProvenance);
  const isRunning = useQueryStore((s) => s.isRunning);
  // CSV needs a finished answer: nothing to write while running, or when the
  // run was empty or failed.
  const csvReady = !isRunning && result?.status === 'success';

  useEffect(() => {
    if (!open) return;
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [open]);

  const handleExportJpg = async () => {
    setOpen(false);
    await exportMapAsJpg();
  };

  // One file per block, block A then block C, the order of the question.
  const handleExportCsv = (index: 0 | 1) => {
    setOpen(false);
    if (result?.status !== 'success') return;
    const files = buildCsvExports(question, result, {
      now: new Date(),
      computedAt: provenance?.computedAt ?? null,
    });
    downloadCsv(files[index]);
  };

  return (
    <div className="export-dropdown" ref={ref}>
      <button className="btn-secondary" onClick={() => setOpen((v) => !v)}>
        Export
      </button>
      {open && (
        <div className="export-dropdown-menu">
          <button className="export-dropdown-item" onClick={handleExportJpg}>
            As JPG
          </button>
          {([0, 1] as const).map((i) => (
            <button
              key={i}
              className="export-dropdown-item"
              disabled={!csvReady}
              onClick={() => handleExportCsv(i)}
            >
              {csvLabel(question, i)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
