import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatPct } from "@/components/signal-badges";
import { evaluationCounts, evaluationDate } from "@/lib/research/report-details";
import type { ResearchData } from "./use-research";
export function EvaluationTable({ reports }: { reports: ResearchData["reports"] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {[
            "Evaluation",
            "Played / sample",
            "Correct",
            "Incorrect",
            "Abstained",
            "Accuracy",
            "Coverage",
            "95% Wilson CI",
            "Evaluated · PKT",
          ].map((h) => (
            <TableHead key={h}>{h}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {reports
          .filter((r) => r.accuracy !== null)
          .map((r) => {
            const m = evaluationCounts(r);
            return (
              <TableRow key={r.id}>
                <TableCell className="max-w-64 whitespace-normal text-xs">{r.title}</TableCell>
                <TableCell className="font-mono text-xs">
                  {r.n_played?.toLocaleString()} / {r.n_eval?.toLocaleString()}
                </TableCell>
                <TableCell>{m?.hits.toLocaleString()}</TableCell>
                <TableCell>{m?.incorrect.toLocaleString()}</TableCell>
                <TableCell>{m?.abstains.toLocaleString()}</TableCell>
                <TableCell>{formatPct(r.accuracy)}</TableCell>
                <TableCell>{formatPct(r.coverage)}</TableCell>
                <TableCell className="font-mono text-xs">
                  {m?.ci ? `${formatPct(m.ci.low)} – ${formatPct(m.ci.high)}` : "Unavailable"}
                </TableCell>
                <TableCell className="max-w-44 whitespace-normal text-xs text-muted-foreground">
                  {evaluationDate(r.summary_json)}
                </TableCell>
              </TableRow>
            );
          })}
      </TableBody>
    </Table>
  );
}
