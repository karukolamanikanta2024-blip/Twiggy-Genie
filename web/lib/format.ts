import type { OrderStatus } from './types';

export const rupees = (amount: number) => `₹${amount.toLocaleString('en-IN')}`;

export const STATUS_LABEL: Record<OrderStatus, string> = {
  PLACED: 'Order placed',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};

export const STATUS_STEPS: OrderStatus[] = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];

export const DIET_LABEL = { veg: 'Vegetarian', eggetarian: 'Eggetarian', jain: 'Jain', nonveg: 'Non-vegetarian' } as const;

export const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'] as const;
export const COMMON_ALLERGENS = ['peanut', 'tree_nut', 'dairy', 'egg', 'gluten', 'soy', 'shellfish'] as const;

export const allergenLabel = (a: string) => a.replace(/_/g, ' ');
