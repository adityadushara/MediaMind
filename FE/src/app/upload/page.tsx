"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { UploadCloud } from "lucide-react";

export default function UploadPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/library?upload=true");
  }, [router]);

  return (
    <main role="status" className="flex min-h-screen flex-col items-center justify-center gap-5 bg-stone-50 p-6 text-center">
      <div className="grid size-14 place-items-center rounded-2xl border border-amber-200 bg-amber-100 text-amber-700 motion-safe:animate-pulse">
        <UploadCloud className="h-6 w-6" />
      </div>
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-stone-900">Opening Library Upload...</h2>
        <p className="mt-2 max-w-sm text-sm text-stone-600">
          Screenshots are uploaded directly within your library.
        </p>
      </div>
    </main>
  );
}
