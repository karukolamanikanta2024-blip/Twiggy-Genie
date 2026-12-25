export type Diet = 'veg' | 'eggetarian' | 'jain' | 'nonveg';

export interface User {
  id: string;
  email: string | null;
  name: string | null;
  diet: Diet;
  allergens: string[];
  city: string;
  budget: number;
  address: string | null;
  lat: number | null;
  lng: number | null;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  price: number;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  prep_minutes: number;
  eta_minutes: number;
  rating: number;
  available: boolean;
  suitable?: boolean;
  unsuitable_reasons?: string[];
}

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  price_band: number;
  is_open: boolean;
  open_hours: string;
  distance_km: number;
  description?: string;
  eta_minutes?: number;
  matching_dishes?: number;
  cheapest_price?: number;
  top_dishes?: Dish[];
  deliverable?: boolean;
}

export interface SearchResponse {
  delivery_to: string;
  applied_restrictions: { diet: string; allergens: string[] };
  total_matches: number;
  restaurants: Restaurant[];
}

export interface MenuResponse {
  restaurant: Restaurant;
  applied_restrictions: { diet: string; allergens: string[] };
  hidden_unsuitable_count: number;
  dishes: Dish[];
}

export interface CartItem {
  dish_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  veg_type: string;
  spice_level: number;
  allergens: string[];
  available: boolean;
}

export interface Problem {
  code: string;
  message: string;
  dish_id?: string;
}

export type Approval = 'over_budget' | 'high_value';

export interface Cart {
  restaurant: { id: string; name: string; city: string; is_open: boolean; distance_km: number } | null;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  platform_fee: number;
  tax: number;
  total: number;
  eta_minutes: number | null;
  delivery_to: string;
  budget: number;
  required_approvals: Approval[];
  problems: Problem[];
}

export interface Preview {
  confirmation_id: string;
  expires_at: string;
  expires_in_seconds: number;
  restaurant: { id: string; name: string } | null;
  items: Array<{ dish_id: string; name: string; quantity: number; unit_price: number; line_total: number }>;
  subtotal: number;
  delivery_fee: number;
  platform_fee: number;
  tax: number;
  total: number;
  eta_minutes: number | null;
  delivery_to: string;
  budget: number;
  required_approvals: Approval[];
}

export type OrderStatus = 'PLACED' | 'ACCEPTED' | 'PREPARING' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED';

export interface Order {
  id: string;
  status: OrderStatus;
  can_cancel: boolean;
  restaurant: { id: string; name: string };
  items: Array<{ dish_id: string; name: string; quantity: number; unit_price: number; line_total: number }>;
  subtotal: number;
  delivery_fee: number;
  platform_fee: number;
  tax: number;
  total: number;
  eta_minutes: number;
  eta_remaining_minutes: number | null;
  delivery_address: string;
  status_history: Record<string, string | null>;
}

/** Events streamed by Genie, mirroring the backend. */
export type AgentEvent =
  | { type: 'text'; text: string }
  | { type: 'tool_call'; id: string; name: string; args: Record<string, unknown>; description: string }
  | { type: 'tool_result'; id: string; name: string; ok: boolean; summary: string; data?: unknown }
  | { type: 'cart'; cart: Cart }
  | { type: 'preview'; preview: Preview }
  | { type: 'order'; order: Order }
  | { type: 'done'; conversationId: string; usage: { inputTokens: number; outputTokens: number }; toolCalls: number }
  | { type: 'error'; code: string; message: string };
