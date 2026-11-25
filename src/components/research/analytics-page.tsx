import { useMemo, useState } from "react";
import {
  Line,
  LineChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { useResearchEvidence } from "./use-research";
import {
  aggregateAccuracy,
  analyzeStreaks,
  countMetrics,
  pktDate,
  prepareEvidence,
  type Resolution,
} from "@/lib/research/metrics";
import { parseWinGoPeriod } from "@/lib/live-ingestion";
import { ResearchHeading } from "./model-summaries";
import { EvaluationTable } from "./evaluation-table";
export function AnalyticsPage({ streaks = false }: { streaks?: boolean }) {
  const { user, loading } = useAuth();
  const query = useResearchEvidence();
  const [model, setModel] = useState("all");
  const [mode, setMode] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [resolution, setResolution] = useState<Resolution>("daily");
  const prepared = useMemo(() => prepareEvidence(query.data?.predictions ?? []), [query.data]);
  const rows = useMemo(
    () =>
      prepared.rows.filter((p) => {
        const iso = parseWinGoPeriod(p.period_number)?.endTimeIso;
        const date = iso ? pktDate(iso) : "";
        return (
          (model === "all" || p.model_id === model) &&
          (mode === "all" || p.run_mode === mode) &&
          (!from || date >= from) &&
          (!to || date <= to)
        );
      }),
    [prepared, model, mode, from, to],
  );
  const buckets = useMemo(() => aggregateAccuracy(rows, resolution), [rows, resolution]);
  const streak = useMemo(() => analyzeStreaks(rows), [rows]);
  const summary = countMetrics(
    rows.filter((p) => !p.abstained && p.hit === true).length,
    rows.filter((p) => !p.abstained).length,
    rows.filter((p) => p.abstained).length,
  );
  if (loading || !user || query.isPending)
    return (
      <OperatorAccessGate
        loading={loading || Boolean(user && query.isPending)}
        user={user}
        pageTitle={streaks ? "Streak Analysis" : "Accuracy Reports"}
      />
    );
  if (query.isError || !query.data)
    return (
      <div role="alert" className="text-destructive">
        Research evidence unavailable. Please refresh or sign in again.
      </div>
    );
  const modes = [...new Set(query.data.predictions.map((p) => p.run_mode))];
  const comparison = query.data.models.map((m) => {
    const r = rows.filter((p) => p.model_id === m.model_id && !p.abstained);
    return {
      name: m.display_name,
      accuracy: r.length ? (100 * r.filter((p) => p.hit).length) / r.length : null,
    };
  });
  return (
    <div className="space-y-7">
      <section>
        <p className="mb-2 text-[10px] uppercase text-primary">HISTORICAL RESEARCH</p>
        <h1 className="text-3xl font-semibold">
          {streaks ? "Streak Analysis" : "Accuracy Reports"}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {streaks
            ? "Correct and incorrect prediction sequences, bounded by observed continuity."
            : "Resolved historical predictions · Weighted accuracy · Pakistan local calendar."}
        </p>
      </section>
      <section className="flex flex-wrap items-end gap-3 border-y border-border py-4">
        <div className="w-full min-w-0 sm:w-64">
          <Label className="text-xs">Model</Label>
          <Select value={model} onValueChange={setModel}>
            <SelectTrigger className="mt-2" aria-label="Model filter">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All six models</SelectItem>
              {query.data.models.map((m) => (
                <SelectItem key={m.model_id} value={m.model_id}>
                  {m.display_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="w-full sm:w-44">
          <Label className="text-xs">Research track</Label>
          <Select value={mode} onValueChange={setMode}>
            <SelectTrigger className="mt-2" aria-label="Track filter">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All tracks</SelectItem>
              {modes.map((m) => (
                <SelectItem key={m} value={m}>
                  {m}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label htmlFor="research-from" className="text-xs">
            From · PKT
          </Label>
          <Input
            id="research-from"
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="mt-2 w-40"
          />
        </div>
        <div>
          <Label htmlFor="research-to" className="text-xs">
            To · PKT
          </Label>
          <Input
            id="research-to"
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="mt-2 w-40"
          />
        </div>
      </section>
      {from && to && from > to && (
        <p role="alert" className="text-destructive text-sm">
          Start date must be before the end date.
        </p>
      )}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {(streaks
          ? [
              ["Longest correct", String(streak.longestCorrect)],
              ["Longest incorrect", String(streak.longestIncorrect)],
              ["Continuity breaks", String(streak.gapBreaks)],
              ["Eligible predictions", String(rows.length)],
            ]
          : [
              ["Historical accuracy", formatPct(summary.accuracy)],
              ["Scored predictions", summary.bets.toLocaleString()],
              ["Coverage", formatPct(summary.coverage)],
              [
                "95% Wilson interval",
                summary.ci
                  ? `${formatPct(summary.ci.low)} – ${formatPct(summary.ci.high)}`
                  : "Unavailable",
              ],
            ]
        ).map(([label, value]) => (
          <Card key={label}>
            <CardContent className="p-5">
              <p className="text-xs text-muted-foreground">{label}</p>
              <p className="mt-4 font-mono text-2xl">{value}</p>
            </CardContent>
          </Card>
        ))}
      </section>
      <p className="text-xs text-muted-foreground">
        {prepared.excluded} unresolved, late or unverifiable records excluded ·{" "}
        {prepared.duplicates} repeated model/track/period records removed by earliest issuance.
        Historical results are not future guarantees.
      </p>
      {!streaks && (
        <Tabs value={resolution} onValueChange={(v) => setResolution(v as Resolution)}>
          <TabsList className="flex h-auto w-fit flex-wrap">
            {(["hourly", "daily", "weekly", "monthly"] as const).map((r) => (
              <TabsTrigger value={r} key={r} className="capitalize">
                {r}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}
      <section>
        <ResearchHeading
          title={
            streaks
              ? "Streak length distribution"
              : `${resolution[0]?.toUpperCase()}${resolution.slice(1)} accuracy`
          }
          subtitle={
            streaks
              ? "Separate model and track sequences · Abstentions and missing periods break streaks"
              : "Resolved results only · Weekly periods begin Monday · No interpolation across empty buckets"
          }
        />
        <div className="h-72 min-w-0">
          {rows.length === 0 ? (
            <div className="flex h-full items-center justify-center border-y border-border text-sm text-muted-foreground">
              No eligible resolved predictions for this selection.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              {streaks ? (
                <BarChart data={streak.distribution}>
                  <CartesianGrid vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="length" />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Bar
                    dataKey="correct"
                    name="Correct streaks"
                    fill="var(--signal-big)"
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="incorrect"
                    name="Incorrect streaks"
                    fill="var(--destructive)"
                    isAnimationActive={false}
                  />
                </BarChart>
              ) : (
                <LineChart data={buckets}>
                  <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} minTickGap={25} />
                  <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <ReferenceLine y={50} stroke="var(--muted-foreground)" strokeDasharray="4 4" />
                  <Line
                    type="linear"
                    dataKey="accuracyPct"
                    name="Historical accuracy %"
                    stroke="var(--primary)"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                </LineChart>
              )}
            </ResponsiveContainer>
          )}
        </div>
      </section>
      {streaks ? (
        <section>
          <ResearchHeading
            title="Rolling historical accuracy"
            subtitle="Up to 20 contiguous scored predictions per model and track · Window resets at gaps"
          />
          <div className="h-64 min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={streak.rolling}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis
                  dataKey="period"
                  tick={{ fontSize: 10 }}
                  tickFormatter={(v) => String(v).slice(-4)}
                />
                <YAxis domain={[0, 100]} unit="%" />
                <Tooltip />
                {[...new Set(streak.rolling.map((r) => r.model))].map((name, i) => (
                  <Line
                    key={name}
                    dataKey={(r) => (r.model === name ? r.accuracyPct : null)}
                    name={name}
                    stroke={`var(--chart-${(i % 5) + 1})`}
                    dot={false}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>
      ) : (
        <section>
          <ResearchHeading
            title="Model comparison"
            subtitle="Same filtered resolved evidence · Models without eligible observations show no bar"
          />
          <div className="h-64 min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={comparison}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 9 }}
                  tickFormatter={(v) => String(v).split(" ").slice(0, 2).join(" ")}
                  interval={0}
                />
                <YAxis domain={[0, 100]} unit="%" />
                <Tooltip />
                <Bar
                  dataKey="accuracy"
                  name="Accuracy %"
                  fill="var(--chart-2)"
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}
      <section>
        <ResearchHeading
          title={streaks ? "Streak distribution details" : "Accuracy breakdown"}
          subtitle={
            streaks
              ? "Observed contiguous sequences only"
              : "Correct and incorrect counts exclude abstentions"
          }
        />
        <Table>
          <TableHeader>
            <TableRow>
              {(streaks
                ? ["Length", "Correct streaks", "Incorrect streaks"]
                : ["Period · PKT", "Correct", "Incorrect", "Abstained", "Accuracy", "Coverage"]
              ).map((h) => (
                <TableHead key={h}>{h}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {streaks
              ? streak.distribution.map((d) => (
                  <TableRow key={d.length}>
                    <TableCell>{d.length}</TableCell>
                    <TableCell>{d.correct}</TableCell>
                    <TableCell>{d.incorrect}</TableCell>
                  </TableRow>
                ))
              : buckets.map((b) => (
                  <TableRow key={b.label}>
                    <TableCell className="font-mono text-xs">{b.label}</TableCell>
                    <TableCell>{b.hits}</TableCell>
                    <TableCell>{b.incorrect}</TableCell>
                    <TableCell>{b.abstains}</TableCell>
                    <TableCell>{formatPct(b.accuracy)}</TableCell>
                    <TableCell>{formatPct(b.coverage)}</TableCell>
                  </TableRow>
                ))}
          </TableBody>
        </Table>
      </section>
      {!streaks && (
        <section>
          <ResearchHeading
            title="Preserved offline evaluation reports"
            subtitle="Original holdouts and saved backtests · Independent of the resolved-record filters above"
          />
          <EvaluationTable reports={query.data.reports} />
          <p className="mt-3 text-xs text-muted-foreground">
            Original evaluation dates are shown when recorded. Markov v2 has no preserved
            independent holdout report. Missing dates are not replaced with import dates.
          </p>
        </section>
      )}
    </div>
  );
}
