// Bech32 (BIP-173) with the original checksum, which Cardano addresses use.
// Only what the sign-in check needs: decode with checksum verification, and the
// 5-bit / 8-bit regrouping. Encoding exists for the tests' fixtures.

const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const GENERATORS = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

export interface Bech32 {
  /** The human-readable part, lowercase. */
  hrp: string;
  /** The data part as 5-bit groups, checksum removed. */
  words: number[];
}

function polymod(values: readonly number[]): number {
  let checksum = 1;
  for (const value of values) {
    const top = checksum >>> 25;
    checksum = ((checksum & 0x1ffffff) << 5) ^ value;
    for (let i = 0; i < 5; i++) {
      if ((top >>> i) & 1) checksum ^= GENERATORS[i] ?? 0;
    }
  }
  return checksum;
}

function hrpExpand(hrp: string): number[] {
  const high = [...hrp].map((c) => c.charCodeAt(0) >> 5);
  const low = [...hrp].map((c) => c.charCodeAt(0) & 31);
  return [...high, 0, ...low];
}

/**
 * Decodes a bech32 string and verifies its checksum. Returns undefined for a
 * mixed-case string, a missing separator, a character outside the alphabet, or
 * a bad checksum. The string's length is not limited: Cardano addresses are
 * longer than BIP-173's 90 characters.
 */
export function bech32Decode(text: string): Bech32 | undefined {
  if (text !== text.toLowerCase() && text !== text.toUpperCase()) {
    return undefined;
  }
  const lower = text.toLowerCase();
  const separator = lower.lastIndexOf("1");
  // The data part holds at least the six checksum characters.
  if (separator < 1 || separator + 7 > lower.length) return undefined;
  const hrp = lower.slice(0, separator);
  for (const c of hrp) {
    const code = c.charCodeAt(0);
    if (code < 33 || code > 126) return undefined;
  }
  const words: number[] = [];
  for (const c of lower.slice(separator + 1)) {
    const value = CHARSET.indexOf(c);
    if (value < 0) return undefined;
    words.push(value);
  }
  if (polymod([...hrpExpand(hrp), ...words]) !== 1) return undefined;
  return { hrp, words: words.slice(0, -6) };
}

/** Encodes bytes as bech32 (for tests). */
export function bech32Encode(hrp: string, bytes: Uint8Array): string {
  const words = toWords(bytes);
  const mod = polymod([...hrpExpand(hrp), ...words, 0, 0, 0, 0, 0, 0]) ^ 1;
  const checksum = [0, 1, 2, 3, 4, 5].map((i) => (mod >>> (5 * (5 - i))) & 31);
  const data = [...words, ...checksum].map((w) => CHARSET[w]).join("");
  return `${hrp}1${data}`;
}

function toWords(bytes: Uint8Array): number[] {
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const byte of bytes) {
    acc = ((acc << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out.push((acc >> bits) & 31);
    }
  }
  if (bits > 0) out.push((acc << (5 - bits)) & 31);
  return out;
}

/**
 * Regroups 5-bit words into bytes. Returns undefined when the leftover bits
 * are five or more, or are not zero.
 */
export function fromWords(words: readonly number[]): Uint8Array | undefined {
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const word of words) {
    if (word < 0 || word > 31) return undefined;
    acc = ((acc << 5) | word) & 0xfff;
    bits += 5;
    while (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 0xff);
    }
  }
  if (bits >= 5 || (acc & ((1 << bits) - 1)) !== 0) return undefined;
  return Uint8Array.from(out);
}
