"use client";

import { useState } from "react";
import { ArrowDownToLine } from "lucide-react";
import { downloadOriginal } from "@/lib/api";

export function OriginalDownload({ id, filename }: { id: string; filename: string }) {
  const [state, setState] = useState<"ready" | "pending" | "error">("ready");
  return (
    <div className="space-y-1.5">
      <button type="button" disabled={state === "pending"} onClick={async () => {
        setState("pending");
        try {
          await downloadOriginal(id, filename);
          setState("ready");
        } catch {
          setState("error");
        }
      }} className="inline-flex min-h-11 items-center gap-2 rounded-md border border-stone-200 px-3 text-sm font-semibold text-[var(--primary-hover)] hover:bg-[var(--primary-soft)] focus-visible:outline-2 focus-visible:outline-[var(--primary)] disabled:opacity-60">
        <ArrowDownToLine aria-hidden="true" className="size-4" /> {state === "pending" ? "Downloading…" : "Download original"}
      </button>
      {state === "error" && <p role="alert" className="text-sm text-rose-700">Couldn’t download this original. Try again.</p>}
    </div>
  );
}
