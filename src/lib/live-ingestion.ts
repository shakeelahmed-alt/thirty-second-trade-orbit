import { colorOfDigit, sizeOf, type SizeLabel } from "@/lib/models/types";

/**
 * Public WinGo 30s outcome feed constants and historical gap documentation.
 *
 * Historical Archive Gap Note:
 * - The 2,000 migrated historical draws in Lovable Cloud end at period 20261117100052448
 *   (2026-11-17T20:24:00Z).
 * - Public outcome ingestion uses AR-Lottery's public GetHistoryIssuePage.json rolling
 *   10-draw snapshot, which cannot backfill older days.
 * - During the Nov 25 verification audit (at upstream period 20261125100052385), 22,937+
 *   historical periods elapsed between the archive end and live feed activation (exact
 *   calendar slot delta is computed dynamically via computeMissingPeriods).
 */
export const ARCHIVE_LAST_PERIOD = "20261117100052448";
export const ARCHIVE_LAST_DRAWN_AT = "2026-11-17T20:24:00.374697Z";
export const DOCUMENTED_AUDIT_GAP_PERIODS = 22937;
export const PERIODS_PER_DAY = 2880;
export const PERIOD_DURATION_MS = 30_000;

export const PRIMARY_OUTCOME_BASE = "https://draw.ar-lottery01.com";
export const FALLBACK_OUTCOME_BASE = "https://draw.ar-lottery06.com";
export const OUTCOME_HISTORY_PATH = "/WinGo/WinGo_30S/GetHistoryIssuePage.json";
export const CLOCK_PATH = "/WinGo/WinGo_30S.json";

const DEFAULT_HEADERS = {
  Accept: "application/json",
  "User-Agent": "Mozilla/5.0 (compatible; WinGoQuantDesk/1.0; +research-only)",
};

export interface ParsedWinGoPeriod {
  period: string;
  dateStr: string;
  seq: number;
  slotIndex: number;
  startTimeMs: number;
  endTimeMs: number;
  endTimeIso: string;
}

export interface RawOutcomeItem {
  issueNumber?: string;
  number?: string | number;
  color?: string;
  premium?: string | number;
  sum?: number;
}

export interface ValidatedOutcomeRecord {
  period_number: string;
  result_number: number;
  size: SizeLabel;
  color: string;
  drawn_at: string;
  drawn_at_ms: number;
}

export interface RejectedOutcomeItem {
  issueNumber: string | null;
  reason: string;
}

export interface OutcomeConflictResult {
  isConflict: boolean;
  reason: string | null;
}

export interface PublicOutcomeFetchResult {
  ok: boolean;
  connectionStatus: "connected" | "degraded" | "offline";
  endpointUsed: string;
  latencyMs: number;
  serviceTimeMs: number | null;
  serviceTimeIso: string | null;
  records: ValidatedOutcomeRecord[];
  rejected: RejectedOutcomeItem[];
  error: string | null;
}

/**
 * Parses a 17-digit WinGo 30s period (YYYYMMDD10005XXXX) into exact UTC start/end timestamps.
 * Period 0001 ends at 00:00:30.000Z; period 2880 ends at next day 00:00:00.000Z.
 */
export function parseWinGoPeriod(period: string): ParsedWinGoPeriod | null {
  if (!/^\d{8}10005\d{4}$/.test(period)) return null;
  const year = Number(period.slice(0, 4));
  const month = Number(period.slice(4, 6));
  const day = Number(period.slice(6, 8));
  const seq = Number(period.slice(13, 17));
  if (seq < 1 || seq > PERIODS_PER_DAY) return null;

  const dayMidnightMs = Date.UTC(year, month - 1, day, 0, 0, 0, 0);
  const check = new Date(dayMidnightMs);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  const dayNumber = Math.floor(dayMidnightMs / 86_400_000);
  const startTimeMs = dayMidnightMs + (seq - 1) * PERIOD_DURATION_MS;
  const endTimeMs = dayMidnightMs + seq * PERIOD_DURATION_MS;
  return {
    period,
    dateStr: `${period.slice(0, 4)}-${period.slice(4, 6)}-${period.slice(6, 8)}`,
    seq,
    slotIndex: dayNumber * PERIODS_PER_DAY + (seq - 1),
    startTimeMs,
    endTimeMs,
    endTimeIso: new Date(endTimeMs).toISOString(),
  };
}

/** Exact count of missing 30s periods strictly between olderPeriod and newerPeriod. */
export function computeMissingPeriods(olderPeriod: string, newerPeriod: string): number {
  const a = parseWinGoPeriod(olderPeriod);
  const b = parseWinGoPeriod(newerPeriod);
  if (!a || !b || b.slotIndex <= a.slotIndex) return 0;
  return Math.max(0, b.slotIndex - a.slotIndex - 1);
}

export function normalizeColorTokens(color: string): string {
  return color
    .split(",")
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean)
    .sort()
    .join(",");
}

/**
 * Validates a single item from GetHistoryIssuePage.json.
 * Derives the draw's individual completion timestamp from its period index instead of
 * assigning the batch response serviceTime to every draw, and validates bounds vs serviceTime.
 */
export function validateOutcomeRecord(
  item: RawOutcomeItem,
  serviceTimeMs: number,
  opts?: { maxFutureSkewMs?: number; maxBatchAgeMs?: number },
): { ok: true; record: ValidatedOutcomeRecord } | { ok: false; reason: string } {
  const issue = typeof item.issueNumber === "string" ? item.issueNumber.trim() : "";
  const parsed = parseWinGoPeriod(issue);
  if (!parsed) {
    return { ok: false, reason: `Malformed WinGo 30s issueNumber '${issue}'` };
  }
  if (!Number.isFinite(serviceTimeMs) || serviceTimeMs <= 0) {
    return { ok: false, reason: "Missing or invalid upstream serviceTime" };
  }

  const rawNum = typeof item.number === "number" ? item.number : Number(String(item.number ?? "").trim());
  if (!Number.isInteger(rawNum) || rawNum < 0 || rawNum > 9) {
    return { ok: false, reason: `Invalid winning digit '${String(item.number)}' for ${issue}` };
  }

  const canonicalSize = sizeOf(rawNum);
  const canonicalColor = colorOfDigit(rawNum);
  if (typeof item.color !== "string" || !item.color.trim()) {
    return { ok: false, reason: `Missing upstream color for ${issue}` };
  }
  if (normalizeColorTokens(item.color) !== normalizeColorTokens(canonicalColor)) {
    return {
      ok: false,
      reason: `Color mismatch for ${issue}: digit ${rawNum} expects '${canonicalColor}', received '${item.color}'`,
    };
  }

  const maxFutureSkewMs = opts?.maxFutureSkewMs ?? 35_000;
  const maxBatchAgeMs = opts?.maxBatchAgeMs ?? 20 * 60_000;
  if (parsed.endTimeMs > serviceTimeMs + maxFutureSkewMs) {
    return {
      ok: false,
      reason: `Timestamp for ${issue} (${parsed.endTimeIso}) exceeds serviceTime skew bound`,
    };
  }
  if (serviceTimeMs - parsed.endTimeMs > maxBatchAgeMs) {
    return {
      ok: false,
      reason: `Timestamp for ${issue} (${parsed.endTimeIso}) is outside the valid rolling feed age window`,
    };
  }

  return {
    ok: true,
    record: {
      period_number: parsed.period,
      result_number: rawNum,
      size: canonicalSize,
      color: canonicalColor,
      drawn_at: parsed.endTimeIso,
      drawn_at_ms: parsed.endTimeMs,
    },
  };
}

/** Detects whether an incoming outcome conflicts with an already-stored period record. */
export function detectOutcomeConflict(
  existing: { period_number: string; result_number: number; size: string; color: string },
  incoming: ValidatedOutcomeRecord,
): OutcomeConflictResult {
  if (existing.result_number !== incoming.result_number) {
    return {
      isConflict: true,
      reason: `Period ${incoming.period_number} digit conflict: stored=${existing.result_number}, incoming=${incoming.result_number}`,
    };
  }
  if (existing.size !== incoming.size) {
    return {
      isConflict: true,
      reason: `Period ${incoming.period_number} size conflict: stored=${existing.size}, incoming=${incoming.size}`,
    };
  }
  if (normalizeColorTokens(existing.color) !== normalizeColorTokens(incoming.color)) {
    return {
      isConflict: true,
      reason: `Period ${incoming.period_number} color conflict: stored=${existing.color}, incoming=${incoming.color}`,
    };
  }
  return { isConflict: false, reason: null };
}

async function fetchSingleOutcomeEndpoint(
  baseUrl: string,
  timeoutMs: number,
): Promise<{
  latencyMs: number;
  serviceTimeMs: number;
  list: RawOutcomeItem[];
}> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}${OUTCOME_HISTORY_PATH}?ts=${Date.now()}`, {
      signal: controller.signal,
      headers: DEFAULT_HEADERS,
    });
    const latencyMs = Math.max(0, Date.now() - started);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from ${baseUrl}`);
    }
    const payload = (await res.json()) as {
      code?: number;
      msg?: string;
      serviceTime?: number;
      data?: { list?: RawOutcomeItem[] };
    };
    if (payload.code !== 0 || !Array.isArray(payload.data?.list)) {
      throw new Error(`Unexpected response payload from ${baseUrl}: code=${String(payload.code)}`);
    }
    const serviceTimeMs = Number(payload.serviceTime);
    if (!Number.isFinite(serviceTimeMs) || serviceTimeMs <= 0) {
      throw new Error(`Missing valid serviceTime from ${baseUrl}`);
    }
    return { latencyMs, serviceTimeMs, list: payload.data.list };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches completed WinGo 30s outcomes from the public AR-Lottery endpoint with fallback.
 * Validates individual draw timestamps and returns chronological oldest->newest records.
 */
export async function fetchPublicOutcomes(opts?: {
  primaryBase?: string;
  fallbackBase?: string;
  timeoutMs?: number;
}): Promise<PublicOutcomeFetchResult> {
  const primaryBase = opts?.primaryBase ?? PRIMARY_OUTCOME_BASE;
  const fallbackBase = opts?.fallbackBase ?? FALLBACK_OUTCOME_BASE;
  const timeoutMs = opts?.timeoutMs ?? 5000;
  const candidates = primaryBase === fallbackBase ? [primaryBase] : [primaryBase, fallbackBase];

  let lastErr: string | null = null;
  for (let i = 0; i < candidates.length; i++) {
    const base = candidates[i]!;
    try {
      const { latencyMs, serviceTimeMs, list } = await fetchSingleOutcomeEndpoint(base, timeoutMs);
      const rejected: RejectedOutcomeItem[] = [];
      const seenPeriods = new Set<string>();
      const records: ValidatedOutcomeRecord[] = [];

      for (const item of list) {
        const validated = validateOutcomeRecord(item, serviceTimeMs);
        if (!validated.ok) {
          rejected.push({
            issueNumber: typeof item.issueNumber === "string" ? item.issueNumber : null,
            reason: validated.reason,
          });
          continue;
        }
        if (seenPeriods.has(validated.record.period_number)) {
          rejected.push({
            issueNumber: validated.record.period_number,
            reason: `Duplicate period inside single upstream batch: ${validated.record.period_number}`,
          });
          continue;
        }
        seenPeriods.add(validated.record.period_number);
        records.push(validated.record);
      }

      records.sort((a, b) => a.drawn_at_ms - b.drawn_at_ms);
      const degraded = i > 0 || rejected.length > 0;
      return {
        ok: records.length > 0,
        connectionStatus: records.length === 0 ? "offline" : degraded ? "degraded" : "connected",
        endpointUsed: `${base}${OUTCOME_HISTORY_PATH}`,
        latencyMs,
        serviceTimeMs,
        serviceTimeIso: new Date(serviceTimeMs).toISOString(),
        records,
        rejected,
        error: records.length === 0 ? "Upstream returned zero valid outcome records" : null,
      };
    } catch (err) {
      lastErr = err instanceof Error ? err.message : `Failed to fetch ${base}`;
    }
  }

  return {
    ok: false,
    connectionStatus: "offline",
    endpointUsed: `${primaryBase}${OUTCOME_HISTORY_PATH}`,
    latencyMs: 0,
    serviceTimeMs: null,
    serviceTimeIso: null,
    records: [],
    rejected: [],
    error: lastErr ?? "All public outcome endpoints unreachable",
  };
}