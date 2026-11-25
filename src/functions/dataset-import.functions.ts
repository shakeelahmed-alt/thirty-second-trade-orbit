import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { ARCHIVE_LAST_PERIOD, detectOutcomeConflict } from '@/lib/live-ingestion';
import { parseHistoricalDataset, historicalGapCount, exportIsApproved, IMPORT_MAX_BYTES } from '@/lib/research/dataset-import';

export const historicalDatasetImport = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ text: z.string().max(IMPORT_MAX_BYTES), format: z.enum(['csv', 'jsonl']), commit: z.boolean().default(false) }))
  .handler(async ({ data, context }) => {
    const sb = context.supabase;
    const roles = await sb.from('user_roles').select('role').eq('user_id', context.userId);
    if (roles.error || !roles.data?.some(r => r.role === 'admin' || r.role === 'operator')) throw new Error('Operator access required');
    const parsed = parseHistoricalDataset(data.text, data.format);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data.text));
    const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
    const approved = exportIsApproved(hash);
    const first = await sb.from('draws').select('period_number').eq('source', 'public_outcome_feed').order('period_number').limit(1);
    if (first.error) throw new Error('Could not read historical boundary');
    const boundary = first.data?.[0]?.period_number;
    if (!boundary) throw new Error('Live boundary unavailable');
    const issues = [...parsed.issues]; const conflicts: string[] = []; let duplicates = parsed.duplicates; let inserted = 0;
    const eligible = parsed.records.filter(r => {
      if (r.period_number <= ARCHIVE_LAST_PERIOD || r.period_number >= boundary) { issues.push(`Outside historical recovery interval: ${r.period_number}`); return false; }
      return true;
    });
    const missing = [] as typeof eligible;
    for (let i = 0; i < eligible.length; i += 200) {
      const batch = eligible.slice(i, i + 200);
      const existing = await sb.from('draws').select('period_number,result_number,size,color').eq('game','wingo').eq('interval','30s').in('period_number', batch.map(r => r.period_number));
      if (existing.error) throw new Error('Could not verify existing outcomes');
      const map = new Map(existing.data.map(r => [r.period_number, r]));
      for (const r of batch) { const old = map.get(r.period_number); if (!old) missing.push(r); else if (detectOutcomeConflict(old, r).isConflict) conflicts.push(r.period_number); else duplicates++; }
    }
    if (data.commit) {
      if (!approved) throw new Error('Import blocked: this exact export has no independently verified source approval');
      if (issues.length || conflicts.length) throw new Error('Import blocked by validation errors or conflicting records');
      for (let i = 0; i < missing.length; i += 200) {
        const batch = missing.slice(i, i + 200);
        const result = await sb.from('draws').upsert(batch.map(r => ({ game:'wingo', interval:'30s', period_number:r.period_number, result_number:r.result_number, size:r.size, color:r.color, drawn_at:r.drawn_at, source:`historical_verified:${hash}` })), { onConflict:'game,interval,period_number', ignoreDuplicates:true }).select('period_number');
        if (result.error) throw new Error('Import interrupted; existing records preserved. Preview again before retrying.');
        inserted += result.data.length;
        // Read-back also catches conflicts introduced by concurrent writers; never overwrite.
        const readback = await sb.from('draws').select('period_number,result_number,size,color').eq('game','wingo').eq('interval','30s').in('period_number',batch.map(r => r.period_number));
        if (readback.error) throw new Error('Import read-back unavailable; preview before retrying');
        for (const r of batch) { const old = readback.data.find(v => v.period_number === r.period_number); if (!old || detectOutcomeConflict(old,r).isConflict) conflicts.push(r.period_number); }
      }
    }
    const stored: string[] = []; let cursor = ARCHIVE_LAST_PERIOD;
    while (true) {
      const page = await sb.from('draws').select('period_number').eq('game','wingo').eq('interval','30s').gt('period_number',cursor).lt('period_number',boundary).order('period_number').limit(1000);
      if (page.error) throw new Error('Gap calculation unavailable');
      stored.push(...page.data.map(r => r.period_number)); const last = page.data.at(-1)?.period_number;
      if (page.data.length < 1000 || !last) break; cursor = last;
    }
    const gap = historicalGapCount(ARCHIVE_LAST_PERIOD,boundary,stored);
    if (data.commit && approved) {
      const log = await sb.from('data_ingestion_logs').insert({ trigger_source:'historical_import', connection_status:conflicts.length ? 'degraded':'connected', endpoint_used:approved.sourceUrl, latency_ms:0, inserted_count:inserted, duplicate_count:duplicates, conflict_count:conflicts.length, historical_gap_count:gap.remaining, missing_periods_total:gap.remaining, conflicts_json:{ sha256:hash, verification:approved.verification, gap, conflicts }, error_message:conflicts.length ? 'Concurrent conflicts rejected' : null });
      if (log.error) throw new Error('Records preserved, but manifest log failed; preview before retrying');
    }
    return { hash, approved:Boolean(approved), source:approved?.sourceUrl ?? null, rowCount:parsed.rowCount, valid:eligible.length, candidates:missing.length, duplicates, conflicts, issues:issues.slice(0,50), inserted, gap, firstPeriod:eligible[0]?.period_number ?? null, lastPeriod:eligible.at(-1)?.period_number ?? null };
  });
