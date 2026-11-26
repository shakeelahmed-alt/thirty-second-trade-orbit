import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  Play,
  Pause,
  Square,
  OctagonX,
  Lock,
  RefreshCw,
  Save,
  ChevronLeft,
  ChevronRight,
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
import { useResearchEvidence } from "@/components/research/use-research";
import { usePaperExecution } from "@/components/research/use-paper-execution";
import {
  classifyPredictionStatus,
  MODEL_SHORT_NAMES,
} from "@/components/research/model-status-data";
import { formatPkt, pktDate } from "@/lib/research/metrics";
import {
  controlSimulation,
  simulationSettingsSchema,
  virtualAccount,
  type Simulation,
} from "@/lib/research/paper-execution";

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
  const research = useResearchEvidence();
  const { session, ready, storageError, transaction } = usePaperExecution(
    user?.id,
    research.isError ? undefined : research.data,
  );
  const [opening, setOpening] = useState("");
  const [stake, setStake] = useState("");
  const [winReturn, setWinReturn] = useState("");
  const [deduction, setDeduction] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [model, setModel] = useState("all");
  const [status, setStatus] = useState("all");
  const [execution, setExecution] = useState("all");
  const [period, setPeriod] = useState("");
  const [date, setDate] = useState("");
  const [page, setPage] = useState(1);
  const account = useMemo(() => virtualAccount(session), [session]);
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
  const changeStatus = (s: Simulation["status"]) =>
    void transaction((prev) => controlSimulation(prev, s, Date.now()));
  function saveSettings() {
    if ([opening, stake, winReturn, deduction].some((v) => !v.trim())) {
      setFormError("Enter all four assumptions explicitly, including zero deductions if intended.");
      return;
    }
    const result = simulationSettingsSchema.safeParse({
      opening: Number(opening),
      stake: Number(stake),
      winReturn: Number(winReturn),
      deduction: Number(deduction),
    });
    if (!result.success) {
      setFormError(
        "Opening funds, return and deductions must be non-negative; stake must be positive.",
      );
      return;
    }
    setFormError(null);
    void transaction((prev) =>
      prev.entries.length || prev.status === "ACTIVE"
        ? prev
        : { ...prev, settings: result.data, error: null },
    );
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
            Isolated virtual account · genuine paper_auto evidence · PKT
          </p>
        </div>
        <Badge variant="destructive">
          <Lock className="mr-1.5 h-3.5 w-3.5" />
          Real-money locked
        </Badge>
      </header>

      <section className="desk-panel rounded-lg p-4" aria-label="Simulation controls">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">Execution Control</h2>
          <Badge variant={session.status === "EMERGENCY_STOP" ? "destructive" : "outline"}>
            {session.status.replaceAll("_", " ")}
          </Badge>
        </div>
        <div className="my-4 flex flex-wrap gap-2">
          <Button
            onClick={() => changeStatus("ACTIVE")}
            disabled={!ready || !configured || session.status === "ACTIVE" || research.isError}
          >
            <Play className="mr-1.5 h-4 w-4" />
            {session.status === "EMERGENCY_STOP"
              ? "Acknowledge & Restart Paper"
              : "Start Paper Execution"}
          </Button>
          <Button
            variant="outline"
            onClick={() => changeStatus("PAUSED")}
            disabled={!ready || session.status !== "ACTIVE"}
          >
            <Pause className="mr-1.5 h-4 w-4" />
            Pause Paper Execution
          </Button>
          <Button
            variant="outline"
            onClick={() => changeStatus("STOPPED")}
            disabled={!ready || session.status === "EMERGENCY_STOP" || session.status === "STOPPED"}
          >
            <Square className="mr-1.5 h-4 w-4" />
            Stop Paper Execution
          </Button>
          <Button
            variant="destructive"
            onClick={() => changeStatus("EMERGENCY_STOP")}
            disabled={!ready || session.status === "EMERGENCY_STOP"}
          >
            <OctagonX className="mr-1.5 h-4 w-4" />
            Emergency Stop
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Browser-local virtual session only; new executions require this page to remain open.
          Pause/Stop block new entries; existing entries can settle. Emergency Stop freezes both.
          Reopening pauses admission. Cloud outcome collection and paper evaluation continue
          independently.
        </p>
        <div
          role="status"
          className={`mt-3 text-xs ${storageError || session.error || formError ? "text-destructive" : "text-signal-big"}`}
        >
          Error Status: {storageError ?? session.error ?? formError ?? "No simulation errors"}
        </div>
      </section>

      <section aria-label="Virtual account" className="space-y-3">
        <h2 className="font-semibold">
          Virtual Account{" "}
          <span className="text-xs font-normal text-muted-foreground">
            — VU = virtual units, not real funds
          </span>
        </h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            ["Virtual Opening Balance", money(account.opening)],
            ["Current Virtual Balance", money(account.balance)],
            ["Simulated Profit / Loss", money(account.profit)],
            ["Maximum Drawdown", money(account.drawdown)],
            ["Total Simulated Executions", String(session.entries.length)],
            ["Total Simulated Wins", String(account.wins)],
            ["Total Simulated Losses", String(account.losses)],
            [
              "Pending Executions",
              String(session.entries.filter((e) => e.status === "PENDING").length),
            ],
          ].map(([label, value]) => (
            <div key={label} className="desk-panel min-w-0 rounded-lg p-3">
              <div className="text-[11px] text-muted-foreground">{label}</div>
              <div className="mt-2 break-words font-mono text-lg font-semibold">{value}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="grid gap-5 lg:grid-cols-2">
        <div className="desk-panel min-w-0 rounded-lg p-4">
          <h2 className="mb-3 font-semibold">Simulation Assumptions</h2>
          {configured ? (
            <p className="mb-3 text-xs text-muted-foreground">
              User-defined, unverified scenario: opening {money(configured.opening)}, stake{" "}
              {money(configured.stake)}, total win return {configured.winReturn}× stake, deduction{" "}
              {money(configured.deduction)} per settled execution. Loss forfeits stake. No provider
              payout or fee verification.
            </p>
          ) : (
            <p className="mb-3 text-xs text-muted-foreground">
              Payouts and deductions are unverified. No defaults assumed; financial results remain
              N/A until all values are supplied.
            </p>
          )}
          <div className="grid grid-cols-2 gap-3">
            {[
              ["Virtual opening balance (VU)", opening, setOpening],
              ["Simulated stake (VU)", stake, setStake],
              ["Total win return (× stake)", winReturn, setWinReturn],
              ["Deduction per execution (VU)", deduction, setDeduction],
            ].map(([label, value, setter], i) => (
              <div key={String(label)} className="space-y-1">
                <Label htmlFor={`virtual-${i}`} className="text-xs">
                  {String(label)}
                </Label>
                <Input
                  id={`virtual-${i}`}
                  type="number"
                  min="0"
                  step="any"
                  value={String(value)}
                  disabled={!ready || session.entries.length > 0 || session.status === "ACTIVE"}
                  onChange={(e) => {
                    if (typeof setter === "function") setter(e.target.value);
                  }}
                />
              </div>
            ))}
          </div>
          <Button
            className="mt-3"
            variant="outline"
            onClick={saveSettings}
            disabled={!ready || session.entries.length > 0 || session.status === "ACTIVE"}
          >
            <Save className="mr-1.5 h-4 w-4" />
            Save Virtual Assumptions
          </Button>
          <p className="mt-2 text-[11px] text-muted-foreground">
            Assumptions lock after the first simulated execution. Outcomes already known are
            observed only, never retrospectively traded.
          </p>
        </div>
        <div className="desk-panel min-w-0 rounded-lg p-4">
          <h2 className="font-semibold">Historical Virtual Balance</h2>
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
              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                N/A — virtual assumptions not configured
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="desk-panel min-w-0 rounded-lg p-4" aria-label="Execution history">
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
                    <Badge variant="outline">
                      {actual.status === "PREDICTED" ? "PENDING" : actual.status}
                    </Badge>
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
