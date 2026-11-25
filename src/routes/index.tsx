import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Play, PlusCircle, Radio, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { OperatorAccessGate } from "@/components/operator-access-gate";
import { LiveDataStatusPanel } from "@/components/live-data-status-panel";
import { DigitBall, formatPct, formatPeriodTail, SizeSignalPill } from "@/components/signal-badges";
import { useAuth } from "@/hooks/use-auth";
import {
  fetchLiveDrawClock,
  getDashboardSnapshot,
  issuePredictionsForNextPeriod,
  recordDrawAndResolve,
} from "@/functions/wingo.functions";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Command Center — WinGo Quant Desk" },
      {
        name: "description",
        content:
          "Live WinGo 30s next-period consensus signals across Bayesian Mixture, 5-Member Accuracy Champion, Rolling LUT, and Markov models.",
      },
      { property: "og:title", content: "Command Center — WinGo Quant Desk" },
      {
        property: "og:description",
        content: "Live WinGo 30s forecasting consensus, draw feed, and paper-trading scoreboard.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: CommandCenterPage,
});

function CommandCenterPage() {
  const { user, loading: authLoading } = useAuth();
  const queryClient = useQueryClient();
  const dashQuery = useQuery({
    queryKey: ["wingo-dashboard", user?.id ?? "anon"],
    queryFn: () => getDashboardSnapshot(),
    enabled: Boolean(user),
    staleTime: 10_000,
  });
  const data = dashQuery.data;
  const issueFn = useServerFn(issuePredictionsForNextPeriod);
  const recordFn = useServerFn(recordDrawAndResolve);
  const clockFn = useServerFn(fetchLiveDrawClock);

  const [periodInput, setPeriodInput] = useState("");
  const [digitInput, setDigitInput] = useState("7");

  useEffect(() => {
    if (data?.authorized && data.nextPeriod && !periodInput) {
      setPeriodInput(data.nextPeriod);
    }
  }, [data?.authorized, data?.nextPeriod, periodInput]);
  const [liveClock, setLiveClock] = useState<{
    issue: string | null;
    lastIssue: string | null;
    lastNum: string | number | null;
    status: string;
  } | null>(null);

  const issueMutation = useMutation({
    mutationFn: () => issueFn({ data: {} }),
    onSuccess: (res) => {
      toast.success(
        `Issued ${res.issued} signals for period ${formatPeriodTail(res.period_number)} (${res.actionable} actionable).`,
      );
      void queryClient.invalidateQueries({ queryKey: ["wingo-dashboard"] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to issue signals."),
  });

  const recordMutation = useMutation({
    mutationFn: (payload: { period_number: string; result_number: number }) =>
      recordFn({ data: { ...payload, source: "operator_manual" } }),
    onSuccess: (res) => {
      toast.success(
        `Recorded ${res.period_number} (${res.size.toUpperCase()}). Resolved ${res.resolvedCount} predictions (${res.hitCount} hits) and updated ${res.modelsUpdated} rolling models.`,
      );
      setPeriodInput((BigInt(res.period_number) + 1n).toString());
      void queryClient.invalidateQueries({ queryKey: ["wingo-dashboard"] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to record draw."),
  });

  async function handlePollClock() {
    const res = await clockFn();
    if (res.reachable && res.clock) {
      setLiveClock({
        issue: res.clock.current?.issueNumber ?? null,
        lastIssue: res.clock.last?.issueNumber ?? null,
        lastNum: res.clock.last?.number ?? null,
        status: "Connected to draw.ar-lottery01.com",
      });
      if (res.clock.last?.issueNumber && res.clock.last.number !== undefined) {
        setPeriodInput(res.clock.last.issueNumber);
        setDigitInput(String(res.clock.last.number));
      }
      toast.success(`Live clock synced: current issue ${res.clock.current?.issueNumber ?? "—"}`);
    } else {
      setLiveClock({
        issue: null,
        lastIssue: null,
        lastNum: null,
        status: `Clock unreachable (${res.error ?? "network"})`,
      });
      toast.error(`Could not reach public draw clock: ${res.error ?? "timeout"}`);
    }
  }

  function handleRecordSubmit(e: FormEvent) {
    e.preventDefault();
    const num = Number(digitInput);
    if (!/^\d{6,32}$/.test(periodInput.trim())) {
      toast.error("Period number must be 6–32 digits.");
      return;
    }
    if (!Number.isInteger(num) || num < 0 || num > 9) {
      toast.error("Result digit must be an integer from 0 to 9.");
      return;
    }
    recordMutation.mutate({ period_number: periodInput.trim(), result_number: num });
  }

  if (authLoading || !user || (dashQuery.isLoading && !data)) {
    return <OperatorAccessGate loading={authLoading || dashQuery.isLoading} user={user} pageTitle="Command Center" />;
  }
  if (!data || !data.authorized) {
    return <OperatorAccessGate loading={false} user={user} authorized={false} pageTitle="Command Center" />;
  }

  const actionableSignals = data.signals.filter((s) => !s.abstained && s.predicted_size);
  const bigVotes = actionableSignals.filter((s) => s.predicted_size === "big").length;
  const smallVotes = actionableSignals.filter((s) => s.predicted_size === "small").length;
  const bayesianModel = data.models.find((m) => m.family === "bayesian_mixture");
  const championModel = data.models.find((m) => m.family === "accuracy_champion");

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 border-b border-border pb-5 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-primary">
            WinGo 30s Live Forecasting Workbench
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">
            Period <span className="tabular-nums-mono text-primary">{data.nextPeriod}</span> Consensus
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Data through <span className="tabular-nums-mono">{data.latestPeriod}</span> ·{" "}
            {data.totalDraws.toLocaleString()} stored draws · {data.totalHourlyRuns} hourly runs migrated
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void handlePollClock()}>
            <Radio className="mr-1.5 h-3.5 w-3.5" />
            Check Live Clock
          </Button>
          {user ? (
            <Button size="sm" disabled={issueMutation.isPending} onClick={() => issueMutation.mutate()}>
              <Play className="mr-1.5 h-3.5 w-3.5" />
              {issueMutation.isPending ? "Issuing…" : "Issue Next-Period Signals"}
            </Button>
          ) : (
            <Button asChild size="sm">
              <Link to="/auth">Sign In to Issue Signals</Link>
            </Button>
          )}
        </div>
      </section>

      {liveClock && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-4 py-2.5 text-xs">
          <span className="font-medium">{liveClock.status}</span>
          <span className="tabular-nums-mono text-muted-foreground">
            Current: {liveClock.issue ?? "—"} · Last settled: {liveClock.lastIssue ?? "—"} ({liveClock.lastNum ?? "—"})
          </span>
        </div>
      )}

      <LiveDataStatusPanel />

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Bayesian Mixture Paper Acc</CardDescription>
            <CardTitle className="tabular-nums-mono text-2xl">
              {bayesianModel && bayesianModel.cumulative_bets > 0
                ? formatPct(bayesianModel.cumulative_hits / bayesianModel.cumulative_bets)
                : "—"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground tabular-nums-mono">
            {bayesianModel?.cumulative_hits.toLocaleString()} / {bayesianModel?.cumulative_bets.toLocaleString()} bets ·{" "}
            {bayesianModel && bayesianModel.cumulative_bets + bayesianModel.cumulative_abstains > 0
              ? formatPct(
                  bayesianModel.cumulative_bets /
                    (bayesianModel.cumulative_bets + bayesianModel.cumulative_abstains),
                  1,
                )
              : "—"}{" "}
            cov
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Accuracy Champion Paper Acc</CardDescription>
            <CardTitle className="tabular-nums-mono text-2xl">
              {championModel && championModel.cumulative_bets > 0
                ? formatPct(championModel.cumulative_hits / championModel.cumulative_bets)
                : "—"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground tabular-nums-mono">
            {championModel?.cumulative_hits.toLocaleString()} / {championModel?.cumulative_bets.toLocaleString()} bets ·
            5/5 agreement gate
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Next-Period Actionable</CardDescription>
            <CardTitle className="tabular-nums-mono text-2xl">
              {actionableSignals.length} / {data.signals.length}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {bigVotes} BIG · {smallVotes} SMALL · {data.signals.length - actionableSignals.length} abstain
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Online Rolling Updates</CardDescription>
            <CardTitle className="tabular-nums-mono text-2xl">
              {((bayesianModel?.n_rolling_updates ?? 0) + (championModel?.n_rolling_updates ?? 0)).toLocaleString()}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Trained states synced in Lovable Cloud
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-6 lg:grid-cols-3">
        <Card className="min-w-0 lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Live Model Signal Matrix</CardTitle>
              <CardDescription>
                Computed directly from trained online state tables for target period{" "}
                <span className="tabular-nums-mono">{data.nextPeriod}</span>
              </CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link to="/models">Inspect Internals</Link>
            </Button>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Model</TableHead>
                  <TableHead>Signal</TableHead>
                  <TableHead className="text-right">Edge / Conf</TableHead>
                  <TableHead>Rule</TableHead>
                  <TableHead className="text-right">Paper Acc</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.signals.map((sig) => {
                  const meta = data.models.find((m) => m.model_id === sig.model_id);
                  const acc =
                    meta && meta.cumulative_bets > 0
                      ? meta.cumulative_hits / meta.cumulative_bets
                      : null;
                  return (
                    <TableRow key={sig.model_id}>
                      <TableCell>
                        <div className="font-medium text-sm">{sig.display_name}</div>
                        <div className="tabular-nums-mono text-xs text-muted-foreground">{sig.model_id}</div>
                      </TableCell>
                      <TableCell>
                        <SizeSignalPill
                          size={sig.predicted_size}
                          abstained={sig.abstained}
                          candidate={sig.candidate_size}
                        />
                      </TableCell>
                      <TableCell className="text-right tabular-nums-mono text-xs">
                        {sig.agreement !== null && sig.votes !== null
                          ? `${sig.agreement}/${sig.votes} votes`
                          : sig.edge !== null
                            ? `${sig.edge >= 0 ? "+" : ""}${(sig.edge * 100).toFixed(2)}%`
                            : formatPct(sig.confidence)}
                      </TableCell>
                      <TableCell className="tabular-nums-mono text-xs text-muted-foreground">
                        {sig.rule}
                      </TableCell>
                      <TableCell className="text-right tabular-nums-mono text-xs font-medium">
                        {formatPct(acc)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader>
            <CardTitle>Record Draw & Resolve</CardTitle>
            <CardDescription>
              Append a settled WinGo 30s result, resolve pending predictions, and advance rolling tables.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleRecordSubmit} className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="draw-period">Period Number</Label>
                <Input
                  id="draw-period"
                  className="tabular-nums-mono"
                  value={periodInput}
                  onChange={(e) => setPeriodInput(e.target.value)}
                  placeholder={data.nextPeriod}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="draw-digit">Result Digit (0–9)</Label>
                <Input
                  id="draw-digit"
                  type="number"
                  min={0}
                  max={9}
                  value={digitInput}
                  onChange={(e) => setDigitInput(e.target.value)}
                />
              </div>
              {user ? (
                <Button type="submit" className="w-full" disabled={recordMutation.isPending}>
                  <PlusCircle className="mr-1.5 h-4 w-4" />
                  {recordMutation.isPending ? "Saving & Updating…" : "Record Draw & Update Models"}
                </Button>
              ) : (
                <Button asChild variant="secondary" className="w-full">
                  <Link to="/auth">Sign in to record draws</Link>
                </Button>
              )}
            </form>

            <div className="mt-5 border-t border-border pt-4">
              <div className="mb-2 flex items-center justify-between text-xs font-medium text-muted-foreground">
                <span>Latest 18 Draws (Newest First)</span>
                <Link to="/draws" className="text-primary hover:underline">
                  Full ledger
                </Link>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {data.latestDraws.slice(0, 18).map((d) => (
                  <DigitBall key={d.period_number} digit={d.result_number} color={d.color} />
                ))}
              </div>
            </div>
          </CardContent>
        </Card>
      </section>

      <Card className="min-w-0">
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>Recent Predictions Ledger</CardTitle>
            <CardDescription>Latest logged single-step forecasts across migrated and live runs</CardDescription>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void queryClient.invalidateQueries({ queryKey: ["wingo-dashboard"] })}
          >
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Refresh
          </Button>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Period</TableHead>
                <TableHead>Model</TableHead>
                <TableHead>Track</TableHead>
                <TableHead>Signal</TableHead>
                <TableHead>Actual</TableHead>
                <TableHead className="text-right">Outcome</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.recentPredictions.map((p) => (
                <TableRow key={p.prediction_id}>
                  <TableCell className="tabular-nums-mono text-xs">{p.period_number}</TableCell>
                  <TableCell className="tabular-nums-mono text-xs">{p.model_id}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{p.run_mode}</TableCell>
                  <TableCell>
                    <SizeSignalPill
                      size={p.predicted_size === "big" || p.predicted_size === "small" ? p.predicted_size : null}
                      abstained={p.abstained}
                      candidate={p.candidate_size === "big" || p.candidate_size === "small" ? p.candidate_size : null}
                    />
                  </TableCell>
                  <TableCell className="tabular-nums-mono text-xs">
                    {p.actual_number !== null ? `${p.actual_number} (${p.actual_size})` : "Pending"}
                  </TableCell>
                  <TableCell className="text-right text-xs font-medium">
                    {p.hit === null ? (
                      <span className="text-muted-foreground">{p.abstained ? "Observed" : "Open"}</span>
                    ) : p.hit ? (
                      <span className="text-signal-big">HIT</span>
                    ) : (
                      <span className="text-destructive">MISS</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
