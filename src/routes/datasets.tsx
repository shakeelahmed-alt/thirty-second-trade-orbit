import { createFileRoute } from "@tanstack/react-router";
import { Archive, FileCheck2 } from "lucide-react";
import { useResearchEvidence } from "@/components/research/use-research";
import { useAuth } from "@/hooks/use-auth";
import { OperatorAccessGate } from "@/components/operator-access-gate";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import manifest from "@/lib/research/dataset-manifest.json";
import { formatPkt } from "@/lib/research/metrics";
import { LiveDataStatusPanel } from "@/components/live-data-status-panel";
export const Route = createFileRoute("/datasets")({
  head: () => ({
    meta: [
      { title: "Historical Datasets — WinGo Quant Desk" },
      {
        name: "description",
        content:
          "Preserved research dataset inventory, verified checksums, chronological splits and missing-period status.",
      },
      { property: "og:title", content: "Historical Datasets — WinGo Quant Desk" },
      {
        property: "og:description",
        content: "Original WinGo archives and chronological split integrity evidence.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: DatasetsPage,
});
function DatasetsPage() {
  const { user, loading } = useAuth();
  const query = useResearchEvidence();
  if (loading || !user || query.isPending)
    return (
      <OperatorAccessGate
        loading={loading || Boolean(user && query.isPending)}
        user={user}
        pageTitle="Historical Datasets"
      />
    );
  if (query.isError || !query.data)
    return (
      <div role="alert" className="text-destructive">
        Dataset evidence unavailable.
      </div>
    );
  return (
    <div className="space-y-7">
      <section>
        <p className="mb-2 text-[10px] uppercase text-primary">ARCHIVES & INTEGRITY</p>
        <h1 className="text-3xl font-semibold">Historical Datasets</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Original archives remain unchanged. Cloud collection is a separate append-only ledger.
        </p>
      </section>
      <section className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardContent className="p-5">
            <Archive className="mb-4 h-5 w-5 text-primary" />
            <p className="text-xs text-muted-foreground">Primary preserved research archive</p>
            <p className="mt-2 font-mono text-3xl">652,678</p>
            <p className="mt-2 text-xs text-muted-foreground">
              Verified against the original ZIP · Raw archive: 137,489 records (overlapping, not
              additive)
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <FileCheck2 className="mb-4 h-5 w-5 text-signal-big" />
            <p className="text-xs text-muted-foreground">Dataset integrity</p>
            <p className="mt-2 font-mono text-3xl">8 / 8 verified</p>
            <p className="mt-2 text-xs text-muted-foreground">
              SHA-256 and line counts rechecked on 25 Nov 2026 · Chronological train → validation →
              test splits
            </p>
          </CardContent>
        </Card>
      </section>
      <div role="note" className="border-l-2 border-signal-small pl-4 text-sm">
        <p className="font-medium">697,898-record staging dataset: not verified</p>
        <p className="mt-1 text-xs text-muted-foreground">
          The supplied archive contains 652,678 primary records, not 697,898. No separate staging
          dataset with that count was supplied; preservation of that claimed dataset cannot be
          confirmed.
        </p>
      </div>
      <LiveDataStatusPanel />
      <section>
        <h2 className="mb-4 text-lg font-semibold">Available archive datasets</h2>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Dataset</TableHead>
              <TableHead>Records</TableHead>
              <TableHead>Date range · PKT</TableHead>
              <TableHead>Integrity</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {Object.entries(manifest.datasets).map(([path, d]) => (
              <TableRow key={path}>
                <TableCell className="max-w-72">
                  <p className="break-all font-mono text-xs">{path}</p>
                  <details className="mt-2 text-[10px] text-muted-foreground">
                    <summary className="cursor-pointer">Verified checksum</summary>
                    <p className="mt-1 break-all">{d.sha256}</p>
                  </details>
                </TableCell>
                <TableCell className="font-mono">{d.record_count.toLocaleString()}</TableCell>
                <TableCell className="text-xs text-muted-foreground">
                  {formatPkt(d.first_timestamp, true)}
                  <br />
                  {formatPkt(d.last_timestamp, true)}
                </TableCell>
                <TableCell className="text-xs">
                  {d.corrupted_lines} malformed
                  <br />
                  {d.duplicate_periods} duplicates
                  <br />
                  {d.intra_day_gaps} intra-day gap events
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
      <section className="border-t border-border pt-5 text-xs text-muted-foreground">
        <p>
          Cloud ledger range: {formatPkt(query.data.firstDraw?.drawn_at ?? null)} →{" "}
          {formatPkt(query.data.lastDraw?.drawn_at ?? null)}
        </p>
        <p className="mt-2">
          Full archive files are preserved in the source ZIP, not fully imported into Cloud. Trained
          snapshots do not substitute for raw records. Split datasets overlap the archives and must
          not be summed as unique draws.
        </p>
        <p className="mt-2">
          Historical recovery is on hold: the uploaded brief ended before specifying approved
          sources. The public rolling ten-draw feed cannot recover older gaps.
        </p>
      </section>
    </div>
  );
}
