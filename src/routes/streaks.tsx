import { createFileRoute } from "@tanstack/react-router";
import { AnalyticsPage } from "@/components/research/analytics-page";
export const Route = createFileRoute("/streaks")({
  head: () => ({
    meta: [
      { title: "Streak Analysis — WinGo Quant Desk" },
      {
        name: "description",
        content:
          "Gap-aware historical correct and incorrect WinGo prediction streaks and rolling research accuracy.",
      },
      { property: "og:title", content: "Streak Analysis — WinGo Quant Desk" },
      {
        property: "og:description",
        content: "Observed historical prediction streak distributions without future-data leakage.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: StreakPage,
});
function StreakPage() {
  return <AnalyticsPage streaks />;
}
