export interface Location {
  lat: number;
  lon: number;
}

/** The browser's location, or undefined if it is refused, unavailable or slow. */
export function getLocation(): Promise<Location | undefined> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    // Also covers a permission prompt the user never answers.
    const timer = setTimeout(() => resolve(undefined), 5000);
    const finish = (location?: Location) => {
      clearTimeout(timer);
      resolve(location);
    };
    // Rounded to about 1 km: enough for weather, and less precise for privacy.
    const round = (n: number) => Math.round(n * 100) / 100;
    navigator.geolocation.getCurrentPosition(
      (p) => finish({ lat: round(p.coords.latitude), lon: round(p.coords.longitude) }),
      () => finish(),
      { timeout: 4000, maximumAge: 600_000 },
    );
  });
}
