import { countMetrics, prepareEvidence, type PredictionEvidence } from "@/lib/research/metrics";
import { parseWinGoPeriod } from "@/lib/live-ingestion";

// Presentation only: original models and their persisted cumulative snapshots are untouched.
export function paperStatusData(predictions: PredictionEvidence[], modelId?: string) {
  const seen = new Set<string>();
  const issued = predictions
    .filter((p) => p.run_mode === "paper_auto" && (!modelId || p.model_id === modelId))
    .sort((a, b) => a.issued_at_utc.localeCompare(b.issued_at_utc) || a.id.localeCompare(b.id))
    .filter((p) => {
      const key = `${p.model_id}:${p.period_number}`;
      if (seen.has(key)) return false;
      seen.add(key);
      const period = parseWinGoPeriod(p.period_number);
      return Boolean(period && p.data_through_period && p.data_through_period < p.period_number && Date.parse(p.issued_at_utc) < period.endTimeMs);
    });
  const resolved = prepareEvidence(issued).rows;
  const hits = resolved.filter((p) => !p.abstained && p.hit === true).length;
  const misses = resolved.filter((p) => !p.abstained && p.hit === false).length;
  const abstains = resolved.filter((p) => p.abstained).length;
  const pending = issued.filter((p) => !p.resolved_at_utc).length;
  // Start at the latest issued period; pending/invalid/abstained evidence breaks the streak.
  const sequence = [...issued].sort((a, b) => b.period_number.localeCompare(a.period_number));
  const latest = sequence[0];
  const eligibleIds = new Set(resolved.map((p) => p.id));
  let streak = 0;
  let lastTime: number | null = null;
  if (modelId && latest && eligibleIds.has(latest.id) && !latest.abstained && latest.hit !== null) {
    for (const p of sequence) {
      const time = parseWinGoPeriod(p.period_number)?.endTimeMs;
      if (time === undefined || !eligibleIds.has(p.id) || p.abstained || p.hit !== latest.hit || (lastTime !== null && lastTime - time !== 30000)) break;
      streak++;
      lastTime = time;
    }
  }
  const updatedAt = issued.flatMap((p) => [p.issued_at_utc, ...(p.resolved_at_utc ? [p.resolved_at_utc] : [])]).sort().at(-1) ?? null;
  return { ...countMetrics(hits, hits + misses, abstains), observed: resolved.length, pending, issued: issued.length, streak: streak ? `${streak} ${latest?.hit ? "HIT" : "MISS"}` : null, streakHit: latest?.hit ?? null, updatedAt };
}