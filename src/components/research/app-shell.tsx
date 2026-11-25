import { useEffect, useState, type ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  Activity,
  BarChart3,
  Cpu,
  Database,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  ShieldCheck,
  TrendingUp,
  Archive,
  Clock3,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sidebar,
  SidebarProvider,
  SidebarContent,
  SidebarHeader,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { useAuth } from "@/hooks/use-auth";
import { formatPkt } from "@/lib/research/metrics";
const nav = [
  { to: "/", label: "Command Center", icon: LayoutDashboard },
  { to: "/models", label: "Research Models", icon: Cpu },
  { to: "/reports", label: "Accuracy Reports", icon: BarChart3 },
  { to: "/streaks", label: "Streak Analysis", icon: TrendingUp },
  { to: "/runs", label: "Paper Simulation", icon: FlaskConical },
  { to: "/draws", label: "Draw Ledger", icon: Database },
  { to: "/datasets", label: "Historical Datasets", icon: Archive },
  { to: "/health", label: "System Health & Usage", icon: Activity },
  { to: "/execution", label: "Execution Audit", icon: ShieldCheck },
] as const;
function Navigation() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { setOpenMobile } = useSidebar();
  const { user, signOut } = useAuth();
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="h-20 justify-center border-b border-sidebar-border px-4">
        <Link to="/" className="flex items-center gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Activity className="h-5 w-5" />
          </span>
          <span className="group-data-[collapsible=icon]:hidden">
            <strong className="block text-sm">WinGo Quant Desk</strong>
            <span className="text-[10px] uppercase text-muted-foreground">Research workspace</span>
          </span>
        </Link>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup className="pt-6">
          <SidebarGroupLabel>WORKSPACE</SidebarGroupLabel>
          <SidebarMenu className="mt-2 gap-1.5">
            {nav.map((n) => (
              <SidebarMenuItem key={n.to}>
                <SidebarMenuButton
                  asChild
                  isActive={pathname === n.to}
                  tooltip={n.label}
                  className="h-10"
                >
                  <Link to={n.to} onClick={() => setOpenMobile(false)}>
                    <n.icon className="h-4 w-4" />
                    <span>{n.label}</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="border-t border-sidebar-border p-3">
        <div className="mb-3 px-2 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
          <p className="flex items-center gap-2 text-signal-big">
            <LockIcon />
            Research-only environment
          </p>
          <p className="mt-2">Live predictions & wagering off</p>
        </div>
        {user ? (
          <SidebarMenuButton onClick={() => void signOut()} tooltip="Sign out">
            <LogOut className="h-4 w-4" />
            <span className="truncate">{user.email}</span>
          </SidebarMenuButton>
        ) : (
          <SidebarMenuButton asChild tooltip="Sign in">
            <Link to="/auth">
              <LogOut className="h-4 w-4" />
              <span>Operator sign in</span>
            </Link>
          </SidebarMenuButton>
        )}
      </SidebarFooter>
    </Sidebar>
  );
}
function LockIcon() {
  return <ShieldCheck className="h-3.5 w-3.5 shrink-0" />;
}
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [clock, setClock] = useState<string | null>(null);
  useEffect(() => {
    setClock(new Date().toISOString());
    const id = setInterval(() => setClock(new Date().toISOString()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <SidebarProvider>
      <Navigation />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-20 shrink-0 items-center justify-between gap-3 border-b border-border bg-background/95 px-4 backdrop-blur-sm sm:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <SidebarTrigger />
            <span className="truncate text-xs text-muted-foreground">
              Workspace <span className="mx-2 text-border">/</span>
              <span className="text-foreground">
                {nav.find((n) => n.to === pathname)?.label ?? "Operator Access"}
              </span>
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-4">
            <span className="hidden items-center gap-2 font-mono text-xs text-muted-foreground lg:flex">
              <Clock3 className="h-3.5 w-3.5" />
              {formatPkt(clock)}
            </span>
            <span className="flex items-center gap-2 border-l border-border pl-4 text-[10px] font-medium uppercase text-signal-big">
              <span className="h-1.5 w-1.5 rounded-full bg-signal-big" />
              Research only
            </span>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1600px] flex-1 p-4 sm:p-7">{children}</main>
        <footer className="flex flex-wrap justify-between gap-2 border-t border-border px-7 py-4 text-[10px] text-muted-foreground">
          <span>WinGo Quant Desk · Historical research, not investment advice</span>
          <span>PKT (UTC+05:00) · UTC preserved internally</span>
        </footer>
      </div>
    </SidebarProvider>
  );
}
