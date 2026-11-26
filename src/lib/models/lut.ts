import {
  ModelValidationError,
  sizeOf,
  type DrawRow,
  type LutDetails,
  type LutFrozenTables,
  type LutStatePayload,
  type SizeLabel,
} from "./types";

export type LutFamily =
  | "digit2"
  | "size2"
  | "size3"
  | "color2"
  | "agree_d2_s3"
  | "agree_d2_s3_c2";

export interface LutPrediction {
  pick: SizeLabel | null;
  candidate: SizeLabel;
  confidence: number;
  abstained: boolean;
  rule: string;
  details: LutDetails;
}

/**
 * Normalizes draw color strings to the 3-color LUT vocabulary used by the original Python
 * datasets and trained color2 tables ("red", "green", "violet").
 * AR-Lottery public feeds encode digits 0 and 5 as "red,violet" and "green,violet";
 * mapping any violet-containing token to "violet" restores exact parity with _lut.py
 * without mutating stored draw records or original trained states.
 */
export function normalizeLutColor(color: string | null | undefined, resultNumber?: number): string {
  const raw = (color ?? "").trim().toLowerCase();
  if (raw) {
    const tokens = raw
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    if (tokens.includes("violet")) return "violet";
    if (tokens.length > 0) return tokens.join(",");
  }
  if (typeof resultNumber === "number" && Number.isInteger(resultNumber)) {
    const n = Math.trunc(resultNumber);
    if (n === 0 || n === 5) return "violet";
    return n % 2 === 0 ? "red" : "green";
  }
  return "?";
}

function lookup(
  table: Record<string, { big: number; small: number }>,
  key: string,
  minN = 50,
  minEdge = 0,
) {
  const entry = table[key];
  const big = entry?.big ?? 0;
  const small = entry?.small ?? 0;
  const total = big + small;
  if (total < minN) {
    return { key, pick: null as SizeLabel | null, conf: 0.5, big, small };
  }
  const pBig = big / total;
  const conf = Math.max(pBig, 1 - pBig);
  if (conf < 0.5 + minEdge) {
    return { key, pick: null as SizeLabel | null, conf, big, small };
  }
  return { key, pick: (pBig >= 0.5 ? "big" : "small") as SizeLabel, conf, big, small };
}

/**
 * Exact port of scripts/research/_lut.py::predict_family
 */
export function predictLut(
  tables: LutFrozenTables,
  history: DrawRow[],
  family: LutFamily = "agree_d2_s3_c2",
  minN = 50,
  minEdge = 0,
): LutPrediction {
  if (!tables || !tables.digit2 || !tables.size2 || !tables.size3 || !tables.color2) {
    throw new ModelValidationError("Malformed LUT state: digit2, size2, size3, and color2 tables are required.");
  }
  const emptyDetails: LutDetails = {
    digit2: { key: "", pick: null as SizeLabel | null, conf: 0.5, big: 0, small: 0 },
    size2: { key: "", pick: null as SizeLabel | null, conf: 0.5, big: 0, small: 0 },
    size3: { key: "", pick: null as SizeLabel | null, conf: 0.5, big: 0, small: 0 },
    color2: { key: "", pick: null as SizeLabel | null, conf: 0.5, big: 0, small: 0 },
  };
  if (history.length < 3) {
    return { pick: null, candidate: "big", confidence: 0.5, abstained: true, rule: "warm", details: emptyDetails };
  }

  const d3 = history[history.length - 3]!;
  const d2 = history[history.length - 2]!;
  const d1 = history[history.length - 1]!;

  const s3 = d3.size ?? sizeOf(d3.result_number);
  const s2 = d2.size ?? sizeOf(d2.result_number);
  const s1 = d1.size ?? sizeOf(d1.result_number);
  const c2 = normalizeLutColor(d2.color, d2.result_number);
  const c1 = normalizeLutColor(d1.color, d1.result_number);

  const d2Key = `${d2.result_number}|${d1.result_number}`;
  const s2Key = `${s2}|${s1}`;
  const s3Key = `${s3}|${s2}|${s1}`;
  const c2Key = `${c2}|${c1}`;

  const rD2 = lookup(tables.digit2, d2Key, minN, minEdge);
  const rS2 = lookup(tables.size2, s2Key, minN, minEdge);
  const rS3 = lookup(tables.size3, s3Key, Math.max(minN, 80), minEdge);
  const rC2 = lookup(tables.color2, c2Key, minN, minEdge);
  const details: LutDetails = { digit2: rD2, size2: rS2, size3: rS3, color2: rC2 };

  const candidate: SizeLabel = rD2.pick ?? rS2.pick ?? rS3.pick ?? rC2.pick ?? "big";

  if (family === "agree_d2_s3_c2") {
    if (rD2.pick && rS3.pick && rC2.pick && rD2.pick === rS3.pick && rS3.pick === rC2.pick) {
      return {
        pick: rD2.pick,
        candidate: rD2.pick,
        confidence: Math.min(rD2.conf, rS3.conf, rC2.conf),
        abstained: false,
        rule: "agree_d2_s3_c2",
        details,
      };
    }
    return {
      pick: null,
      candidate,
      confidence: Math.min(rD2.conf, rS3.conf, rC2.conf),
      abstained: true,
      rule: "abstain_disagree",
      details,
    };
  }

  if (family === "agree_d2_s3") {
    if (rD2.pick && rS3.pick && rD2.pick === rS3.pick) {
      return {
        pick: rD2.pick,
        candidate: rD2.pick,
        confidence: Math.min(rD2.conf, rS3.conf),
        abstained: false,
        rule: "agree_d2_s3",
        details,
      };
    }
    return {
      pick: null,
      candidate,
      confidence: Math.min(rD2.conf, rS3.conf),
      abstained: true,
      rule: "abstain_disagree",
      details,
    };
  }

  if (family === "digit2" || family === "size2" || family === "size3" || family === "color2") {
    const chosen =
      family === "digit2" ? rD2 : family === "size2" ? rS2 : family === "size3" ? rS3 : rC2;
    return {
      pick: chosen.pick,
      candidate: chosen.pick ?? candidate,
      confidence: chosen.conf,
      abstained: chosen.pick === null,
      rule: family,
      details,
    };
  }

  throw new ModelValidationError(`Unknown LUT family: ${String(family)}`);
}

/**
 * Exact port of scripts/research/_lut.py::update_live_tables_at
 */
export function updateLutState(
  payload: LutStatePayload,
  preceding: DrawRow[],
  resolved: DrawRow,
): LutStatePayload {
  if (preceding.length < 3) return payload;
  const prevLast = payload.meta?.last_period;
  if (prevLast && BigInt(resolved.period_number) <= BigInt(prevLast)) {
    return payload;
  }

  const d3 = preceding[preceding.length - 3]!;
  const d2 = preceding[preceding.length - 2]!;
  const d1 = preceding[preceding.length - 1]!;
  const s3 = d3.size ?? sizeOf(d3.result_number);
  const s2 = d2.size ?? sizeOf(d2.result_number);
  const s1 = d1.size ?? sizeOf(d1.result_number);
  const c2 = normalizeLutColor(d2.color, d2.result_number);
  const c1 = normalizeLutColor(d1.color, d1.result_number);
  const sz = resolved.size ?? sizeOf(resolved.result_number);

  const rawPrevUpdates = payload.meta?.["n_updates"];
  const prevUpdates =
    typeof rawPrevUpdates === "number" && Number.isFinite(rawPrevUpdates)
      ? rawPrevUpdates
      : Number(payload.meta?.n_rolling_updates ?? 0);
  const nextUpdates = prevUpdates + 1;

  const bump = (
    tab: Record<string, { big: number; small: number }>,
    key: string,
  ): Record<string, { big: number; small: number }> => {
    const cur = tab[key] ?? { big: 0, small: 0 };
    return {
      ...tab,
      [key]: {
        big: cur.big + (sz === "big" ? 1 : 0),
        small: cur.small + (sz === "small" ? 1 : 0),
      },
    };
  };

  return {
    meta: {
      ...(payload.meta ?? {}),
      last_period: resolved.period_number,
      n_updates: nextUpdates,
      n_rolling_updates: nextUpdates,
    },
    tables: {
      digit2: bump(payload.tables.digit2, `${d2.result_number}|${d1.result_number}`),
      size2: bump(payload.tables.size2, `${s2}|${s1}`),
      size3: bump(payload.tables.size3, `${s3}|${s2}|${s1}`),
      color2: bump(payload.tables.color2, `${c2}|${c1}`),
    },
  };
}