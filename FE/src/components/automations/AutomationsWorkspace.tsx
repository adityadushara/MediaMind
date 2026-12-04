"use client";

import { useEffect, useState } from "react";
import { CalendarClock, Plus } from "lucide-react";
import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import { NewsPagination } from "@/components/news/NewsPagination";
import { getAutomationRules, supportsAutomations } from "@/lib/api";
import type { AutomationRule, AutomationRulePage } from "@/types/automations";
import { AutomationRuleForm } from "./AutomationRuleForm";
import { AutomationRuleRow } from "./AutomationRuleRow";

export function AutomationsWorkspace() {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<{ page: number; data: AutomationRulePage | null }>();
  const [retry, setRetry] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const settled = result?.page === page;
  const data = settled ? result.data : null;

  useEffect(() => {
    if (!supportsAutomations) return;
    const controller = new AbortController();
    void getAutomationRules(page, controller.signal)
      .then((rules) => { if (!controller.signal.aborted) setResult({ page, data: rules }); })
      .catch(() => { if (!controller.signal.aborted) setResult({ page, data: null }); });
    return () => controller.abort();
  }, [page, retry]);

  function handleCreated(rule: AutomationRule) {
    setFormOpen(false);
    setNotice("Automation created.");
    if (page === 1) {
      setResult((current) => current?.data ? {
        page: 1,
        data: { ...current.data, items: [rule, ...current.data.items], total: current.data.total + 1 },
      } : current);
    } else {
      setPage(1);
    }
  }

  function handleDeleted(id: string) {
    setResult((current) => {
      if (!current?.data) return current;
      const items = current.data.items.filter((rule) => rule.id !== id);
      return { page: current.page, data: { ...current.data, items, total: Math.max(0, current.data.total - 1) } };
    });
    if (data?.items.length === 1 && page > 1) setPage(page - 1);
  }

  return (
    <div className="flex min-h-dvh bg-[var(--background)] text-[#14172a]">
      <Sidebar />
      <div className="min-w-0 flex-1">
        <Header />
        <main className="mm-workspace max-w-4xl">
          <div>
            <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-tight">
              <CalendarClock aria-hidden="true" className="size-6 text-[var(--primary)]" /> Automations
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-stone-600">
              Run briefings and topic alerts on a schedule in your own timezone. Every run is recorded with its outcome.
            </p>
          </div>

          {supportsAutomations ? (
            <section aria-labelledby="automation-rules-title" className="mm-surface p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 id="automation-rules-title" className="text-lg font-semibold">Your automations</h2>
                  <p className="mt-1 text-sm text-stone-600">Pause one at any time; its history stays available.</p>
                </div>
                <button
                  type="button"
                  className="mm-primary"
                  aria-expanded={formOpen}
                  onClick={() => {
                    setNotice("");
                    setFormOpen((open) => !open);
                  }}
                >
                  <Plus aria-hidden="true" className="size-4" />
                  {formOpen ? "Close form" : "New automation"}
                </button>
              </div>

              {notice && <p role="status" className="mt-3 rounded-lg bg-emerald-50 p-2.5 text-sm text-emerald-900">{notice}</p>}

              {formOpen && <AutomationRuleForm onCreated={handleCreated} onCancel={() => setFormOpen(false)} />}

              <div className="mt-4">
                {!settled ? <p role="status" className="py-2 text-sm text-stone-600">Loading automations…</p> : !data ? (
                  <div className="flex flex-wrap items-center gap-3 py-2">
                    <p role="alert" className="text-sm text-rose-800">Couldn’t load automations.</p>
                    <button type="button" className="mm-secondary" onClick={() => {
                      setResult(undefined);
                      setRetry((value) => value + 1);
                    }}>Retry automations</button>
                  </div>
                ) : data.items.length === 0 ? (
                  <p className="rounded-lg bg-stone-50 p-3 text-sm text-stone-600">
                    No automations yet. Create one to run briefings or alerts on a schedule.
                  </p>
                ) : (
                  <>
                    <ul aria-label="Automation rules">
                      {data.items.map((rule) => (
                        <AutomationRuleRow
                          key={rule.id}
                          rule={rule}
                          onUpdated={(updated) => setResult((current) => current?.data ? {
                            page: current.page,
                            data: { ...current.data, items: current.data.items.map((item) => item.id === updated.id ? updated : item) },
                          } : current)}
                          onDeleted={handleDeleted}
                          onNotice={setNotice}
                        />
                      ))}
                    </ul>
                    <NewsPagination label="Automation pages" page={data.page} total={data.total} onPageChange={setPage} />
                  </>
                )}
              </div>
            </section>
          ) : (
            <p className="mm-surface p-5 text-sm text-stone-600">Automations requires the FastAPI runtime.</p>
          )}
        </main>
      </div>
    </div>
  );
}
