'use client';

import type { ReactNode } from 'react';
import { AuthProvider } from '@/lib/auth';
import { CartProvider } from '@/lib/cart';
import { NavBar } from './NavBar';

export function Providers({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <CartProvider>
        <NavBar />
        <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
      </CartProvider>
    </AuthProvider>
  );
}
