import type { Json } from "@/integrations/supabase/types";
import { countMetrics, formatPkt } from "./metrics";
function record(value: Json | undefined): Record<string, Json | undefined> {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}
export function evaluationDate(summary: Json): string {
  const s = record(summary);
  const iso = s["created_at_utc"];
  if (typeof iso === "string") return formatPkt(iso);
  const stamp = s["stamp_utc"];
  if (typeof stamp === "string" && /^\d{8}T\d{6}Z$/.test(stamp)) {
    return formatPkt(
      `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}T${stamp.slice(9, 11)}:${stamp.slice(11, 13)}:${stamp.slice(13, 15)}Z`,
    );
  }
  return "Not recorded in source";
}
export function evaluationCounts(report: {
  n_played: number | null;
  n_eval: number | null;
  accuracy: number | null;
}) {
  if (report.n_played === null || report.accuracy === null) return null;
  return countMetrics(
    Math.round(report.n_played * report.accuracy),
    report.n_played,
    report.n_eval === null ? 0 : report.n_eval - report.n_played,
  );
}
