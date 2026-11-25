import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DigitBall, SizeSignalPill } from "@/components/signal-badges";
import { getLiveDataStatus, syncPublicOutcomesNow } from "@/functions/wingo.functions";

function formatUtc(iso: string | null): string {
  if (!iso) return "Never";
  return `${iso.replace("T", " ").slice(0, 19)} UTC`;
}

export function LiveDataStatusPanel() {
  const queryClient = useQueryClient();
  const syncFn = useServerFn(syncPublicOutcomesNow);

  const statusQuery = useQuery({
    queryKey: ["wingo-live-data-status"],
    queryFn: () => getLiveDataStatus(),
    staleTime: 15_000,
    refetchInterval: 30_000,
  });

  const syncMutation = useMutation({
    mutationFn: () => syncFn(),
    onSuccess: (res) => {
      if (res.ok) {
        toast.success(
          `Synced ${res.insertedCount} new draw(s) (${res.duplicateCount} duplicates skipped, ${res.latencyMs} ms).`,
        );
      } else {
        toast.error(res.error ?? "Public outcome sync reported an issue.");
      }
      void queryClient.invalidateQueries({ queryKey: ["wingo-live-data-status"] });
      void queryClient.invalidateQueries({ queryKey: ["wingo-dashboard"] });
      void queryClient.invalidateQueries({ queryKey: ["wingo-draws-research"] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to sync outcomes."),
  });

  const data = statusQuery.data;
  if (statusQuery.isError) {
    return <div role="alert" className="rounded-md border border-destructive p-4 text-sm text-destructive">System health unavailable · Database or authorization check failed. Last successful collection cannot be confirmed.</div>;
  }
  if (statusQuery.isLoading || !data || !data.authorized) {
    return (
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Live Data Status</CardTitle>
          <CardDescription>Checking public AR-Lottery outcome feed connectivity…</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const statusVariant =
    data.connectionStatus === "connected"
      ? "default"
      : data.connectionStatus === "degraded"
        ? "secondary"
        : "destructive";

  const statusLabel =
    data.connectionStatus === "connected"
      ? "Connected"
      : data.connectionStatus === "degraded"
        ? "Degraded"
        : "Offline";

  return (
    <Card className="min-w-0">
      <CardHeader className="flex flex-col gap-3 pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="text-base">Live Data Status</CardTitle>
            <Badge variant={statusVariant}>{statusLabel}</Badge>
            <Badge variant="outline">Research-Only Feed</Badge>
          </div>
          <CardDescription className="break-all text-xs tabular-nums-mono">
            {data.endpointUsed}
            {data.error ? ` · ${data.error}` : ""}
          </CardDescription>
        </div>

        <Button
          size="sm"
          variant="outline"
          disabled={syncMutation.isPending}
          onClick={() => syncMutation.mutate()}
        >
          <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${syncMutation.isPending ? "animate-spin" : ""}`} />
          {syncMutation.isPending ? "Syncing…" : "Sync Public Outcomes"}
        </Button>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="System health">
          <div className="text-xs"><span className="text-muted-foreground">Database</span><p className="mt-1 font-semibold">Connected</p></div>
          <div className="text-xs"><span className="text-muted-foreground">Data freshness</span><p className="mt-1 font-semibold">{data.dataFreshness === "fresh" ? "Fresh" : data.dataFreshness === "stale" ? "Stale" : "Unknown"} · {data.dataAgeMs === null ? "—" : `${Math.floor(data.dataAgeMs / 1000)}s old`}</p></div>
          <div className="text-xs"><span className="text-muted-foreground">Scheduler heartbeat · 1 minute</span><p className="mt-1 font-semibold">{data.schedulerHeartbeat === "receiving" ? "Receiving" : data.schedulerHeartbeat === "overdue" ? "Overdue" : "Unverified"}</p><p className="mt-1 break-words text-muted-foreground">{formatUtc(data.lastScheduledSyncAt)}</p></div>
          <div className="text-xs"><span className="text-muted-foreground">Sync failures · last hour</span><p className={`mt-1 font-semibold ${data.recentFailureCount > 0 ? "text-destructive" : "text-foreground"}`}>{data.recentFailureCount}</p></div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-md border border-border bg-muted/30 p-3">
            <p className="text-xs text-muted-foreground">Latest Completed Period</p>
            <p className="mt-1 tabular-nums-mono text-sm font-semibold">
              {data.latestCompletedPeriod ?? "—"}
            </p>
            <p className="mt-0.5 tabular-nums-mono text-[11px] text-muted-foreground">
              {formatUtc(data.latestDrawnAt)}
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground">{data.latestSource === "public_outcome_feed" ? "Actual public outcome" : "Historical / manually recorded"}</p>
          </div>

          <div className="rounded-md border border-border bg-muted/30 p-3">
            <p className="text-xs text-muted-foreground">Latest Winning Outcome</p>
            <div className="mt-1.5 flex items-center gap-2">
              {data.latestWinningNumber !== null && data.latestColor ? (
                <DigitBall digit={data.latestWinningNumber} color={data.latestColor} />
              ) : (
                <span className="text-sm font-semibold">—</span>
              )}
              <SizeSignalPill size={data.latestSize} />
              {data.latestColor && (
                <span className="text-xs text-muted-foreground">{data.latestColor}</span>
              )}
            </div>
          </div>

          <div className="rounded-md border border-border bg-muted/30 p-3">
            <p className="text-xs text-muted-foreground">Last Successful Sync & Latency</p>
            <p className="mt-1 tabular-nums-mono text-xs font-semibold">
              {formatUtc(data.lastSuccessfulSyncAt)}
            </p>
            <p className="mt-0.5 tabular-nums-mono text-[11px] text-muted-foreground">
              {data.latencyMs} ms latency · {data.upstreamLagPeriods.toLocaleString()} period lag
            </p>
          </div>

          <div className="rounded-md border border-border bg-muted/30 p-3">
            <p className="text-xs text-muted-foreground">Total Stored Records</p>
            <p className="mt-1 tabular-nums-mono text-sm font-semibold">
              {data.totalStoredRecords.toLocaleString()} draws
            </p>
            <p className="mt-0.5 tabular-nums-mono text-[11px] text-muted-foreground">
              {data.archiveRecordCount.toLocaleString()} archive ·{" "}
              {data.liveIngestedRecordCount.toLocaleString()} live ingested
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2 rounded-md border border-border bg-muted/20 px-3 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5">
            <span className="font-medium">
              Missing Periods:{" "}
              <span className="tabular-nums-mono">{data.missingPeriodsTotal.toLocaleString()}</span>
            </span>
            <p className="text-muted-foreground">
              Documented historical break after archive period{" "}
              <span className="tabular-nums-mono">{data.archiveLastPeriod}</span> (
              {data.documentedAuditGapBaseline.toLocaleString()}-period audit baseline;{" "}
              {data.historicalGapCount.toLocaleString()} exact calendar slots before live feed
              {data.firstLivePeriod ? ` at ${data.firstLivePeriod}` : ""}) · Live gaps:{" "}
              <span className="tabular-nums-mono">{data.liveGapCount.toLocaleString()}</span>.
            </p>
          </div>
          <div className="shrink-0 tabular-nums-mono text-[11px] text-muted-foreground">
            Live predictions: OFF · Real-money: OFF · Conflicts: {data.lastSyncConflicts}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}