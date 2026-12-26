import { advanceActiveOrders, simulation } from './service';

/** Periodically pushes in-flight orders through PLACED → … → DELIVERED. Returns a stop function. */
export function startOrderSimulator(intervalMs = 2000): () => void {
  let running = false;
  const timer = setInterval(() => {
    if (running || !simulation.hasWork) return;
    running = true;
    // Cleared before the query, so an order placed while it runs is not missed.
    simulation.hasWork = false;
    advanceActiveOrders()
      .catch((error) => {
        simulation.hasWork = true;
        console.error('Order simulator tick failed', error);
      })
      .finally(() => {
        running = false;
      });
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
