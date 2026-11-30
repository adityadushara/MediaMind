"use client";

import { AuthGuard } from "@/components/auth/AuthGuard";
import { SettingsWorkspace } from "@/components/settings/SettingsWorkspace";
import { useAuth } from "@/context/AuthContext";

export default function SettingsPage() {
  const { user } = useAuth();
  return (
    <AuthGuard featureName="Settings" description="Sign in to manage notifications, your account, and stored data.">
      {user && <SettingsWorkspace key={user.id} />}
    </AuthGuard>
  );
}
