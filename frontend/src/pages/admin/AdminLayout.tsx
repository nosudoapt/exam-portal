import { Suspense, useEffect, useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import {
  ClipboardCheck,
  FileSpreadsheet,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  ShieldCheck,
  UserCheck,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import type { AdminUser } from "@/lib/contract";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogTitle, SheetContent } from "@/components/ui/dialog";

export function AdminLayout() {
  const navigate = useNavigate();
  const [admin, setAdmin] = useState<AdminUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .adminMe()
      .then((u) => {
        if (active) {
          setAdmin(u);
          setChecking(false);
        }
      })
      .catch(() => {
        if (active) navigate("/admin/login", { replace: true });
      });
    return () => {
      active = false;
    };
  }, [navigate]);

  useEffect(() => {
    if (!admin) return;
    let active = true;
    const fetchPending = () => {
      api
        .getAdminOverview()
        .then((ov) => {
          if (active) setPendingCount(ov.pending);
        })
        .catch(() => {});
    };
    fetchPending();
    const id = window.setInterval(fetchPending, 10000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [admin]);

  async function handleLogout() {
    await api.adminLogout().catch(() => {});
    navigate("/admin/login", { replace: true });
  }

  if (checking || !admin) {
    return (
      <div className="min-h-screen bg-[#FAFAF7] flex items-center justify-center text-sm text-[#4E5468]">
        Verifying administrator session...
      </div>
    );
  }

  const navItems = [
    { to: "/admin", label: "Overview", icon: LayoutDashboard, end: true },
    { to: "/admin/approvals", label: "Approvals", icon: UserCheck, badge: pendingCount },
    { to: "/admin/allowlist", label: "Allowlist", icon: ListChecks },
    { to: "/admin/exams", label: "Exams & Builder", icon: ClipboardCheck },
    { to: "/admin/submissions", label: "Submissions", icon: FileSpreadsheet },
  ];

  const SidebarContent = ({ onNav }: { onNav?: () => void }) => (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center justify-between px-5 border-b border-[#EFECE4]">
        <Link to="/admin" onClick={onNav} className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1E2A5A] text-white shadow-sm">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div className="leading-tight">
            <span className="block text-sm font-semibold text-[#141726]">Exam Portal</span>
            <span className="block text-[11px] text-[#676D82]">Admin Console</span>
          </div>
        </Link>
        {onNav && (
          <button
            type="button"
            onClick={onNav}
            aria-label="Close navigation"
            className="rounded-lg p-1.5 text-[#676D82] hover:bg-[#F3F2EC] lg:hidden cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <nav aria-label="Admin sections" className="flex-1 space-y-1 p-3">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={onNav}
              className={({ isActive }) =>
                cn(
                  "flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B52A8]",
                  isActive
                    ? "bg-[#EEF1FA] text-[#1E2A5A] font-semibold"
                    : "text-[#4E5468] hover:bg-[#F3F2EC] hover:text-[#141726]"
                )
              }
            >
              <span className="flex items-center gap-2.5">
                <Icon className="h-4 w-4 shrink-0" />
                {item.label}
              </span>
              {typeof item.badge === "number" && item.badge > 0 && (
                <span className="inline-flex min-w-5 h-5 items-center justify-center rounded-full bg-[#A85E08] px-1.5 text-[11px] font-semibold text-white tabular-nums">
                  {item.badge}
                </span>
              )}
            </NavLink>
          );
        })}
      </nav>

      <div className="border-t border-[#EFECE4] p-4 space-y-3">
        <div className="rounded-xl bg-[#FAFAF7] border border-[#E7E5DE] px-3 py-2.5">
          <p className="text-xs font-semibold text-[#141726] break-words [overflow-wrap:anywhere]">{admin.name}</p>
          <p className="text-[11px] text-[#676D82] break-all">{admin.email}</p>
        </div>
        <div className="flex items-center justify-between gap-2">
          <Button variant="ghost" size="sm" asChild className="flex-1 justify-start px-2">
            <Link to="/">Candidate view</Link>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleLogout}
            aria-label="Sign out"
            className="px-2.5"
          >
            <LogOut className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#FAFAF7]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block lg:w-64 lg:shrink-0 border-r border-[#E7E5DE] bg-white sticky top-0 h-screen">
        <SidebarContent />
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Header */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[#E7E5DE] bg-white/95 backdrop-blur-md px-4 lg:hidden">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open menu"
            className="inline-flex items-center gap-2 rounded-lg p-1.5 text-[#141726] hover:bg-[#F3F2EC] cursor-pointer"
          >
            <Menu className="h-5 w-5" />
            <span className="text-sm font-semibold">Admin Console</span>
          </button>
          {pendingCount > 0 && (
            <Link
              to="/admin/approvals"
              className="inline-flex items-center gap-1.5 rounded-full bg-[#FEF7EA] border border-[#F6D8A4] px-2.5 py-1 text-xs font-semibold text-[#8A4D06] tabular-nums"
            >
              {pendingCount} pending
            </Link>
          )}
        </header>

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 max-w-7xl w-full mx-auto">
          <Suspense fallback={<div role="status" className="py-12 text-center text-sm text-[#4E5468]">Loading...</div>}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      {/* Mobile Drawer */}
      <Dialog open={drawerOpen} onOpenChange={setDrawerOpen}>
        <SheetContent side="left" className="p-0">
          <DialogTitle className="sr-only">Admin navigation</DialogTitle>
          <SidebarContent onNav={() => setDrawerOpen(false)} />
        </SheetContent>
      </Dialog>
    </div>
  );
}
