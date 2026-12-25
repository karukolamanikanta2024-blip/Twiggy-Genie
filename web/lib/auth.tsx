'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, tokenStore } from './api';
import type { Diet, User } from './types';

export interface RegisterInput {
  email: string;
  password: string;
  name?: string;
  diet: Diet;
  allergens: string[];
  city: string;
  budget: number;
}

interface AuthState {
  user: User | null;
  status: 'loading' | 'authed' | 'anon';
  login: (email: string, password: string) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  logout: () => void;
  updateProfile: (changes: Partial<Omit<User, 'id' | 'email'>>) => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<AuthState['status']>('loading');

  useEffect(() => {
    if (!tokenStore.get()) {
      setStatus('anon');
      return;
    }
    api<{ user: User }>('/api/me')
      .then((res) => {
        setUser(res.user);
        setStatus('authed');
      })
      .catch(() => {
        tokenStore.clear();
        setStatus('anon');
      });
  }, []);

  const finish = useCallback((res: { token: string; user: User }) => {
    tokenStore.set(res.token);
    setUser(res.user);
    setStatus('authed');
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      user,
      status,
      login: async (email, password) => finish(await api('/api/auth/login', { method: 'POST', body: { email, password } })),
      register: async (input) => finish(await api('/api/auth/register', { method: 'POST', body: input })),
      logout: () => {
        tokenStore.clear();
        setUser(null);
        setStatus('anon');
      },
      updateProfile: async (changes) => {
        const res = await api<{ user: User }>('/api/me', { method: 'PATCH', body: changes });
        setUser(res.user);
      },
    }),
    [user, status, finish],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
