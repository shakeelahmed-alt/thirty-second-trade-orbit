import { createFileRoute } from "@tanstack/react-router";
import { AnalyticsPage } from "@/components/research/analytics-page";
export const Route = createFileRoute("/reports")({
  head: () => ({
    meta: [
      { title: "Accuracy Reports — WinGo Quant Desk" },
      {
        name: "description",
        content:
          "Hourly, daily, weekly and monthly historical WinGo research accuracy with model and date filters.",
      },
      { property: "og:title", content: "Accuracy Reports — WinGo Quant Desk" },
      {
        property: "og:description",
        content: "Filtered historical research accuracy and model comparisons.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AnalyticsPage,
});
