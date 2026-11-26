import { Badge } from "@/components/ui/badge";

export type StatusTone = "running" | "miss" | "predicted" | "observed" | "pending" | "abstain" | "paused";
export const statusToneClass: Record<StatusTone, string> = {
  running: "text-status-running",
  miss: "text-status-miss",
  predicted: "text-status-predicted",
  observed: "text-status-observed",
  pending: "text-status-pending",
  abstain: "text-status-abstain",
  paused: "text-status-paused",
};
export function StatusBadge({ label, tone, title }: { label: string; tone: StatusTone; title?: string }) {
  return <Badge variant="outline" title={title} className={`shrink-0 gap-1.5 border-current/20 bg-current/5 px-2 py-1 font-mono text-[10px] ${statusToneClass[tone]}`}><span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />{label}</Badge>;
}