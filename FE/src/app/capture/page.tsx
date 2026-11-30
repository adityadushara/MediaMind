"use client";

import { AuthGuard } from "@/components/auth/AuthGuard";
import { CaptureWorkspace } from "@/components/capture/CaptureWorkspace";
import { useAuth } from "@/context/AuthContext";

export default function CapturePage() {
  const { user } = useAuth();
  return (
    <AuthGuard featureName="capture">
      {user && <CaptureWorkspace key={user.id} />}
    </AuthGuard>
  );
}
