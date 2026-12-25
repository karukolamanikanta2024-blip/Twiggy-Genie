'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, ApiError } from './api';
import { useAuth } from './auth';
import type { Cart } from './types';

interface CartState {
  cart: Cart | null;
  busy: boolean;
  error: ApiError | null;
  refresh: () => Promise<void>;
  setCart: (cart: Cart) => void;
  setItem: (dishId: string, quantity: number, options?: { mode?: 'add' | 'set'; replaceCart?: boolean }) => Promise<boolean>;
  clear: () => Promise<void>;
  dismissError: () => void;
}

const CartContext = createContext<CartState | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const [cart, setCart] = useState<Cart | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const refresh = useCallback(async () => {
    try {
      setCart((await api<{ cart: Cart }>('/api/cart')).cart);
    } catch {
      /* the page that needs the cart shows its own errors */
    }
  }, []);

  useEffect(() => {
    if (status === 'authed') void refresh();
    else setCart(null);
  }, [status, refresh]);

  const value = useMemo<CartState>(
    () => ({
      cart,
      busy,
      error,
      refresh,
      setCart,
      dismissError: () => setError(null),
      setItem: async (dishId, quantity, options = {}) => {
        setBusy(true);
        setError(null);
        try {
          const res = await api<{ cart: Cart }>('/api/cart/items', {
            method: 'PUT',
            body: { dish_id: dishId, quantity, mode: options.mode ?? 'set', replace_cart: options.replaceCart ?? false },
          });
          setCart(res.cart);
          return true;
        } catch (e) {
          setError(e instanceof ApiError ? e : new ApiError(0, 'UNKNOWN', 'Something went wrong'));
          return false;
        } finally {
          setBusy(false);
        }
      },
      clear: async () => {
        setBusy(true);
        try {
          setCart((await api<{ cart: Cart }>('/api/cart', { method: 'DELETE' })).cart);
        } finally {
          setBusy(false);
        }
      },
    }),
    [cart, busy, error, refresh],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartState {
  const value = useContext(CartContext);
  if (!value) throw new Error('useCart must be used inside CartProvider');
  return value;
}
