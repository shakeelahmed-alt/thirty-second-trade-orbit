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
  Check,
  ChevronDown,
  LockKeyhole,
  UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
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
  { to: "/", label: "Dashboard", icon: LayoutDashboard },
  { to: "/models", label: "Model Performance", icon: Cpu },
  { to: "/reports", label: "Accuracy Reports", icon: BarChart3 },
  { to: "/streaks", label: "Streak Analysis", icon: TrendingUp },
  { to: "/runs", label: "Paper Simulation", icon: FlaskConical },
  { to: "/draws", label: "Live Results & Ledger", icon: Database },
  { to: "/datasets", label: "Historical Datasets", icon: Archive },
  { to: "/health", label: "System Health & Usage", icon: Activity },
  { to: "/execution", label: "Execution Audit", icon: ShieldCheck },
] as const;
function Navigation() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { setOpenMobile } = useSidebar();
  const { user, signOut } = useAuth();
  return (
    <Sidebar collapsible="icon" className="!top-16 !h-[calc(100svh-4rem)]">
      <SidebarHeader className="border-b border-sidebar-border px-4 py-3">
        <span className="text-xs font-medium text-muted-foreground group-data-[collapsible=icon]:hidden">
          Research workspace
        </span>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup className="pt-3">
          <SidebarGroupLabel>WORKSPACE</SidebarGroupLabel>
          <SidebarMenu className="mt-2 gap-1.5">
            {nav.map((n) => (
              <SidebarMenuItem key={n.to}>
                <SidebarMenuButton
                  asChild
                  isActive={pathname === n.to}
                  tooltip={n.label}
                  className="h-10 data-[active=true]:bg-sidebar-primary data-[active=true]:text-sidebar-primary-foreground"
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
        <div className="mb-2 rounded-lg border border-sidebar-border bg-accent/40 p-3 text-xs group-data-[collapsible=icon]:hidden">
          <p className="mb-3 flex items-center gap-2 font-semibold text-primary">
            <FlaskConical className="h-4 w-4" />
            Research Only
          </p>
          {[
            "Analysis & paper simulation",
            "No real-money betting",
            "Automated paper evaluation",
          ].map((label) => (
            <p key={label} className="mt-2 flex items-center gap-2">
              <Check className="h-3.5 w-3.5 shrink-0 text-signal-big" />
              {label}
            </p>
          ))}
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
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { user, signOut } = useAuth();
  const [clock, setClock] = useState<string | null>(null);
  useEffect(() => {
    setClock(new Date().toISOString());
    const id = setInterval(() => setClock(new Date().toISOString()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <SidebarProvider className="flex-col">
      <header className="sticky top-0 z-20 flex h-16 w-full shrink-0 items-center justify-between gap-2 border-b border-border bg-card/95 px-3 backdrop-blur-sm sm:px-6">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <SidebarTrigger />
          <Link to="/" className="flex min-w-0 items-center gap-3">
            <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground sm:flex">
              <BarChart3 className="h-6 w-6" />
            </span>
            <span className="min-w-0">
              <strong className="block truncate font-display text-sm font-semibold sm:text-lg">
                WinGo Quant Desk
              </strong>
              <span className="block text-[10px] text-muted-foreground sm:text-xs">
                WinGo 30s · Research Mode
              </span>
            </span>
          </Link>
        </div>
        <div className="flex shrink-0 items-center gap-1 sm:gap-3">
          <span className="flex items-center gap-1.5 rounded-full border border-destructive/20 bg-destructive/10 px-2 py-1.5 text-[10px] font-semibold text-destructive sm:px-3 sm:text-xs">
            <LockKeyhole className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Real-Money:</span> DISABLED
          </span>
          <Button asChild variant="ghost" size="icon" title="System health">
            <Link to="/health" aria-label="System health">
              <Activity className="h-4 w-4" />
            </Link>
          </Button>
          {user ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" aria-label="Account menu" className="gap-2 px-2">
                  <UserRound className="h-4 w-4" />
                  <span className="hidden lg:inline">Operator</span>
                  <ChevronDown className="hidden h-3 w-3 sm:block" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="max-w-[calc(100vw-2rem)]">
                <DropdownMenuLabel className="truncate">{user.email}</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => void signOut()}>
                  <LogOut />
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Button asChild variant="ghost" size="sm">
              <Link to="/auth">Sign in</Link>
            </Button>
          )}
        </div>
      </header>
      <div className="flex min-w-0 flex-1">
        <Navigation />
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3 text-xs text-muted-foreground sm:px-7">
            <span className="flex items-center gap-2">
              <LayoutDashboard className="h-3.5 w-3.5" />
              Workspace <span>/</span>
              <span className="text-foreground">
                {nav.find((n) => n.to === pathname)?.label ?? "Operator Access"}
              </span>
            </span>
            <span className="flex items-center gap-2 font-mono text-[10px]">
              <Clock3 className="h-3 w-3" />
              {formatPkt(clock)}
            </span>
          </div>
          <main className="mx-auto w-full max-w-[1600px] flex-1 p-4 sm:p-7">{children}</main>
          <footer className="flex flex-wrap justify-between gap-2 border-t border-border px-7 py-4 text-[10px] text-muted-foreground">
            <span>WinGo Quant Desk · Historical research, not investment advice</span>
            <span>PKT (UTC+05:00) · UTC preserved internally</span>
          </footer>
        </div>
      </div>
    </SidebarProvider>
  );
}
