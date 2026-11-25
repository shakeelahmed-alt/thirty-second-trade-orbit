import { useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { PlayCircle, Plus, ShieldAlert, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SizeSignalPill } from "@/components/signal-badges";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { signLotteryPayload } from "@/lib/models/basant-sign";
import {
  deleteBettingAccount,
  executeSignalForAccount,
  getDashboardSnapshot,
  upsertBettingAccount,
} from "@/functions/wingo.functions";

export const Route = createFileRoute("/execution")({
  head: () => ({
    meta: [
      { title: "Execution & Audit Log — WinGo Quant Desk" },
      {
        name: "description",
        content:
          "Manage model-bound betting accounts, dry-run/live guardrails, Basant/AR-Lottery request signing, and execution audit logs.",
      },
      { property: "og:title", content: "Execution & Audit Log — WinGo Quant Desk" },
      { property: "og:description", content: "Betting account guardrails and WinGo 30s execution audit trail." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ExecutionPage,
});

function ExecutionPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const upsertFn = useServerFn(upsertBettingAccount);
  const deleteFn = useServerFn(deleteBettingAccount);
  const execFn = useServerFn(executeSignalForAccount);

  const dashQuery = useQuery({
    queryKey: ["wingo-dashboard", user?.id ?? "anon"],
    queryFn: () => getDashboardSnapshot(),
    enabled: Boolean(user),
  });

  const accountsQuery = useQuery({
    queryKey: ["wingo-accounts", user?.id ?? "anon"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("betting_accounts")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const executionsQuery = useQuery({
    queryKey: ["wingo-executions", user?.id ?? "anon"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("bet_executions")
        .select("*")
        .order("ts_utc", { ascending: false })
        .limit(120);
      if (error) throw error;
      return data ?? [];
    },
  });

  const [accountId, setAccountId] = useState("acc_operator_bayesian");
  const [label, setLabel] = useState("Bayesian Dry-Run");
  const [modelId, setModelId] = useState("wingo_30s_size_bayesian_order_mixture_v0");
  const [stakeInr, setStakeInr] = useState("1");
  const [maxRpm, setMaxRpm] = useState("6");
  const [freshSec, setFreshSec] = useState("25");
  const [dryRun, setDryRun] = useState(true);
  const [requireMatch, setRequireMatch] = useState(true);

  const saveMutation = useMutation({
    mutationFn: () =>
      upsertFn({
        data: {
          account_id: accountId.trim(),
          label: label.trim(),
          model_id: modelId,
          stake_inr: Number(stakeInr),
          dry_run: dryRun,
          live: !dryRun,
          require_period_match: requireMatch,
          max_basant_lottery_rpm: Number(maxRpm),
          signal_fresh_seconds: Number(freshSec),
        },
      }),
    onSuccess: () => {
      toast.success("Account binding saved.");
      void queryClient.invalidateQueries({ queryKey: ["wingo-accounts"] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not save account."),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteFn({ data: { account_id: id } }),
    onSuccess: () => {
      toast.success("Account deleted.");
      void queryClient.invalidateQueries({ queryKey: ["wingo-accounts"] });
      void queryClient.invalidateQueries({ queryKey: ["wingo-executions"] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not delete account."),
  });

  const execMutation = useMutation({
    mutationFn: (id: string) => execFn({ data: { account_id: id } }),
    onSuccess: (res) => {
      if (!res.executed) {
        toast.message(res.reason ?? "Model abstained — no bet placed.");
      } else {
        toast.success(`Execution ${res.status}: ${res.betContent} on ${res.period_number}`);
      }
      void queryClient.invalidateQueries({ queryKey: ["wingo-executions"] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Execution failed."),
  });

  function handleSave(e: FormEvent) {
    e.preventDefault();
    const stake = Number(stakeInr);
    const rpm = Number(maxRpm);
    const fresh = Number(freshSec);
    if (!/^[a-zA-Z0-9_-]{3,48}$/.test(accountId.trim())) {
      toast.error("Account ID must be 3–48 letters, numbers, underscores, or hyphens.");
      return;
    }
    if (!Number.isFinite(stake) || stake <= 0 || stake > 10000) {
      toast.error("Stake must be between 0.01 and 10,000 INR.");
      return;
    }
    if (!Number.isInteger(rpm) || rpm < 1 || rpm > 30) {
      toast.error("Max RPM must be an integer between 1 and 30.");
      return;
    }
    if (!Number.isInteger(fresh) || fresh < 5 || fresh > 120) {
      toast.error("Signal freshness must be between 5 and 120 seconds.");
      return;
    }
    saveMutation.mutate();
  }

  const sampleSigned = signLotteryPayload(
    {
      gameCode: "WinGo_30S",
      issueNumber: dashQuery.data?.nextPeriod ?? "20261117100052449",
      amount: Number(stakeInr) || 1,
      betMultiple: 1,
      betContent: "BigSmall_Big",
    },
    { random: 368796550370, timestamp: 1794936707 },
  );

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-2 border-b border-border pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Execution Layer & Audit Log</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Model-bound accounts, dry-run/live guardrails, Basant/AR-Lottery MD5 signing, and sanitized execution audit log.
          </p>
        </div>
        <Badge variant={dashQuery.data?.hasLiveBasantSecret ? "default" : "outline"} className="w-fit">
          {dashQuery.data?.hasLiveBasantSecret ? "Live Token Configured" : "Dry-Run Only (No Live Secret)"}
        </Badge>
      </section>

      <section className="grid gap-6 lg:grid-cols-3">
        <Card className="min-w-0 lg:col-span-2">
          <CardHeader>
            <CardTitle>Bound Execution Accounts</CardTitle>
            <CardDescription>
              Migrated demo binding (<span className="tabular-nums-mono">acc_demo_bayesian</span>) plus your private
              operator accounts. Archive credentials were excluded for security.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Account</TableHead>
                  <TableHead>Model Binding</TableHead>
                  <TableHead className="text-right">Stake / RPM</TableHead>
                  <TableHead>Mode</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(accountsQuery.data ?? []).map((acc) => (
                  <TableRow key={acc.account_id}>
                    <TableCell>
                      <div className="font-medium text-sm">{acc.label}</div>
                      <div className="tabular-nums-mono text-xs text-muted-foreground">{acc.account_id}</div>
                    </TableCell>
                    <TableCell className="tabular-nums-mono text-xs">{acc.model_id}</TableCell>
                    <TableCell className="text-right tabular-nums-mono text-xs">
                      ₹{acc.stake_inr} · {acc.max_basant_lottery_rpm} rpm
                    </TableCell>
                    <TableCell>
                      {acc.is_demo ? (
                        <Badge variant="secondary">Migrated Demo</Badge>
                      ) : acc.dry_run ? (
                        <Badge variant="outline">Dry-Run</Badge>
                      ) : (
                        <Badge variant="destructive">Live</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      {!acc.is_demo && user ? (
                        <div className="inline-flex items-center gap-1">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={execMutation.isPending}
                            onClick={() => execMutation.mutate(acc.account_id)}
                          >
                            <PlayCircle className="mr-1 h-3.5 w-3.5" />
                            Test Tick
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Delete ${acc.account_id}`}
                            onClick={() => deleteMutation.mutate(acc.account_id)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                          </Button>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">Read-only</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>

            <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs space-y-1.5">
              <div className="flex items-center gap-1.5 font-medium">
                <ShieldAlert className="h-3.5 w-3.5 text-primary" />
                AR-Lottery Request Signer Preview (MD5 Sorted-Key Compact JSON)
              </div>
              <pre className="overflow-x-auto tabular-nums-mono text-[11px] text-muted-foreground">
                {JSON.stringify(sampleSigned, null, 2)}
              </pre>
            </div>
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader>
            <CardTitle>Create Account Binding</CardTitle>
            <CardDescription>Bind any model to a private operator execution slot</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSave} className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="acc-id">Account ID</Label>
                <Input
                  id="acc-id"
                  className="tabular-nums-mono"
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="acc-label">Label</Label>
                <Input id="acc-label" value={label} onChange={(e) => setLabel(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Bound Model</Label>
                <Select value={modelId} onValueChange={setModelId}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(dashQuery.data?.models ?? []).map((m) => (
                      <SelectItem key={m.model_id} value={m.model_id}>
                        {m.display_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1">
                  <Label htmlFor="acc-stake">Stake (₹)</Label>
                  <Input
                    id="acc-stake"
                    type="number"
                    min={1}
                    step="1"
                    value={stakeInr}
                    onChange={(e) => setStakeInr(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="acc-rpm">Max RPM</Label>
                  <Input
                    id="acc-rpm"
                    type="number"
                    min={1}
                    max={30}
                    value={maxRpm}
                    onChange={(e) => setMaxRpm(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="acc-fresh">Fresh (s)</Label>
                  <Input
                    id="acc-fresh"
                    type="number"
                    min={5}
                    max={120}
                    value={freshSec}
                    onChange={(e) => setFreshSec(e.target.value)}
                  />
                </div>
              </div>
              <div className="flex items-center justify-between pt-1">
                <Label htmlFor="acc-dry" className="text-xs">
                  Dry-Run Guardrail (Research-Only Locked)
                </Label>
                <Switch id="acc-dry" checked={true} disabled onCheckedChange={() => setDryRun(true)} />
              </div>
              <div className="flex items-center justify-between">
                <Label htmlFor="acc-match" className="text-xs">
                  Require Period Match
                </Label>
                <Switch id="acc-match" checked={requireMatch} onCheckedChange={setRequireMatch} />
              </div>
              {user ? (
                <Button type="submit" className="w-full" disabled={saveMutation.isPending}>
                  <Plus className="mr-1.5 h-4 w-4" />
                  {saveMutation.isPending ? "Saving…" : "Save Account Binding"}
                </Button>
              ) : (
                <Button asChild variant="secondary" className="w-full">
                  <Link to="/auth">Sign in to manage accounts</Link>
                </Button>
              )}
            </form>
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Execution Audit Log ({executionsQuery.data?.length ?? 0} Latest)</CardTitle>
          <CardDescription>
            Sanitized audit trail from executions/acc_demo_bayesian/bets.jsonl plus your operator ticks
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Timestamp (UTC)</TableHead>
                <TableHead>Account</TableHead>
                <TableHead>Period</TableHead>
                <TableHead>Pick / Content</TableHead>
                <TableHead className="text-right">Stake</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Response</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(executionsQuery.data ?? []).map((ex) => (
                <TableRow key={ex.id}>
                  <TableCell className="tabular-nums-mono text-xs text-muted-foreground">
                    {ex.ts_utc.replace("T", " ").slice(0, 19)}
                  </TableCell>
                  <TableCell className="tabular-nums-mono text-xs">{ex.account_id}</TableCell>
                  <TableCell className="tabular-nums-mono text-xs">{ex.period_number}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1.5">
                      <SizeSignalPill size={ex.predicted_size === "big" ? "big" : "small"} />
                      <span className="tabular-nums-mono text-[11px] text-muted-foreground">
                        {ex.bet_content}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums-mono text-xs">₹{ex.stake_inr}</TableCell>
                  <TableCell>
                    <Badge variant={ex.dry_run ? "outline" : "default"} className="text-[11px]">
                      {ex.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="max-w-[240px] truncate tabular-nums-mono text-xs text-muted-foreground">
                    {ex.response_summary ?? "—"}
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