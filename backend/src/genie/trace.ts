const rupees = (value: unknown) => `₹${value}`;

/** One readable line describing what a tool call is about to do. Never includes credentials. */
export function describeToolCall(name: string, args: Record<string, unknown>): string {
  switch (name) {
    case 'search_restaurants': {
      const bits: string[] = [];
      if (args.dish_query) bits.push(`"${args.dish_query}"`);
      if (args.cuisine) bits.push(String(args.cuisine));
      if (args.max_price ?? args.budget) bits.push(`under ${rupees(args.max_price ?? args.budget)}`);
      if (args.max_eta_minutes ?? args.max_eta) bits.push(`within ${args.max_eta_minutes ?? args.max_eta} min`);
      if (args.spice) bits.push(`${args.spice} spice`);
      return `Searching restaurants${bits.length ? ` for ${bits.join(', ')}` : ''}`;
    }
    case 'get_menu':
      return `Reading the menu of ${args.restaurant_id ?? args.restaurantId ?? 'a restaurant'}`;
    case 'add_to_cart': {
      const qty = args.quantity ?? 1;
      if (args.mode === 'set') return qty === 0 ? `Removing ${args.dish_id ?? 'a dish'} from the cart` : `Setting ${args.dish_id ?? 'a dish'} to ${qty} in the cart`;
      return `Adding ${qty} × ${args.dish_id ?? 'a dish'} to the cart`;
    }
    case 'view_cart':
      return 'Checking the cart';
    case 'preview_order':
      return 'Preparing the order preview';
    case 'place_order':
      return 'Placing the confirmed order';
    case 'track_order':
      return 'Checking order status';
    case 'cancel_order':
      return 'Cancelling the order';
    default:
      return `Running ${name}`;
  }
}

/** One-line outcome for the trace. */
export function summarizeResult(name: string, ok: boolean, content: unknown): string {
  const data = (content ?? {}) as Record<string, any>;
  if (!ok) {
    const error = data.error ?? {};
    return `${error.code ?? 'ERROR'}: ${error.message ?? 'The tool refused the request'}`;
  }
  switch (name) {
    case 'search_restaurants':
      return `Found ${data.total_matches ?? data.restaurants?.length ?? 0} matching restaurants`;
    case 'get_menu':
      return `${data.restaurant?.name ?? 'Menu'}: ${data.dishes?.length ?? 0} dishes available to you${data.hidden_unsuitable_count ? ` (${data.hidden_unsuitable_count} hidden by your diet or allergens)` : ''}`;
    case 'add_to_cart':
    case 'view_cart':
      return `Cart: ${data.items?.length ?? 0} item(s), total ${rupees(data.total ?? 0)}`;
    case 'preview_order':
      return `Preview ready: total ${rupees(data.total)}, delivery in about ${data.eta_minutes} min`;
    case 'place_order':
      return `Order ${String(data.id ?? '').slice(0, 8)} placed (${data.status})`;
    case 'track_order':
      return `Order is ${data.status}`;
    case 'cancel_order':
      return `Order ${data.status === 'CANCELLED' ? 'cancelled' : data.status}`;
    default:
      return 'Done';
  }
}

/** Keeps trace payloads small enough to show in a browser. */
export function truncateForTrace(value: unknown, maxChars = 4000): unknown {
  const json = JSON.stringify(value);
  if (json === undefined || json.length <= maxChars) return value;
  return { truncated: true, preview: json.slice(0, maxChars) };
}
