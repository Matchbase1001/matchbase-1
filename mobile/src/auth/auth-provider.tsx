import type { AppMode, DemoPersonaId, MeResponse, SessionResponse } from "@contracts";
import { useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppState } from "react-native";
import { api, ApiError, errorMessage, renewIfNeeded, setSession, setSessionChangeHandler, setUnauthorizedHandler, type ClientSession } from "@/api/client";
import { getItem, KEYS, removeItem, setItem } from "./storage";

type AuthState =
  | { status: "loading" }
  | { status: "signedOut"; notice?: string }
  | { status: "offline"; message: string }
  | { status: "signedIn"; me: MeResponse; mode: AppMode };

interface AuthContextValue {
  state: AuthState;
  /** `mode` is the tab the person signed in from; used when the account has both. */
  signIn: (email: string, password: string, mode?: AppMode) => Promise<void>;
  /** A session from Google, Apple or website sign-up. */
  adoptSession: (session: SessionResponse, mode?: AppMode) => Promise<void>;
  demoSignIn: (persona: DemoPersonaId) => Promise<void>;
  signOut: () => Promise<void>;
  switchOrg: (orgId: string) => Promise<void>;
  setMode: (mode: AppMode) => Promise<void>;
  refreshMe: () => Promise<void>;
  retry: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function pickMode(me: MeResponse, preferred: string | null): AppMode | null {
  if (preferred === "candidate" || preferred === "employer") {
    if (me.modes.includes(preferred)) return preferred;
  }
  return me.modes[0] ?? null;
}

const NO_MODE = "This account has no candidate profile or employer membership the app can open. Platform administration is available on the web.";

async function saveSession(s: ClientSession) {
  await Promise.all([
    setItem(KEYS.token, s.token),
    s.refreshToken ? setItem(KEYS.refresh, s.refreshToken) : removeItem(KEYS.refresh),
    setItem(KEYS.meta, JSON.stringify({ expiresAt: s.expiresAt, orgId: s.orgId })),
  ]);
}

async function loadSession(): Promise<ClientSession | null> {
  const [token, refreshToken, meta] = await Promise.all([getItem(KEYS.token), getItem(KEYS.refresh), getItem(KEYS.meta)]);
  if (!token) return null;
  let details: { expiresAt?: string; orgId?: string } = {};
  try {
    details = meta ? JSON.parse(meta) : {};
  } catch {
    details = {};
  }
  return { token, refreshToken: refreshToken ?? undefined, expiresAt: details.expiresAt, orgId: details.orgId };
}

async function forgetSession() {
  await Promise.all([removeItem(KEYS.token), removeItem(KEYS.refresh), removeItem(KEYS.meta)]);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<AuthState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const modeRef = useRef<string | null>(null);

  const clearSession = useCallback(
    async (notice?: string) => {
      setSession(null);
      await forgetSession();
      queryClient.clear();
      setState({ status: "signedOut", notice });
    },
    [queryClient],
  );

  useEffect(() => {
    setUnauthorizedHandler(() => void clearSession("Your session ended. Sign in again to continue."));
    setSessionChangeHandler((next) => void (next ? saveSession(next) : forgetSession()));
    return () => {
      setUnauthorizedHandler(null);
      setSessionChangeHandler(null);
    };
  }, [clearSession]);

  // Coming back to the app after a while: renew the sign-in first, so screens don't race an expired token.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active") void renewIfNeeded();
    });
    return () => sub.remove();
  }, []);

  // Restore a saved session on launch.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [saved, mode] = await Promise.all([loadSession(), getItem(KEYS.mode)]);
      modeRef.current = mode;
      if (!saved) {
        if (!cancelled) setState({ status: "signedOut" });
        return;
      }
      setSession(saved);
      try {
        const me = await api.get<MeResponse>("/me");
        const chosen = pickMode(me, mode);
        if (cancelled) return;
        if (!chosen) return void clearSession(NO_MODE);
        setState({ status: "signedIn", me, mode: chosen });
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) return void clearSession();
        setState({ status: "offline", message: errorMessage(err) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt, clearSession]);

  const adopt = useCallback(
    async (session: SessionResponse, orgId?: string, preferred?: AppMode) => {
      if (preferred) {
        modeRef.current = preferred;
        void setItem(KEYS.mode, preferred);
      }
      const next: ClientSession = { token: session.token, refreshToken: session.refreshToken, expiresAt: session.expiresAt, orgId: orgId ?? session.me.activeOrg?.orgId };
      const chosen = pickMode(session.me, modeRef.current);
      if (!chosen) {
        setSession(next);
        await api.post("/auth/logout").catch(() => undefined);
        setSession(null);
        throw new ApiError(403, "forbidden", NO_MODE);
      }
      setSession(next);
      await saveSession(next);
      queryClient.clear();
      setState({ status: "signedIn", me: session.me, mode: chosen });
    },
    [queryClient],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      state,
      async signIn(email, password, mode) {
        await adopt(await api.post<SessionResponse>("/auth/login", { email, password }), undefined, mode);
      },
      async adoptSession(session, mode) {
        await adopt(session, undefined, mode);
      },
      async demoSignIn(persona) {
        await adopt(await api.post<SessionResponse>("/auth/demo-login", { persona }));
      },
      async signOut() {
        await api.post("/auth/logout").catch(() => undefined);
        await clearSession();
      },
      async switchOrg(orgId) {
        await adopt(await api.post<SessionResponse>("/me/active-org", { orgId }), orgId);
      },
      async setMode(mode) {
        if (state.status !== "signedIn" || !state.me.modes.includes(mode)) return;
        modeRef.current = mode;
        await setItem(KEYS.mode, mode);
        setState({ ...state, mode });
      },
      async refreshMe() {
        if (state.status !== "signedIn") return;
        const me = await api.get<MeResponse>("/me");
        setState({ status: "signedIn", me, mode: pickMode(me, state.mode) ?? state.mode });
      },
      retry: () => {
        setState({ status: "loading" });
        setAttempt((n) => n + 1);
      },
    }),
    [state, adopt, clearSession],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

/** For screens that only render when signed in. */
export function useSession() {
  const { state, ...rest } = useAuth();
  if (state.status !== "signedIn") throw new Error("useSession requires a signed-in user");
  return { me: state.me, mode: state.mode, ...rest };
}
