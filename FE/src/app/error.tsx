"use client";

import Link from "next/link";
import { Home, RefreshCw } from "lucide-react";
import { StatusPage, statusPrimary, statusSecondary } from "@/components/landing/StatusPage";

export default function ErrorPage({ error, retry }: {
  error: unknown;
  retry: () => void;
}) {
  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : null;

  return (
    <StatusPage
      label="WORKSPACE / TEMPORARY INTERRUPTION"
      title="Something Went Wrong"
      description="An unexpected error interrupted this view. Try loading it again, or return to the dashboard."
    >
      {digest && <p className="break-all font-mono text-xs text-[#575970]">Error reference: {digest}</p>}
      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="button" onClick={retry} className={statusPrimary}><RefreshCw className="size-4" aria-hidden="true" /> Try Again</button>
        <Link href="/dashboard" className={statusSecondary}><Home className="size-4" aria-hidden="true" /> Go to Dashboard</Link>
      </div>
    </StatusPage>
  );
}
