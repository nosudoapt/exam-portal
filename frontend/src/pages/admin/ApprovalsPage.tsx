import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  Clock,
  RefreshCw,
  Search,
  UserCheck,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import type { AdminCandidate, CandidateStatus } from "@/lib/contract";
import { cn, formatDateTime } from "@/lib/utils";
import { StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

type FilterTab = "all" | CandidateStatus;

const FILTER_TABS: { key: FilterTab; label: string }[] = [
  { key: "pending", label: "Pending" },
  { key: "approved", label: "Approved" },
  { key: "in_progress", label: "In Progress" },
  { key: "submitted", label: "Submitted" },
  { key: "rejected", label: "Rejected" },
  { key: "all", label: "All" },
];

export function ApprovalsPage() {
  const [candidates, setCandidates] = useState<AdminCandidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<FilterTab>("pending");
  const [search, setSearch] = useState("");
  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({});
  const [banner, setBanner] = useState<string | null>(null);

  const [rejectTarget, setRejectTarget] = useState<AdminCandidate | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const fetchCandidates = useCallback(async () => {
    try {
      const list = await api.getAdminCandidates();
      setCandidates(list);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchCandidates();
    const id = window.setInterval(() => void fetchCandidates(), 5000);
    return () => window.clearInterval(id);
  }, [fetchCandidates]);

  const counts = useMemo(() => {
    const map: Record<FilterTab, number> = {
      all: candidates.length,
      pending: 0,
      approved: 0,
      in_progress: 0,
      submitted: 0,
      rejected: 0,
    };
    for (const c of candidates) {
      map[c.status] = (map[c.status] || 0) + 1;
    }
    return map;
  }, [candidates]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return candidates.filter((c) => {
      if (tab !== "all" && c.status !== tab) return false;
      if (!q) return true;
      const roll = (c.extra?.rollNumber || "").toLowerCase();
      return (
        c.name.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        roll.includes(q)
      );
    });
  }, [candidates, tab, search]);

  async function handleApprove(candidate: AdminCandidate) {
    setBusyIds((prev) => ({ ...prev, [candidate.id]: true }));
    setCandidates((prev) =>
      prev.map((c) => (c.id === candidate.id ? { ...c, status: "approved" } : c))
    );
    try {
      await api.decideCandidates({ ids: [candidate.id], decision: "approve" });
      setBanner(`Approved ${candidate.name}.`);
    } catch {
      await fetchCandidates();
    } finally {
      setBusyIds((prev) => ({ ...prev, [candidate.id]: false }));
    }
  }

  async function handleApproveAllPending() {
    const pendingList = candidates.filter((c) => c.status === "pending");
    if (pendingList.length === 0) return;
    setCandidates((prev) =>
      prev.map((c) => (c.status === "pending" ? { ...c, status: "approved" } : c))
    );
    try {
      await api.decideCandidates({
        ids: pendingList.map((c) => c.id),
        decision: "approve",
      });
      setBanner(`Approved ${pendingList.length} pending candidate(s).`);
    } finally {
      await fetchCandidates();
    }
  }

  async function handleConfirmReject() {
    if (!rejectTarget) return;
    const target = rejectTarget;
    const reason = rejectReason.trim() || "Registration not approved for this session.";
    setBusyIds((prev) => ({ ...prev, [target.id]: true }));
    setRejectTarget(null);
    setRejectReason("");
    setCandidates((prev) =>
      prev.map((c) =>
        c.id === target.id ? { ...c, status: "rejected", rejectionReason: reason } : c
      )
    );
    try {
      await api.decideCandidates({ ids: [target.id], decision: "reject", reason });
      setBanner(`Rejected ${target.name}.`);
    } catch {
      await fetchCandidates();
    } finally {
      setBusyIds((prev) => ({ ...prev, [target.id]: false }));
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#141726]">Candidate Approvals</h1>
          <p className="mt-1 text-sm text-[#4E5468]">
            Review incoming registrations and unlock exam entry in real time.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void fetchCandidates()}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
          {counts.pending > 0 && (
            <Button size="sm" onClick={() => void handleApproveAllPending()}>
              <UserCheck className="h-3.5 w-3.5" />
              Approve all pending ({counts.pending})
            </Button>
          )}
        </div>
      </div>

      {/* Live metric strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="card-elevated rounded-xl p-4">
          <p className="text-xs font-medium text-[#676D82]">Waiting Approval</p>
          <p className="mt-1 text-2xl font-bold text-[#8A4D06] tabular-nums">{counts.pending}</p>
        </div>
        <div className="card-elevated rounded-xl p-4">
          <p className="text-xs font-medium text-[#676D82]">Approved</p>
          <p className="mt-1 text-2xl font-bold text-[#0B6342] tabular-nums">{counts.approved}</p>
        </div>
        <div className="card-elevated rounded-xl p-4">
          <p className="text-xs font-medium text-[#676D82]">In Progress</p>
          <p className="mt-1 text-2xl font-bold text-[#1E2A5A] tabular-nums">
            {counts.in_progress}
          </p>
        </div>
        <div className="card-elevated rounded-xl p-4">
          <p className="text-xs font-medium text-[#676D82]">Submitted</p>
          <p className="mt-1 text-2xl font-bold text-[#141726] tabular-nums">{counts.submitted}</p>
        </div>
      </div>

      {banner && (
        <div
          role="status"
          className="flex items-center justify-between rounded-xl border border-[#BCE5D3] bg-[#ECF8F3] px-4 py-2.5 text-sm text-[#0B6342]"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4" />
            {banner}
          </span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-xs font-semibold hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Filter tabs + Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter candidates">
          {FILTER_TABS.map((t) => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t.key)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                  active
                    ? "bg-[#1E2A5A] text-white"
                    : "bg-white border border-[#E7E5DE] text-[#4E5468] hover:bg-[#F3F2EC]"
                )}
              >
                {t.label}
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums",
                    active ? "bg-white/20 text-white" : "bg-[#F3F2EC] text-[#4E5468]"
                  )}
                >
                  {counts[t.key]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#868B9E]" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, roll no., email..."
            className="pl-9 h-9 text-xs"
            aria-label="Search candidates"
          />
        </div>
      </div>

      {/* Table / Card List */}
      <div className="card-elevated rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-[#676D82]">Loading candidates...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center">
            <Clock className="h-8 w-8 text-[#B6B2A6] mx-auto" />
            <p className="mt-3 text-sm font-semibold text-[#141726]">No candidates in this view</p>
            <p className="mt-1 text-xs text-[#676D82]">
              New registrations appear automatically every 5 seconds.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#EFECE4] bg-[#FAFAF7] text-xs font-semibold uppercase tracking-wider text-[#676D82]">
                  <tr>
                    <th className="px-5 py-3">Candidate</th>
                    <th className="px-4 py-3">Roll No.</th>
                    <th className="px-4 py-3">Phone</th>
                    <th className="px-4 py-3">Registered</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE4]">
                  {filtered.map((c) => (
                    <tr key={c.id} className="hover:bg-[#FAFAF7]/70 transition-colors">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-[#141726]">{c.name}</p>
                        <p className="text-xs text-[#676D82]">{c.email}</p>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs font-medium text-[#141726]">
                        {c.extra?.rollNumber || "N/A"}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#4E5468] tabular-nums">{c.phone}</td>
                      <td className="px-4 py-3.5 text-xs text-[#4E5468] tabular-nums">
                        {formatDateTime(c.createdAt)}
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={c.status} />
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        {c.status === "pending" ? (
                          <div className="inline-flex items-center gap-2">
                            <Button
                              size="sm"
                              disabled={busyIds[c.id]}
                              onClick={() => void handleApprove(c)}
                            >
                              <Check className="h-3.5 w-3.5" />
                              Approve
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busyIds[c.id]}
                              onClick={() => {
                                setRejectTarget(c);
                                setRejectReason("");
                              }}
                            >
                              <X className="h-3.5 w-3.5" />
                              Reject
                            </Button>
                          </div>
                        ) : c.status === "rejected" ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyIds[c.id]}
                            onClick={() => void handleApprove(c)}
                          >
                            Re-approve
                          </Button>
                        ) : (
                          <span className="text-xs text-[#868B9E]">No action needed</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile card list */}
            <div className="divide-y divide-[#EFECE4] md:hidden">
              {filtered.map((c) => (
                <div key={c.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-[#141726] break-words [overflow-wrap:anywhere]">
                        {c.name}
                      </p>
                      <p className="text-xs text-[#676D82] break-all">{c.email}</p>
                      {c.extra?.rollNumber && (
                        <p className="mt-1 text-xs text-[#4E5468]">
                          Roll No.:{" "}
                          <span className="font-mono font-semibold text-[#141726]">
                            {c.extra.rollNumber}
                          </span>
                        </p>
                      )}
                      <p className="mt-0.5 text-xs text-[#676D82] tabular-nums">{c.phone}</p>
                    </div>
                    <StatusBadge status={c.status} />
                  </div>
                  {c.status === "pending" && (
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        className="flex-1"
                        disabled={busyIds[c.id]}
                        onClick={() => void handleApprove(c)}
                      >
                        <Check className="h-3.5 w-3.5" />
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-1"
                        disabled={busyIds[c.id]}
                        onClick={() => {
                          setRejectTarget(c);
                          setRejectReason("");
                        }}
                      >
                        <X className="h-3.5 w-3.5" />
                        Reject
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Reject Reason Dialog */}
      <Dialog open={Boolean(rejectTarget)} onOpenChange={(o) => !o && setRejectTarget(null)}>
        <DialogContent className="max-w-md">
          <div>
            <DialogTitle>Reject {rejectTarget?.name}?</DialogTitle>
            <DialogDescription>
              Provide an optional reason shown to the candidate on their waiting screen.
            </DialogDescription>
          </div>
          <div className="mt-4">
            <label
              htmlFor="reject-reason"
              className="block text-xs font-medium text-[#4E5468] mb-1.5"
            >
              Reason (optional)
            </label>
            <Input
              id="reject-reason"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. Email not on the invited roster."
            />
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setRejectTarget(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void handleConfirmReject()}>
              Confirm Reject
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
