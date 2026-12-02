import { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { supabase, initSupabase, mayHaveSupabaseSession } from '@/lib/supabase';

interface User {
  id: number;
  email: string;
  username: string;
  isAdmin: boolean;
  fullName?: string;
  bio?: string;
  avatar?: string;
}

interface RegisterData {
  username: string;
  email: string;
  password: string;
}

interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  isAuthReady: boolean;
  isLoading: boolean;
  error: string | null;
  login: (email: string, password: string, rememberMe?: boolean) => Promise<any>;
  logout: () => Promise<void>;
  checkAuth: () => Promise<void>;
  registerMutation: {
    mutateAsync: (data: RegisterData) => Promise<any>;
    isPending: boolean;
  };
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const LAST_USER_KEY = 'auth:lastUser';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isRegistering, setIsRegistering] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const finalizeServerSession = useCallback(async (access_token: string, rememberMe?: boolean) => {
    // Use relative path; getApiBaseUrl already resolves to the API domain when needed
    try {
      const resp = await fetch('/api/auth/supabase/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${access_token}`,
        },
        credentials: 'include',
        body: JSON.stringify({ access_token, rememberMe: !!rememberMe }),
      });

      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        const message =
          (data as any)?.error || (data as any)?.message || 'Failed to create server session';
        const detailed = `Server session creation failed (status ${resp.status}): ${message}`;
        console.error('[Auth] finalizeServerSession HTTP error:', detailed);
        setError(detailed);
        throw new Error(detailed);
      }

      const serverUser = (data as any)?.user ?? null;
      setUser(serverUser);
      // Remember the confirmed profile (incl. admin flag) for when the API is briefly
      // unreachable on a later visit. Display only: the API checks admin on every request.
      try {
        if (serverUser) localStorage.setItem(LAST_USER_KEY, JSON.stringify(serverUser));
      } catch {}
      return serverUser;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[Auth] finalizeServerSession unexpected error:', msg);
      // Do not clear user here; let caller decide how to fall back.
      throw err instanceof Error ? err : new Error(msg);
    }
  }, []);

  const checkAuth = useCallback(async () => {
    try {
      setIsLoading(true);
      // Signed-out visitors have no stored session: skip loading supabase-js entirely.
      if (!mayHaveSupabaseSession()) {
        setUser(null);
        return;
      }
      const ready = await initSupabase();
      if (!ready) {
        console.warn('[Auth] Supabase not configured; skipping auth check');
        setUser(null);
        return;
      }

      const { data, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) {
        console.error('[Auth] Supabase session error:', sessionError.message);
        setUser(null);
        return;
      }

      const token = data?.session?.access_token;
      if (!token) {
        setUser(null);
        return;
      }

      // First, attempt to create/refresh the server session and load the mapped local user.
      // Retry once: the API (Render free plan) may still be waking up.
      try {
        await finalizeServerSession(token);
        return;
      } catch (e) {
        console.error('[Auth] finalizeServerSession error, retrying once:', e);
      }
      try {
        await new Promise((r) => setTimeout(r, 3000));
        await finalizeServerSession(token);
        return;
      } catch (e) {
        console.error('[Auth] finalizeServerSession retry failed, using last known profile:', e);
      }

      // Still unreachable: reuse the profile the API last confirmed for this same account,
      // so an admin doesn't lose their admin menu just because the API was asleep.
      try {
        const sessionEmail = String((data as any)?.session?.user?.email || '').toLowerCase();
        const cached = JSON.parse(localStorage.getItem(LAST_USER_KEY) || 'null');
        if (cached && sessionEmail && String(cached.email || '').toLowerCase() === sessionEmail) {
          setUser(cached);
          return;
        }
      } catch {}

      // Fallback: derive a minimal user object directly from Supabase auth if the
      // Worker-based session/user mapping is temporarily unavailable.
      try {
        const { data: userData, error: userError } = await supabase.auth.getUser();
        if (userError) {
          console.error('[Auth] Supabase getUser error during fallback:', userError.message);
          setUser(null);
          return;
        }
        const raw = userData?.user;
        if (!raw) {
          setUser(null);
          return;
        }

        const email = (raw.email || '').toLowerCase();
        const meta: any = raw.user_metadata || {};
        const fullName =
          meta.full_name || meta.name || meta.displayName || meta.fullName || null;
        const avatar =
          meta.avatar_url || meta.picture || meta.photoURL || meta.avatar || null;
        const username =
          (typeof meta.username === 'string' && meta.username.trim()) ||
          (email ? email.split('@')[0] : 'user');

        const fallbackUser: User = {
          id: -1,
          email,
          username,
          isAdmin: false,
          fullName: fullName || undefined,
          bio: undefined,
          avatar: avatar || undefined,
        };

        setUser(fallbackUser);
      } catch (fallbackError) {
        console.error('[Auth] Fallback Supabase user resolution failed:', fallbackError);
        setUser(null);
      }
    } catch (error) {
      console.error('[Auth] Auth check error:', error);
      setUser(null);
    } finally {
      setIsAuthReady(true);
      setIsLoading(false);
    }
  }, [finalizeServerSession]);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  const login = async (email: string, password: string, rememberMe = false) => {
    setIsLoading(true);
    setError(null);
    try {
      const ready = await initSupabase();
      if (!ready) {
        const detailed =
          'Supabase is not configured in this environment. Email/password sign-in is currently unavailable.';
        setError(detailed);
        throw new Error(detailed);
      }

      if (import.meta.env?.DEV) {
        console.log('[Auth] Supabase signInWithPassword:', { email });
      }
      const { data, error: sError } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      if (sError) {
        const detailed = `Supabase login error: ${sError.message}`;
        setError(detailed);
        throw new Error(detailed);
      }
      const access_token = data.session?.access_token;
      if (!access_token) {
        const detailed = 'Supabase login succeeded but no session token was returned';
        setError(detailed);
        throw new Error(detailed);
      }
      const serverUser = await finalizeServerSession(access_token, rememberMe);
      return serverUser;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'An unknown error occurred';
      console.error('[Auth] Login error:', err);
      setError(msg);
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  const register = async (payload: RegisterData) => {
    setIsRegistering(true);
    setError(null);
    try {
      const ready = await initSupabase();
      if (!ready) {
        const detailed =
          'Supabase is not configured in this environment. Email/password sign-up is currently unavailable.';
        setError(detailed);
        throw new Error(detailed);
      }

      if (import.meta.env?.DEV) {
        console.log('[Auth] Supabase signUp:', {
          email: payload.email,
          username: payload.username,
        });
      }
      const { data, error: sError } = await supabase.auth.signUp({
        email: payload.email,
        password: payload.password,
        options: {
          data: { username: payload.username },
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (sError) {
        const detailed = `Supabase registration error: ${sError.message}`;
        setError(detailed);
        throw new Error(detailed);
      }
      // Depending on Supabase settings, signUp may require email confirmation (no session)
      const access_token = data.session?.access_token;
      if (access_token) {
        const serverUser = await finalizeServerSession(access_token);
        return serverUser;
      } else {
        // No immediate session; prompt the user to verify email
        return { message: 'Check your email to confirm your account.' };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'An unknown error occurred';
      console.error('[Auth] Registration error:', err);
      setError(msg);
      throw err;
    } finally {
      setIsRegistering(false);
    }
  };

  const logout = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const ready = await initSupabase();
      if (ready) {
        try {
          await supabase.auth.signOut();
        } catch {
          // Ignore Supabase sign-out errors on client
        }
      }
      setUser(null);
      try { localStorage.removeItem('auth_token'); localStorage.removeItem(LAST_USER_KEY); } catch {}
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'An unknown error occurred';
      setError(msg);
      console.error('Logout error:', msg);
    } finally {
      setIsLoading(false);
    }
  };

  const registerMutation = {
    mutateAsync: register,
    isPending: isRegistering
  };

  const value = {
    user,
    isAuthenticated: !!user,
    isAuthReady,
    isLoading,
    error,
    login,
    logout,
    checkAuth,
    registerMutation
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}