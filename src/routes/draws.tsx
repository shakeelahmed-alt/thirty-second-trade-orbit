import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
import { LiveDataStatusPanel } from "@/components/live-data-status-panel";
import { DigitBall, formatPct, SizeSignalPill } from "@/components/signal-badges";
import { useAuth } from "@/hooks/use-auth";
import { formatPkt } from "@/lib/research/metrics";
import { getDrawsAndResearch } from "@/functions/wingo.functions";

export const Route = createFileRoute("/draws")({
  head: () => ({
    meta: [
      { title: "Draws & Research Protocol — WinGo Quant Desk" },
      {
        name: "description",
        content:
          "Browse the canonical WinGo 30s draws store and inspect offline research protocol and 600k-split evaluation reports.",
      },
      { property: "og:title", content: "Draws & Research Protocol — WinGo Quant Desk" },
      {
        property: "og:description",
        content: "Canonical WinGo 30s draws ledger and research evaluation benchmarks.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: DrawsAndResearchPage,
});

function DrawsAndResearchPage() {
  const { user, loading: authLoading } = useAuth();
  const [search, setSearch] = useState("");
  const [sizeFilter, setSizeFilter] = useState("all");

  const drawsQuery = useQuery({
    queryKey: ["wingo-draws-research", user?.id ?? "anon", search, sizeFilter],
    queryFn: () => {
      const params: { search?: string; size?: string; limit: number } = { limit: 120 };
      if (search.trim()) params.search = search.trim();
      if (sizeFilter !== "all") params.size = sizeFilter;
      return getDrawsAndResearch({ data: params });
    },
    enabled: Boolean(user),
    staleTime: 10_000,
  });

  if (authLoading || !user || (drawsQuery.isLoading && !drawsQuery.data)) {
    return (
      <OperatorAccessGate
        loading={authLoading || drawsQuery.isLoading}
        user={user}
        pageTitle="Draws & Research Protocol"
      />
    );
  }
  if (!drawsQuery.data || !drawsQuery.data.authorized) {
    return (
      <OperatorAccessGate
        loading={false}
        user={user}
        authorized={false}
        pageTitle="Draws & Research Protocol"
      />
    );
  }

  const data = drawsQuery.data;
  const reports = data?.reports ?? [];
  const draws = data?.draws ?? [];

  return (
    <div className="space-y-6">
      <section className="border-b border-border pb-4">
        <h1 className="text-2xl font-bold tracking-tight">Draws Ledger & Research Protocol</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {(data?.totalDraws ?? 0).toLocaleString()} canonical WinGo 30s draws in Lovable Cloud
          (latest 2,000 migrated from the preserved source archive; full raw archives remain in the
          source ZIP).
        </p>
      </section>

      <LiveDataStatusPanel />

      <Card>
        <CardHeader>
          <CardTitle>Research Protocol & Evaluation Benchmarks</CardTitle>
          <CardDescription>
            Migrated offline edge-hunt benchmarks (600k chronological splits) and saved walk-forward
            runs
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Report</TableHead>
                <TableHead>Category</TableHead>
                <TableHead className="text-right">Played / Eval</TableHead>
                <TableHead className="text-right">Accuracy</TableHead>
                <TableHead className="text-right">Coverage</TableHead>
                <TableHead className="text-right">p-value</TableHead>
                <TableHead>Edge</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {reports.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <div className="font-medium text-sm">{r.title}</div>
                    <div className="tabular-nums-mono text-xs text-muted-foreground">
                      {r.model_id ?? r.eval_key}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{r.category}</Badge>
                  </TableCell>
                  <TableCell className="text-right tabular-nums-mono text-xs">
                    {r.n_played !== null ? r.n_played.toLocaleString() : "—"} /{" "}
                    {r.n_eval !== null ? r.n_eval.toLocaleString() : "—"}
                  </TableCell>
                  <TableCell className="text-right tabular-nums-mono text-xs font-medium">
                    {formatPct(r.accuracy)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums-mono text-xs">
                    {formatPct(r.coverage, 1)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums-mono text-xs">
                    {r.p_value !== null ? r.p_value.toExponential(2) : "—"}
                  </TableCell>
                  <TableCell>
                    {r.edge_claim === null ? (
                      <span className="text-xs text-muted-foreground">Spec</span>
                    ) : r.edge_claim ? (
                      <Badge>Significant</Badge>
                    ) : (
                      <Badge variant="secondary">Null</Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Canonical WinGo 30s Draws</CardTitle>
            <CardDescription>Append-only ground truth keyed by period_number</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              className="w-48 tabular-nums-mono text-xs"
              placeholder="Filter period…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Select value={sizeFilter} onValueChange={setSizeFilter}>
              <SelectTrigger className="w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All sizes</SelectItem>
                <SelectItem value="big">Big (5–9)</SelectItem>
                <SelectItem value="small">Small (0–4)</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Period Number</TableHead>
                <TableHead>Digit</TableHead>
                <TableHead>Size</TableHead>
                <TableHead>Color</TableHead>
                <TableHead>Source</TableHead>
                <TableHead className="text-right">Drawn At · PKT</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {draws.map((d) => (
                <TableRow key={d.period_number}>
                  <TableCell className="tabular-nums-mono text-xs">{d.period_number}</TableCell>
                  <TableCell>
                    <DigitBall digit={d.result_number} color={d.color} />
                  </TableCell>
                  <TableCell>
                    <SizeSignalPill size={d.size === "big" ? "big" : "small"} />
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{d.color}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{d.source}</TableCell>
                  <TableCell className="text-right tabular-nums-mono text-xs text-muted-foreground">
                    {formatPkt(d.drawn_at)}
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
