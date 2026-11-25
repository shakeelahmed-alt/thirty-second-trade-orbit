import type { SizeLabel } from "./types";

/** Pure JS RFC 1321 MD5 (Worker & Browser safe — zero Node native deps) */
function md5Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = (((bytes.length + 8) >> 6) + 1) << 6;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, bitLen >>> 0, true);
  view.setUint32(paddedLen - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  const S = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    const M = new Uint32Array(16);
    for (let j = 0; j < 16; j++) M[j] = view.getUint32(offset + j * 4, true);

    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;

    for (let i = 0; i < 64; i++) {
      let F: number;
      let g: number;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }
      const tmp = D;
      D = C;
      C = B;
      const sum = (A + F + K[i]! + M[g]!) >>> 0;
      const shift = S[i]!;
      const rot = ((sum << shift) | (sum >>> (32 - shift))) >>> 0;
      B = (B + rot) >>> 0;
      A = tmp;
    }
    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, a0, true);
  outView.setUint32(4, b0, true);
  outView.setUint32(8, c0, true);
  outView.setUint32(12, d0, true);
  return Array.from(out, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function toBetContent(predictedSize: SizeLabel): "BigSmall_Big" | "BigSmall_Small" {
  return predictedSize === "big" ? "BigSmall_Big" : "BigSmall_Small";
}

/**
 * Port of docs/research/basant_wingo_api.md Lottery (api.ar-lottery*.com) request signer:
 * - Sets language="en" and 12-digit integer random
 * - Omits nested objects/arrays, null, "", and signature/timestamp
 * - Compact sorted-key JSON -> MD5 uppercase hex (32 chars)
 * - Attaches timestamp after signing
 */
export function signLotteryPayload(
  fields: Record<string, unknown>,
  opts?: { random?: number; timestamp?: number },
): Record<string, unknown> {
  const random =
    opts?.random ?? Math.floor(100_000_000_000 + Math.random() * 899_999_999_999);
  const timestamp = opts?.timestamp ?? Math.floor(Date.now() / 1000);

  const base: Record<string, unknown> = {
    ...fields,
    language: fields["language"] ?? "en",
    random,
  };

  const sortedKeys = Object.keys(base)
    .filter((k) => {
      if (k === "signature" || k === "timestamp") return false;
      const v = base[k];
      if (v === null || v === undefined || v === "") return false;
      if (typeof v === "object") return false;
      return true;
    })
    .sort();

  const signObj: Record<string, unknown> = {};
  for (const k of sortedKeys) signObj[k] = base[k];

  const canonical = JSON.stringify(signObj);
  const signature = md5Hex(canonical).slice(0, 32).toUpperCase();

  return {
    ...base,
    signature,
    timestamp,
  };
}