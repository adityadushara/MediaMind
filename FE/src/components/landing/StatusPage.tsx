import type { ReactNode } from "react";
import Link from "next/link";
import { BookOpen } from "lucide-react";

export const statusPrimary = "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-[11px] bg-[var(--primary)] px-4 text-sm font-semibold text-white hover:bg-[#4535c4]";
export const statusSecondary = "inline-flex min-h-11 items-center justify-center gap-2 rounded-[11px] border border-[#e2e2ef] bg-white px-4 text-sm font-semibold hover:border-[#b6afec]";

export function StatusPage({ label, title, description, children }: {
  label: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <main className="grid min-h-dvh place-items-center bg-[var(--background)] px-4 py-10 text-[#14172a] sm:px-6">
      <div className="w-full max-w-xl">
        <Link href="/" className="mx-auto mb-5 flex w-fit items-center gap-2 rounded-md text-base font-bold tracking-tight">
          <span className="grid size-8 place-items-center rounded-[10px] bg-[var(--primary)] text-white"><BookOpen className="size-4" aria-hidden="true" /></span>
          MediaMind
        </Link>
        <div className="overflow-hidden rounded-3xl border border-[#e2e2ef] bg-white shadow-[0_16px_70px_#4038700d]">
          <div className="relative isolate overflow-hidden border-b border-[#e8e3fb] bg-[var(--primary-soft)] px-6 py-8 sm:px-10 sm:py-10">
            <span aria-hidden="true" className="absolute -right-20 -top-30 -z-10 size-64 rounded-full border border-[#d5cdf4] shadow-[0_0_0_20px_#e7e0ff,0_0_0_40px_#eae4ff]" />
            <p className="font-mono text-xs font-semibold tracking-widest text-[#5143ad]">{label}</p>
            <h1 className="mt-3 text-4xl leading-[.99] font-[690] tracking-[-.07em] sm:text-5xl">{title}</h1>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-[#575970] sm:text-base">{description}</p>
          </div>
          <div className="space-y-4 px-6 py-6 sm:px-10">
            {children}
          </div>
        </div>
      </div>
    </main>
  );
}
