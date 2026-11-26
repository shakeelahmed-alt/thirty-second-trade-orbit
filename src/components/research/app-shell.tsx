import { useEffect, useState, type ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  Activity,
  BarChart3,
  Cloud,
  Cpu,
  Database,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  Radio,
  ShieldCheck,
  Target,
  TrendingUp,
  Archive,
  Check,
  ChevronDown,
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
import { PKT_ZONE } from "@/lib/research/metrics";
import { PaperExecutionProvider } from "./use-paper-execution";
const nav = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard },
  { to: "/draws", label: "Live Draws", icon: Radio },
  { to: "/predictions", label: "Predictions", icon: Target },
  { to: "/models", label: "Model Status", icon: Cpu },
  { to: "/runs", label: "Paper Simulation", icon: FlaskConical },
  { to: "/execution", label: "Paper Execution", icon: ShieldCheck },
  { to: "/reports", label: "Reports", icon: BarChart3 },
  { to: "/streaks", label: "Streaks", icon: TrendingUp },
  { to: "/datasets", label: "Datasets", icon: Archive },
  { to: "/health", label: "System Health", icon: Activity },
] as const;
function formatHeaderPkt(iso: string | null) {
  if (!iso) return { time: "PKT --:--:--", date: "Asia/Karachi" };
  const d = new Date(iso);
  const time = new Intl.DateTimeFormat("en-US", {
    timeZone: PKT_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  }).format(d);
  const date = new Intl.DateTimeFormat("en-GB", {
    timeZone: PKT_ZONE,
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
  return { time: `PKT ${time}`, date };
}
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
        <div className="desk-panel-green mb-2 rounded-lg p-3 text-xs group-data-[collapsible=icon]:hidden">
          <p className="mb-2 flex items-center gap-2 font-semibold text-status-running">
            <FlaskConical className="h-4 w-4" />
            Research Only
          </p>
          <p className="mb-2 text-[11px] leading-snug text-muted-foreground">
            Real-money betting is permanently disabled in research mode.
          </p>
          {["Automated paper_auto", "Original models preserved"].map((label) => (
            <p key={label} className="mt-1.5 flex items-center gap-1.5 text-[11px]">
              <Check className="h-3 w-3 shrink-0 text-status-running" />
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
  const pkt = formatHeaderPkt(clock);
  return (
    <PaperExecutionProvider>
      <SidebarProvider
        className="flex-col"
        style={{ "--sidebar-width": "13.25rem" } as React.CSSProperties}
      >
        <header className="sticky top-0 z-20 flex h-16 w-full shrink-0 items-center justify-between gap-2 border-b border-border bg-sidebar/95 px-3 backdrop-blur-sm sm:px-6">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <SidebarTrigger />
            <Link to="/" className="flex min-w-0 items-center gap-3">
              <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/20 text-primary ring-1 ring-primary/40 sm:flex">
                <BarChart3 className="h-6 w-6" />
              </span>
              <span className="min-w-0">
                <strong className="block truncate font-display text-sm font-semibold sm:text-lg">
                  WinGo Quant Desk
                </strong>
                <span className="block text-[10px] text-muted-foreground sm:text-xs">
                  WinGo 30s • Big/Small Research &amp; Paper Eval
                </span>
              </span>
            </Link>
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <span className="hidden items-center gap-1.5 rounded-full border border-status-running/40 bg-status-running/10 px-3 py-1 text-xs font-medium text-status-running lg:flex">
              <span className="h-2 w-2 rounded-full bg-status-running" aria-hidden="true" />
              Live Research Active
            </span>
            <div className="hidden text-right font-mono leading-tight md:block">
              <p className="text-xs font-semibold text-foreground">{pkt.time}</p>
              <p className="text-[10px] text-muted-foreground">{pkt.date}</p>
            </div>
            <Link
              to="/health"
              className="hidden items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-3 py-1 text-xs font-medium text-primary sm:flex"
              title="System Health & Usage"
            >
              <Cloud className="h-3.5 w-3.5" />
              Cloud: Running
            </Link>
            {user ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label="Account menu"
                    className="gap-2 px-2"
                  >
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
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-2 text-xs text-muted-foreground md:hidden">
              <span className="flex items-center gap-1.5 font-medium text-foreground">
                <Database className="h-3.5 w-3.5 text-primary" />
                {nav.find((n) => n.to === pathname)?.label ?? "Operator Access"}
              </span>
              <span className="font-mono text-[10px]">{pkt.time}</span>
            </div>
            <main className="mx-auto w-full max-w-[1680px] flex-1 p-3 sm:p-5">{children}</main>
            <footer className="flex flex-wrap justify-between gap-2 border-t border-border px-7 py-4 text-[10px] text-muted-foreground">
              <span>WinGo Quant Desk · Historical research, not investment advice</span>
              <span>PKT (UTC+05:00) · UTC preserved internally</span>
            </footer>
          </div>
        </div>
      </SidebarProvider>
    </PaperExecutionProvider>
  );
}
