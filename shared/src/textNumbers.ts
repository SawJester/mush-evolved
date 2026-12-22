// How a rule's number reads in text (skillText.ts, effectText.ts): percentages as whole numbers, the string adds the `%`.

/** A fraction as a percentage (0.25 is 25). */
export const pct = (fraction: number): number => Math.round(fraction * 100);
/** A multiplier as the percentage it adds (x1.25 is 25) or, below 1, takes away (x0.75 is 25). */
export const factorPct = (factor: number): number => Math.round(Math.abs(factor - 1) * 100);
