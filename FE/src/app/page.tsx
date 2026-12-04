"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { LandingPage } from "@/components/landing/LandingPage";

export default function HomePage() {
  const router = useRouter();
  const { user, isLoading, openAuthModal } = useAuth();

  useEffect(() => {
    if (!isLoading && user) router.replace("/dashboard");
  }, [isLoading, router, user]);

  if (isLoading || user) {
    return (
      <main role="status" className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-[var(--background)] p-6">
        <Loader2 aria-hidden="true" className="size-8 text-[var(--primary)] motion-safe:animate-spin" />
        <p className="text-sm font-semibold text-stone-600">Opening MediaMind…</p>
      </main>
    );
  }

  return <LandingPage onSignIn={() => openAuthModal("signin")} onSignUp={() => openAuthModal("signup")} />;
}
