import type { CsvFile } from '../../engine/export/csv';

// Hands one CSV to the browser as a download (the CSV itself is built in
// engine/export/csv.ts).
export function downloadCsv(file: CsvFile): void {
  const url = URL.createObjectURL(new Blob([file.text], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = file.filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
