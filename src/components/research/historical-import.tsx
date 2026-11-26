import { formatPkt } from "@/lib/research/metrics";
import {
  FRESH_EVALUATION_EPOCH_ID,
  FRESH_EVALUATION_START_PERIOD,
  FRESH_EVALUATION_START_UTC,
} from "@/lib/research/paper-eval";

export function HistoricalImport() {
  return (
    <section className="space-y-2 border-t border-border pt-5">
      <h2 className="text-lg font-semibold">Historical gap recovery — Stopped</h2>
      <p className="text-sm text-muted-foreground">
        All historical gap recovery attempts for the 17–25 Nov 2026 gap (22,999 documented periods)
        are permanently stopped. Preserved historical archives and prior prediction records remain
        intact and visible.
      </p>
      <p className="font-mono text-xs text-muted-foreground">
        Fresh prospective evaluation ({FRESH_EVALUATION_EPOCH_ID}) boundary: period{" "}
        {FRESH_EVALUATION_START_PERIOD} · {formatPkt(FRESH_EVALUATION_START_UTC)} (
        {FRESH_EVALUATION_START_UTC})
      </p>
    </section>
  );
}
