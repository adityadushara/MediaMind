"use client";

import { AuthGuard } from "@/components/auth/AuthGuard";
import { DashboardOverview } from "@/components/dashboard/DashboardOverview";
import { useAuth } from "@/context/AuthContext";

export default function DashboardPage() {
  const { user } = useAuth();

  return (
    <AuthGuard featureName="your dashboard">
      {user && <DashboardOverview key={user.id} />}
    </AuthGuard>
  );
}
