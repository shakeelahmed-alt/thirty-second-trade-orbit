import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/hooks/use-auth";
import { useResearchEvidence } from "@/components/research/use-research";
import { OperatorAccessGate } from "@/components/operator-access-gate";
import { LiveDataStatusPanel } from "@/components/live-data-status-panel";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatPkt } from "@/lib/research/metrics";
import usage from "@/lib/research/usage-snapshot.json";
export const Route = createFileRoute("/health")({
  head: () => ({
    meta: [
      { title: "System Health & Usage — WinGo Quant Desk" },
      {
        name: "description",
        content:
          "Persisted collection health, error logs, scheduled ingestion counts and dated Cloud usage evidence.",
      },
      { property: "og:title", content: "System Health & Usage — WinGo Quant Desk" },
      {
        property: "og:description",
        content: "Actual outcome collection status and clearly labeled resource estimates.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: HealthPage,
});
function HealthPage() {
  const { user, loading } = useAuth();
  const query = useResearchEvidence();
  if (loading || !user || query.isPending)
    return (
      <OperatorAccessGate
        user={user}
        loading={loading || Boolean(user && query.isPending)}
        pageTitle="System Health"
      />
    );
  if (query.isError || !query.data)
    return (
      <div role="alert" className="text-destructive">
        System evidence unavailable.
      </div>
    );
  return (
    <div className="space-y-7">
      <section>
        <p className="mb-2 text-[10px] uppercase text-primary">OPERATIONS / RESEARCH ONLY</p>
        <h1 className="text-3xl font-semibold">System Health & Usage</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Persisted collection evidence · Resource measurements and estimates shown separately.
        </p>
      </section>
      <LiveDataStatusPanel />
      <section className="grid gap-4 sm:grid-cols-3">
        {[
          ["Scheduled deliveries · today UTC", query.data.scheduledDay],
          ["Scheduled deliveries · month UTC", query.data.scheduledMonth],
          ["Scheduled deliveries · all retained logs", query.data.scheduledTotal],
        ].map(([label, value]) => (
          <Card key={label}>
            <CardContent className="p-5">
              <p className="text-xs text-muted-foreground">{label}</p>
              <p className="mt-3 font-mono text-2xl">{value}</p>
            </CardContent>
          </Card>
        ))}
      </section>
      <p className="text-xs text-muted-foreground">
        Counts reflect persisted handler logs, including failed attempts; they do not represent
        unlogged scheduler dispatches.
      </p>
      <section>
        <h2 className="mb-4 text-lg font-semibold">Cloud resource evidence</h2>
        <p className="mb-4 text-xs text-muted-foreground">
          Dated snapshot: {formatPkt(usage.observedAtUtc)} · Not a live billing feed · Recording
          window: 25 Nov 2026 UTC (partial day / month).
        </p>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Resource</TableHead>
              <TableHead>Recorded quantity</TableHead>
              <TableHead>Requested credits</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>Database size / disk use</TableCell>
              <TableCell>
                {usage.databaseSizeMb} MB / {usage.diskUsedPercent}%
              </TableCell>
              <TableCell>Not separately recorded</TableCell>
            </TableRow>
            <TableRow>
              <TableCell>Database compute</TableCell>
              <TableCell>{usage.computeHours} instance-hours</TableCell>
              <TableCell>{usage.computeRequestedCredits}</TableCell>
            </TableRow>
            <TableRow>
              <TableCell>Network egress</TableCell>
              <TableCell>{usage.egressGb} GB</TableCell>
              <TableCell>{usage.egressRequestedCredits}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
        <p className="mt-3 text-xs text-muted-foreground">
          Requested credits are recorded usage, not recorded deductions or cash paid. Recording can
          lag activity. Full-month usage and actual invoices are unavailable here.
        </p>
      </section>
      <section className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardContent className="p-5">
            <p className="text-xs text-muted-foreground">Continuous operation · estimate</p>
            <p className="mt-3 font-mono text-2xl">~56.11 credits / 30 days</p>
            <p className="mt-3 text-xs text-muted-foreground">
              55.741824 compute credits + 0.0648 for 43,200 scheduled HTTP requests + 0.30
              worker-days.
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              Assumes one continuously running current-size server, one request/minute and 30
              worker-days. Excludes visitor traffic, allocated database storage, network and funding
              allowances. Not a cash invoice or guaranteed total.
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-xs text-muted-foreground">Backup status · reported evidence</p>
            <p className="mt-3 text-sm font-medium">{formatPkt(usage.backupReportedUtc)}</p>
            <p className="mt-3 text-xs text-muted-foreground">
              Newest backup timestamp provided by the administrator. Inventory and successful
              restore were not independently verified. No live backup-status integration is
              available.
            </p>
          </CardContent>
        </Card>
      </section>
      <section>
        <h2 className="mb-4 text-lg font-semibold">Recent collection logs</h2>
        <Table>
          <TableHeader>
            <TableRow>
              {[
                "Time · PKT",
                "Trigger",
                "Status",
                "Latency",
                "Added",
                "Duplicates",
                "Conflicts",
                "Rejected",
                "Error",
              ].map((h) => (
                <TableHead key={h}>{h}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.data.recentIngestionLogs.map((l) => (
              <TableRow key={l.id}>
                <TableCell className="whitespace-nowrap text-xs">
                  {formatPkt(l.synced_at, true)}
                </TableCell>
                <TableCell className="text-xs">{l.trigger_source}</TableCell>
                <TableCell className={l.error_message ? "text-destructive" : "text-signal-big"}>
                  {l.connection_status}
                </TableCell>
                <TableCell>{l.latency_ms} ms</TableCell>
                <TableCell>{l.inserted_count}</TableCell>
                <TableCell>{l.duplicate_count}</TableCell>
                <TableCell>{l.conflict_count}</TableCell>
                <TableCell>{l.rejected_count}</TableCell>
                <TableCell className="max-w-64 whitespace-normal text-xs">
                  {l.error_message ?? "None"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
      <p className="border-t border-border pt-4 text-xs text-muted-foreground">
        Live automated Cloud billing/storage/backup monitoring would require a separate integration
        and approval; no new monitoring infrastructure or scheduler changes were introduced.
      </p>
    </div>
  );
}
