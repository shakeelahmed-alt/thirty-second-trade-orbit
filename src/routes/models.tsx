import { useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { FlaskConical } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { OperatorAccessGate } from "@/components/operator-access-gate";
import { formatPct, SizeSignalPill } from "@/components/signal-badges";
import { useAuth } from "@/hooks/use-auth";
import { useResearchEvidence } from "@/components/research/use-research";
import { ModelSummaries, ResearchHeading } from "@/components/research/model-summaries";
import type {
  EvaluationWindowScope,
  PaperTrackScope,
} from "@/components/research/model-status-data";
import { EvaluationTable } from "@/components/research/evaluation-table";
import { formatPkt } from "@/lib/research/metrics";
import {
  FRESH_EVALUATION_START_PERIOD,
  FRESH_EVALUATION_START_UTC,
} from "@/lib/research/paper-eval";
import type { BayesianOrderDetail, ChampionMemberVote } from "@/lib/models/types";
import { getDashboardSnapshot, runWalkForwardBacktest } from "@/functions/wingo.functions";

export const Route = createFileRoute("/models")({
  head: () => ({
    meta: [
      { title: "Models & Backtest Lab — WinGo Quant Desk" },
      {
        name: "description",
        content:
          "Inspect Bayesian Order Mixture, Accuracy Champion 5-member votes, Rolling LUT tables, and run walk-forward evaluations.",
      },
      { property: "og:title", content: "Models & Backtest Lab — WinGo Quant Desk" },
      {
        property: "og:description",
        content: "Inspect WinGo 30s model internals and run walk-forward backtests.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ModelsLabPage,
});

function ModelsLabPage() {
  const { user, loading: authLoading } = useAuth();
  const dashQuery = useQuery({
    queryKey: ["wingo-dashboard", user?.id ?? "anon"],
    queryFn: () => getDashboardSnapshot(),
    enabled: Boolean(user),
    staleTime: 10_000,
  });
  const data = dashQuery.data;
  const research = useResearchEvidence();
  const queryClient = useQueryClient();
  const backtestFn = useServerFn(runWalkForwardBacktest);

  const [btModel, setBtModel] = useState<"wingo_30s_size_v1" | "wingo_30s_size_v2">(
    "wingo_30s_size_v2",
  );
  const [windowScope, setWindowScope] = useState<EvaluationWindowScope>("fresh");
  const [trackScope, setTrackScope] = useState<PaperTrackScope>("paper_auto");
  const [oosSteps, setOosSteps] = useState("500");
  const [minEdge, setMinEdge] = useState("0.02");
  const [lastResult, setLastResult] = useState<{
    title: string;
    summary: {
      n_oos: number;
      n_played: number;
      hits: number;
      accuracy: number | null;
      coverage: number;
      brier: number;
      p_value_vs_coin: number;
      ci95_low: number | null;
      ci95_high: number | null;
      edge_claim: boolean;
    };
  } | null>(null);

  const btMutation = useMutation({
    mutationFn: () => {
      const payload =
        btModel === "wingo_30s_size_v2"
          ? { model_id: btModel, oos_steps: Number(oosSteps), min_edge: Number(minEdge) }
          : { model_id: btModel, oos_steps: Number(oosSteps) };
      return backtestFn({ data: payload });
    },
    onSuccess: (res) => {
      setLastResult({ title: res.title, summary: res.summary });
      toast.success(`Walk-forward saved: ${res.title}`);
      void queryClient.invalidateQueries({ queryKey: ["wingo-draws-research"] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Backtest failed."),
  });

  function handleRunBacktest(e: FormEvent) {
    e.preventDefault();
    const steps = Number(oosSteps);
    const edge = Number(minEdge);
    if (!Number.isInteger(steps) || steps < 50 || steps > 1500) {
      toast.error("OOS steps must be an integer between 50 and 1,500.");
      return;
    }
    if (btModel === "wingo_30s_size_v2" && (Number.isNaN(edge) || edge < 0 || edge > 0.25)) {
      toast.error("Minimum edge must be between 0.00 and 0.25.");
      return;
    }
    btMutation.mutate();
  }

  if (authLoading || !user || (dashQuery.isLoading && !data)) {
    return (
      <OperatorAccessGate
        loading={authLoading || dashQuery.isLoading}
        user={user}
        pageTitle="Models & Walk-Forward Lab"
      />
    );
  }
  if (!data || !data.authorized) {
    return (
      <OperatorAccessGate
        loading={false}
        user={user}
        authorized={false}
        pageTitle="Models & Walk-Forward Lab"
      />
    );
  }

  const bayesianSig = data.signals.find((s) => s.family === "bayesian_mixture");
  const bayesianDetails = Array.isArray(bayesianSig?.details)
    ? (bayesianSig.details as BayesianOrderDetail[])
    : [];
  const bayesianChartData = bayesianDetails.map((d) => ({
    order: `O${d.order}`,
    edgePct: Number((d.edge * 100).toFixed(3)),
    support: d.support,
    weight: Number((d.weight * 100).toFixed(1)),
  }));

  const champSig = data.signals.find((s) => s.family === "accuracy_champion");
  const champVotes = Array.isArray(champSig?.details)
    ? (champSig.details as ChampionMemberVote[])
    : [];

  const lutSig = data.signals.find((s) => s.family === "lut_rolling");
  const lutDetails = (lutSig?.details ?? null) as {
    digit2?: {
      key: string;
      pick: "big" | "small" | null;
      conf: number;
      big: number;
      small: number;
    };
    size3?: { key: string; pick: "big" | "small" | null; conf: number; big: number; small: number };
    color2?: {
      key: string;
      pick: "big" | "small" | null;
      conf: number;
      big: number;
      small: number;
    };
  } | null;

  return (
    <div className="space-y-6">
      <section className="border-b border-border pb-4">
        <h1 className="text-2xl font-bold tracking-tight">Models & Walk-Forward Lab</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Six preserved research models · Hypothetical state preview for period{" "}
          <span className="tabular-nums-mono">{data.nextPeriod}</span>
        </p>
      </section>

      {research.data && (
        <section>
          <ResearchHeading
            title="Live Model Status"
            subtitle={`Fresh boundary: period ${FRESH_EVALUATION_START_PERIOD} (${formatPkt(FRESH_EVALUATION_START_UTC)}) · Original states & prior records preserved`}
          />
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Tabs
              value={windowScope}
              onValueChange={(v) => setWindowScope(v as EvaluationWindowScope)}
            >
              <TabsList className="h-8">
                <TabsTrigger value="fresh" className="px-2.5 text-xs">
                  Fresh
                </TabsTrigger>
                <TabsTrigger value="previous" className="px-2.5 text-xs">
                  Previous
                </TabsTrigger>
                <TabsTrigger value="all" className="px-2.5 text-xs">
                  All-Time
                </TabsTrigger>
              </TabsList>
            </Tabs>
            <Tabs value={trackScope} onValueChange={(v) => setTrackScope(v as PaperTrackScope)}>
              <TabsList className="h-8">
                <TabsTrigger value="paper_auto" className="px-2.5 text-xs">
                  Frozen (paper_auto)
                </TabsTrigger>
                <TabsTrigger value="paper_rolling_exp" className="px-2.5 text-xs">
                  Rolling (paper_rolling_exp)
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
          <ModelSummaries
            models={research.data.models}
            predictions={research.data.predictions}
            matchedDraws={research.data.matchedDraws}
            windowScope={windowScope}
            trackScope={trackScope}
          />
        </section>
      )}
      {research.data && (
        <section>
          <ResearchHeading
            title="Offline evaluation evidence"
            subtitle="Holdout metrics differ from cumulative paper snapshots · Evaluation dates shown when recorded"
          />
          <EvaluationTable reports={research.data.reports} />
          <p className="mt-3 text-xs text-muted-foreground">
            Markov v2 has no preserved independent holdout report. Missing dates remain unavailable;
            import timestamps are not evaluation dates. Historical results do not guarantee future
            accuracy.
          </p>
        </section>
      )}

      <section className="grid gap-6 lg:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle>Bayesian Order Mixture (Orders 1–10)</CardTitle>
            <CardDescription>
              Posterior edge by Markov order weighted by n/(n+τ), τ=20, α=2.0
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={bayesianChartData}
                  margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                  <XAxis dataKey="order" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} unit="%" />
                  <Tooltip />
                  <ReferenceLine y={0} stroke="var(--color-muted-foreground)" />
                  <Bar
                    dataKey="edgePct"
                    name="Edge (%)"
                    fill="var(--color-chart-1)"
                    radius={[3, 3, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Order</TableHead>
                    <TableHead className="text-right">Small / Big</TableHead>
                    <TableHead className="text-right">Support</TableHead>
                    <TableHead className="text-right">Weight</TableHead>
                    <TableHead className="text-right">Edge</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {bayesianDetails.map((d) => (
                    <TableRow key={d.order}>
                      <TableCell className="tabular-nums-mono text-xs">Order {d.order}</TableCell>
                      <TableCell className="text-right tabular-nums-mono text-xs">
                        {d.counts[0]} / {d.counts[1]}
                      </TableCell>
                      <TableCell className="text-right tabular-nums-mono text-xs">
                        {d.support}
                      </TableCell>
                      <TableCell className="text-right tabular-nums-mono text-xs">
                        {(d.weight * 100).toFixed(1)}%
                      </TableCell>
                      <TableCell className="text-right tabular-nums-mono text-xs">
                        {d.edge >= 0 ? "+" : ""}
                        {(d.edge * 100).toFixed(2)}%
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>

        <div className="min-w-0 space-y-6">
          <Card className="min-w-0">
            <CardHeader>
              <CardTitle>Accuracy Champion 5-Member Votes</CardTitle>
              <CardDescription>
                Unanimous 5/5 agreement gate across rolling and static size/digit context tables
              </CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Member</TableHead>
                    <TableHead>Vote</TableHead>
                    <TableHead className="text-right">Small / Big Counts</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {champVotes.map((v) => (
                    <TableRow key={v.member}>
                      <TableCell className="tabular-nums-mono text-xs">{v.member}</TableCell>
                      <TableCell>
                        <SizeSignalPill size={v.pick} />
                      </TableCell>
                      <TableCell className="text-right tabular-nums-mono text-xs">
                        {v.counts[0]} / {v.counts[1]}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card className="min-w-0">
            <CardHeader>
              <CardTitle>Rolling Context LUT (agree_d2_s3_c2)</CardTitle>
              <CardDescription>Requires digit2, size3, and color2 lookups to agree</CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Feature</TableHead>
                    <TableHead>Context Key</TableHead>
                    <TableHead>Vote</TableHead>
                    <TableHead className="text-right">Big / Small</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(["digit2", "size3", "color2"] as const).map((k) => {
                    const row = lutDetails?.[k];
                    return (
                      <TableRow key={k}>
                        <TableCell className="tabular-nums-mono text-xs">{k}</TableCell>
                        <TableCell className="tabular-nums-mono text-xs">
                          {row?.key ?? "—"}
                        </TableCell>
                        <TableCell>
                          <SizeSignalPill size={row?.pick ?? null} abstained={!row?.pick} />
                        </TableCell>
                        <TableCell className="text-right tabular-nums-mono text-xs">
                          {row ? `${row.big} / ${row.small}` : "—"}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Walk-Forward Backtest Runner</CardTitle>
          <CardDescription>
            Evaluate Markov v1 or Calibrated v2 on stored WinGo 30s draws and persist the report in
            Lovable Cloud.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handleRunBacktest} className="grid gap-4 sm:grid-cols-4 sm:items-end">
            <div className="space-y-1.5">
              <Label>Model</Label>
              <Select
                value={btModel}
                onValueChange={(v) => setBtModel(v as "wingo_30s_size_v1" | "wingo_30s_size_v2")}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="wingo_30s_size_v2">wingo_30s_size_v2 (Calibrated)</SelectItem>
                  <SelectItem value="wingo_30s_size_v1">wingo_30s_size_v1 (Baseline)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bt-oos">OOS Steps (50–1,500)</Label>
              <Input
                id="bt-oos"
                type="number"
                min={50}
                max={1500}
                value={oosSteps}
                onChange={(e) => setOosSteps(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bt-edge">Min Edge (v2 abstain)</Label>
              <Input
                id="bt-edge"
                type="number"
                step="0.005"
                min={0}
                max={0.25}
                disabled={btModel !== "wingo_30s_size_v2"}
                value={minEdge}
                onChange={(e) => setMinEdge(e.target.value)}
              />
            </div>
            <div>
              {user ? (
                <Button type="submit" className="w-full" disabled={btMutation.isPending}>
                  <FlaskConical className="mr-1.5 h-4 w-4" />
                  {btMutation.isPending ? "Running…" : "Run Walk-Forward"}
                </Button>
              ) : (
                <Button asChild variant="secondary" className="w-full">
                  <Link to="/auth">Sign in to run</Link>
                </Button>
              )}
            </div>
          </form>

          {lastResult && (
            <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-4">
              <div className="grid gap-3 sm:grid-cols-6 tabular-nums-mono text-xs">
                <div>
                  <div className="text-muted-foreground">Selective Acc</div>
                  <div className="text-base font-semibold">
                    {formatPct(lastResult.summary.accuracy)}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">95% Wilson CI</div>
                  <div className="text-base font-semibold">
                    {lastResult.summary.ci95_low !== null && lastResult.summary.ci95_high !== null
                      ? `${(lastResult.summary.ci95_low * 100).toFixed(1)}–${(lastResult.summary.ci95_high * 100).toFixed(1)}%`
                      : "—"}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">Played / OOS</div>
                  <div className="text-base font-semibold">
                    {lastResult.summary.n_played} / {lastResult.summary.n_oos}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">Coverage</div>
                  <div className="text-base font-semibold">
                    {formatPct(lastResult.summary.coverage, 1)}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">Brier Score</div>
                  <div className="text-base font-semibold">
                    {lastResult.summary.brier.toFixed(4)}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">Exact p-value</div>
                  <div className="text-base font-semibold">
                    {lastResult.summary.p_value_vs_coin.toFixed(4)}
                  </div>
                </div>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Research caution: historical p-values alone do not establish reliable out-of-sample
                future edge.
              </p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
