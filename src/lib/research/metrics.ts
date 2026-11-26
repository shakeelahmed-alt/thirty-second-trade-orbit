import { parseWinGoPeriod } from "@/lib/live-ingestion";
import { wilsonConfidenceInterval } from "@/lib/models/markov";

export const PKT_ZONE = "Asia/Karachi";
export function formatPkt(iso: string | null, compact = false): string {
  if (!iso || !Number.isFinite(Date.parse(iso))) return "—";
  return (
    new Intl.DateTimeFormat("en-GB", {
      timeZone: PKT_ZONE,
      day: "2-digit",
      month: "short",
      ...(compact ? {} : { year: "numeric" }),
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(new Date(iso)) + " PKT"
  );
}
export function pktDate(iso: string): string {
  return new Date(Date.parse(iso) + 5 * 3600000).toISOString().slice(0, 10);
}
export type Resolution = "hourly" | "daily" | "weekly" | "monthly";
export function timeBucket(iso: string, resolution: Resolution): string {
  const local = new Date(Date.parse(iso) + 5 * 3600000);
  if (resolution === "monthly") return local.toISOString().slice(0, 7);
  if (resolution === "hourly") return local.toISOString().slice(0, 13).replace("T", " ") + ":00";
  if (resolution === "weekly") local.setUTCDate(local.getUTCDate() - ((local.getUTCDay() + 6) % 7));
  return local.toISOString().slice(0, 10);
}
export function countMetrics(hits: number, bets: number, abstains: number) {
  return {
    hits,
    bets,
    incorrect: bets - hits,
    abstains,
    sampleSize: bets + abstains,
    accuracy: bets ? hits / bets : null,
    coverage: bets + abstains ? bets / (bets + abstains) : null,
    ci: bets ? wilsonConfidenceInterval(hits, bets) : null,
  };
}
export interface PredictionEvidence {
  id: string;
  model_id: string;
  run_mode: string;
  period_number: string;
  issued_at_utc: string;
  data_through_period: string | null;
  hit: boolean | null;
  abstained: boolean;
  resolved_at_utc: string | null;
  predicted_size?: string | null;
  candidate_size?: string | null;
  actual_number?: number | null;
  actual_size?: string | null;
  confidence?: number | null;
  p_big?: number | null;
  p_small?: number | null;
  edge?: number | null;
  agreement?: number | null;
  votes?: number | null;
}
export function eligiblePrediction(p: PredictionEvidence): boolean {
  const period = parseWinGoPeriod(p.period_number);
  return Boolean(
    period &&
    p.data_through_period &&
    p.data_through_period < p.period_number &&
    Date.parse(p.issued_at_utc) < period.endTimeMs &&
    p.resolved_at_utc &&
    (p.abstained || p.hit !== null),
  );
}
export function prepareEvidence(rows: PredictionEvidence[]) {
  const seen = new Set<string>();
  let excluded = 0,
    duplicates = 0;
  const eligible: PredictionEvidence[] = [];
  // Earliest issuance per model, mode, period; selection never uses the outcome.
  for (const p of [...rows].sort(
    (a, b) => a.issued_at_utc.localeCompare(b.issued_at_utc) || a.id.localeCompare(b.id),
  )) {
    const key = `${p.model_id}:${p.run_mode}:${p.period_number}`;
    if (seen.has(key)) {
      duplicates++;
      continue;
    }
    seen.add(key);
    if (!eligiblePrediction(p)) {
      excluded++;
      continue;
    }
    eligible.push(p);
  }
  return {
    rows: eligible.sort((a, b) => a.period_number.localeCompare(b.period_number)),
    excluded,
    duplicates,
  };
}
export function aggregateAccuracy(rows: PredictionEvidence[], resolution: Resolution) {
  const buckets = new Map<
    string,
    { label: string; hits: number; bets: number; abstains: number }
  >();
  for (const p of rows) {
    const period = parseWinGoPeriod(p.period_number);
    if (!period) continue;
    const label = timeBucket(period.endTimeIso, resolution);
    const b = buckets.get(label) ?? { label, hits: 0, bets: 0, abstains: 0 };
    if (p.abstained) b.abstains++;
    else {
      b.bets++;
      if (p.hit) b.hits++;
    }
    buckets.set(label, b);
  }
  return [...buckets.values()]
    .sort((a, b) => a.label.localeCompare(b.label))
    .map((b) => ({
      label: b.label,
      ...countMetrics(b.hits, b.bets, b.abstains),
      accuracyPct: b.bets ? (100 * b.hits) / b.bets : null,
    }));
}
export function analyzeStreaks(rows: PredictionEvidence[], window = 20) {
  const series = new Map<string, PredictionEvidence[]>();
  for (const p of rows) {
    const key = `${p.model_id}:${p.run_mode}`;
    const s = series.get(key) ?? [];
    s.push(p);
    series.set(key, s);
  }
  const distribution = new Map<number, { length: number; correct: number; incorrect: number }>();
  let longestCorrect = 0,
    longestIncorrect = 0,
    gapBreaks = 0;
  const rolling: { period: string; model: string; accuracyPct: number | null; n: number }[] = [];
  for (const [model, sequence] of series) {
    let lastTime: number | null = null,
      kind: boolean | null = null,
      length = 0;
    let recent: boolean[] = [];
    const flush = () => {
      if (!length || kind === null) return;
      const b = distribution.get(length) ?? { length, correct: 0, incorrect: 0 };
      if (kind) {
        b.correct++;
        longestCorrect = Math.max(longestCorrect, length);
      } else {
        b.incorrect++;
        longestIncorrect = Math.max(longestIncorrect, length);
      }
      distribution.set(length, b);
      length = 0;
    };
    for (const p of [...sequence].sort((a, b) => a.period_number.localeCompare(b.period_number))) {
      const t = parseWinGoPeriod(p.period_number)?.endTimeMs;
      if (t === undefined) continue;
      if (lastTime !== null && t - lastTime !== 30000) {
        flush();
        recent = [];
        kind = null;
        gapBreaks++;
        rolling.push({ period: p.period_number, model, accuracyPct: null, n: 0 });
      }
      lastTime = t;
      if (p.abstained || p.hit === null) {
        flush();
        kind = null;
        recent = [];
        rolling.push({ period: p.period_number, model, accuracyPct: null, n: 0 });
        continue;
      }
      if (kind !== p.hit) {
        flush();
        kind = p.hit;
      }
      length++;
      recent.push(p.hit);
      recent = recent.slice(-window);
      rolling.push({
        period: p.period_number,
        model,
        accuracyPct: (100 * recent.filter(Boolean).length) / recent.length,
        n: recent.length,
      });
    }
    flush();
  }
  return {
    longestCorrect,
    longestIncorrect,
    gapBreaks,
    distribution: [...distribution.values()].sort((a, b) => a.length - b.length),
    rolling,
  };
}
