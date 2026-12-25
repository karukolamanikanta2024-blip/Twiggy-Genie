'use client';

import { useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth';
import { Spinner } from './ui';

/** Shows its children only to a signed-in user; everyone else is sent to the login page. */
export function AuthGuard({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (status === 'anon') router.replace('/login');
  }, [status, router]);
  if (status !== 'authed') return <Spinner label="Checking your session" />;
  return <>{children}</>;
}
