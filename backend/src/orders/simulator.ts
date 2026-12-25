import { advanceActiveOrders } from './service';

/** Periodically pushes in-flight orders through PLACED → … → DELIVERED. Returns a stop function. */
export function startOrderSimulator(intervalMs = 2000): () => void {
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    advanceActiveOrders()
      .catch((error) => console.error('Order simulator tick failed', error))
      .finally(() => {
        running = false;
      });
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
