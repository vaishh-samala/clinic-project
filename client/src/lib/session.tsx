import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, Clinic, SessionUser, tokenStore } from '../api/client';

interface SessionContextValue {
  user: SessionUser | null;
  profile: any;
  clinic: Clinic | null;
  /** Claude is set up: doctor note assistant and history summary. */
  aiAvailable: boolean;
  /** The patient chat assistant is on (Claude or built-in). */
  chatAvailable: boolean;
  loading: boolean;
  signIn: (token: string, user: SessionUser, profile: any) => void;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  refreshClinic: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export const SessionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [profile, setProfile] = useState<any>(null);
  const [clinic, setClinic] = useState<Clinic | null>(null);
  const [aiAvailable, setAiAvailable] = useState(false);
  const [chatAvailable, setChatAvailable] = useState(false);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!tokenStore.get()) {
      setUser(null);
      setProfile(null);
      return;
    }
    try {
      const data = await api.auth.me();
      setUser(data.user);
      setProfile(data.profile);
    } catch {
      tokenStore.clear();
      setUser(null);
      setProfile(null);
    }
  }, []);

  const refreshClinic = useCallback(async () => {
    const [c, ai] = await Promise.allSettled([api.clinic(), api.ai.status()]);
    if (c.status === 'fulfilled') {
      setClinic(c.value.clinic);
      document.title = c.value.clinic.name;
    }
    setAiAvailable(ai.status === 'fulfilled' && ai.value.available);
    setChatAvailable(ai.status === 'fulfilled' && ai.value.chat);
  }, []);

  useEffect(() => {
    Promise.all([refresh(), refreshClinic()]).finally(() => setLoading(false));
  }, [refresh, refreshClinic]);

  const signIn = (token: string, u: SessionUser, p: any) => {
    tokenStore.set(token);
    setUser(u);
    setProfile(p);
  };

  const signOut = async () => {
    await api.auth.logout().catch(() => undefined);
    tokenStore.clear();
    setUser(null);
    setProfile(null);
  };

  return (
    <SessionContext.Provider value={{ user, profile, clinic, aiAvailable, chatAvailable, loading, signIn, signOut, refresh, refreshClinic }}>
      {children}
    </SessionContext.Provider>
  );
};

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}

/** Small data-loading hook: returns data, error, loading and a reload function. */
export function useLoad<T>(loader: () => Promise<T>, deps: React.DependencyList = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setData(await loader());
      setError(null);
    } catch (e: any) {
      setError(e?.message || 'Something went wrong.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => {
    reload();
  }, [reload]);

  return { data, error, loading, reload, setData };
}
