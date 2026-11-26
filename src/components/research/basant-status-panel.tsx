import { LockKeyhole, ShieldAlert } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import type { ResearchData } from "./use-research";

export function BasantStatusPanel({
  basantStatus,
}: {
  basantStatus?: ResearchData["basantStatus"];
}) {
  const accounts = basantStatus?.accounts ?? [];
  const executionCount = basantStatus?.executionCount ?? 0;
  const allDryRun = accounts.every((a) => a.dry_run && !a.live);

  return (
    <aside
      aria-label="Basant Club execution status"
      className="desk-panel-purple flex min-w-0 flex-col justify-between rounded-xl p-4"
    >
      <div>
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-status-observed" />
            <h2 className="text-sm font-semibold">Real Bet (Basant Club)</h2>
          </div>
          <span className="rounded bg-destructive/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-destructive">
            LOCKED
          </span>
        </div>

        <div className="desk-panel-red rounded-lg p-3">
          <div className="flex items-start gap-2.5">
            <LockKeyhole className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-foreground">
                Real Bet is OFF (Research Mode)
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Real-money wagering is permanently disabled by database constraints.
              </p>
            </div>
          </div>
        </div>

        <dl className="mt-3 space-y-2 rounded-lg border border-border/60 bg-background/40 p-3 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <dt className="shrink-0 text-muted-foreground">Platform</dt>
            <dd className="text-right font-mono font-medium">Basant Club</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="shrink-0 text-muted-foreground">Game</dt>
            <dd className="text-right font-mono font-medium">WinGo 30s Big/Small</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="shrink-0 text-muted-foreground">Dry-Run</dt>
            <dd className="text-right font-mono text-status-running">
              {allDryRun ? "DRY-RUN ENFORCED" : "CHECK AUDIT"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="shrink-0 text-muted-foreground">Executions</dt>
            <dd className="tabular-nums-mono text-right font-medium">
              {executionCount.toLocaleString()} archived
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="shrink-0 text-muted-foreground">Lock Status</dt>
            <dd className="text-right font-mono font-semibold text-destructive">HARD-LOCKED</dd>
          </div>
        </dl>

      </div>

      <div className="mt-3 space-y-2">
        <Button
          type="button"
          disabled
          className="w-full cursor-not-allowed gap-2 bg-secondary text-muted-foreground"
        >
          <LockKeyhole className="h-3.5 w-3.5" />
          Enable Real Bet (Disabled)
        </Button>
        <div className="text-center">
          <Link to="/execution" className="text-[11px] text-primary hover:underline">
            View read-only execution audit log →
          </Link>
        </div>
      </div>
    </aside>
  );
}