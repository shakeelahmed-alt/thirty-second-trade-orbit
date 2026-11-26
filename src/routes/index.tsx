import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { OperatorAccessGate } from "@/components/operator-access-gate";
import { useAuth } from "@/hooks/use-auth";
import { getDrawsAndResearch, getLiveDataStatus } from "@/functions/wingo.functions";
import { useResearchEvidence } from "@/components/research/use-research";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SystemStatusStrip } from "@/components/research/system-status-strip";
import { LiveGameRow } from "@/components/research/live-game-row";
import { ModelLiveTable } from "@/components/research/model-live-table";
import { BasantStatusPanel } from "@/components/research/basant-status-panel";
import { DashboardBottomRow } from "@/components/research/dashboard-bottom-row";
import { PredictionHistoryTable } from "@/components/research/prediction-history-table";
import type {
  EvaluationWindowScope,
  PaperTrackScope,
} from "@/components/research/model-status-data";
import { formatPkt } from "@/lib/research/metrics";
import {
  FRESH_EVALUATION_EPOCH_ID,
  FRESH_EVALUATION_START_PERIOD,
  FRESH_EVALUATION_START_UTC,
} from "@/lib/research/paper-eval";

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
  const [windowScope, setWindowScope] = useState<EvaluationWindowScope>("fresh");
  const [trackScope, setTrackScope] = useState<PaperTrackScope>("paper_auto");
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
      <div role="alert" className="desk-panel-red rounded-xl p-5 text-sm text-destructive">
        Research records could not be loaded. Please refresh or sign in again.
      </div>
    );
  const data = research.data;
  if (!data) return null;
  const health = status.data?.authorized ? status.data : null;
  const recentDraws = draws.data?.draws ?? [];

  return (
    <div className="space-y-4">
      <SystemStatusStrip
        health={health}
        predictions={data.predictions}
        matchedDraws={data.matchedDraws}
      />
      <LiveGameRow draws={recentDraws} predictions={data.predictions} />
      <section
        aria-label="Fresh evaluation boundary and track selector"
        className="desk-panel flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3"
      >
        <div className="min-w-0 text-xs">
          <p className="font-semibold text-foreground">
            Fresh Prospective Evaluation ({FRESH_EVALUATION_EPOCH_ID})
          </p>
          <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
            Start period {FRESH_EVALUATION_START_PERIOD} · {formatPkt(FRESH_EVALUATION_START_UTC)} (
            {FRESH_EVALUATION_START_UTC}) · Historical gap recovery stopped
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Tabs
            value={windowScope}
            onValueChange={(v) => setWindowScope(v as EvaluationWindowScope)}
          >
            <TabsList className="h-8">
              <TabsTrigger value="fresh" className="px-2.5 text-xs">
                Fresh
              </TabsTrigger>
              <TabsTrigger value="previous" className="px-2.5 text-xs">
                Previous
              </TabsTrigger>
              <TabsTrigger value="all" className="px-2.5 text-xs">
                All-Time
              </TabsTrigger>
            </TabsList>
          </Tabs>
          <Tabs value={trackScope} onValueChange={(v) => setTrackScope(v as PaperTrackScope)}>
            <TabsList className="h-8">
              <TabsTrigger value="paper_auto" className="px-2.5 text-xs">
                Frozen (6)
              </TabsTrigger>
              <TabsTrigger value="paper_rolling_exp" className="px-2.5 text-xs">
                Rolling (3)
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </section>
      <div className="grid gap-4 xl:grid-cols-12">
        <div className="min-w-0 xl:col-span-9">
          <ModelLiveTable
            models={data.models}
            predictions={data.predictions}
            matchedDraws={data.matchedDraws}
            windowScope={windowScope}
            trackScope={trackScope}
          />
        </div>
        <div className="min-w-0 xl:col-span-3">
          <BasantStatusPanel basantStatus={data.basantStatus} />
        </div>
      </div>
      <DashboardBottomRow
        predictions={data.predictions}
        matchedDraws={data.matchedDraws}
        health={health}
        windowScope={windowScope}
        trackScope={trackScope}
      />
      {draws.isError && (
        <div role="alert" className="desk-panel-red rounded-xl px-4 py-3 text-xs text-destructive">
          Recent draw results could not be refreshed. Existing prediction records remain visible.
        </div>
      )}
      <PredictionHistoryTable
        predictions={data.predictions}
        matchedDraws={data.matchedDraws}
        models={data.models}
        syncedEpoch={windowScope}
        syncedTrack={trackScope}
        onRefresh={() => {
          void research.refetch();
          void draws.refetch();
          void status.refetch();
        }}
        isFetching={research.isFetching || draws.isFetching}
      />
    </div>
  );
}
