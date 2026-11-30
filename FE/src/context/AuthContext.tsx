"use client";

import React, { createContext, useContext, useEffect, useState, useMemo, useCallback } from "react";
import type { User, Session } from "@supabase/supabase-js";
import { supabase, isSupabaseConfigured } from "@/lib/supabase/client";
import { invalidateApiCache, setCachedAccessToken } from "@/lib/api";

type AuthResult =
  | { status: "authenticated" }
  | { status: "confirmation_pending" | "error"; message: string };

const confirmationPending: AuthResult = {
  status: "confirmation_pending",
  message: "Check your email for a confirmation link, then sign in. If you don't see it, check your spam folder.",
};

const authUnavailable: AuthResult = {
  status: "error",
  message: "Supabase is not configured. Please set NEXT_PUBLIC_SUPABASE_URL and ANON key.",
};

export interface AuthContextType {
  user: User | null;
  session: Session | null;
  isLoading: boolean;
  isConfigured: boolean;
  isAuthModalOpen: boolean;
  authModalMode: "signin" | "signup";
  openAuthModal: (mode?: "signin" | "signup") => void;
  closeAuthModal: () => void;
  signIn: (email: string, password: string) => Promise<AuthResult>;
  signUp: (
    email: string,
    password: string,
    displayName?: string
  ) => Promise<AuthResult>;
  signOut: () => Promise<void>;
}

const defaultAuthContext: AuthContextType = {
  user: null,
  session: null,
  isLoading: false,
  isConfigured: false,
  isAuthModalOpen: false,
  authModalMode: "signin",
  openAuthModal: () => {},
  closeAuthModal: () => {},
  signIn: async () => authUnavailable,
  signUp: async () => authUnavailable,
  signOut: async () => {},
};

const AuthContext = createContext<AuthContextType>(defaultAuthContext);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<"signin" | "signup">("signin");

  useEffect(() => {
    let isMounted = true;
    let authEventReceived = false;

    async function initAuth() {
      if (!isSupabaseConfigured) {
        if (isMounted) setIsLoading(false);
        return;
      }

      // Never leave the whole app on the auth spinner: race the provider with a deadline.
      const deadline = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("Auth check timed out")), 10000)
      );
      try {
        const result = await Promise.race([supabase.auth.getSession(), deadline]);
        const { data, error } = result;
        if (error) {
          console.warn("Error fetching Supabase session:", error.message);
        }
        if (isMounted && !authEventReceived) {
          setCachedAccessToken(data.session?.access_token ?? null, data.session?.user.id ?? null);
          setSession(data.session);
          setUser(data.session?.user ?? null);
          setIsLoading(false);
        }
      } catch (err) {
        console.warn("Failed to initialize auth session:", err);
        if (isMounted) setIsLoading(false);
      }
    }

    initAuth();

    if (!isSupabaseConfigured) return;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, currentSession) => {
      if (!isMounted) return;
      authEventReceived = true;
      setCachedAccessToken(currentSession?.access_token ?? null, currentSession?.user.id ?? null);
      setSession(currentSession);
      setUser(currentSession?.user ?? null);
      setIsLoading(false);
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const openAuthModal = useCallback((mode: "signin" | "signup" = "signin") => {
    setAuthModalMode(mode);
    setIsAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setIsAuthModalOpen(false);
  }, []);

  const signIn = useCallback(
    async (email: string, password: string): Promise<AuthResult> => {
      if (!isSupabaseConfigured) return authUnavailable;
      try {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) {
          const isUnconfirmed = error.code === "email_not_confirmed" ||
            (!error.code && error.message.trim().toLowerCase() === "email not confirmed");
          return isUnconfirmed
            ? confirmationPending
            : { status: "error", message: error.message };
        }
        if (!data.session) return { status: "error", message: "Sign in did not start a session. Please try again." };
        closeAuthModal();
        return { status: "authenticated" };
      } catch (err) {
        return { status: "error", message: err instanceof Error ? err.message : "Sign in failed." };
      }
    },
    [closeAuthModal]
  );

  const signUp = useCallback(
    async (
      email: string,
      password: string,
      displayName?: string
    ): Promise<AuthResult> => {
      if (!isSupabaseConfigured) return authUnavailable;
      if (!displayName || !displayName.trim()) {
        return { status: "error", message: "Please enter your full name." };
      }
      try {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              display_name: displayName.trim(),
            },
          },
        });
        if (error) return { status: "error", message: error.message };
        if (!data.session) return confirmationPending;
        closeAuthModal();
        return { status: "authenticated" };
      } catch (err) {
        return { status: "error", message: err instanceof Error ? err.message : "Sign up failed." };
      }
    },
    [closeAuthModal]
  );

  const signOut = useCallback(async () => {
    setCachedAccessToken(null);
    invalidateApiCache();
    if (!isSupabaseConfigured) {
      setUser(null);
      setSession(null);
      return;
    }
    try {
      await supabase.auth.signOut();
    } catch (err) {
      console.warn("Sign out error:", err);
    } finally {
      setUser(null);
      setSession(null);
    }
  }, []);

  const value = useMemo(
    () => ({
      user,
      session,
      isLoading,
      isConfigured: isSupabaseConfigured,
      isAuthModalOpen,
      authModalMode,
      openAuthModal,
      closeAuthModal,
      signIn,
      signUp,
      signOut,
    }),
    [
      user,
      session,
      isLoading,
      isAuthModalOpen,
      authModalMode,
      openAuthModal,
      closeAuthModal,
      signIn,
      signUp,
      signOut,
    ]
  );

  return (
    <AuthContext.Provider value={value}>
      <React.Fragment key={user?.id ?? "guest"}>{children}</React.Fragment>
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  return context ?? defaultAuthContext;
}
