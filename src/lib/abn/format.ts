const WEIGHTS = [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19];

export function normaliseAbn(raw: string): string {
  return raw.replace(/[\s-]/g, "");
}

/** The ABR checksum: subtract 1 from the first digit, weight each digit, and the sum must divide by 89. */
export function abnChecksumValid(abn: string): boolean {
  if (!/^\d{11}$/.test(abn)) return false;
  const digits = abn.split("").map(Number);
  digits[0] -= 1;
  return digits.reduce((sum, d, i) => sum + d * WEIGHTS[i], 0) % 89 === 0;
}

/** Plain-English problem with a typed ABN, or undefined when the format is valid. */
export function abnFormatError(raw: string): string | undefined {
  const abn = normaliseAbn(raw);
  if (abn.length === 0) return "Enter your 11-digit ABN";
  if (!/^\d{11}$/.test(abn)) return "An ABN is 11 digits. Check the number and try again.";
  if (!abnChecksumValid(abn)) return "That isn't a valid ABN. Check the digits and try again.";
  return undefined;
}

export function formatAbn(abn: string): string {
  const a = normaliseAbn(abn);
  return /^\d{11}$/.test(a) ? `${a.slice(0, 2)} ${a.slice(2, 5)} ${a.slice(5, 8)} ${a.slice(8)}` : abn;
}
