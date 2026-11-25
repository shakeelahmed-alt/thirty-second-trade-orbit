import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { OperatorAccessGate } from "@/components/operator-access-gate";
import { formatPct } from "@/components/signal-badges";
import { useAuth } from "@/hooks/use-auth";
import { evaluateStopGate } from "@/lib/models/markov";
import { getHourlyRunsData } from "@/functions/wingo.functions";

const TRACK_LABELS: Record<string, string> = {
  paper_bayesian: "Paper Bayesian",
  paper_accuracy: "Paper Accuracy",
  paper_rolling: "Paper Rolling LUT",
  paper_frozen: "Paper Frozen LUT",
  hourly_live: "Historical v2 (legacy live track)",
};

export const Route = createFileRoute("/runs")({
  head: () => ({
    meta: [
      { title: "Hourly Paper Runs — WinGo Quant Desk" },
      {
        name: "description",
        content:
          "Track 589 migrated hourly paper and live WinGo 30s sessions, cumulative accuracy curves, and supervisor kill/early-win gates.",
      },
      { property: "og:title", content: "Hourly Paper Runs — WinGo Quant Desk" },
      {
        property: "og:description",
        content: "Hourly WinGo 30s paper-trading scoreboard and supervisor gate monitor.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: HourlyRunsPage,
});

function HourlyRunsPage() {
  const { user, loading: authLoading } = useAuth();
  const runsQuery = useQuery({
    queryKey: ["wingo-hourly-runs", user?.id ?? "anon"],
    queryFn: () => getHourlyRunsData(),
    enabled: Boolean(user),
    staleTime: 30_000,
  });
  const runs = runsQuery.data?.runs ?? [];
  const [track, setTrack] = useState<string>("paper_bayesian");
  const [simBets, setSimBets] = useState("10");
  const [simHits, setSimHits] = useState("8");

  const trackSummaries = useMemo(() => {
    const byTrack = new Map<
      string,
      { hours: number; hits: number; bets: number; abstains: number }
    >();
    for (const r of runs) {
      const cur = byTrack.get(r.track) ?? { hours: 0, hits: 0, bets: 0, abstains: 0 };
      cur.hours += 1;
      cur.hits += r.hits;
      cur.bets += r.bets;
      cur.abstains += r.abstains;
      byTrack.set(r.track, cur);
    }
    return Array.from(byTrack.entries()).map(([key, val]) => ({
      track: key,
      label: TRACK_LABELS[key] ?? key,
      ...val,
      accuracy: val.bets > 0 ? val.hits / val.bets : null,
      coverage: val.bets + val.abstains > 0 ? val.bets / (val.bets + val.abstains) : null,
    }));
  }, [runs]);

  const filteredRuns = useMemo(() => runs.filter((r) => r.track === track), [runs, track]);

  const curveData = useMemo(() => {
    let cumHits = 0;
    let cumBets = 0;
    let cumAbstains = 0;
    return filteredRuns.map((r, idx) => {
      cumHits += r.hits;
      cumBets += r.bets;
      cumAbstains += r.abstains;
      return {
        idx: idx + 1,
        hour: r.hour_local.slice(4, 11),
        cumAccPct: cumBets > 0 ? Number(((cumHits / cumBets) * 100).toFixed(2)) : null,
        cumCovPct:
          cumBets + cumAbstains > 0
            ? Number(((cumBets / (cumBets + cumAbstains)) * 100).toFixed(2))
            : null,
      };
    });
  }, [filteredRuns]);

  const gateResult = evaluateStopGate(
    Math.max(0, Number(simBets) || 0),
    Math.max(0, Number(simHits) || 0),
  );

  if (authLoading || !user || (runsQuery.isLoading && !runsQuery.data)) {
    return (
      <OperatorAccessGate
        loading={authLoading || runsQuery.isLoading}
        user={user}
        pageTitle="Hourly Paper Runs"
      />
    );
  }
  if (!runsQuery.data || !runsQuery.data.authorized) {
    return (
      <OperatorAccessGate
        loading={false}
        user={user}
        authorized={false}
        pageTitle="Hourly Paper Runs"
      />
    );
  }

  return (
    <div className="space-y-6">
      <section className="border-b border-border pb-4">
        <h1 className="text-2xl font-bold tracking-tight">Hourly Paper Runs & Scoreboard</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {runs.length} historical sessions migrated from launchd supervisor telemetry across 5
          model tracks
        </p>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {trackSummaries.map((t) => (
          <Card
            key={t.track}
            className={`cursor-pointer transition-colors ${track === t.track ? "border-primary ring-1 ring-primary" : ""}`}
            onClick={() => setTrack(t.track)}
          >
            <CardHeader className="pb-1">
              <CardDescription>{t.label}</CardDescription>
              <CardTitle className="tabular-nums-mono text-xl">{formatPct(t.accuracy)}</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground tabular-nums-mono">
              {t.hits.toLocaleString()}/{t.bets.toLocaleString()} bets · {t.hours} hrs
            </CardContent>
          </Card>
        ))}
      </section>

      <Tabs value={track} onValueChange={setTrack}>
        <TabsList className="flex h-auto flex-wrap justify-start">
          {Object.entries(TRACK_LABELS).map(([k, label]) => (
            <TabsTrigger key={k} value={k}>
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <section className="grid gap-6 lg:grid-cols-3">
        <Card className="min-w-0 lg:col-span-2">
          <CardHeader>
            <CardTitle>{TRACK_LABELS[track] ?? track} — Cumulative Trajectory</CardTitle>
            <CardDescription>
              Running cumulative hit rate (%) and coverage (%) across sequential hours
            </CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={curveData} margin={{ top: 8, right: 16, left: -8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                <XAxis dataKey="hour" tick={{ fontSize: 11 }} minTickGap={24} />
                <YAxis domain={[20, 70]} tick={{ fontSize: 11 }} unit="%" />
                <Tooltip />
                <Legend />
                <ReferenceLine
                  y={50}
                  stroke="var(--color-muted-foreground)"
                  strokeDasharray="4 4"
                />
                <Line
                  type="monotone"
                  dataKey="cumAccPct"
                  name="Cumulative Accuracy %"
                  stroke="var(--color-chart-1)"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="cumCovPct"
                  name="Cumulative Coverage %"
                  stroke="var(--color-chart-2)"
                  strokeWidth={1.75}
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader>
            <CardTitle>Supervisor Stop-Gate Check</CardTitle>
            <CardDescription>
              Exact rules from hourly_supervisor.py: early-kill @5 (≤20%) / @10 (&lt;40%), kill
              &lt;48%@15, early-win 100%@5 / 80%@10 / 70/65/60%
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="sim-bets">Resolved Bets (n)</Label>
                <Input
                  id="sim-bets"
                  type="number"
                  min={0}
                  max={100}
                  value={simBets}
                  onChange={(e) => setSimBets(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sim-hits">Hits</Label>
                <Input
                  id="sim-hits"
                  type="number"
                  min={0}
                  max={Number(simBets) || 100}
                  value={simHits}
                  onChange={(e) => setSimHits(e.target.value)}
                />
              </div>
            </div>

            <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Gate Decision</span>
                {gateResult.stop ? (
                  <Badge variant={gateResult.kind === "early_win" ? "default" : "destructive"}>
                    {gateResult.kind === "early_win" ? "EARLY WIN STOP" : "KILL STOP"}
                  </Badge>
                ) : (
                  <Badge variant="outline">CONTINUE</Badge>
                )}
              </div>
              <p className="tabular-nums-mono text-muted-foreground">
                {gateResult.reason ?? "Within active run envelope; historical gate would continue."}
              </p>
            </div>
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Session Log ({filteredRuns.length} Hours)</CardTitle>
          <CardDescription>
            Most recent sessions first · Original local timestamps have no recorded timezone and are
            not relabeled as PKT
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Hour Stamp</TableHead>
                <TableHead className="text-right">Hits / Bets</TableHead>
                <TableHead className="text-right">Abstains</TableHead>
                <TableHead className="text-right">Accuracy</TableHead>
                <TableHead className="text-right">Coverage</TableHead>
                <TableHead>Stop Gate</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...filteredRuns]
                .reverse()
                .slice(0, 80)
                .map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="tabular-nums-mono text-xs">
                      {r.hour_local} (source local)
                    </TableCell>
                    <TableCell className="text-right tabular-nums-mono text-xs">
                      {r.hits} / {r.bets}
                    </TableCell>
                    <TableCell className="text-right tabular-nums-mono text-xs">
                      {r.abstains}
                    </TableCell>
                    <TableCell className="text-right tabular-nums-mono text-xs font-medium">
                      {formatPct(r.accuracy)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums-mono text-xs">
                      {formatPct(r.coverage, 1)}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {r.stop_kind ? `${r.stop_kind}: ${r.stop_reason ?? ""}` : "Completed"}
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
