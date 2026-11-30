"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { BookOpen } from "lucide-react";

export default function ReviewPage() {
  const router = useRouter();

  // Verification happens inside the library. Send the user straight to the
  // items that actually need a human decision instead of the unfiltered shelf.
  useEffect(() => {
    router.replace("/library?verification_status=needs_review");
  }, [router]);

  return (
    <main role="status" className="flex min-h-screen flex-col items-center justify-center gap-5 bg-stone-50 p-6 text-center">
      <div className="grid size-14 place-items-center rounded-2xl border border-amber-200 bg-amber-100 text-amber-700 motion-safe:animate-pulse">
        <BookOpen className="h-6 w-6" />
      </div>
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-stone-900">Opening items that need review…</h2>
        <p className="mt-2 max-w-sm text-sm leading-relaxed text-stone-600">
          Screenshots are added to your library automatically. Any match the AI was
          unsure about is filtered for you here, with the original screenshot kept for
          comparison.
        </p>
      </div>
    </main>
  );
}
