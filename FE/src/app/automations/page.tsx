"use client";

import { AuthGuard } from "@/components/auth/AuthGuard";
import { AutomationsWorkspace } from "@/components/automations/AutomationsWorkspace";
import { useAuth } from "@/context/AuthContext";

export default function AutomationsPage() {
  const { user } = useAuth();
  return (
    <AuthGuard featureName="Automations" description="Sign in to schedule briefings and topic alerts that run in your own timezone.">
      {user && <AutomationsWorkspace key={user.id} />}
    </AuthGuard>
  );
}
