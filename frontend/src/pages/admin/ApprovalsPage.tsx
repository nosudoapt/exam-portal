import { useCallback, useEffect, useState } from "react";
import {
  Check,
  CheckCircle2,
  RefreshCw,
  Search,
  UserCheck,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import type { Candidate, CandidateStatus } from "@/lib/contract";
import { cn, formatDateTime } from "@/lib/utils";
import { StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/controls";
import { FieldLabel, Input, Textarea } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

type FilterStatus = "pending" | "all" | CandidateStatus;

export function ApprovalsPage() {
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<FilterStatus>("pending");
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [lastSynced, setLastSynced] = useState<string>("");

  const [rejectModalIds, setRejectModalIds] = useState<string[] | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const loadCandidates = useCallback(async () => {
    try {
      const list = await api.getAdminCandidates({
        status: statusFilter === "all" ? undefined : statusFilter,
        q: search.trim() || undefined,
      });
      setCandidates(list);
      setLastSynced(
        new Intl.DateTimeFormat("en-US", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }).format(new Date())
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    loadCandidates();
    const id = window.setInterval(loadCandidates, 10000);
    return () => window.clearInterval(id);
  }, [loadCandidates]);

  useEffect(() => {
    setSelectedIds(new Set());
  }, [statusFilter]);

  const allSelected =
    candidates.length > 0 && candidates.every((c) => selectedIds.has(c.id));

  function toggleAll() {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(candidates.map((c) => c.id)));
    }
  }

  function toggleOne(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function runDecision(ids: string[], decision: "approve" | "reject", reason?: string) {
    if (ids.length === 0) return;
    setBusy(true);
    try {
      await api.decideCandidates({ ids, decision, reason: reason?.trim() || undefined });
      setSelectedIds(new Set());
      setRejectModalIds(null);
      setRejectReason("");
      await loadCandidates();
    } finally {
      setBusy(false);
    }
  }

  const tabs: { key: FilterStatus; label: string }[] = [
    { key: "pending", label: "Pending" },
    { key: "approved", label: "Approved" },
    { key: "in_progress", label: "In Progress" },
    { key: "submitted", label: "Submitted" },
    { key: "rejected", label: "Rejected" },
    { key: "all", label: "All" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#141726]">Candidate Approvals</h1>
          <p className="mt-1 text-sm text-[#4E5468]">
            Live queue refreshing every 10 seconds. Approve candidates to unlock their exam start button.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-[#676D82]">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ECF8F3] border border-[#BCE5D3] px-2.5 py-1 text-[#0B6342] font-medium">
            <span className="h-1.5 w-1.5 rounded-full bg-[#0F7A52]" />
            Live {lastSynced ? `(${lastSynced})` : ""}
          </span>
          <Button variant="outline" size="sm" onClick={loadCandidates}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>
      </div>

      {/* Filter Tabs + Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#E7E5DE] bg-white p-1">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setStatusFilter(t.key)}
              className={cn(
                "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                statusFilter === t.key
                  ? "bg-[#1E2A5A] text-white"
                  : "text-[#4E5468] hover:bg-[#F3F2EC]"
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#676D82]" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email, phone..."
            className="pl-9 h-10"
          />
        </div>
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#D4DCF3] bg-[#EEF1FA] px-4 py-3">
          <span className="text-sm font-semibold text-[#1E2A5A] tabular-nums">
            {selectedIds.size} candidate(s) selected
          </span>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="success"
              disabled={busy}
              onClick={() => runDecision(Array.from(selectedIds), "approve")}
            >
              <Check className="h-3.5 w-3.5" />
              Approve Selected
            </Button>
            <Button
              size="sm"
              variant="danger"
              disabled={busy}
              onClick={() => setRejectModalIds(Array.from(selectedIds))}
            >
              <X className="h-3.5 w-3.5" />
              Reject Selected
            </Button>
          </div>
        </div>
      )}

      {/* Table Card */}
      <div className="card-elevated rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-[#676D82]">Loading candidates...</div>
        ) : candidates.length === 0 ? (
          <div className="p-12 text-center">
            <CheckCircle2 className="h-9 w-9 text-[#0F7A52] mx-auto" />
            <p className="mt-3 text-base font-semibold text-[#141726]">Queue is clear</p>
            <p className="mt-1 text-sm text-[#676D82]">
              No candidates match the current filter.
            </p>
          </div>
        ) : (
          <div className="md:overflow-x-auto">
            <table className="responsive-admin-table approvals-table w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#EFECE4] bg-[#FAFAF7] text-xs font-semibold uppercase tracking-wider text-[#676D82]">
                  <th className="py-3.5 pl-5 pr-2 w-10">
                    <Checkbox
                      checked={allSelected}
                      onCheckedChange={toggleAll}
                      aria-label="Select all candidates"
                    />
                  </th>
                  <th className="py-3.5 px-3">Candidate</th>
                  <th className="py-3.5 px-3">Phone</th>
                  <th className="py-3.5 px-3">Registered</th>
                  <th className="py-3.5 px-3">Status</th>
                  <th className="py-3.5 pl-3 pr-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE4] text-sm">
                {candidates.map((cand) => {
                  const checked = selectedIds.has(cand.id);
                  return (
                    <tr
                      key={cand.id}
                      className={cn(
                        "transition-colors",
                        checked ? "bg-[#F7F9FE]" : "hover:bg-[#FAFAF7]"
                      )}
                    >
                      <td data-label="Select" className="py-3.5 pl-5 pr-2">
                        <Checkbox
                          checked={checked}
                          onCheckedChange={() => toggleOne(cand.id)}
                          aria-label={`Select ${cand.name}`}
                        />
                      </td>
                      <td data-label="Candidate" className="py-3.5 px-3">
                        <p className="font-semibold text-[#141726] break-words [overflow-wrap:anywhere]">{cand.name}</p>
                        <p className="text-xs text-[#676D82] break-words [overflow-wrap:anywhere]">{cand.email}</p>
                      </td>
                      <td data-label="Phone" className="py-3.5 px-3 text-xs text-[#4E5468] whitespace-nowrap tabular-nums">
                        {cand.phone}
                      </td>
                      <td data-label="Registered" className="py-3.5 px-3 text-xs text-[#676D82] whitespace-nowrap tabular-nums">
                        {formatDateTime(cand.createdAt)}
                      </td>
                      <td data-label="Status" className="py-3.5 px-3">
                        <StatusBadge status={cand.status} />
                      </td>
                      <td data-label="Actions" className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {cand.status !== "approved" && cand.status !== "submitted" && (
                            <Button
                              size="sm"
                              variant="success"
                              className="h-8 px-2.5"
                              disabled={busy}
                              onClick={() => runDecision([cand.id], "approve")}
                            >
                              <UserCheck className="h-3.5 w-3.5" />
                              Approve
                            </Button>
                          )}
                          {cand.status !== "rejected" && cand.status !== "submitted" && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-8 px-2.5 text-[#B92B37] hover:bg-[#FDF0F1] hover:border-[#F5C2C7]"
                              disabled={busy}
                              onClick={() => setRejectModalIds([cand.id])}
                            >
                              Reject
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Reject Reason Dialog */}
      <Dialog
        open={Boolean(rejectModalIds)}
        onOpenChange={(open) => !open && setRejectModalIds(null)}
      >
        <DialogContent>
          <DialogTitle>Reject candidate registration</DialogTitle>
          <DialogDescription>
            Provide an optional reason shown to the candidate on their status screen.
          </DialogDescription>
          <div className="mt-4">
            <FieldLabel htmlFor="reject-reason">Reason (optional)</FieldLabel>
            <Textarea
              id="reject-reason"
              placeholder="e.g. Email address does not match an active seat."
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
            />
          </div>
          <div className="mt-6 flex items-center justify-end gap-2">
            <Button variant="outline" onClick={() => setRejectModalIds(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={busy}
              onClick={() => rejectModalIds && runDecision(rejectModalIds, "reject", rejectReason)}
            >
              Confirm Rejection
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
