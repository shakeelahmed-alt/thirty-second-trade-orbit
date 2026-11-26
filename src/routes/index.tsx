import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowUpRight, Database, Radio, ShieldCheck, AlertTriangle } from "lucide-react";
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
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
import { DigitBall, SizeSignalPill } from "@/components/signal-badges";
import { useAuth } from "@/hooks/use-auth";
import { getDrawsAndResearch, getLiveDataStatus } from "@/functions/wingo.functions";
import { useResearchEvidence } from "@/components/research/use-research";
import { ModelSummaries, ResearchHeading } from "@/components/research/model-summaries";
import { formatPkt } from "@/lib/research/metrics";
import { SystemStatusStrip } from "@/components/research/system-status-strip";
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Command Center — WinGo Quant Desk" },
      {
        name: "description",
        content:
          "Observed WinGo 30-second outcomes, collection health, and preserved historical research models.",
      },
      { property: "og:title", content: "Command Center — WinGo Quant Desk" },
      {
        property: "og:description",
        content: "Research-only WinGo outcome monitoring and historical performance.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: CommandCenterPage,
});
function CommandCenterPage() {
  const { user, loading } = useAuth();
  const research = useResearchEvidence();
  const read = getDrawsAndResearch;
  const statusFn = useServerFn(getLiveDataStatus);
  const draws = useQuery({
    queryKey: ["wingo-draws-research", user?.id, "command"],
    queryFn: () => read({ data: { limit: 20 } }),
    enabled: Boolean(user),
    refetchInterval: 30000,
  });
  const status = useQuery({
    queryKey: ["wingo-live-data-status"],
    queryFn: () => statusFn(),
    enabled: Boolean(user),
    refetchInterval: 30000,
  });
  if (loading || !user || research.isPending)
    return (
      <OperatorAccessGate
        loading={loading || Boolean(user && research.isPending)}
        user={user}
        pageTitle="Command Center"
      />
    );
  if (research.isError)
    return (
      <div role="alert" className="text-destructive">
        Research records could not be loaded. Please refresh or sign in again.
      </div>
    );
  const data = research.data;
  if (!data) return null;
  const health = status.data?.authorized ? status.data : null;
  const kpis = [
    {
      label: "Stored draw records",
      value: health?.totalStoredRecords.toLocaleString() ?? "—",
      detail: `${health?.archiveRecordCount.toLocaleString() ?? "—"} archive records`,
      icon: Database,
      tone: "bg-primary/10 text-primary",
    },
    {
      label: "Actual live outcomes",
      value: health?.liveIngestedRecordCount.toLocaleString() ?? "—",
      detail: "Completed public results only",
      icon: Radio,
      tone: "bg-signal-big-soft text-signal-big",
    },
    {
      label: "Missing periods",
      value: health?.missingPeriodsTotal.toLocaleString() ?? "—",
      detail: "Historical break + live gaps",
      icon: AlertTriangle,
      tone: "bg-signal-small-soft text-signal-small",
    },
    {
      label: "Scheduler heartbeat",
      value:
        health?.schedulerHeartbeat === "receiving"
          ? "Receiving"
          : health?.schedulerHeartbeat === "overdue"
            ? "Overdue"
            : "Unverified",
      detail: "Every minute · persisted deliveries",
      icon: ShieldCheck,
      tone: "bg-primary/10 text-primary",
    },
  ];
  const chart = data.models.map((m) => ({
    name: m.family.replaceAll("_", " "),
    accuracy: m.accuracy === null ? null : 100 * m.accuracy,
  }));
  return (
    <div className="space-y-8">
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 text-[10px] font-medium uppercase text-primary">
            WINGO / 30 SECOND RESEARCH
          </p>
          <h1 className="text-3xl font-semibold">Research Overview</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            WinGo 30s · Prospective paper performance
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to="/reports">
            Accuracy reports <ArrowUpRight className="ml-2 h-4 w-4" />
          </Link>
        </Button>
      </section>
      <SystemStatusStrip health={health} predictions={data.predictions} />
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((k) => (
          <Card key={k.label} className="min-w-0">
            <CardContent className="flex items-start gap-3 p-5">
              <span
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg ${k.tone}`}
              >
                <k.icon className="h-6 w-6" />
              </span>
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">{k.label}</p>
                <p className="mt-2 break-words font-mono text-2xl font-medium">{k.value}</p>
                <p className="mt-2 text-[11px] text-muted-foreground">{k.detail}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </section>
      <section>
        <ResearchHeading
          title="Live Model Status"
          subtitle="Six original models · paper_auto · Recorded evaluation evidence"
          link
        />
        <ModelSummaries models={data.models} predictions={data.predictions} />
        <p className="mt-3 text-[11px] text-muted-foreground">
          Paper accuracy is based on resolved prospective evaluations; historical snapshots remain separate.
        </p>
      </section>
      <LiveDataStatusPanel />
      <section className="grid gap-8 xl:grid-cols-2">
        <div className="min-w-0">
          <ResearchHeading
            title="Historical model comparison"
            subtitle="Cumulative snapshot accuracy · 50% reference"
          />
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart} margin={{ left: -15, right: 10 }}>
                <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 10 }}
                  interval={0}
                  tickFormatter={(v) => String(v).split(" ").slice(0, 1).join(" ")}
                />
                <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 11 }} />
                <Tooltip />
                <ReferenceLine y={50} stroke="var(--muted-foreground)" strokeDasharray="4 4" />
                <Bar
                  dataKey="accuracy"
                  name="Historical accuracy %"
                  fill="var(--primary)"
                  radius={[3, 3, 0, 0]}
                  maxBarSize={35}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="min-w-0">
          <ResearchHeading
            title="Recent observed outcomes"
            subtitle="Newest completed results · No simulated data"
          />
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Period</TableHead>
                <TableHead>Result</TableHead>
                <TableHead>Size</TableHead>
                <TableHead>Time · PKT</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {draws.data?.draws.slice(0, 5).map((d) => (
                <TableRow key={d.period_number}>
                  <TableCell className="font-mono text-[11px]">{d.period_number}</TableCell>
                  <TableCell>
                    <DigitBall digit={d.result_number} color={d.color} />
                  </TableCell>
                  <TableCell>
                    <SizeSignalPill size={d.size === "big" ? "big" : "small"} />
                  </TableCell>
                  <TableCell title={d.drawn_at ?? ""} className="text-xs text-muted-foreground">
                    {formatPkt(d.drawn_at, true)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Button asChild variant="ghost" size="sm" className="mt-2">
            <Link to="/draws">
              Full draw ledger <ArrowUpRight className="ml-2 h-4 w-4" />
            </Link>
          </Button>
        </div>
      </section>
    </div>
  );
}
