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
  formatPkt,
  pktDate,
  prepareEvidence,
  type Resolution,
} from "@/lib/research/metrics";
import { computeCalibrationMetrics } from "@/lib/research/calibration";
import { parseWinGoPeriod } from "@/lib/live-ingestion";
import {
  FRESH_EVALUATION_START_PERIOD,
  isInFreshEvaluationWindow,
} from "@/lib/research/paper-eval";
import type { EvaluationWindowScope } from "./model-status-data";
import { ResearchHeading } from "./model-summaries";
import { EvaluationTable } from "./evaluation-table";
export function AnalyticsPage({ streaks = false }: { streaks?: boolean }) {
  const { user, loading } = useAuth();
  const query = useResearchEvidence();
  const [model, setModel] = useState("all");
  const [mode, setMode] = useState("all");
  const [epoch, setEpoch] = useState<EvaluationWindowScope>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [resolution, setResolution] = useState<Resolution>("daily");
  const prepared = useMemo(() => prepareEvidence(query.data?.predictions ?? []), [query.data]);
  const rows = useMemo(
    () =>
      prepared.rows.filter((p) => {
        const iso = parseWinGoPeriod(p.period_number)?.endTimeIso;
        const date = iso ? pktDate(iso) : "";
        const inFresh = isInFreshEvaluationWindow(p);
        return (
          (model === "all" || p.model_id === model) &&
          (mode === "all" || p.run_mode === mode) &&
          (epoch === "all" || (epoch === "fresh" ? inFresh : !inFresh)) &&
          (!from || date >= from) &&
          (!to || date <= to)
        );
      }),
    [prepared, model, mode, epoch, from, to],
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
  const calibrationRows = query.data.models.map((m) => ({
    model: m,
    cal: computeCalibrationMetrics(rows, m.model_id),
  }));
  const runtimeStates = query.data.runtimeStates ?? [];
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
        <div className="w-full sm:w-48">
          <Label className="text-xs">Evaluation window</Label>
          <Select value={epoch} onValueChange={(v) => setEpoch(v as EvaluationWindowScope)}>
            <SelectTrigger className="mt-2" aria-label="Evaluation window filter">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All periods</SelectItem>
              <SelectItem value="fresh">Fresh (≥ {FRESH_EVALUATION_START_PERIOD.slice(-4)})</SelectItem>
              <SelectItem value="previous">
                Previous (&lt; {FRESH_EVALUATION_START_PERIOD.slice(-4)})
              </SelectItem>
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
            title="Probability calibration & score semantics"
            subtitle="Proper scoring rules (Brier, log loss, 10-bin ECE) evaluated strictly on p_big for probabilistic models · Non-probabilistic vote/LUT gates show N/A"
          />
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Model</TableHead>
                  <TableHead>Score type</TableHead>
                  <TableHead className="text-right">N (prob)</TableHead>
                  <TableHead className="text-right">Brier</TableHead>
                  <TableHead className="text-right">Log loss</TableHead>
                  <TableHead className="text-right">ECE (10-bin)</TableHead>
                  <TableHead className="text-right">Active P(win) / Obs</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {calibrationRows.map(({ model: m, cal }) => (
                  <TableRow key={m.model_id}>
                    <TableCell className="text-xs font-medium">{m.display_name}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{cal.scoreLabel}</TableCell>
                    <TableCell className="tabular-nums-mono text-right text-xs">
                      {cal.eligible ? cal.nProbabilistic.toLocaleString() : "N/A"}
                    </TableCell>
                    <TableCell className="tabular-nums-mono text-right text-xs">
                      {cal.brierScore !== null ? cal.brierScore.toFixed(4) : "N/A"}
                    </TableCell>
                    <TableCell className="tabular-nums-mono text-right text-xs">
                      {cal.logLoss !== null ? cal.logLoss.toFixed(4) : "N/A"}
                    </TableCell>
                    <TableCell className="tabular-nums-mono text-right text-xs">
                      {cal.ece !== null ? formatPct(cal.ece) : "N/A"}
                    </TableCell>
                    <TableCell className="tabular-nums-mono text-right text-xs">
                      {cal.eligible &&
                      cal.activeMeanPredictedWinProb !== null &&
                      cal.activeEmpiricalWinRate !== null
                        ? `${formatPct(cal.activeMeanPredictedWinProb)} / ${formatPct(cal.activeEmpiricalWinRate)}`
                        : "N/A"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>
      )}
      {!streaks && (
        <section>
          <ResearchHeading
            title="Persistent isolated rolling research states"
            subtitle="Separate paper_rolling_exp runtime states for the 3 online models · Original model_configs baselines stay immutable"
          />
          {runtimeStates.length === 0 ? (
            <p className="border-y border-border py-4 text-xs text-muted-foreground">
              No persistent isolated runtime states initialized yet. They initialize automatically on the next scheduled tick.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Model</TableHead>
                    <TableHead>Baseline watermark</TableHead>
                    <TableHead>Runtime watermark</TableHead>
                    <TableHead className="text-right">Baseline / Exp updates</TableHead>
                    <TableHead className="text-right">Gap halts</TableHead>
                    <TableHead className="text-right">Updated · PKT</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {runtimeStates.map((rs) => (
                    <TableRow key={rs.model_id}>
                      <TableCell className="font-mono text-xs">{rs.model_id}</TableCell>
                      <TableCell className="tabular-nums-mono text-xs text-muted-foreground">
                        {rs.baseline_watermark_period ?? "—"}
                      </TableCell>
                      <TableCell className="tabular-nums-mono text-xs">
                        {rs.runtime_watermark_period ?? "—"}
                      </TableCell>
                      <TableCell className="tabular-nums-mono text-right text-xs">
                        {rs.baseline_updates_count.toLocaleString()} / +
                        {rs.experimental_updates_count.toLocaleString()}
                      </TableCell>
                      <TableCell className="tabular-nums-mono text-right text-xs">
                        {rs.gap_halts_count}
                      </TableCell>
                      <TableCell className="tabular-nums-mono text-right text-xs text-muted-foreground">
                        {formatPkt(rs.updated_at, true)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </section>
      )}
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
