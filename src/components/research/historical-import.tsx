import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useQueryClient } from '@tanstack/react-query';
import { Upload, FileCheck2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { historicalDatasetImport } from '@/functions/dataset-import.functions';
import type { ImportFormat } from '@/lib/research/dataset-import';

export function HistoricalImport() {
  const run = useServerFn(historicalDatasetImport); const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null); const [result, setResult] = useState<Awaited<ReturnType<typeof historicalDatasetImport>> | null>(null);
  const [busy,setBusy] = useState(false); const [error,setError] = useState('');
  async function submit(commit: boolean) {
    if (!file) return; setBusy(true); setError('');
    try {
      const format: ImportFormat = file.name.toLowerCase().endsWith('.csv') ? 'csv' : 'jsonl';
      const next = await run({data:{text:await file.text(),format,commit}}); setResult(next);
      if (commit) await qc.invalidateQueries({queryKey:['research-evidence']});
    } catch(e) { setError(e instanceof Error ? e.message : 'Import unavailable'); } finally { setBusy(false); }
  }
  return <section className="border-t border-border pt-5 space-y-4">
    <h2 className="text-lg font-semibold">Historical recovery import</h2>
    <label className="block text-sm" htmlFor="historical-file">Historical export · CSV / JSONL</label>
    <input id="historical-file" type="file" accept=".csv,.jsonl" disabled={busy} className="block w-full min-w-0 text-sm" onChange={e=>{setFile(e.target.files?.[0] ?? null);setResult(null);setError('');}} />
    <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={!file || busy} onClick={()=>void submit(false)}><FileCheck2 />{busy ? 'Processing…':'Validate export'}</Button>
    <Button disabled={busy || !result?.approved || Boolean(result.issues.length || result.conflicts.length) || !result.candidates} onClick={()=>void submit(true)}><Upload />Import verified records</Button></div>
    {error && <p role="alert" className="text-sm text-destructive break-words">{error}</p>}
    {result && <div className="space-y-2 text-sm" aria-live="polite">
      <p>Rows: {result.rowCount} · Candidates: {result.candidates} · Duplicates: {result.duplicates} · Conflicts: {result.conflicts.length}</p>
      <p>Recovered: {result.gap.recovered.toLocaleString()} · Remaining: {result.gap.remaining.toLocaleString()} · Inserted: {result.inserted}</p>
      <p className="text-muted-foreground">{result.approved ? `Verified source: ${result.source}` : 'Source unverified — importing is blocked.'}</p>
      <p className="font-mono text-xs break-all">SHA-256: {result.hash}</p>
      {result.issues.map((issue,i)=><p key={i} className="text-destructive break-words">{issue}</p>)}
      {result.conflicts.map(p=><p key={p} className="text-destructive">Conflicting period: {p}</p>)}
    </div>}
  </section>;
}
