import { Link } from "@tanstack/react-router";
import { Lock, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { User } from "@supabase/supabase-js";

interface OperatorAccessGateProps {
  loading: boolean;
  user: User | null;
  authorized?: boolean;
  pageTitle: string;
}

export function OperatorAccessGate({ loading, user, authorized, pageTitle }: OperatorAccessGateProps) {
  if (loading) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <CardTitle>{pageTitle}</CardTitle>
          <CardDescription>Verifying operator session and research access…</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  if (!user) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <div className="flex items-center gap-2">
            <Lock className="h-5 w-5 text-primary" />
            <CardTitle>Operator Sign In Required</CardTitle>
          </div>
          <CardDescription>
            {pageTitle} is protected by row-level security. Sign in with an authorized operator account to view models,
            draws, predictions, and evaluation benchmarks.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild>
            <Link to="/auth">Sign in to WinGo Quant Desk</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (authorized === false) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" />
            <CardTitle>Operator Role Required</CardTitle>
          </div>
          <CardDescription>
            Signed in as <span className="font-medium text-foreground">{user.email}</span>, but this account does not
            hold the <span className="font-mono">operator</span> or <span className="font-mono">admin</span> role.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-xs text-muted-foreground">
          <p>
            Research datasets, trained model states, and prediction logs remain locked under database row-level security
            until an administrator assigns your account a role.
          </p>
          <p className="tabular-nums-mono">Account ID: {user.id}</p>
        </CardContent>
      </Card>
    );
  }

  return null;
}