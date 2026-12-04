"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, Trash2 } from "lucide-react";
import { deleteAutomationRule, updateAutomationRule } from "@/lib/api";
import { KIND_LABELS, formatDateTime, formatFilterSummary, formatSchedule } from "@/lib/automations";
import type { AutomationRule } from "@/types/automations";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { Switch } from "@/components/ui/Switch";
import { AutomationRuns, RunStatusPill } from "./AutomationRuns";

export function AutomationRuleRow({
  rule,
  onUpdated,
  onDeleted,
  onNotice,
}: {
  rule: AutomationRule;
  onUpdated: (rule: AutomationRule) => void;
  onDeleted: (id: string) => void;
  onNotice: (message: string) => void;
}) {
  const [pending, setPending] = useState<"toggle" | "delete" | null>(null);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [runsOpen, setRunsOpen] = useState(false);
  const scheduleLabel = formatSchedule(rule.schedule, rule.timezone);

  async function toggle() {
    setPending("toggle");
    setError("");
    try {
      const updated = await updateAutomationRule(rule.id, { enabled: !rule.enabled });
      onUpdated(updated);
      onNotice(updated.enabled ? "Automation resumed." : "Automation paused.");
    } catch {
      setError(rule.enabled ? "Couldn’t pause this automation. Try again." : "Couldn’t resume this automation. Try again.");
    } finally {
      setPending(null);
    }
  }

  async function remove() {
    setPending("delete");
    setError("");
    try {
      await deleteAutomationRule(rule.id);
      setConfirming(false);
      onDeleted(rule.id);
      onNotice("Automation deleted.");
    } catch {
      setError("Couldn’t delete this automation. Try again.");
    } finally {
      setPending(null);
    }
  }

  return (
    <li className="border-b border-stone-100 py-4 last:border-0">
      {error && <p role="alert" className="mb-2 rounded-lg bg-rose-50 p-2.5 text-sm text-rose-800">{error}</p>}
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1 basis-56 space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--primary-hover)]">{KIND_LABELS[rule.kind]}</p>
          <h3 className="wrap-anywhere font-semibold leading-snug">{scheduleLabel}</h3>
          <p className="wrap-anywhere text-xs text-stone-600">{formatFilterSummary(rule.params)}</p>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-stone-600">
            <span>
              Last run:{" "}
              {rule.last_run
                ? <><RunStatusPill status={rule.last_run.status} /> · {formatDateTime(rule.last_run.scheduled_for) ?? "date unavailable"}</>
                : "No runs yet"}
            </span>
          </p>
          <p className="text-xs text-stone-600">
            {rule.next_run_at ? `Next run: ${formatDateTime(rule.next_run_at) ?? "date unavailable"}` : "No next run scheduled."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Switch
            checked={rule.enabled}
            label={`${KIND_LABELS[rule.kind]}: ${rule.enabled ? "enabled" : "paused"}`}
            onLabel="Enabled"
            offLabel="Paused"
            pendingLabel={pending === "toggle" ? "Saving…" : undefined}
            disabled={pending !== null}
            onChange={() => void toggle()}
          />
          <button
            type="button"
            aria-expanded={runsOpen}
            className="mm-secondary"
            onClick={() => setRunsOpen((open) => !open)}
          >
            {runsOpen
              ? <ChevronDown aria-hidden="true" className="size-4" />
              : <ChevronRight aria-hidden="true" className="size-4" />}
            Run history
          </button>
          <button
            type="button"
            disabled={pending !== null}
            onClick={() => setConfirming(true)}
            aria-label={`Delete ${KIND_LABELS[rule.kind]} ${scheduleLabel}`}
            className="inline-flex size-11 items-center justify-center rounded-xl border border-stone-200 text-stone-600 transition-colors hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Trash2 aria-hidden="true" className="size-4" />
          </button>
        </div>
      </div>

      {runsOpen && <AutomationRuns ruleId={rule.id} />}

      <ConfirmModal
        isOpen={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => remove()}
        title="Delete automation"
        description={<>
          <span className="block">{KIND_LABELS[rule.kind]} — {scheduleLabel}</span>
          <span className="mt-2 block">Its run history is removed too. Briefings and articles it already created stay in your library.</span>
        </>}
        confirmText="Delete automation"
        isLoading={pending === "delete"}
      />
    </li>
  );
}
