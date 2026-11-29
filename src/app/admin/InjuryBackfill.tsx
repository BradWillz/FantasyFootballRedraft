"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { REDRAFT_SEASON } from "@/lib/config";

export default function InjuryBackfill() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function backfill(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const through = Number(form.get("through"));
    if (!Number.isInteger(through) || through < 1 || through > 18) return;
    setBusy(true);
    let saved = 0;
    const skipped: number[] = [];
    try {
      for (let first = 1; first <= through; first += 3) {
        const weeks = Array.from({ length: Math.min(3, through - first + 1) }, (_, index) => first + index);
        setMessage(`Importing weeks ${weeks.join(", ")}…`);
        const response = await fetch("/api/injury-report/refresh", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ season: REDRAFT_SEASON, weeks }),
        });
        const result: { error?: string; results?: { week: number; status: string }[] } = await response.json();
        if (!result.results || (!response.ok && response.status !== 404 && response.status !== 502)) {
          throw new Error(result.error ?? `Import returned HTTP ${response.status}.`);
        }
        for (const week of result.results) {
          if (week.status === "saved") saved++;
          else skipped.push(week.week);
        }
      }
      setMessage(`${saved} week(s) saved.${skipped.length ? ` Not imported: ${skipped.join(", ")}. You can retry the backfill.` : ""}`);
    } catch (error) {
      setMessage(`Import stopped after saving ${saved} week(s). ${error instanceof Error ? error.message : "Please try again."}`);
    } finally {
      setBusy(false);
    }
  }

  return <section className="mt-8 border-t border-white/20 pt-6" aria-labelledby="injury-backfill-title">
    <p className="eyebrow">The medical room</p>
    <h2 id="injury-backfill-title" className="mb-2 text-2xl font-bold">Injury report backfill</h2>
    <p className="mb-4 text-sm text-white/70">Import archived Redraft reports from Week 1 through the week you choose. Keep this page open until the import finishes.</p>
    <form onSubmit={backfill} className="flex flex-wrap items-end gap-3">
      <label className="grid gap-2 text-sm font-bold">Through week
        <input name="through" type="number" min={1} max={18} required disabled={busy} className="wheel-admin-field w-32" />
      </label>
      <button type="submit" disabled={busy} className="tool-command px-5 py-3 disabled:opacity-50">Backfill {REDRAFT_SEASON} reports</button>
      <Link href="/the-redraft/injury-report" className="px-2 py-3 text-lime-300 underline">Open injury report</Link>
    </form>
    <p className="mt-3 text-sm text-white/70" role="status">{message}</p>
  </section>;
}
