// Test-only bech32 encoder. The shipped package excludes src/test/ (see
// tsconfig.build.json and package.json `files`), so only the tests import it.
import { CHARSET, hrpExpand, polymod } from "../bech32.js";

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

/** Encodes bytes as bech32, with the BIP-173 checksum. */
export function bech32Encode(hrp: string, bytes: Uint8Array): string {
  const words = toWords(bytes);
  const mod = polymod([...hrpExpand(hrp), ...words, 0, 0, 0, 0, 0, 0]) ^ 1;
  const checksum = [0, 1, 2, 3, 4, 5].map((i) => (mod >>> (5 * (5 - i))) & 31);
  const data = [...words, ...checksum].map((w) => CHARSET[w]).join("");
  return `${hrp}1${data}`;
}
