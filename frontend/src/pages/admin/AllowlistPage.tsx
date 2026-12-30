import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Plus,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { api } from "@/lib/api";
import type { AllowlistEntry } from "@/lib/contract";
import { extractEmailsFromText, formatDateTime, isValidEmail } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { FieldLabel, Input, Textarea } from "@/components/ui/input";

export function AllowlistPage() {
  const [entries, setEntries] = useState<AllowlistEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [rawInput, setRawInput] = useState("");
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  async function load() {
    try {
      const data = await api.getAllowlist();
      setEntries(data);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  const existingSet = useMemo(
    () => new Set(entries.map((e) => e.email.toLowerCase())),
    [entries]
  );

  const preview = useMemo(() => {
    const tokens = extractEmailsFromText(rawInput);
    const valid: string[] = [];
    const duplicates: string[] = [];
    const invalid: string[] = [];
    const seen = new Set<string>();

    for (const t of tokens) {
      if (!isValidEmail(t)) {
        invalid.push(t);
      } else if (existingSet.has(t) || seen.has(t)) {
        duplicates.push(t);
      } else {
        seen.add(t);
        valid.push(t);
      }
    }
    return { valid, duplicates, invalid };
  }, [rawInput, existingSet]);

  async function handleAdd() {
    if (preview.valid.length === 0) return;
    setSaving(true);
    setBanner(null);
    try {
      const res = await api.addAllowlist(preview.valid);
      setRawInput("");
      setBanner(
        `Added ${res.added} email(s). ${res.duplicates} duplicate(s), ${res.invalid.length} invalid skipped.`
      );
      await load();
    } finally {
      setSaving(false);
    }
  }

  function handleCsvFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === "string" ? reader.result : "";
      setRawInput((prev) => (prev ? `${prev}\n${text}` : text));
    };
    reader.readAsText(file);
    e.target.value = "";
  }

  async function handleDelete(id: string) {
    await api.deleteAllowlistEntry(id);
    setEntries((prev) => prev.filter((e) => e.id !== id));
  }

  const filtered = entries.filter((e) =>
    search.trim() ? e.email.toLowerCase().includes(search.trim().toLowerCase()) : true
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#141726]">Buyer Allowlist</h1>
        <p className="mt-1 text-sm text-[#4E5468]">
          Restrict registration to verified buyer emails when Allowlist Required is enabled in exam settings.
        </p>
      </div>

      {banner && (
        <div className="flex items-center gap-2.5 rounded-xl border border-[#BCE5D3] bg-[#ECF8F3] px-4 py-3 text-sm text-[#0B6342]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{banner}</span>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        {/* Add Emails Card */}
        <section className="lg:col-span-5 card-elevated rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#141726]">Add Emails</h2>
            <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D1C7] bg-white px-3 py-1.5 text-xs font-medium text-[#141726] hover:bg-[#FAFAF7] cursor-pointer">
              <Upload className="h-3.5 w-3.5" />
              Upload CSV
              <input
                type="file"
                accept=".csv,.txt"
                onChange={handleCsvFile}
                className="sr-only"
              />
            </label>
          </div>

          <div>
            <FieldLabel htmlFor="allowlist-input">
              Paste emails (newline, comma, or semicolon separated)
            </FieldLabel>
            <Textarea
              id="allowlist-input"
              rows={6}
              placeholder={"alice@example.com\nbob@example.com"}
              value={rawInput}
              onChange={(e) => setRawInput(e.target.value)}
            />
          </div>

          {rawInput.trim().length > 0 && (
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl border border-[#BCE5D3] bg-[#ECF8F3] p-2.5">
                <p className="text-lg font-bold text-[#0B6342] tabular-nums">
                  {preview.valid.length}
                </p>
                <p className="text-[11px] font-medium text-[#0B6342]">Valid new</p>
              </div>
              <div className="rounded-xl border border-[#F6D8A4] bg-[#FEF7EA] p-2.5">
                <p className="text-lg font-bold text-[#8A4D06] tabular-nums">
                  {preview.duplicates.length}
                </p>
                <p className="text-[11px] font-medium text-[#8A4D06]">Duplicates</p>
              </div>
              <div className="rounded-xl border border-[#F5C2C7] bg-[#FDF0F1] p-2.5">
                <p className="text-lg font-bold text-[#9C222D] tabular-nums">
                  {preview.invalid.length}
                </p>
                <p className="text-[11px] font-medium text-[#9C222D]">Invalid</p>
              </div>
            </div>
          )}

          <Button
            className="w-full"
            disabled={preview.valid.length === 0 || saving}
            onClick={handleAdd}
          >
            <Plus className="h-4 w-4" />
            {saving
              ? "Adding emails..."
              : `Add ${preview.valid.length || ""} Valid Email${preview.valid.length === 1 ? "" : "s"}`}
          </Button>
        </section>

        {/* Allowlist Table */}
        <section className="lg:col-span-7 card-elevated rounded-2xl overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFECE4] p-4 sm:px-5">
            <div>
              <h2 className="text-base font-semibold text-[#141726]">
                Allowlisted Emails ({entries.length})
              </h2>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#676D82]" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter emails..."
                className="pl-9 h-9"
              />
            </div>
          </div>

          {loading ? (
            <div className="p-8 text-center text-sm text-[#676D82]">Loading allowlist...</div>
          ) : filtered.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#676D82]">
              No allowlisted emails match your search.
            </div>
          ) : (
            <ul className="divide-y divide-[#EFECE4]">
              {filtered.map((entry) => (
                <li
                  key={entry.id}
                  className="flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-[#FAFAF7]"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#141726] break-all">{entry.email}</p>
                    <p className="text-xs text-[#676D82]">
                      Added {formatDateTime(entry.createdAt)}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove ${entry.email}`}
                    className="text-[#676D82] hover:text-[#B92B37] hover:bg-[#FDF0F1]"
                    onClick={() => handleDelete(entry.id)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
