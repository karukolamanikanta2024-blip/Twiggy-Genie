'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ProfileFields, type ProfileValues } from '@/components/ProfileFields';
import { Button, Card, ErrorBanner } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

const input = 'w-full rounded-lg border border-line px-3 py-2 text-sm';

export default function RegisterPage() {
  const { register } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [profile, setProfile] = useState<ProfileValues>({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!Number.isInteger(profile.budget) || profile.budget < 1) {
      setError('Enter a budget of at least ₹1.');
      return;
    }
    setBusy(true);
    try {
      await register({ email, password, name: name || undefined, ...profile });
      router.push('/');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create the account.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-lg space-y-4 pt-2">
      <h1 className="text-2xl font-bold tracking-tight">Create your account</h1>
      <Card className="p-5">
        <form onSubmit={submit} className="space-y-4">
          {error && <ErrorBanner>{error}</ErrorBanner>}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="name" className="mb-1 block text-sm font-medium">Name (optional)</label>
              <input id="name" className={input} value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
            </div>
            <div>
              <label htmlFor="email" className="mb-1 block text-sm font-medium">Email</label>
              <input id="email" type="email" required autoComplete="email" className={input} value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
          </div>
          <div>
            <label htmlFor="password" className="mb-1 block text-sm font-medium">Password (at least 8 characters)</label>
            <input id="password" type="password" required minLength={8} maxLength={72} autoComplete="new-password" className={input} value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <ProfileFields values={profile} onChange={setProfile} />
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? 'Creating account…' : 'Create account'}
          </Button>
        </form>
      </Card>
      <p className="text-center text-sm text-muted">
        Already have an account? <Link href="/login" className="text-brand-600 underline">Log in</Link>
      </p>
    </div>
  );
}
