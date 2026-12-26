/**
 * A price limit the user states in chat ("under ₹300") applies to the final total. The prompt
 * says so too, but this is what enforces it.
 */
const BEFORE = /\b(?:under|below|within|less than|no more than|up ?to|max(?:imum)?(?: of)?|at most|not more than|budget(?: is| of)?)\s*(₹|rs\.?|inr)?\s*(\d[\d,]*)/gi;
const AFTER = /(₹|rs\.?\s*)?(\d[\d,]*)\s*(rs|rupees|₹)?\s*(?:ke andar|se kam|tak)\b/gi;
/** What follows the number shows it is a time, distance or count, not rupees. */
const NOT_MONEY_AFTER = /^(?:\.\d|[\s-]*(?:min|hour|hr|sec|km|met|m\b|star|kcal|cal|gram|g\b|people|person))/i;
/** A bare number below this is not a believable order total ("level under 3"). */
const SMALLEST_BARE_LIMIT = 50;
const LIFTED = /\b(?:no (?:price )?limit|any price|(?:budget|price) (?:doesn'?t|does not) matter|over (?:the )?(?:budget|limit) is (?:fine|ok|okay))\b/i;

/** The limit in force after this message: a new one, none, or the earlier one. */
export function limitAfter(text: string, previous: number | null): number | null {
  if (LIFTED.test(text)) return null;
  for (const match of text.matchAll(BEFORE)) {
    const rest = text.slice(match.index + match[0].length);
    const value = rupees(match[2]!, Boolean(match[1]) || /^\s*(?:rs\b|rupees|₹)/i.test(rest));
    if (value !== null && (match[1] || !NOT_MONEY_AFTER.test(rest))) return value;
  }
  for (const match of text.matchAll(AFTER)) {
    const value = rupees(match[2]!, Boolean(match[1] || match[3]));
    if (value !== null) return value;
  }
  return previous;
}

function rupees(digits: string, marked: boolean): number | null {
  const value = Number(digits.replace(/,/g, ''));
  return marked || value >= SMALLEST_BARE_LIMIT ? value : null;
}

export const overLimitMessage = (total: number, limit: number) =>
  `That would make the total ₹${total}, above the ₹${limit} limit the user gave (fees and tax count), so it was not done. ` +
  'Choose something cheaper, or remove the old dish first if you are swapping. If nothing fits, tell the user, and ask for a new limit or for them to say "no limit".';
