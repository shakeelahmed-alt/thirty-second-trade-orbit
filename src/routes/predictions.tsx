import { createFileRoute } from "@tanstack/react-router";
import { OperatorAccessGate } from "@/components/operator-access-gate";
import { PredictionHistoryTable } from "@/components/research/prediction-history-table";
import { useResearchEvidence } from "@/components/research/use-research";
import { useAuth } from "@/hooks/use-auth";

export const Route = createFileRoute("/predictions")({
  head: () => ({
    meta: [
      { title: "Prediction History — WinGo Quant Desk" },
      {
        name: "description",
        content:
          "Filterable, paginated WinGo 30s prediction history across active paper_auto and preserved historical tracks.",
      },
      { property: "og:title", content: "Prediction History — WinGo Quant Desk" },
      {
        property: "og:description",
        content:
          "Inspect pending and resolved WinGo 30s model predictions matched to completed draw outcomes.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: PredictionsPage,
});

function PredictionsPage() {
  const { user, loading } = useAuth();
  const research = useResearchEvidence();

  if (loading || !user || research.isPending) {
    return (
      <OperatorAccessGate
        loading={loading || Boolean(user && research.isPending)}
        user={user}
        pageTitle="Prediction History"
      />
    );
  }

  if (research.isError) {
    return (
      <div role="alert" className="desk-panel-red rounded-xl p-5 text-sm text-destructive">
        Prediction history could not be retrieved from the database. Please refresh or sign in
        again.
      </div>
    );
  }

  const data = research.data;
  if (!data) return null;

  return (
    <div className="space-y-6">
      <section>
        <h1 className="text-2xl font-semibold">Prediction History</h1>
        <p className="mt-1 text-xs text-muted-foreground">
          Genuine database predictions across active paper_auto and preserved historical tracks,
          matched against recorded draw outcomes by period number.
        </p>
      </section>
      <PredictionHistoryTable
        predictions={data.predictions}
        matchedDraws={data.matchedDraws}
        models={data.models}
        onRefresh={() => void research.refetch()}
        isFetching={research.isFetching}
      />
    </div>
  );
}