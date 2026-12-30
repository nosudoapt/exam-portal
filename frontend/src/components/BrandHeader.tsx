import { Link } from "react-router-dom";
import { ShieldCheck } from "lucide-react";

export function BrandHeader({
  rightSlot,
}: {
  rightSlot?: React.ReactNode;
}) {
  return (
    <header className="sticky top-0 z-30 border-b border-[#E7E5DE] bg-[#FAFAF7]/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
        <Link
          to="/"
          className="flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B52A8] focus-visible:ring-offset-2"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1E2A5A] text-white shadow-sm">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="leading-tight">
            <span className="block font-semibold text-sm text-[#141726] tracking-tight">
              Exam Portal
            </span>
            <span className="block text-[11px] text-[#676D82]">
              Secure Assessment
            </span>
          </div>
        </Link>
        {rightSlot && <div className="flex items-center gap-2">{rightSlot}</div>}
      </div>
    </header>
  );
}
