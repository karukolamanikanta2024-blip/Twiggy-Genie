/**
 * A price limit the user states in chat ("under ₹300") applies to the final total. The prompt
 * says so too, but this is what enforces it.
 */
const BEFORE = /\b(?:under|below|within|less than|up ?to|max(?:imum)?(?: of)?|at most|not more than|budget(?: is| of)?)\s*(?:₹|rs\.?|inr)?\s*(\d[\d,]*)(?![\d,])(?!\s*(?:min|km|hour|hr|star|kcal|cal))/i;
const AFTER = /(?:₹|rs\.?\s*)?(\d[\d,]*)\s*(?:rs|rupees|₹)?\s*(?:ke andar|se kam|tak)\b/i;
const LIFTED = /\b(?:no (?:price )?limit|any price|(?:budget|price) (?:doesn'?t|does not) matter|over (?:the )?(?:budget|limit) is (?:fine|ok|okay))\b/i;

/** The limit in force after this message: a new one, none, or the earlier one. */
export function limitAfter(text: string, previous: number | null): number | null {
  if (LIFTED.test(text)) return null;
  const found = BEFORE.exec(text) ?? AFTER.exec(text);
  return found ? Number(found[1]!.replace(/,/g, '')) : previous;
}

export const overLimitMessage = (total: number, limit: number) =>
  `That would make the total ₹${total}, above the ₹${limit} limit the user gave (fees and tax count), so it was not done. ` +
  'Choose something cheaper, or remove the old dish first if you are swapping. If nothing fits, tell the user, and ask for a new limit or for them to say "no limit".';
