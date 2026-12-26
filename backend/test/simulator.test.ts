import { describe, expect, it, vi } from 'vitest';
import * as service from '../src/orders/service';
import { startOrderSimulator } from '../src/orders/simulator';

describe('order simulator', () => {
  it('stops querying when nothing is in flight, and resumes when there is work', async () => {
    const tick = vi.spyOn(service, 'advanceActiveOrders').mockResolvedValue(0);
    vi.useFakeTimers();
    service.simulation.hasWork = true;
    const stop = startOrderSimulator(1000);
    await vi.advanceTimersByTimeAsync(5000);
    expect(tick).toHaveBeenCalledTimes(1);
    service.simulation.hasWork = true;
    await vi.advanceTimersByTimeAsync(3000);
    expect(tick).toHaveBeenCalledTimes(2);
    stop();
    vi.useRealTimers();
    tick.mockRestore();
  });
});
