import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, ApiError } from "../api/client";
import type { MfaCompleteResponse, Session } from "../api/types";
import { clearEntryRevealMarker } from "../components/transitionTiming";

type AuthStatus = "loading" | "authenticated" | "anonymous" | "error";

export interface MfaChallenge {
  challengeToken: string;
  enrollmentRequired: boolean;
  email: string;
}

interface AuthContextValue {
  status: AuthStatus;
  session: Session | null;
  bootError: string | null;
  mfaChallenge: MfaChallenge | null;
  retryBoot: () => Promise<void>;
  refreshSession: () => Promise<void>;
  login: (identifier: string, password: string) => Promise<{ mfaRequired: boolean; session?: Session }>;
  completeMfa: (result: MfaCompleteResponse) => void;
  signInWithSession: (session: Session) => void;
  logout: () => Promise<void>;
  clearMfaChallenge: () => void;
}

export const SESSION_NOTICE_KEY = "kiut-ctf-session-notice";

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [session, setSession] = useState<Session | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [mfaChallenge, setMfaChallenge] = useState<MfaChallenge | null>(null);
  const authenticatedRef = useRef(false);

  const refreshSession = useCallback(async () => {
    setStatus("loading");
    setBootError(null);
    try {
      const current = await api.getSession();
      authenticatedRef.current = true;
      setSession(current);
      setStatus("authenticated");
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        authenticatedRef.current = false;
        clearEntryRevealMarker();
        setSession(null);
        setStatus("anonymous");
      } else {
        setSession(null);
        setBootError(error instanceof Error ? error.message : "Cannot check your session.");
        setStatus("error");
      }
    }
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const expireSession = useCallback(() => {
    authenticatedRef.current = false;
    clearEntryRevealMarker();
    setSession(null);
    setMfaChallenge(null);
    setBootError(null);
    setStatus("anonymous");
    try {
      window.sessionStorage.setItem(SESSION_NOTICE_KEY, "Your session expired or was signed out. Login again.");
    } catch {
      // A notice is optional.
    }
  }, []);

  const refreshSessionQuiet = useCallback(async () => {
    try {
      const current = await api.getSession();
      authenticatedRef.current = true;
      setSession(current);
      setStatus("authenticated");
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        expireSession();
      }
      // Keep the current session on a transient refresh failure.
    }
  }, [expireSession]);

  useEffect(() => {
    const onExpired = () => {
      if (authenticatedRef.current) expireSession();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) void refreshSessionQuiet();
    };
    window.addEventListener("kiut:session-expired", onExpired);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener("kiut:session-expired", onExpired);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [expireSession, refreshSessionQuiet]);

  const login = useCallback(async (email: string, password: string) => {
    const result = await api.login(email, password);
    if (result.mfa_required && result.challenge_token) {
      setSession(null);
      setStatus("anonymous");
      setMfaChallenge({
        challengeToken: result.challenge_token,
        enrollmentRequired: Boolean(result.enrollment_required),
        email,
      });
      return { mfaRequired: true };
    }
    if (result.session) {
      authenticatedRef.current = true;
      clearEntryRevealMarker();
      setSession(result.session);
      setStatus("authenticated");
    }
    return { mfaRequired: false, session: result.session };
  }, []);

  const completeMfa = useCallback((result: MfaCompleteResponse) => {
    authenticatedRef.current = true;
    clearEntryRevealMarker();
    setSession(result.session);
    setStatus("authenticated");
    setMfaChallenge(null);
  }, []);

  const signInWithSession = useCallback((nextSession: Session) => {
    authenticatedRef.current = true;
    clearEntryRevealMarker();
    setSession(nextSession);
    setBootError(null);
    setMfaChallenge(null);
    setStatus("authenticated");
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // The server session may already be expired; local sign-out still completes.
    } finally {
      authenticatedRef.current = false;
      clearEntryRevealMarker();
      setSession(null);
      setMfaChallenge(null);
      setStatus("anonymous");
    }
  }, []);

  const clearMfaChallenge = useCallback(() => setMfaChallenge(null), []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      session,
      bootError,
      mfaChallenge,
      retryBoot: refreshSession,
      refreshSession: refreshSessionQuiet,
      login,
      completeMfa,
      signInWithSession,
      logout,
      clearMfaChallenge,
    }),
    [status, session, bootError, mfaChallenge, refreshSession, refreshSessionQuiet, login, completeMfa, signInWithSession, logout, clearMfaChallenge],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
