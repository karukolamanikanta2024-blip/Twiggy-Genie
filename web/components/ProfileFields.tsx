'use client';

import { useState } from 'react';
import { allergenLabel, CITIES, COMMON_ALLERGENS, DIET_LABEL } from '@/lib/format';
import type { Diet } from '@/lib/types';

export interface ProfileValues {
  diet: Diet;
  allergens: string[];
  city: string;
  budget: number;
}

const field = 'w-full rounded-lg border border-line bg-white px-3 py-2 text-sm';

/** Diet, allergens, city and budget: shared by sign-up and the profile page. */
export function ProfileFields({ values, onChange }: { values: ProfileValues; onChange: (values: ProfileValues) => void }) {
  const [custom, setCustom] = useState('');
  const toggle = (allergen: string) =>
    onChange({
      ...values,
      allergens: values.allergens.includes(allergen) ? values.allergens.filter((a) => a !== allergen) : [...values.allergens, allergen],
    });
  const extras = values.allergens.filter((a) => !(COMMON_ALLERGENS as readonly string[]).includes(a));

  return (
    <div className="space-y-4">
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">Diet</legend>
        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(DIET_LABEL) as Diet[]).map((diet) => (
            <label key={diet} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${values.diet === diet ? 'border-brand-500 bg-brand-50' : 'border-line bg-white'}`}>
              <input type="radio" name="diet" checked={values.diet === diet} onChange={() => onChange({ ...values, diet })} />
              {DIET_LABEL[diet]}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">Allergies</legend>
        <p className="mb-2 text-xs text-muted">Dishes containing these are never shown to you or added to your cart.</p>
        <div className="flex flex-wrap gap-2">
          {[...COMMON_ALLERGENS, ...extras].map((allergen) => (
            <label key={allergen} className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-sm ${values.allergens.includes(allergen) ? 'border-amber-400 bg-amber-50' : 'border-line bg-white'}`}>
              <input type="checkbox" className="sr-only" checked={values.allergens.includes(allergen)} onChange={() => toggle(allergen)} />
              {allergenLabel(allergen)}
            </label>
          ))}
        </div>
        <div className="mt-2 flex gap-2">
          <label htmlFor="other-allergen" className="sr-only">
            Another allergy
          </label>
          <input id="other-allergen" className={field} placeholder="Another allergy, e.g. sesame" value={custom} onChange={(e) => setCustom(e.target.value)} maxLength={40} />
          <button
            type="button"
            className="rounded-lg border border-line px-3 text-sm hover:bg-stone-50"
            onClick={() => {
              const value = custom.trim().toLowerCase().replace(/\s+/g, '_');
              if (value && !values.allergens.includes(value)) onChange({ ...values, allergens: [...values.allergens, value] });
              setCustom('');
            }}
          >
            Add
          </button>
        </div>
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="city" className="mb-1.5 block text-sm font-medium">
            City
          </label>
          <select id="city" className={field} value={values.city} onChange={(e) => onChange({ ...values, city: e.target.value })}>
            {CITIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="budget" className="mb-1.5 block text-sm font-medium">
            Usual budget per order (₹)
          </label>
          <input
            id="budget"
            type="number"
            min={1}
            max={100000}
            className={field}
            value={Number.isNaN(values.budget) ? '' : values.budget}
            onChange={(e) => onChange({ ...values, budget: e.target.value === '' ? Number.NaN : Number(e.target.value) })}
          />
        </div>
      </div>
    </div>
  );
}
