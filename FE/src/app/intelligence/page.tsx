"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { IntelligenceWorkspace } from "@/components/intelligence/IntelligenceWorkspace";
import { useAuth } from "@/context/AuthContext";

function Workspace() {
  const { user } = useAuth();
  const initialItem = useSearchParams().get("item");
  return user && <IntelligenceWorkspace key={`${user.id}:${initialItem ?? ""}`} initialItem={initialItem} />;
}

export default function IntelligencePage() {
  return (
    <AuthGuard featureName="Intelligence">
      <Suspense fallback={<main role="status" className="p-6">Opening Intelligence…</main>}>
        <Workspace />
      </Suspense>
    </AuthGuard>
  );
}
