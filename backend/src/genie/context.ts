export interface LiveContext {
  time: string;
  meal: string;
  weather: string | null;
}

const CITY_COORDS: Record<string, [number, number]> = {
  bengaluru: [12.97, 77.59],
  hyderabad: [17.39, 78.49],
  mumbai: [19.08, 72.88],
  delhi: [28.61, 77.21],
  chennai: [13.08, 80.27],
  pune: [18.52, 73.86],
  kolkata: [22.57, 88.36],
};

export function mealFor(hour: number): string {
  if (hour >= 5 && hour < 11) return 'breakfast';
  if (hour >= 11 && hour < 16) return 'lunch';
  if (hour >= 16 && hour < 19) return 'evening snacks';
  if (hour >= 19 && hour < 23) return 'dinner';
  return 'late night';
}

export interface Location {
  lat: number;
  lon: number;
}

async function fetchWeather(city: string, location?: Location): Promise<string | null> {
  // Browser location first; the profile city is the fallback.
  const coords = location ? [location.lat, location.lon] : CITY_COORDS[city.trim().toLowerCase()];
  if (!coords) return null;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${coords[0]}&longitude=${coords[1]}&current=temperature_2m,precipitation`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) return null;
    const data = (await res.json()) as { current?: { temperature_2m?: number; precipitation?: number } };
    const temp = data.current?.temperature_2m;
    if (typeof temp !== 'number') return null;
    const rain = (data.current?.precipitation ?? 0) > 0 ? ', raining' : '';
    return `${Math.round(temp)}°C${rain}`;
  } catch {
    return null; // Genie works without weather
  }
}

export async function getLiveContext(city: string, location?: Location, now = new Date()): Promise<LiveContext> {
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(now);
  return { time, meal: mealFor(Number(time.slice(0, 2))), weather: await fetchWeather(city, location) };
}
