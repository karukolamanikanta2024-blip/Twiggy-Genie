'use client';

import { useEffect, useState } from 'react';
import { AuthGuard } from '@/components/AuthGuard';
import { ProfileFields, type ProfileValues } from '@/components/ProfileFields';
import { Button, Card, ErrorBanner } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

const input = 'w-full rounded-lg border border-line px-3 py-2 text-sm';

function Profile() {
  const { user, updateProfile } = useAuth();
  const [profile, setProfile] = useState<ProfileValues | null>(null);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    setProfile({ diet: user.diet, allergens: user.allergens, city: user.city, budget: user.budget });
    setName(user.name ?? '');
    setAddress(user.address ?? '');
    setLat(user.lat?.toString() ?? '');
    setLng(user.lng?.toString() ?? '');
  }, [user]);

  if (!profile) return null;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    setError(null);
    setSaved(false);
    if (!Number.isInteger(profile.budget) || profile.budget < 1) {
      setError('Enter a budget of at least ₹1.');
      return;
    }
    const coordinates = lat && lng ? { lat: Number(lat), lng: Number(lng) } : {};
    setBusy(true);
    try {
      await updateProfile({ ...profile, ...(name ? { name } : {}), ...(address ? { address } : {}), ...coordinates });
      setSaved(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save your profile.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-lg space-y-4">
      <h1 className="text-2xl font-bold tracking-tight">Your profile</h1>
      <Card className="p-5">
        <form onSubmit={save} className="space-y-4">
          {error && <ErrorBanner>{error}</ErrorBanner>}
          {saved && <p role="status" className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">Saved. Your diet and allergies apply to everything you see and order.</p>}
          <p className="text-sm text-muted">{user?.email ?? 'Guest account'}</p>
          <div>
            <label htmlFor="name" className="mb-1 block text-sm font-medium">Name</label>
            <input id="name" className={input} value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
          </div>
          <ProfileFields values={profile} onChange={setProfile} />
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Delivery address</legend>
            <label htmlFor="address" className="sr-only">Address</label>
            <input id="address" className={input} placeholder="Flat, street, area" value={address} onChange={(e) => setAddress(e.target.value)} maxLength={300} />
            <p className="text-xs text-muted">Optional coordinates make delivery times more exact. Without them we use the centre of your city.</p>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="lat" className="sr-only">Latitude</label>
                <input id="lat" className={input} placeholder="Latitude" inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} />
              </div>
              <div>
                <label htmlFor="lng" className="sr-only">Longitude</label>
                <input id="lng" className={input} placeholder="Longitude" inputMode="decimal" value={lng} onChange={(e) => setLng(e.target.value)} />
              </div>
            </div>
          </fieldset>
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Save changes'}
          </Button>
        </form>
      </Card>
    </div>
  );
}

export default function ProfilePage() {
  return (
    <AuthGuard>
      <Profile />
    </AuthGuard>
  );
}
