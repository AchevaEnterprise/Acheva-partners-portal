/**
 * Dates are day first and hand-formatted, never the runtime's locale: a
 * US-configured laptop would otherwise print 09/17/2026, and 05/06/2026
 * would be a different day depending on who is looking.
 */
const pad = (n: number) => String(n).padStart(2, '0');

const valid = (value: string | Date | null | undefined): Date | null => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

/** "21/12/2026" */
export function formatDate(value: string | Date | null | undefined): string {
  const date = valid(value);
  return date ? `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}` : '';
}

/** "21/12/2026, 14:05" */
export function formatDateTime(value: string | Date | null | undefined): string {
  const date = valid(value);
  return date ? `${formatDate(date)}, ${pad(date.getHours())}:${pad(date.getMinutes())}` : '';
}

/** "1,250" */
export function formatCount(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '0';
  return String(Math.trunc(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** "120 KB", "1.4 MB" */
export function formatBytes(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
