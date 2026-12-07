import { describe, expect, it } from "vitest";

import { bech32Decode, fromWords } from "./bech32.js";
import { bech32Encode } from "./test/bech32-fixture.js";

describe("bech32Decode", () => {
  it("accepts the BIP-173 vectors", () => {
    expect(bech32Decode("A12UEL5L")).toEqual({ hrp: "a", words: [] });
    expect(bech32Decode("a12uel5l")).toEqual({ hrp: "a", words: [] });
    expect(
      bech32Decode("bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4")?.hrp,
    ).toBe("bc");
  });

  it("decodes a CIP-19 mainnet base address to its 57 bytes", () => {
    const decoded = bech32Decode(
      "addr1qx2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3n0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgse35a3x",
    );
    expect(decoded?.hrp).toBe("addr");
    const bytes = decoded && fromWords(decoded.words);
    expect(bytes).toHaveLength(57);
    expect(bytes?.[0]).toBe(0x01);
  });

  it.each([
    { name: "a bad checksum", value: "A12UEL5M" },
    { name: "mixed case", value: "A12uEL5L" },
    { name: "no separator", value: "abcdefgh" },
    { name: "an empty human-readable part", value: "1xyzxyzxyzxyzxyz" },
    { name: "a data part shorter than the checksum", value: "a1xyz" },
  ])("rejects $name", ({ value }) => {
    expect(bech32Decode(value)).toBeUndefined();
  });

  it.each(["b", "i", "o"])(
    "rejects a data character outside the alphabet (%s) at full length",
    (letter) => {
      const valid = bech32Encode("addr_test", Uint8Array.of(1, 2, 3, 4, 5, 6));
      const index = "addr_test1".length;
      const invalid = valid.slice(0, index) + letter + valid.slice(index + 1);
      expect(bech32Decode(valid)?.hrp).toBe("addr_test");
      expect(bech32Decode(invalid)).toBeUndefined();
    },
  );

  it.each([
    { name: "a space", hrp: " " },
    { name: "DEL", hrp: "a\x7fb" },
    { name: "a control character", hrp: "a\x01b" },
  ])("rejects a human-readable part with $name", ({ hrp }) => {
    // The checksum is valid, so only the human-readable part is refused.
    const text = bech32Encode(hrp, Uint8Array.of(1, 2, 3, 4, 5, 6));
    expect(bech32Decode(text)).toBeUndefined();
  });

  it("round-trips arbitrary bytes through bech32Encode", () => {
    const bytes = Uint8Array.from({ length: 57 }, (_, i) => (i * 37) & 0xff);
    const text = bech32Encode("addr_test", bytes);
    const decoded = bech32Decode(text);
    expect(decoded?.hrp).toBe("addr_test");
    expect(decoded && fromWords(decoded.words)).toEqual(bytes);
  });

  it("rejects non-zero padding bits in fromWords", () => {
    // Five 5-bit groups make 25 bits: three bytes plus a 1-bit tail, set.
    expect(fromWords([0, 0, 0, 0, 1])).toBeUndefined();
  });
});
