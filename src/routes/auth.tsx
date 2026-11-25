import { useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { LovableMark } from "@lovable.dev/cloud-auth-js/react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { lovable } from "@/integrations/lovable/index";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Operator Sign In — WinGo Quant Desk" },
      {
        name: "description",
        content: "Sign in to WinGo Quant Desk to record draws, issue signals, run backtests, and manage betting accounts.",
      },
      { property: "og:title", content: "Operator Sign In — WinGo Quant Desk" },
      { property: "og:description", content: "Sign in to manage WinGo 30s forecasting and execution controls." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const { user, signOut } = useAuth();
  const [mode, setMode] = useState<"signin" | "signup" | "reset">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleEmailSubmit(e: FormEvent) {
    e.preventDefault();
    if (!email.trim()) {
      toast.error("Enter your email address.");
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      if (mode === "reset") {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/auth`,
        });
        if (error) throw error;
        setNotice("Password reset link sent. Check your email inbox.");
        toast.success("Password reset email sent.");
      } else if (mode === "signup") {
        if (password.length < 8) {
          toast.error("Password must be at least 8 characters.");
          return;
        }
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: `${window.location.origin}/` },
        });
        if (error) throw error;
        if (data.session) {
          toast.success("Account created and signed in.");
          void navigate({ to: "/" });
        } else {
          setNotice("Verification email sent. Open the link in your inbox, then sign in.");
          toast.success("Check your inbox to verify your email.");
        }
      } else {
        if (!password) {
          toast.error("Enter your password.");
          return;
        }
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        toast.success("Signed in.");
        void navigate({ to: "/" });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSocial(provider: "google" | "lovable") {
    setBusy(true);
    try {
      const res = await lovable.auth.signInWithOAuth(provider, {
        redirect_uri: window.location.origin,
      });
      if (res.error) {
        toast.error(res.error.message || `Could not sign in with ${provider}.`);
        return;
      }
      if (res.redirected) return;
      toast.success("Signed in.");
      void navigate({ to: "/" });
    } finally {
      setBusy(false);
    }
  }

  if (user) {
    return (
      <div className="mx-auto max-w-md py-10">
        <Card>
          <CardHeader>
            <CardTitle>Signed in as operator</CardTitle>
            <CardDescription>{user.email}</CardDescription>
          </CardHeader>
          <CardContent className="flex gap-2">
            <Button onClick={() => void navigate({ to: "/" })}>Open Command Center</Button>
            <Button variant="outline" onClick={() => void signOut()}>
              Sign out
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md py-8">
      <Card>
        <CardHeader>
          <CardTitle>
            {mode === "signin"
              ? "Operator Sign In"
              : mode === "signup"
                ? "Create Operator Account"
                : "Reset Password"}
          </CardTitle>
          <CardDescription>
            Sign in to record draws, issue predictions, run walk-forward backtests, and configure execution accounts.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {mode !== "reset" && (
            <>
              <div className="grid gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void handleSocial("lovable")}
                >
                  <LovableMark />
                  Continue with Lovable
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void handleSocial("google")}
                >
                  Continue with Google
                </Button>
              </div>
              <div className="relative flex items-center py-1">
                <Separator className="flex-1" />
                <span className="px-3 text-xs text-muted-foreground">or with email</span>
                <Separator className="flex-1" />
              </div>
            </>
          )}

          <form onSubmit={(e) => void handleEmailSubmit(e)} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="auth-email">Email</Label>
              <Input
                id="auth-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="operator@example.com"
                required
              />
            </div>
            {mode !== "reset" && (
              <div className="space-y-1.5">
                <Label htmlFor="auth-password">Password</Label>
                <Input
                  id="auth-password"
                  type="password"
                  autoComplete={mode === "signup" ? "new-password" : "current-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  required
                />
              </div>
            )}

            {notice && (
              <p className="rounded-md bg-signal-big-soft px-3 py-2 text-xs text-signal-big">
                {notice}
              </p>
            )}

            <Button type="submit" className="w-full" disabled={busy}>
              {busy
                ? "Working…"
                : mode === "signin"
                  ? "Sign In"
                  : mode === "signup"
                    ? "Create Account"
                    : "Send Reset Link"}
            </Button>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-muted-foreground">
            {mode === "signin" ? (
              <>
                <button type="button" className="underline hover:text-foreground" onClick={() => setMode("signup")}>
                  Need an account? Sign up
                </button>
                <button type="button" className="underline hover:text-foreground" onClick={() => setMode("reset")}>
                  Forgot password?
                </button>
              </>
            ) : (
              <button type="button" className="underline hover:text-foreground" onClick={() => setMode("signin")}>
                Back to sign in
              </button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}