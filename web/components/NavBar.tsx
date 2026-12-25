'use client';

import { LogOut, Receipt, ShoppingBag, Sparkles, User as UserIcon, Utensils } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { useCart } from '@/lib/cart';
import { DIET_LABEL } from '@/lib/format';

const LINKS = [
  { href: '/', label: 'Discover', icon: Utensils },
  { href: '/genie', label: 'Genie', icon: Sparkles },
  { href: '/orders', label: 'Orders', icon: Receipt },
  { href: '/profile', label: 'Profile', icon: UserIcon },
];

export function NavBar() {
  const { user, status, logout } = useAuth();
  const { cart } = useCart();
  const pathname = usePathname();
  const router = useRouter();
  const count = cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0;

  return (
    <header className="sticky top-0 z-20 border-b border-line bg-white/95 backdrop-blur">
      <nav aria-label="Main" className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-2.5">
        <Link href="/" className="mr-2 text-lg font-bold tracking-tight text-brand-600">
          Twiggy
        </Link>
        {status === 'authed' && (
          <div className="flex flex-1 items-center gap-1 overflow-x-auto">
            {LINKS.map(({ href, label, icon: Icon }) => {
              const active = href === '/' ? pathname === '/' : pathname.startsWith(href);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium ${active ? 'bg-brand-50 text-brand-700' : 'text-stone-600 hover:bg-stone-100'}`}
                >
                  <Icon className="h-4 w-4" aria-hidden />
                  <span className="hidden sm:inline">{label}</span>
                  <span className="sm:hidden sr-only">{label}</span>
                </Link>
              );
            })}
          </div>
        )}
        <div className="ml-auto flex items-center gap-2">
          {status === 'authed' && user && (
            <>
              <span className="hidden rounded-full bg-stone-100 px-2.5 py-1 text-xs text-stone-700 md:inline">
                {DIET_LABEL[user.diet]} · {user.city}
              </span>
              <Link href="/cart" className="relative rounded-lg p-2 text-stone-700 hover:bg-stone-100" aria-label={`Cart, ${count} items`}>
                <ShoppingBag className="h-5 w-5" aria-hidden />
                {count > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-500 px-1 text-[10px] font-semibold text-white">
                    {count}
                  </span>
                )}
              </Link>
              <button
                onClick={() => {
                  logout();
                  router.push('/login');
                }}
                className="rounded-lg p-2 text-stone-600 hover:bg-stone-100"
                aria-label="Log out"
              >
                <LogOut className="h-5 w-5" aria-hidden />
              </button>
            </>
          )}
          {status === 'anon' && (
            <Link href="/login" className="rounded-lg bg-brand-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-600">
              Log in
            </Link>
          )}
        </div>
      </nav>
    </header>
  );
}
