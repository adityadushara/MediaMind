"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Sidebar } from "@/components/layout/Sidebar";
import { Header } from "@/components/layout/Header";
import { QuickUploadModal } from "@/components/dashboard/QuickUploadModal";
import { AskLibraryModal } from "@/components/dashboard/AskLibraryModal";
import { BookOpen, Camera, Check, ScanLine, Search, ShieldCheck } from "lucide-react";

const pillars = [
  { icon: Camera, title: "Save an original", text: "Drop in a single screenshot or a batch. Image processing prepares copies for analysis without changing the originals." },
  { icon: ScanLine, title: "Find the right match", text: "Multimodal AI reads visual clues and looks up possible matches. If it’s uncertain, you can check the source and confirm or correct the result." },
  { icon: Search, title: "Ask your library", text: "Find what you saved in your own words. Ask Library grounds its replies in items from your collection and points back to those sources." },
];

const safeguards = [
  { title: "Original evidence", text: "Private storage keeps the source screenshot separate from any crop, edit, or library entry." },
  { title: "Account boundaries", text: "Row-level security helps keep private screenshots, library entries, and notes scoped to their owner." },
  { title: "Fewer duplicates", text: "Multiple screenshots can point to the same library entry without losing the original evidence." },
  { title: "Measured performance", text: "MediaMind records processing and retrieval timings. Actual response times depend on model and provider load." },
];

const stack = ["Next.js", "TypeScript", "Tailwind CSS", "FastAPI", "Google Gemini", "OpenCV", "Pillow", "Supabase Postgres", "pgvector"];

export default function AboutPage() {
  const router = useRouter();
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [isAskAIOpen, setIsAskAIOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const openLibrarySearch = () => {
    const term = searchQuery.trim();
    router.push(term ? `/library?search=${encodeURIComponent(term)}` : "/library");
  };

  return (
    <div className="flex min-h-screen bg-[var(--background)] text-[#14172a]">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header
          onOpenUpload={() => setIsUploadOpen(true)}
          onOpenAskAI={() => setIsAskAIOpen(true)}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onSearchSubmit={openLibrarySearch}
        />
        <main className="mx-auto w-full max-w-6xl space-y-10 px-4 py-6 sm:px-8 sm:py-10 lg:space-y-12">
          <section className="relative isolate overflow-hidden rounded-3xl border border-[#e3def7] bg-[var(--primary-soft)] px-6 py-10 sm:px-10 sm:py-14 lg:px-14 lg:py-18">
            <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-35 -z-10 size-[26rem] rounded-full border border-[#d5cdf4] shadow-[0_0_0_30px_#e8e3ff,0_0_0_60px_#eae5ff,0_0_0_90px_#ece8ff]" />
            <p className="inline-flex items-center gap-2 rounded-full border border-[#ded7ff] bg-white/65 px-3 py-1.5 text-xs font-semibold text-[#4b3cb4]">
              <BookOpen className="size-3.5" aria-hidden="true" /> About MediaMind
            </p>
            <h1 className="mt-4 max-w-[13ch] text-5xl leading-[.95] font-[690] tracking-[-.075em] sm:text-6xl lg:text-7xl">
              For the things you meant to come back to.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-[#575970] sm:text-lg">
              A recommendation is easy to screenshot and hard to find later. MediaMind turns those captures into a private, searchable library of books, movies, shows, videos, courses, and more.
            </p>
          </section>

          <section aria-labelledby="about-workflow">
            <p className="font-mono text-xs font-bold tracking-widest text-[#5344be]">01 / THE WORKSPACE</p>
            <h2 id="about-workflow" className="mt-2 text-3xl font-semibold tracking-[-.055em] sm:text-4xl">How it comes together.</h2>
            <div className="mt-5 grid gap-3 lg:grid-cols-3">
              {pillars.map(({ icon: Icon, title, text }, index) => (
                <article key={title} className="rounded-2xl border border-[#e2e2ef] bg-white p-6">
                  <div className="mb-4 flex items-center justify-between">
                    <span className="grid size-10 place-items-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary)]"><Icon className="size-5" aria-hidden="true" /></span>
                    <span aria-hidden="true" className="font-mono text-xs font-semibold text-[#6659b0]">0{index + 1}</span>
                  </div>
                  <h3 className="text-lg font-semibold tracking-tight">{title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#575970]">{text}</p>
                </article>
              ))}
            </div>
          </section>

          <section aria-labelledby="about-safeguards" className="rounded-3xl border border-[#e2e2ef] bg-white p-6 sm:p-8">
            <div className="flex items-center gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary)]"><ShieldCheck className="size-5" aria-hidden="true" /></span>
              <div>
                <p className="font-mono text-xs font-bold tracking-widest text-[#5344be]">02 / THE SAFEGUARDS</p>
                <h2 id="about-safeguards" className="text-2xl font-semibold tracking-[-.05em]">Built to keep what matters.</h2>
              </div>
            </div>
            <ul className="mt-5 grid gap-x-6 gap-y-4 border-t border-[#e2e2ef] pt-5 sm:grid-cols-2">
              {safeguards.map(({ title, text }) => (
                <li key={title} className="flex gap-2.5">
                  <Check className="mt-0.5 size-4 shrink-0 text-[var(--primary)]" aria-hidden="true" />
                  <div><h3 className="text-sm font-semibold">{title}</h3><p className="mt-1 text-sm leading-relaxed text-[#575970]">{text}</p></div>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="about-stack" className="pb-3">
            <h2 id="about-stack" className="font-mono text-xs font-bold tracking-widest text-[#5344be]">UNDER THE HOOD</h2>
            <ul className="mt-3 flex flex-wrap gap-2">
              {stack.map((tech) => <li key={tech} className="rounded-full border border-[#e2e2ef] bg-white px-3 py-1.5 text-xs font-medium text-[#575970]">{tech}</li>)}
            </ul>
          </section>
        </main>
      </div>
      <QuickUploadModal
        isOpen={isUploadOpen}
        onClose={() => setIsUploadOpen(false)}
        onUploadSuccess={() => router.push("/library")}
      />
      <AskLibraryModal isOpen={isAskAIOpen} onClose={() => setIsAskAIOpen(false)} />
    </div>
  );
}
