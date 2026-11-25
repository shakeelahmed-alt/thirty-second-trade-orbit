import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { RefreshCw, Radio, Database, Clock3, ShieldCheck, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DigitBall, SizeSignalPill } from "@/components/signal-badges";
import { getLiveDataStatus, syncPublicOutcomesNow } from "@/functions/wingo.functions";
import { formatPkt } from "@/lib/research/metrics";
export function LiveDataStatusPanel() {
  const queryClient = useQueryClient();
  const syncFn = useServerFn(syncPublicOutcomesNow);
  const read = useServerFn(getLiveDataStatus);
  const query = useQuery({
    queryKey: ["wingo-live-data-status"],
    queryFn: () => read(),
    staleTime: 15000,
    refetchInterval: 30000,
  });
  const sync = useMutation({
    mutationFn: () => syncFn(),
    onSuccess: (r) => {
      if (r.ok)
        toast.success(
          `${r.insertedCount} new outcomes collected · ${r.duplicateCount} duplicates skipped`,
        );
      else toast.error(r.error ?? "Collection reported an issue");
      for (const key of ["wingo-live-data-status", "wingo-dashboard", "wingo-draws-research"])
        void queryClient.invalidateQueries({ queryKey: [key] });
    },
    onError: () => toast.error("Outcome collection failed. Please try again."),
  });
  if (query.isError)
    return (
      <div role="alert" className="border-l-2 border-destructive p-4 text-sm text-destructive">
        System health unavailable. Current collection cannot be confirmed.
      </div>
    );
  const d = query.data;
  if (!d?.authorized)
    return (
      <section className="border-y border-border py-6 text-sm text-muted-foreground">
        Checking live outcome status…
      </section>
    );
  const health = [
    { label: "Database", value: d.databaseStatus, icon: Database, ok: true },
    {
      label: "Data freshness",
      value: `${d.dataFreshness} · ${d.dataAgeMs === null ? "unknown" : Math.floor(d.dataAgeMs / 1000) + "s"}`,
      icon: Clock3,
      ok: d.dataFreshness === "fresh",
    },
    {
      label: "Scheduler · 1 minute",
      value: d.schedulerHeartbeat,
      icon: ShieldCheck,
      ok: d.schedulerHeartbeat === "receiving",
    },
    {
      label: "Failures · last hour",
      value: String(d.recentFailureCount),
      icon: AlertCircle,
      ok: d.recentFailureCount === 0,
    },
  ];
  return (
    <section className="min-w-0 border-y border-border py-5">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Radio className="h-4 w-4 text-primary" />
          <h2 className="text-base font-semibold">Live Outcome Monitor</h2>
          <Badge
            variant="outline"
            className={
              d.connectionStatus === "connected"
                ? "border-signal-big/30 text-signal-big"
                : "text-destructive"
            }
          >
            {d.connectionStatus}
          </Badge>
        </div>
        <Button size="sm" variant="outline" disabled={sync.isPending} onClick={() => sync.mutate()}>
          <RefreshCw className={`mr-2 h-3.5 w-3.5 ${sync.isPending ? "animate-spin" : ""}`} />
          {sync.isPending ? "Syncing…" : "Sync outcomes"}
        </Button>
      </div>
      <div
        aria-label="System health"
        className="mb-5 grid gap-4 border-b border-border pb-5 sm:grid-cols-2 xl:grid-cols-4"
      >
        {health.map((h) => (
          <div key={h.label} className="flex items-start gap-3">
            <h.icon
              className={`mt-0.5 h-4 w-4 ${h.ok ? "text-signal-big" : "text-signal-small"}`}
            />
            <div>
              <p className="text-[11px] text-muted-foreground">{h.label}</p>
              <p className="mt-1 text-xs font-medium capitalize">{h.value}</p>
            </div>
          </div>
        ))}
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <div className="flex items-start gap-4">
          {d.latestWinningNumber !== null && d.latestColor && (
            <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-md bg-card">
              <span className="font-mono text-5xl font-medium">{d.latestWinningNumber}</span>
            </div>
          )}
          <div className="min-w-0">
            <p className="text-[10px] uppercase text-muted-foreground">LATEST COMPLETED DRAW</p>
            <p className="mt-1 break-all font-mono text-sm">{d.latestCompletedPeriod ?? "—"}</p>
            <div className="mt-2 flex items-center gap-2">
              <SizeSignalPill size={d.latestSize} />
              {d.latestWinningNumber !== null && d.latestColor && (
                <DigitBall digit={d.latestWinningNumber} color={d.latestColor} />
              )}
              <span className="text-xs capitalize text-muted-foreground">{d.latestColor}</span>
            </div>
            <p className="mt-2 text-xs text-muted-foreground" title={d.latestDrawnAt ?? ""}>
              {formatPkt(d.latestDrawnAt)}
            </p>
            <p className="mt-1 text-[10px] text-muted-foreground">
              {d.latestSource === "public_outcome_feed"
                ? "Actual observed public result"
                : "Historical / manually recorded result"}
            </p>
          </div>
        </div>
        <dl className="grid gap-x-5 gap-y-3 text-xs sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">Last successful sync</dt>
            <dd className="mt-1 font-mono text-[11px]">{formatPkt(d.lastSuccessfulSyncAt)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Last scheduled delivery</dt>
            <dd className="mt-1 font-mono text-[11px]">{formatPkt(d.lastScheduledSyncAt)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Upstream latency / lag</dt>
            <dd className="mt-1 font-mono">
              {d.latencyMs} ms / {d.upstreamLagPeriods} periods
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Last sync results</dt>
            <dd className="mt-1 font-mono">
              {d.lastSyncInserted} added · {d.lastSyncDuplicates} duplicates · {d.lastSyncConflicts}{" "}
              conflicts
            </dd>
          </div>
        </dl>
      </div>
      <div className="mt-5 flex flex-wrap justify-between gap-3 border-t border-border pt-3 text-[10px] text-muted-foreground">
        <span>
          Missing periods: {d.missingPeriodsTotal.toLocaleString()} · Historical break:{" "}
          {d.historicalGapCount.toLocaleString()} · Within live: {d.liveGapCount}
        </span>
        <span>LIVE PREDICTIONS OFF · REAL-MONEY OFF</span>
      </div>
      {d.error && (
        <p role="alert" className="mt-3 text-xs text-destructive">
          {d.error}
        </p>
      )}
    </section>
  );
}
