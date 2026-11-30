"use client";

import { AuthGuard } from "@/components/auth/AuthGuard";
import { NewsWorkspace } from "@/components/news/NewsWorkspace";
import { useAuth } from "@/context/AuthContext";

export default function NewsPage() {
  const { user } = useAuth();
  return (
    <AuthGuard featureName="News" description="Sign in to browse news, save articles, and open your private briefings.">
      {user && <NewsWorkspace key={user.id} />}
    </AuthGuard>
  );
}
