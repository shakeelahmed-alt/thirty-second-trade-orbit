import { Cpu, LockKeyhole, ArrowUpRight } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatPct } from "@/components/signal-badges";
import { formatPkt } from "@/lib/research/metrics";
import type { ResearchData } from "./use-research";
const names: Record<string, string> = {
  bayesian_mixture: "Bayesian Order Mixture",
  accuracy_champion: "5-Member Accuracy Champion",
  lut_frozen: "Frozen Context LUT",
  lut_rolling: "Rolling Context LUT",
  markov_v1: "Markov v1",
  markov_v2: "Markov v2 Calibrated",
};
export function ModelSummaries({ models }: { models: ResearchData["models"] }) {
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {models.map((m, index) => (
        <Card key={m.model_id} className="min-w-0 overflow-hidden">
          <CardContent className="p-5">
            <div className="mb-4 flex items-center justify-between">
              <span className="flex h-9 w-9 items-center justify-center rounded-md bg-primary/10 text-primary">
                <Cpu className="h-4 w-4" />
              </span>
              <span className="font-mono text-xs text-muted-foreground">
                MODEL / {String(index + 1).padStart(2, "0")}
              </span>
            </div>
            <h3 className="text-sm font-semibold">{names[m.family] ?? m.display_name}</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Preserved cumulative research snapshot
            </p>
            <div className="my-5 flex items-baseline justify-between gap-2">
              <strong className="font-mono text-3xl font-medium text-foreground">
                {formatPct(m.accuracy)}
              </strong>
              <span className="text-xs text-muted-foreground">
                {formatPct(m.coverage, 1)} coverage
              </span>
            </div>
            <dl className="grid grid-cols-3 gap-x-3 gap-y-4 border-t border-border pt-4 text-xs">
              <div>
                <dt className="text-muted-foreground">Correct</dt>
                <dd className="mt-1 font-mono text-signal-big">{m.hits.toLocaleString()}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Incorrect</dt>
                <dd className="mt-1 font-mono text-destructive">{m.incorrect.toLocaleString()}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Abstained</dt>
                <dd className="mt-1 font-mono">{m.abstains.toLocaleString()}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Sample size</dt>
                <dd className="mt-1 font-mono">{m.sampleSize.toLocaleString()}</dd>
              </div>
              <div className="col-span-2">
                <dt className="text-muted-foreground">95% Wilson interval</dt>
                <dd className="mt-1 font-mono">
                  {m.ci ? `${formatPct(m.ci.low)} – ${formatPct(m.ci.high)}` : "Unavailable"}
                </dd>
              </div>
            </dl>
            <div className="mt-4 border-t border-border pt-3 text-[11px] text-muted-foreground">
              <p className="flex items-center gap-1.5">
                <LockKeyhole className="h-3 w-3" />
                Original configuration preserved
              </p>
              <p className="mt-1">Snapshot saved: {formatPkt(m.updated_at, true)}</p>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
export function ResearchHeading({
  title,
  subtitle,
  link,
}: {
  title: string;
  subtitle: string;
  link?: boolean;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="mt-1 text-xs text-muted-foreground">{subtitle}</p>
      </div>
      {link && (
        <Button asChild variant="ghost" size="sm">
          <Link to="/models">
            Model laboratory <ArrowUpRight className="ml-2 h-4 w-4" />
          </Link>
        </Button>
      )}
    </div>
  );
}
