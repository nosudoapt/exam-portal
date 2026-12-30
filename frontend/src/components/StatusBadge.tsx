import { cn } from "@/lib/utils";
import type { CandidateStatus } from "@/lib/contract";

const statusConfig: Record<
  CandidateStatus,
  { label: string; dot: string; bg: string; text: string; border: string }
> = {
  pending: {
    label: "Pending Approval",
    dot: "bg-[#A85E08]",
    bg: "bg-[#FEF7EA]",
    text: "text-[#8A4D06]",
    border: "border-[#F6D8A4]",
  },
  approved: {
    label: "Approved",
    dot: "bg-[#0F7A52]",
    bg: "bg-[#ECF8F3]",
    text: "text-[#0B6342]",
    border: "border-[#BCE5D3]",
  },
  in_progress: {
    label: "In Progress",
    dot: "bg-[#1E2A5A]",
    bg: "bg-[#EEF1FA]",
    text: "text-[#1E2A5A]",
    border: "border-[#CFD8F2]",
  },
  submitted: {
    label: "Submitted",
    dot: "bg-[#0F7A52]",
    bg: "bg-[#ECF8F3]",
    text: "text-[#0B6342]",
    border: "border-[#BCE5D3]",
  },
  rejected: {
    label: "Not Approved",
    dot: "bg-[#B92B37]",
    bg: "bg-[#FDF0F1]",
    text: "text-[#9C222D]",
    border: "border-[#F5C2C7]",
  },
};

export function StatusBadge({
  status,
  className,
}: {
  status: CandidateStatus;
  className?: string;
}) {
  const cfg = statusConfig[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
        cfg.bg,
        cfg.text,
        cfg.border,
        className
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", cfg.dot)} aria-hidden="true" />
      {cfg.label}
    </span>
  );
}
