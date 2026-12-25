'use client';

import { AuthGuard } from '@/components/AuthGuard';
import { CartPanel } from '@/components/CartPanel';
import { GenieChat } from '@/components/GenieChat';

export default function GeniePage() {
  return (
    <AuthGuard>
      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <GenieChat />
        <aside className="lg:sticky lg:top-20 lg:self-start">
          <CartPanel title="Live cart" />
        </aside>
      </div>
    </AuthGuard>
  );
}
