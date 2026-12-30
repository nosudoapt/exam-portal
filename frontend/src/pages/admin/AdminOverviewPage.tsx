import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  ListChecks,
  PlayCircle,
  UserCheck,
  XCircle,
} from "lucide-react";
import { api } from "@/lib/api";
import type { AdminOverview } from "@/lib/contract";
import { formatDateTime } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export function AdminOverviewPage() {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    api
      .getAdminOverview()
      .then((data) => {
        if (active) setOverview(data);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading || !overview) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-48 rounded-lg bg-[#ECEAE2] animate-pulse" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-2xl bg-[#ECEAE2] animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  const kpis = [
    {
      label: "Pending Approvals",
      value: overview.pending,
      hint: "Awaiting proctor review",
      icon: Clock,
      accent: "text-[#A85E08] bg-[#FEF7EA] border-[#F6D8A4]",
      link: "/admin/approvals",
    },
    {
      label: "In Progress",
      value: overview.inProgress,
      hint: `${overview.approved} approved, ready to start`,
      icon: PlayCircle,
      accent: "text-[#1E2A5A] bg-[#EEF1FA] border-[#CFD8F2]",
      link: "/admin/submissions",
    },
    {
      label: "Submitted",
      value: overview.submitted,
      hint: `${overview.rejected} not approved`,
      icon: CheckCircle2,
      accent: "text-[#0F7A52] bg-[#ECF8F3] border-[#BCE5D3]",
      link: "/admin/submissions",
    },
    {
      label: "Average Score",
      value: overview.avgScore !== null ? `${overview.avgScore}%` : "N/A",
      hint: `${overview.allowlistCount} emails on allowlist`,
      icon: Award,
      accent: "text-[#1E2A5A] bg-[#F3F2EC] border-[#E7E5DE]",
      link: "/admin/submissions",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#141726]">Overview</h1>
          <p className="mt-1 text-sm text-[#4E5468]">
            Live snapshot of candidate flow, active sessions, and assessment performance.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link to="/admin/allowlist">
              <ListChecks className="h-4 w-4" />
              Manage Allowlist
            </Link>
          </Button>
          <Button variant="primary" size="sm" asChild>
            <Link to="/admin/approvals">
              <UserCheck className="h-4 w-4" />
              Review Queue ({overview.pending})
            </Link>
          </Button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.label}
              to={card.link}
              className="card-elevated group rounded-2xl p-5 transition-all hover:border-[#C5C1B5]"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#4E5468]">{card.label}</span>
                <span
                  className={`flex h-8 w-8 items-center justify-center rounded-xl border ${card.accent}`}
                >
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-3 text-3xl font-bold text-[#141726] tabular-nums">{card.value}</p>
              <p className="mt-1 text-xs text-[#676D82] flex items-center justify-between">
                <span>{card.hint}</span>
                <ArrowRight className="h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100 text-[#1E2A5A]" />
              </p>
            </Link>
          );
        })}
      </div>

      {/* Recent Activity */}
      <section className="card-elevated rounded-2xl p-6">
        <div className="flex items-center justify-between pb-4 border-b border-[#EFECE4]">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-[#1E2A5A]" />
            <h2 className="text-base font-semibold text-[#141726]">Recent Activity</h2>
          </div>
          <span className="text-xs text-[#676D82]">Latest candidate and admin events</span>
        </div>

        {overview.recentActivity.length === 0 ? (
          <p className="py-8 text-center text-sm text-[#676D82]">No activity recorded yet.</p>
        ) : (
          <ul className="divide-y divide-[#EFECE4]">
            {overview.recentActivity.map((item) => {
              const name = typeof item.metadata?.name === "string" ? item.metadata.name : item.actorType;
              const isReject = item.action.includes("reject");
              const isSuccess = item.action.includes("approve") || item.action.includes("submit");
              const label = item.action.replace(/\./g, " ");
              return (
                <li key={item.id} className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-4 gap-y-1.5 py-3.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F3F2EC] text-[#1E2A5A]">
                      {isReject ? (
                        <XCircle className="h-4 w-4 text-[#B92B37]" />
                      ) : isSuccess ? (
                        <CheckCircle2 className="h-4 w-4 text-[#0F7A52]" />
                      ) : (
                        <Clock className="h-4 w-4 text-[#1E2A5A]" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#141726] break-words [overflow-wrap:anywhere] capitalize">
                        {label}{typeof item.metadata?.name === "string" ? `: ${item.metadata.name}` : ""}
                      </p>
                      <p className="text-xs text-[#676D82] break-words [overflow-wrap:anywhere] capitalize">{name}</p>
                    </div>
                  </div>
                  <span className="pl-11 sm:pl-0 text-xs text-[#676D82] whitespace-nowrap tabular-nums">
                    {formatDateTime(item.createdAt)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
