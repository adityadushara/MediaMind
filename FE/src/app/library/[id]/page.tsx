"use client";

import { useParams } from "next/navigation";
import { Suspense } from "react";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { LibraryItemPage } from "@/components/library/LibraryItemPage";
import { useAuth } from "@/context/AuthContext";

export default function SavedItemPage() {
  return (
    <AuthGuard featureName="this library item">
      <Suspense fallback={<p role="status" className="p-6 text-sm text-stone-600">Opening saved item…</p>}>
        <SavedItemRoute />
      </Suspense>
    </AuthGuard>
  );
}

function SavedItemRoute() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  return user && <LibraryItemPage key={`${user.id}:${id}`} id={id} />;
}
