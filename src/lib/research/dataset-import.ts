import { parseWinGoPeriod, normalizeColorTokens, detectOutcomeConflict, type ValidatedOutcomeRecord } from '@/lib/live-ingestion';
import { colorOfDigit, sizeOf } from '@/lib/models/types';

export type ImportFormat = 'csv' | 'jsonl';
export interface ApprovedHistoricalExport { sha256: string; sourceUrl: string; verification: string }
// Only independently reviewed, authorized exports may be added here. An upload is not proof of authenticity.
export const approvedHistoricalExports: ApprovedHistoricalExport[] = [];
export const IMPORT_MAX_BYTES = 8 * 1024 * 1024;
export const IMPORT_MAX_ROWS = 25000;

function csvRows(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let field = ''; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') { if (quoted && text[i + 1] === '"') { field += '"'; i++; } else quoted = !quoted; }
    else if (!quoted && c === ',') { row.push(field); field = ''; }
    else if (!quoted && (c === '\n' || c === '\r')) {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); if (row.some(v => v.trim())) rows.push(row); row = []; field = '';
    } else field += c ?? '';
  }
  if (quoted) throw new Error('Unclosed CSV quotation');
  row.push(field); if (row.some(v => v.trim())) rows.push(row);
  return rows;
}
function value(row: Record<string, unknown>, keys: string[]) {
  for (const key of keys) if (row[key] !== undefined) return row[key];
  return undefined;
}
export function parseHistoricalDataset(text: string, format: ImportFormat) {
  if (new TextEncoder().encode(text).length > IMPORT_MAX_BYTES) throw new Error('File exceeds 8 MB');
  const clean = text.replace(/^\uFEFF/, '');
  let rows: unknown[];
  if (format === 'jsonl') rows = clean.split(/\r?\n/).filter(l => l.trim()).map((l, i) => {
    try { return JSON.parse(l) as unknown; } catch { throw new Error(`Invalid JSON on line ${i + 1}`); }
  });
  else {
    const parsed = csvRows(clean); const headers = parsed.shift()?.map(h => h.trim()) ?? [];
    if (new Set(headers).size !== headers.length) throw new Error('Duplicate CSV headers');
    rows = parsed.map(r => { if (r.length !== headers.length) throw new Error('CSV column count mismatch'); return Object.fromEntries(headers.map((h, i) => [h, r[i]])); });
  }
  if (!rows.length || rows.length > IMPORT_MAX_ROWS) throw new Error('Expected 1–25,000 records');
  const records: ValidatedOutcomeRecord[] = []; const issues: string[] = []; const seen = new Map<string, ValidatedOutcomeRecord>(); let duplicates = 0;
  rows.forEach((raw, i) => {
    try {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Expected a record object');
      const row = raw as Record<string, unknown>;
      const period = String(value(row, ['period_number', 'period', 'issueNumber', 'issue_number']) ?? '').trim();
      const p = parseWinGoPeriod(period); if (!p) throw new Error('Invalid period');
      const digitValue = value(row, ['result_number', 'digit', 'number']);
      if (!/^\d$/.test(String(digitValue ?? ''))) throw new Error('Digit must be 0–9');
      const digit = Number(digitValue);
      const timestamp = String(value(row, ['drawn_at', 'timestamp', 'draw_time_utc']) ?? '');
      if (!/(Z|[+-]\d{2}:\d{2})$/.test(timestamp) || Date.parse(timestamp) !== p.endTimeMs) throw new Error('Draw timestamp must match period completion with an explicit timezone');
      const size = String(value(row, ['size', 'big_small']) ?? '').toLowerCase();
      const color = String(value(row, ['color']) ?? '');
      if (size !== sizeOf(digit)) throw new Error('Size does not match digit');
      if (normalizeColorTokens(color) !== normalizeColorTokens(colorOfDigit(digit))) throw new Error('Color does not match digit');
      const rec: ValidatedOutcomeRecord = { period_number: period, result_number: digit, size: sizeOf(digit), color: colorOfDigit(digit), drawn_at: p.endTimeIso, drawn_at_ms: p.endTimeMs };
      const old = seen.get(period);
      if (old) { if (detectOutcomeConflict(old, rec).isConflict) throw new Error('Conflicting duplicate period'); duplicates++; }
      else { seen.set(period, rec); records.push(rec); }
    } catch (e) { if (issues.length < 50) issues.push(`Row ${i + 1}: ${e instanceof Error ? e.message : 'Invalid record'}`); }
  });
  records.sort((a, b) => a.drawn_at_ms - b.drawn_at_ms);
  return { records, issues, duplicates, rowCount: rows.length };
}
export function historicalGapCount(lastArchive: string, firstLive: string, stored: string[]) {
  const a = parseWinGoPeriod(lastArchive); const b = parseWinGoPeriod(firstLive);
  if (!a || !b || b.slotIndex <= a.slotIndex) throw new Error('Invalid gap boundaries');
  const original = b.slotIndex - a.slotIndex - 1;
  const recovered = new Set(stored.filter(p => p > lastArchive && p < firstLive && parseWinGoPeriod(p))).size;
  return { original, recovered, remaining: Math.max(0, original - recovered) };
}
export function exportIsApproved(hash: string) { return approvedHistoricalExports.find(e => e.sha256 === hash); }
