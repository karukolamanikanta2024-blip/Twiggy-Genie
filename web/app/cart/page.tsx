'use client';

import { AuthGuard } from '@/components/AuthGuard';
import { CartPanel } from '@/components/CartPanel';

export default function CartPage() {
  return (
    <AuthGuard>
      <div className="mx-auto max-w-lg space-y-4">
        <h1 className="text-2xl font-bold tracking-tight">Cart</h1>
        <CartPanel title="Your cart" />
      </div>
    </AuthGuard>
  );
}
