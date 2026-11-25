import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import {
  ARCHIVE_LAST_PERIOD,
  computeMissingPeriods,
  detectOutcomeConflict,
  DOCUMENTED_AUDIT_GAP_PERIODS,
  fetchPublicOutcomes,
  parseWinGoPeriod,
  type RejectedOutcomeItem,
} from "@/lib/live-ingestion";

export interface DatabaseGapSummary {
  totalStoredRecords: number;
  archiveRecordCount: number;
  liveIngestedRecordCount: number;
  firstLivePeriod: string | null;
  latestDbDraw: {
    period_number: string;
    result_number: number;
    size: "big" | "small";
    color: string;
    drawn_at: string | null;
    source: string;
  } | null;
  historicalGapCount: number;
  liveGapCount: number;
  missingPeriodsTotal: number;
  upstreamLagPeriods: number;
}

export interface IngestionConflict {
  period_number: string;
  reason: string;
}

export interface PublicIngestionRunResult {
  ok: boolean;
  connectionStatus: "connected" | "degraded" | "offline";
  endpointUsed: string;
  latencyMs: number;
  syncedAt: string;
  serviceTimeIso: string | null;
  fetchedCount: number;
  insertedCount: number;
  duplicateCount: number;
  conflictCount: number;
  rejectedCount: number;
  conflicts: IngestionConflict[];
  rejected: RejectedOutcomeItem[];
  latestPeriod: string | null;
  latestNumber: number | null;
  latestSize: "big" | "small" | null;
  latestColor: string | null;
  latestDrawnAt: string | null;
  gapSummary: DatabaseGapSummary;
  livePredictionSchedulingEnabled: false;
  realMoneyExecutionEnabled: false;
  modelSnapshotsPreserved: true;
  error: string | null;
}

export async function computeDatabaseGapSummary(
  sb: SupabaseClient<Database>,
  upstreamLatestPeriod: string | null,
): Promise<DatabaseGapSummary> {
  const [totalRes, archiveRes, liveCountRes, latestRes] = await Promise.all([
    sb.from("draws").select("id", { count: "exact", head: true }),
    sb.from("draws").select("id", { count: "exact", head: true }).eq("source", "archive_migration"),
    sb.from("draws").select("id", { count: "exact", head: true }).eq("source", "public_outcome_feed"),
    sb
      .from("draws")
      .select("period_number,result_number,size,color,drawn_at,source")
      .order("period_number", { ascending: false })
      .limit(1),
  ]);

  if (totalRes.error) throw new Error(totalRes.error.message);
  if (latestRes.error) throw new Error(latestRes.error.message);
  if (archiveRes.error) throw new Error(archiveRes.error.message);
  if (liveCountRes.error) throw new Error(liveCountRes.error.message);

  const latestRow = latestRes.data?.[0] ?? null;
  // Keyset pagination keeps gaps visible beyond the first 2,000 live records.
  const livePeriods: string[] = [];
  let cursor: string | null = null;
  while (true) {
    let query = sb.from("draws").select("period_number")
      .eq("source", "public_outcome_feed")
      .order("period_number", { ascending: true }).limit(1000);
    if (cursor) query = query.gt("period_number", cursor);
    const page = await query;
    if (page.error) throw new Error(page.error.message);
    const rows = page.data ?? [];
    livePeriods.push(...rows.map((row) => row.period_number));
    const last = rows[rows.length - 1]?.period_number;
    if (rows.length < 1000 || !last) break;
    cursor = last;
  }
  const firstLivePeriod = livePeriods[0] ?? null;

  let liveGapCount = 0;
  for (let i = 1; i < livePeriods.length; i++) {
    const previous = livePeriods[i - 1];
    const current = livePeriods[i];
    if (previous && current) liveGapCount += computeMissingPeriods(previous, current);
  }

  const anchorAfterArchive = firstLivePeriod ?? upstreamLatestPeriod;
  const historicalGapCount = anchorAfterArchive
    ? computeMissingPeriods(ARCHIVE_LAST_PERIOD, anchorAfterArchive)
    : DOCUMENTED_AUDIT_GAP_PERIODS;

  let upstreamLagPeriods = 0;
  if (upstreamLatestPeriod && latestRow) {
    const up = parseWinGoPeriod(upstreamLatestPeriod);
    const db = parseWinGoPeriod(latestRow.period_number);
    if (up && db && up.slotIndex > db.slotIndex) {
      upstreamLagPeriods = up.slotIndex - db.slotIndex;
    }
  }

  return {
    totalStoredRecords: totalRes.count ?? 0,
    archiveRecordCount: archiveRes.count ?? 0,
    liveIngestedRecordCount: liveCountRes.count ?? 0,
    firstLivePeriod,
    latestDbDraw: latestRow
      ? {
          period_number: latestRow.period_number,
          result_number: latestRow.result_number,
          size: latestRow.size === "big" ? "big" : "small",
          color: latestRow.color,
          drawn_at: latestRow.drawn_at,
          source: latestRow.source,
        }
      : null,
    historicalGapCount,
    liveGapCount,
    missingPeriodsTotal: historicalGapCount + liveGapCount,
    upstreamLagPeriods,
  };
}

/**
 * Executes read-only-models, append-only-draws public outcome ingestion.
 * Preserves all existing historical draws and trained model snapshots, prevents
 * duplicate overwrites or conflicting period mutations, and keeps live prediction
 * scheduling and real-money execution strictly disabled.
 */
export async function runPublicOutcomeIngestion(
  sb: SupabaseClient<Database>,
  opts: { triggerSource: string; drawBase?: string | undefined },
): Promise<PublicIngestionRunResult> {
  const syncedAt = new Date().toISOString();
  const fetchRes = await fetchPublicOutcomes(
    opts.drawBase ? { primaryBase: opts.drawBase } : undefined,
  );

  const newestFetched = fetchRes.records[fetchRes.records.length - 1] ?? null;

  if (!fetchRes.ok) {
    const gapSummary = await computeDatabaseGapSummary(sb, null);
    const { error: offlineLogError } = await sb.from("data_ingestion_logs").insert({
      synced_at: syncedAt,
      trigger_source: opts.triggerSource,
      connection_status: "offline",
      endpoint_used: fetchRes.endpointUsed,
      latency_ms: fetchRes.latencyMs,
      latest_period: gapSummary.latestDbDraw?.period_number ?? null,
      latest_number: gapSummary.latestDbDraw?.result_number ?? null,
      latest_size: gapSummary.latestDbDraw?.size ?? null,
      latest_color: gapSummary.latestDbDraw?.color ?? null,
      latest_drawn_at: gapSummary.latestDbDraw?.drawn_at ?? null,
      inserted_count: 0,
      duplicate_count: 0,
      conflict_count: 0,
      rejected_count: fetchRes.rejected.length,
      missing_periods_total: gapSummary.missingPeriodsTotal,
      historical_gap_count: gapSummary.historicalGapCount,
      live_gap_count: gapSummary.liveGapCount,
      total_stored_records: gapSummary.totalStoredRecords,
      conflicts_json: [] as Json,
      error_message: fetchRes.error,
    });
    if (offlineLogError) throw new Error(offlineLogError.message);

    return {
      ok: false,
      connectionStatus: "offline",
      endpointUsed: fetchRes.endpointUsed,
      latencyMs: fetchRes.latencyMs,
      syncedAt,
      serviceTimeIso: fetchRes.serviceTimeIso,
      fetchedCount: 0,
      insertedCount: 0,
      duplicateCount: 0,
      conflictCount: 0,
      rejectedCount: fetchRes.rejected.length,
      conflicts: [],
      rejected: fetchRes.rejected,
      latestPeriod: gapSummary.latestDbDraw?.period_number ?? null,
      latestNumber: gapSummary.latestDbDraw?.result_number ?? null,
      latestSize: gapSummary.latestDbDraw?.size ?? null,
      latestColor: gapSummary.latestDbDraw?.color ?? null,
      latestDrawnAt: gapSummary.latestDbDraw?.drawn_at ?? null,
      gapSummary,
      livePredictionSchedulingEnabled: false,
      realMoneyExecutionEnabled: false,
      modelSnapshotsPreserved: true,
      error: fetchRes.error,
    };
  }

  const periodNumbers = fetchRes.records.map((r) => r.period_number);
  const existingRes = await sb
    .from("draws")
    .select("period_number,result_number,size,color")
    .eq("game", "wingo")
    .eq("interval", "30s")
    .in("period_number", periodNumbers);
  if (existingRes.error) throw new Error(existingRes.error.message);

  const existingByPeriod = new Map(
    (existingRes.data ?? []).map((row) => [row.period_number, row]),
  );

  let insertedCount = 0;
  let duplicateCount = 0;
  const conflicts: IngestionConflict[] = [];

  for (const rec of fetchRes.records) {
    const existing = existingByPeriod.get(rec.period_number);
    if (existing) {
      const check = detectOutcomeConflict(existing, rec);
      if (check.isConflict) {
        conflicts.push({ period_number: rec.period_number, reason: check.reason ?? "Outcome conflict" });
      } else {
        duplicateCount++;
      }
      continue;
    }

    const { error: insErr } = await sb.from("draws").insert({
      game: "wingo",
      interval: "30s",
      period_number: rec.period_number,
      result_number: rec.result_number,
      size: rec.size,
      color: rec.color,
      source: "public_outcome_feed",
      drawn_at: rec.drawn_at,
    });

    if (!insErr) {
      insertedCount++;
      existingByPeriod.set(rec.period_number, {
        period_number: rec.period_number,
        result_number: rec.result_number,
        size: rec.size,
        color: rec.color,
      });
    } else if (insErr.code === "23505") {
      // Concurrent writer inserted this period first; re-read to verify no conflict
      const { data: raced, error: raceError } = await sb
        .from("draws")
        .select("period_number,result_number,size,color")
        .eq("game", "wingo")
        .eq("interval", "30s")
        .eq("period_number", rec.period_number)
        .maybeSingle();
      if (raceError) throw new Error(raceError.message);
      if (!raced) throw new Error(`Concurrent draw ${rec.period_number} could not be verified`);
      if (raced) {
        const check = detectOutcomeConflict(raced, rec);
        if (check.isConflict) {
          conflicts.push({ period_number: rec.period_number, reason: check.reason ?? "Concurrent conflict" });
        } else {
          duplicateCount++;
        }
      }
    } else {
      throw new Error(`Failed inserting draw ${rec.period_number}: ${insErr.message}`);
    }
  }

  const gapSummary = await computeDatabaseGapSummary(sb, newestFetched?.period_number ?? null);
  const finalStatus: "connected" | "degraded" | "offline" =
    conflicts.length > 0 ? "degraded" : fetchRes.connectionStatus;
  const latestDraw = gapSummary.latestDbDraw;

  const { error: logErr } = await sb.from("data_ingestion_logs").insert({
    synced_at: syncedAt,
    trigger_source: opts.triggerSource,
    connection_status: finalStatus,
    endpoint_used: fetchRes.endpointUsed,
    latency_ms: fetchRes.latencyMs,
    latest_period: latestDraw?.period_number ?? newestFetched?.period_number ?? null,
    latest_number: latestDraw?.result_number ?? newestFetched?.result_number ?? null,
    latest_size: latestDraw?.size ?? newestFetched?.size ?? null,
    latest_color: latestDraw?.color ?? newestFetched?.color ?? null,
    latest_drawn_at: latestDraw?.drawn_at ?? newestFetched?.drawn_at ?? null,
    inserted_count: insertedCount,
    duplicate_count: duplicateCount,
    conflict_count: conflicts.length,
    rejected_count: fetchRes.rejected.length,
    missing_periods_total: gapSummary.missingPeriodsTotal,
    historical_gap_count: gapSummary.historicalGapCount,
    live_gap_count: gapSummary.liveGapCount,
    total_stored_records: gapSummary.totalStoredRecords,
    conflicts_json: conflicts as unknown as Json,
    error_message: conflicts.length > 0 ? conflicts.map((c) => c.reason).join("; ") : null,
  });
  if (logErr) throw new Error(logErr.message);

  return {
    ok: conflicts.length === 0,
    connectionStatus: finalStatus,
    endpointUsed: fetchRes.endpointUsed,
    latencyMs: fetchRes.latencyMs,
    syncedAt,
    serviceTimeIso: fetchRes.serviceTimeIso,
    fetchedCount: fetchRes.records.length,
    insertedCount,
    duplicateCount,
    conflictCount: conflicts.length,
    rejectedCount: fetchRes.rejected.length,
    conflicts,
    rejected: fetchRes.rejected,
    latestPeriod: latestDraw?.period_number ?? null,
    latestNumber: latestDraw?.result_number ?? null,
    latestSize: latestDraw?.size ?? null,
    latestColor: latestDraw?.color ?? null,
    latestDrawnAt: latestDraw?.drawn_at ?? null,
    gapSummary,
    livePredictionSchedulingEnabled: false,
    realMoneyExecutionEnabled: false,
    modelSnapshotsPreserved: true,
    error: conflicts.length > 0 ? `${conflicts.length} conflicting outcome(s) detected and rejected` : null,
  };
}