import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  Play,
  Square,
  OctagonX,
  Lock,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Download,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { useAuth } from "@/hooks/use-auth";
import { usePaperExecution } from "@/components/research/use-paper-execution";
import { useBrowserBridge } from "@/components/research/use-browser-bridge";
import { ExecutionMonitor } from "@/components/research/execution-monitor";
import { StatusBadge } from "@/components/research/status-badge";
import {
  classifyPredictionStatus,
  MODEL_SHORT_NAMES,
} from "@/components/research/model-status-data";
import { formatPkt, pktDate } from "@/lib/research/metrics";
import {
  ALL_MODELS_AUTO,
  ORIGINAL_EXECUTION_MODELS,
  modelExecutionStats,
  controlSimulation,
  simulationSettingsSchema,
  startVirtualSession,
  virtualAccount,
  type Simulation,
} from "@/lib/research/paper-execution";
import { deriveMonitorSignals } from "@/lib/research/browser-bridge";

const MONITOR_MODELS = ORIGINAL_EXECUTION_MODELS.map((modelId) => ({
  modelId, modelName: MODEL_SHORT_NAMES[modelId] ?? modelId,
}));

export const Route = createFileRoute("/execution")({
  head: () => ({
    meta: [
      { title: "Virtual Paper Execution — WinGo Quant Desk" },
      {
        name: "description",
        content:
          "Isolated WinGo virtual execution controls, explicit simulation assumptions and genuine paper_auto outcome history. Real-money execution locked.",
      },
      { property: "og:title", content: "Virtual Paper Execution — WinGo Quant Desk" },
      {
        property: "og:description",
        content:
          "Virtual account performance and research-only execution history with pre-outcome safeguards.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ExecutionPage,
});
const money = (n: number | null) =>
  n === null
    ? "N/A"
    : n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " VU";

function ExecutionPage() {
  const { user, loading } = useAuth();
  const { session, ready, storageError, transaction, research } = usePaperExecution();
  const [opening, setOpening] = useState("");
  const [stake, setStake] = useState("");
  const [winReturn, setWinReturn] = useState("");
  const [deduction, setDeduction] = useState("");
  const [selectedModel, setSelectedModel] = useState(ALL_MODELS_AUTO);
  const [profitTarget, setProfitTarget] = useState("");
  const [lossLimit, setLossLimit] = useState("");
  const [duration, setDuration] = useState("");
  useEffect(() => {
    if (!ready) return;
    const s = session.settings;
    if (s) {
      setOpening(String(s.opening));
      setStake(String(s.stake));
      setWinReturn(String(s.winReturn));
      setDeduction(String(s.deduction));
      setSelectedModel(s.modelId ?? ALL_MODELS_AUTO);
      setProfitTarget(s.profitTarget === null ? "" : String(s.profitTarget));
      setLossLimit(s.lossLimit === null ? "" : String(s.lossLimit));
      setDuration(s.durationMinutes === null ? "" : String(s.durationMinutes));
    }
  }, [ready, session.settings, session.status]);
  const [formError, setFormError] = useState<string | null>(null);
  const [model, setModel] = useState("all");
  const [status, setStatus] = useState("all");
  const [execution, setExecution] = useState("all");
  const [period, setPeriod] = useState("");
  const [date, setDate] = useState("");
  const [page, setPage] = useState(1);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const account = useMemo(() => virtualAccount(session), [session]);
  const activeModelId = session.status === "ACTIVE" || session.entries.some((e) => e.status === "PENDING")
    ? (session.settings?.modelId ?? ALL_MODELS_AUTO) : selectedModel;
  const activeModelName = activeModelId === ALL_MODELS_AUTO ? "ALL MODELS — AUTO" : activeModelId
    ? (MODEL_SHORT_NAMES[activeModelId] ??
      research.data?.models.find((m) => m.model_id === activeModelId)?.display_name ??
      activeModelId)
    : null;
  const { status: browserStatus, sendStopNow } = useBrowserBridge({
    active: session.status === "ACTIVE",
    modelId: activeModelId,
    modelName: activeModelName,
    predictions: research.data?.predictions ?? [],
    models: MONITOR_MODELS,
  });
  const downloadExtension = async () => {
    setDownloadError(null);
    try {
      const res = await fetch("/wingo-monitor-extension.zip");
      if (!res.ok) throw new Error(`Download failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "wingo-monitor-extension.zip";
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : "Extension download failed.");
    }
  };
  const ledger = useMemo(() => {
    const executed = new Map(session.entries.map((e) => [e.predictionId, e]));
    return (research.data?.predictions ?? [])
      .filter((p) => p.run_mode === "paper_auto")
      .map((p) => ({
        p,
        actual: classifyPredictionStatus(p, research.data?.matchedDraws),
        entry: executed.get(p.id),
      }))
      .filter(
        ({ p, actual, entry }) =>
          (model === "all" || p.model_id === model) &&
          (status === "all" || actual.status === status) &&
          (execution === "all" || (execution === "simulated" ? Boolean(entry) : !entry)) &&
          p.period_number.includes(period.trim()) &&
          (!date ||
            (Number.isFinite(Date.parse(p.issued_at_utc)) && pktDate(p.issued_at_utc) === date)),
      )
      .sort(
        (a, b) =>
          b.p.period_number.localeCompare(a.p.period_number) ||
          a.p.model_id.localeCompare(b.p.model_id),
      );
  }, [research.data, session.entries, model, status, execution, period, date]);
  const pages = Math.max(1, Math.ceil(ledger.length / 25)),
    current = Math.min(page, pages);
  const pending = session.entries.filter((e) => e.status === "PENDING").length;
  const locked = session.status === "ACTIVE" || pending > 0;
  const changeStatus = (status: Simulation["status"]) => {
    if (status !== "ACTIVE") sendStopNow();
    void transaction((prev) => controlSimulation(prev, status, Date.now()));
  };
  function start() {
    const models = research.data?.models.map((m) => m.model_id) ?? [];
    const result = simulationSettingsSchema.safeParse({
      opening: session.settings?.opening ?? (opening.trim() ? Number(opening) : NaN),
      stake: stake.trim() ? Number(stake) : NaN,
      winReturn: session.settings?.winReturn ?? (winReturn.trim() ? Number(winReturn) : NaN),
      deduction: session.settings?.deduction ?? (deduction.trim() ? Number(deduction) : NaN),
      modelId: selectedModel,
      profitTarget: profitTarget.trim() ? Number(profitTarget) : null,
      lossLimit: lossLimit.trim() ? Number(lossLimit) : null,
      durationMinutes: duration.trim() ? Number(duration) : null,
    });
    if (!result.success) {
      setFormError(
        "Enter a positive execution amount and complete the one-time virtual account assumptions; limits are optional.",
      );
      return;
    }
    setFormError(null);
    void transaction((prev) => {
      if (prev.status === "ACTIVE" || prev.entries.some((e) => e.status === "PENDING")) return prev;
      const next = {
        ...prev,
        settings: prev.settings
          ? {
              ...prev.settings,
              profitTarget: result.data.profitTarget,
              lossLimit: result.data.lossLimit,
              durationMinutes: result.data.durationMinutes,
            }
          : result.data,
      };
      return startVirtualSession(next, selectedModel, result.data.stake, models, Date.now());
    });
  }
  if (loading || !user || research.isPending)
    return (
      <OperatorAccessGate
        loading={loading || Boolean(user && research.isPending)}
        user={user}
        pageTitle="Paper Execution"
      />
    );
  if (research.isError || !research.data)
    return (
      <div role="alert" className="text-destructive">
        Operator research evidence unavailable. Simulation is not processing new records.
      </div>
    );
  const data = research.data;
  const configured = session.settings;
  return (
    <div className="min-w-0 space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Paper Execution</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Research execution · genuine paper_auto evidence · PKT
          </p>
        </div>
        <Badge variant="destructive">
          <Lock className="mr-1.5 h-3.5 w-3.5" />
          Real-money locked
        </Badge>
      </header>

      <section
        aria-label="Simulation controls"
        className="sticky top-16 z-10 space-y-4 border-b border-border bg-background py-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Execution Desk</h2>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge
              label={browserStatus.connected ? "Browser CONNECTED" : "Browser DISCONNECTED"}
              tone={browserStatus.connected ? "running" : "paused"}
            />
            <StatusBadge
              label={session.status.replaceAll("_", " ")}
              tone={session.status === "ACTIVE" ? "running" : "pending"}
            />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {browserStatus.connected
            ? `Basant WinGo 30s synced · Period ${browserStatus.detectedPeriod ?? "waiting"} · ${browserStatus.syncState}`
            : browserStatus.extensionInstalled && !browserStatus.platformAuthorized
              ? "Extension detected — confirm platform authorization in the extension popup before connecting."
              : browserStatus.extensionInstalled
                ? "Extension ready — open Basant Club WinGo 30s manually and press START to monitor."
                : "Read-only Chrome extension disconnected · START/STOP controls both paper monitoring and extension overlay."}
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label>Prediction model</Label>
            <Select
              value={selectedModel}
              onValueChange={setSelectedModel}
              disabled={!ready || locked}
            >
              <SelectTrigger aria-label="Selected simulation model">
                <SelectValue placeholder="Select a model" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_MODELS_AUTO}>ALL MODELS — AUTO</SelectItem>
                {data.models.map((m) => (
                  <SelectItem key={m.model_id} value={m.model_id}>
                    {MODEL_SHORT_NAMES[m.model_id] ?? m.display_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="execution-amount">Virtual execution amount (VU)</Label>
            <Input
              id="execution-amount"
              type="number"
              min="0.01"
              step="0.01"
              value={stake}
              onChange={(e) => setStake(e.target.value)}
              disabled={!ready || locked}
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Button
            size="lg"
            className="h-12 text-base"
            onClick={start}
            disabled={!ready || locked || !selectedModel || !stake.trim() || research.isError}
          >
            <Play className="mr-2 h-5 w-5" />
            {session.status === "EMERGENCY_STOP" ? "ACKNOWLEDGE & START" : "START"}
          </Button>
          <Button
            size="lg"
            variant="destructive"
            className="h-12 text-base"
            onClick={() => changeStatus("STOPPED")}
            disabled={!ready || session.status === "STOPPED" || session.status === "EMERGENCY_STOP"}
          >
            <Square className="mr-2 h-5 w-5" />
            STOP
          </Button>
        </div>
        {(storageError || session.error || formError || research.isError) && (
          <p role="alert" className="text-xs text-destructive">
            {storageError ??
              session.error ??
              formError ??
              "Research evidence unavailable; no new executions processed."}
          </p>
        )}
        {session.stopReason && (
          <p role="status" className="text-xs text-muted-foreground">
            {session.stopReason}
          </p>
        )}
        {session.status === "EMERGENCY_STOP" && pending > 0 && (
          <Button variant="outline" onClick={() => changeStatus("STOPPED")} disabled={!ready}>
            <OctagonX className="mr-2 h-4 w-4" />
            Acknowledge emergency stop &amp; settle
          </Button>
        )}
      </section>

      <section aria-label="Virtual account" className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        {[
          ["Virtual balance", money(account.balance)],
          ["Profit / loss", money(account.profit)],
          ["HIT", String(account.wins)],
          ["MISS", String(account.losses)],
          ["Skipped", String(session.skipped.length)],
          ["Pending", String(pending)],
        ].map(([label, value]) => (
          <div key={label} className="min-w-0 border-l-2 border-border pl-3 py-2">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="mt-1 break-words font-mono text-lg font-semibold">{value}</p>
          </div>
        ))}
      </section>

      <section aria-label="Independent model execution" className="space-y-3 border-t border-border pt-4">
        <h2 className="font-semibold">Independent model execution</h2>
        <Table>
          <TableHeader><TableRow>
            {["Model", "Period", "Signal", "HIT", "MISS", "PENDING", "Skipped", "Accuracy", "Streak", "P/L"].map((label) =>
              <TableHead key={label}>{label}</TableHead>)}
          </TableRow></TableHeader>
          <TableBody>
            {deriveMonitorSignals(data.predictions, MONITOR_MODELS, Date.now()).map((m) => {
              const stats = modelExecutionStats(session, m.modelId);
              return <TableRow key={m.modelId}>
                <TableCell className="whitespace-nowrap font-medium">{m.modelName}</TableCell>
                <TableCell className="font-mono">{m.prediction?.periodNumber ?? "N/A"}</TableCell>
                <TableCell>{m.prediction?.signal ?? "N/A"}</TableCell>
                <TableCell>{stats.hits}</TableCell><TableCell>{stats.misses}</TableCell>
                <TableCell>{stats.pending}</TableCell><TableCell>{stats.skipped}</TableCell>
                <TableCell>{stats.accuracy === null ? "N/A" : `${stats.accuracy.toFixed(1)}%`}</TableCell>
                <TableCell className="whitespace-nowrap">{stats.streakStatus ? `${stats.streakStatus} × ${stats.streak}` : "N/A"}</TableCell>
                <TableCell className="whitespace-nowrap">{money(stats.profit)}</TableCell>
              </TableRow>;
            })}
          </TableBody>
        </Table>
      </section>

      <details open={!configured} className="border-t border-border pt-4">
        <summary className="cursor-pointer text-sm font-medium">
          Execution settings &amp; safeguards
        </summary>
        <div className="mt-4 space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {[
              ["Opening balance (VU)", opening, setOpening],
              ["Total win return (× stake)", winReturn, setWinReturn],
              ["Deduction (VU)", deduction, setDeduction],
              ["Profit target (optional)", profitTarget, setProfitTarget],
              ["Loss limit (optional)", lossLimit, setLossLimit],
              ["Duration in minutes (optional)", duration, setDuration],
            ].map(([label, value, setter], i) => (
              <div key={String(label)} className="space-y-1">
                <Label htmlFor={`assumption-${i}`} className="text-xs">
                  {String(label)}
                </Label>
                <Input
                  id={`assumption-${i}`}
                  type="number"
                  min="0"
                  step="any"
                  value={String(value)}
                  disabled={!ready || locked || (i < 3 && Boolean(configured))}
                  onChange={(e) => {
                    if (typeof setter === "function") setter(e.target.value);
                  }}
                />
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-muted-foreground">
              Maximum drawdown: {money(account.drawdown)}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => changeStatus("EMERGENCY_STOP")}
              disabled={!ready || session.status === "EMERGENCY_STOP"}
            >
              <OctagonX className="mr-2 h-4 w-4" />
              Emergency Stop
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Browser-local simulation · continues across app pages while the app remains open;
            background tabs may be throttled. Reopening pauses new executions. Emergency Stop
            freezes settlement. Cloud results collection and paper evaluation remain independent.
          </p>
        </div>
      </details>

      <details className="border-t border-border pt-4">
        <summary className="cursor-pointer text-sm font-medium">
          Chrome extension monitor (read-only)
        </summary>
        <div className="mt-3 space-y-3 text-xs text-muted-foreground">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p>
              Connects this Execution Desk to a manually logged-in Basant Club WinGo 30s tab and
              displays BIG / SMALL / ABSTAIN in a read-only overlay only when periods match.
            </p>
            <Button type="button" variant="outline" size="sm" onClick={() => void downloadExtension()}>
              <Download className="mr-1.5 h-4 w-4" />
              Download Chrome Extension (.zip)
            </Button>
          </div>
          {downloadError && (
            <p role="alert" className="text-destructive">
              {downloadError}
            </p>
          )}
          <ol className="list-decimal space-y-1 pl-5">
            <li>Download and unzip <code>wingo-monitor-extension.zip</code>.</li>
            <li>Open <code>chrome://extensions</code> in Chrome, Edge, or Brave.</li>
            <li>Enable <strong>Developer mode</strong> (top-right toggle).</li>
            <li>
              Click <strong>Load unpacked</strong>, select the unzipped folder, then open the
              extension icon to confirm platform authorization before connecting.
            </li>
          </ol>
          <p>
            Safeguards: zero passwords, tokens, or cookies read; zero automated clicks or wagers;
            stale predictions (&gt; 45s) and mismatched periods are rejected; STOP terminates
            monitoring immediately.
          </p>
        </div>
      </details>

      <details className="border-t border-border pt-4">
        <summary className="cursor-pointer text-sm font-medium">Live monitoring</summary>
        <div className="mt-3">
          <ExecutionMonitor data={data} session={session} />
        </div>
      </details>
      <details className="border-t border-border pt-4">
        <summary className="cursor-pointer text-sm font-medium">Virtual balance history</summary>
        <div className="mt-4 h-56" aria-label="Virtual balance chart">
          {configured ? (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={account.history}>
                <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                <XAxis dataKey="time" hide />
                <YAxis width={60} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
                <Tooltip
                  labelFormatter={(v) => formatPkt(typeof v === "string" ? v : null)}
                  formatter={(v) => money(typeof v === "number" ? v : null)}
                  contentStyle={{
                    background: "var(--card)",
                    borderColor: "var(--border)",
                    color: "var(--foreground)",
                  }}
                />
                <Area
                  dataKey="balance"
                  type="stepAfter"
                  stroke="var(--primary)"
                  fill="var(--primary)"
                  fillOpacity={0.12}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <p className="text-xs text-muted-foreground">N/A — no account assumptions</p>
          )}
        </div>
      </details>

      <details className="border-t border-border pt-4">
        <summary className="cursor-pointer text-sm font-medium">
          Execution history &amp; filters
        </summary>
        <section className="mt-4 min-w-0" aria-label="Execution history">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold">
              Execution History{" "}
              <span className="text-xs text-muted-foreground">({ledger.length} records)</span>
            </h2>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void research.refetch()}
              disabled={research.isFetching}
            >
              <RefreshCw className="mr-1.5 h-4 w-4" />
              Refresh Evidence
            </Button>
          </div>
          <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            <Select
              value={model}
              onValueChange={(v) => {
                setModel(v);
                setPage(1);
              }}
            >
              <SelectTrigger aria-label="Execution model filter">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All six models</SelectItem>
                {data.models.map((m) => (
                  <SelectItem key={m.model_id} value={m.model_id}>
                    {MODEL_SHORT_NAMES[m.model_id] ?? m.display_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={status}
              onValueChange={(v) => {
                setStatus(v);
                setPage(1);
              }}
            >
              <SelectTrigger aria-label="Research status filter">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All outcomes</SelectItem>
                {["HIT", "MISS", "OBSERVED", "ABSTAIN", "PENDING", "PREDICTED"].map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={execution}
              onValueChange={(v) => {
                setExecution(v);
                setPage(1);
              }}
            >
              <SelectTrigger aria-label="Simulation execution filter">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All paper records</SelectItem>
                <SelectItem value="simulated">Simulated only</SelectItem>
                <SelectItem value="observed">Not executed</SelectItem>
              </SelectContent>
            </Select>
            <Input
              aria-label="Execution period filter"
              placeholder="Period number"
              value={period}
              onChange={(e) => {
                setPeriod(e.target.value);
                setPage(1);
              }}
            />
            <Input
              aria-label="Execution PKT date filter"
              type="date"
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  {[
                    "Period",
                    "Time (PKT)",
                    "Model",
                    "Prediction",
                    "Actual",
                    "Research",
                    "Simulated Amount",
                    "Simulated P/L",
                    "Execution Status",
                  ].map((h) => (
                    <TableHead key={h} className="whitespace-nowrap">
                      {h}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {ledger.slice((current - 1) * 25, current * 25).map(({ p, actual, entry }) => (
                  <TableRow key={p.id} className="text-xs">
                    <TableCell className="font-mono">{p.period_number}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      {formatPkt(entry?.executed ?? p.issued_at_utc, true)}
                      {!entry && (
                        <span className="block text-[10px] text-muted-foreground">
                          Research issuance · not executed
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {MODEL_SHORT_NAMES[p.model_id] ?? p.model_id}
                    </TableCell>
                    <TableCell>{p.predicted_size ?? "Abstain"}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      {actual.actualSize ?? "Pending"}
                      {actual.actualNumber !== null ? ` (${actual.actualNumber})` : ""}
                    </TableCell>
                    <TableCell>
                      <StatusBadge
                        label={actual.status === "PREDICTED" ? "PENDING" : actual.status}
                        tone={
                          actual.status === "HIT"
                            ? "running"
                            : actual.status === "MISS"
                              ? "miss"
                              : actual.status === "PREDICTED" || actual.status === "PENDING"
                                ? "pending"
                                : actual.tone
                        }
                      />
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {entry ? money(entry.stake) : "—"}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {entry ? money(entry.profit) : "—"}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {entry
                        ? `SIMULATED ${entry.status}`
                        : p.abstained
                          ? "ABSTAIN · NOT EXECUTED"
                          : "OBSERVED · NOT EXECUTED"}
                    </TableCell>
                  </TableRow>
                ))}
                {!ledger.length && (
                  <TableRow>
                    <TableCell colSpan={9} className="py-8 text-center text-muted-foreground">
                      No genuine paper records match these filters.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
          <div className="mt-3 flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              Page {current} / {pages}
            </span>
            <div className="flex gap-1">
              <Button
                size="icon"
                variant="outline"
                aria-label="Previous execution page"
                disabled={current <= 1}
                onClick={() => setPage(current - 1)}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button
                size="icon"
                variant="outline"
                aria-label="Next execution page"
                disabled={current >= pages}
                onClick={() => setPage(current + 1)}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </section>
      </details>
      <footer className="border-t border-border pt-4 text-xs text-muted-foreground">
        Preserved Basant integration: request signer and legacy dry-run audit retained;{" "}
        {data.basantStatus.executionCount} archived execution records,{" "}
        {data.basantStatus.accounts.length} account bindings. Legacy rows are not virtual-account
        trades. No external betting account connection or wagering request is made by these
        controls.
      </footer>
    </div>
  );
}
