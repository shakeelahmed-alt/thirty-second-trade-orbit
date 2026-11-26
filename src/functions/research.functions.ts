import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { countMetrics, type PredictionEvidence } from "@/lib/research/metrics";

export const getResearchEvidence = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const sb = context.supabase;
    const [op, admin] = await Promise.all([
      sb.rpc("has_role", { _user_id: context.userId, _role: "operator" }),
      sb.rpc("has_role", { _user_id: context.userId, _role: "admin" }),
    ]);
    if (!op.data && !admin.data) throw new Error("Operator access required.");
    const day = new Date().toISOString().slice(0, 10) + "T00:00:00Z";
    const month = new Date().toISOString().slice(0, 7) + "-01T00:00:00Z";
    const [
      models,
      reports,
      count,
      first,
      last,
      logs,
      scheduledDay,
      scheduledMonth,
      scheduledTotal,
      accounts,
      executionsCount,
      runtimeStates,
    ] = await Promise.all([
      sb
        .from("model_configs")
        .select(
          "model_id,display_name,family,status,cumulative_hits,cumulative_bets,cumulative_abstains,watermark_period,updated_at",
        ),
      sb.from("eval_reports").select("*").order("created_at", { ascending: false }),
      sb.from("predictions").select("id", { count: "exact", head: true }),
      sb.from("draws").select("period_number,drawn_at").order("period_number").limit(1),
      sb
        .from("draws")
        .select("period_number,drawn_at")
        .order("period_number", { ascending: false })
        .limit(1),
      sb
        .from("data_ingestion_logs")
        .select(
          "id,synced_at,trigger_source,connection_status,latency_ms,inserted_count,duplicate_count,conflict_count,rejected_count,error_message",
        )
        .order("synced_at", { ascending: false })
        .limit(30),
      sb
        .from("data_ingestion_logs")
        .select("id", { count: "exact", head: true })
        .eq("trigger_source", "scheduled_tick")
        .gte("synced_at", day),
      sb
        .from("data_ingestion_logs")
        .select("id", { count: "exact", head: true })
        .eq("trigger_source", "scheduled_tick")
        .gte("synced_at", month),
      sb
        .from("data_ingestion_logs")
        .select("id", { count: "exact", head: true })
        .eq("trigger_source", "scheduled_tick"),
      sb
        .from("betting_accounts")
        .select("account_id,label,model_id,game_code,dry_run,live,is_demo")
        .order("created_at", { ascending: false })
        .limit(10),
      sb.from("bet_executions").select("id", { count: "exact", head: true }),
      sb
        .from("model_runtime_states")
        .select(
          "model_id,family,state_mode,run_mode,baseline_watermark_period,baseline_updates_count,runtime_watermark_period,experimental_updates_count,gap_halts_count,duplicate_skips_count,last_gap_boundary,initialized_at,updated_at",
        )
        .order("model_id", { ascending: true }),
    ]);
    for (const res of [
      models,
      reports,
      count,
      first,
      last,
      logs,
      scheduledDay,
      scheduledMonth,
      scheduledTotal,
      accounts,
      executionsCount,
      runtimeStates,
    ])
      if (res.error) throw new Error(res.error.message);
    const predictions: PredictionEvidence[] = [];
    // Read-only keyset pagination: no silently truncated research sample.
    let cursor: string | null = null;
    for (;;) {
      let q = sb
        .from("predictions")
        .select(
          "id,model_id,run_mode,period_number,issued_at_utc,data_through_period,predicted_size,candidate_size,actual_number,actual_size,hit,abstained,resolved_at_utc,confidence,p_big,p_small,edge,agreement,votes",
        )
        .order("id")
        .limit(1000);
      if (cursor) q = q.gt("id", cursor);
      const page = await q;
      if (page.error) throw new Error(page.error.message);
      const rows = page.data ?? [];
      predictions.push(...rows);
      if (rows.length < 1000) break;
      const tail = rows.at(-1);
      if (!tail) break;
      cursor = tail.id;
    }
    // Match unresolved/missing-actual predictions and recent predicted periods against
    // authoritative persisted draws by exact period_number.
    const recentPeriods = [
      ...new Set(
        [...predictions]
          .sort((a, b) => b.period_number.localeCompare(a.period_number))
          .map((p) => p.period_number),
      ),
    ].slice(0, 100);
    const lookupPeriods = [
      ...new Set([
        ...predictions
          .filter((p) => !p.actual_size || p.actual_number === null || !p.resolved_at_utc)
          .map((p) => p.period_number),
        ...recentPeriods,
      ]),
    ];
    const matchedDraws: Record<
      string,
      { result_number: number; size: string; color: string; drawn_at: string | null }
    > = {};
    for (let i = 0; i < lookupPeriods.length; i += 200) {
      const batch = lookupPeriods.slice(i, i + 200);
      const drawPage = await sb
        .from("draws")
        .select("period_number,result_number,size,color,drawn_at")
        .eq("game", "wingo")
        .eq("interval", "30s")
        .in("period_number", batch);
      if (drawPage.error) throw new Error(drawPage.error.message);
      for (const d of drawPage.data ?? []) {
        matchedDraws[d.period_number] = {
          result_number: d.result_number,
          size: d.size,
          color: d.color,
          drawn_at: d.drawn_at,
        };
      }
    }
    return {
      authorized: true as const,
      models: (models.data ?? []).map((m) => ({
        ...m,
        ...countMetrics(m.cumulative_hits, m.cumulative_bets, m.cumulative_abstains),
      })),
      reports: reports.data ?? [],
      predictions,
      matchedDraws,
      totalPredictions: count.count ?? 0,
      basantStatus: {
        accounts: accounts.data ?? [],
        executionCount: executionsCount.count ?? 0,
      },
      recentIngestionLogs: logs.data ?? [],
      scheduledDay: scheduledDay.count ?? 0,
      scheduledMonth: scheduledMonth.count ?? 0,
      scheduledTotal: scheduledTotal.count ?? 0,
      firstDraw: first.data?.[0] ?? null,
      lastDraw: last.data?.[0] ?? null,
      runtimeStates: runtimeStates.data ?? [],
    };
  });
