import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { getLiveContext, mealFor } from '../src/genie/context';
import { app, makeUser } from './helpers';

describe('veg filter', () => {
  it('narrows search for a non-veg user', async () => {
    const user = await makeUser();
    const res = await user.get('/api/restaurants?veg_only=true&limit=50');
    expect(res.status).toBe(200);
    const text = JSON.stringify(res.body);
    expect(text).toContain('"veg_type":"veg"');
    expect(text).not.toContain('"veg_type":"nonveg"');
    expect(text).not.toContain('"veg_type":"egg"');
  });
});

describe('saved addresses', () => {
  it('adds, selects and deletes, and keeps users apart', async () => {
    const user = await makeUser();
    const other = await makeUser();
    const body = { label: 'Hostel', address: 'Block A', lat: 12.9, lng: 77.6 };
    const created = await user.post('/api/me/addresses', body);
    expect(created.status).toBe(201);
    const id = created.body.address.id;

    expect((await other.put(`/api/me/addresses/${id}/default`)).status).toBe(404);
    expect((await other.del(`/api/me/addresses/${id}`)).status).toBe(404);
    expect((await user.put(`/api/me/addresses/${id}/default`)).body.user.address).toBe('Block A');
    expect((await user.del(`/api/me/addresses/${id}`)).status).toBe(204);
    expect((await user.get('/api/me/addresses')).body.addresses).toEqual([]);
    expect((await request(app).get('/api/me/addresses')).status).toBe(401);
  });
});

describe('time and weather', () => {
  it('names the meal by hour', () => {
    expect([8, 13, 17, 20, 2].map(mealFor)).toEqual(['breakfast', 'lunch', 'evening snacks', 'dinner', 'late night']);
  });

  it('uses the browser location, and survives a failed lookup', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({ current: { temperature_2m: 27.4, precipitation: 1 } }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const live = await getLiveContext('Hyderabad', { lat: 18.1, lon: 83.15 }, new Date('2026-12-25T13:20:00Z'));
    expect(live).toEqual({ time: '18:50', meal: 'evening snacks', weather: '27°C, raining' });
    expect(fetchMock.mock.calls[0]![0]).toContain('latitude=18.1&longitude=83.15');
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    expect((await getLiveContext('Hyderabad')).weather).toBeNull();
    vi.unstubAllGlobals();
  });
});
