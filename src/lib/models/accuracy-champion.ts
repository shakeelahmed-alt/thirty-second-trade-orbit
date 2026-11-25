import type {
  AccuracyChampionState,
  ChampionMemberSpec,
  ChampionMemberVote,
  DrawRow,
  SizeLabel,
} from "./types";

export interface AccuracyChampionPrediction {
  pick: SizeLabel;
  agreement: number;
  votes: number;
  confidence: number;
  abstained: boolean;
  rule: string;
  details: ChampionMemberVote[];
}

function memberKey(numbers: number[], index: number, member: ChampionMemberSpec): string {
  const order = Math.trunc(member.order);
  const context = numbers.slice(index - order, index);
  if (member.family === "size") {
    return context.map((n) => (n >= 5 ? 1 : 0)).join(",");
  }
  return context.map((n) => Math.trunc(n)).join(",");
}

/**
 * Exact port of scripts/research/_accuracy_champion.py::predict
 */
export function predictAccuracyChampion(
  state: AccuracyChampionState,
  historyNumbers: number[],
): AccuracyChampionPrediction {
  const votes: number[] = [];
  const details: ChampionMemberVote[] = [];
  const index = historyNumbers.length;

  for (const member of state.members) {
    const table = state.tables[member.name] ?? {};
    const key = memberKey(historyNumbers, index, member);
    const counts: [number, number] = table[key] ?? [0, 0];
    const pickVal =
      counts[0] !== counts[1] ? (counts[1] > counts[0] ? 1 : 0) : Math.trunc(state.fallback);
    votes.push(pickVal);
    details.push({
      member: member.name,
      pick: pickVal === 1 ? "big" : "small",
      counts: [counts[0], counts[1]],
    });
  }

  const bigVotes = votes.reduce((acc, v) => acc + v, 0);
  const totalVotes = votes.length;
  const pickValue = bigVotes * 2 >= totalVotes ? 1 : 0;
  const agreement = Math.max(bigVotes, totalVotes - bigVotes);
  const minimum = Math.trunc(state.minimum_agreement ?? totalVotes);

  return {
    pick: pickValue === 1 ? "big" : "small",
    agreement,
    votes: totalVotes,
    confidence: totalVotes > 0 ? agreement / totalVotes : 0.5,
    abstained: agreement < minimum,
    rule: `ensemble_agreement_${agreement}_of_${totalVotes}`,
    details,
  };
}

/**
 * Exact port of scripts/research/_accuracy_champion.py::update_at
 */
export function updateAccuracyChampionState(
  state: AccuracyChampionState,
  precedingNumbers: number[],
  resolvedDraw: DrawRow,
): AccuracyChampionState {
  if (precedingNumbers.length < 13) return state;
  if (state.last_period && BigInt(resolvedDraw.period_number) <= BigInt(state.last_period)) {
    return state;
  }

  const windowNums = [...precedingNumbers.slice(-13), resolvedDraw.result_number];
  const localIndex = windowNums.length - 1;
  const target = resolvedDraw.result_number >= 5 ? 1 : 0;
  const nextTables: Record<string, Record<string, [number, number]>> = { ...state.tables };

  for (const member of state.members) {
    if (!member.rolling) continue;
    const table = { ...(nextTables[member.name] ?? {}) };
    const key = memberKey(windowNums, localIndex, member);
    const existing = table[key] ?? [0, 0];
    const updated: [number, number] = [existing[0], existing[1]];
    updated[target] += 1;
    table[key] = updated;
    nextTables[member.name] = table;
  }

  return {
    ...state,
    tables: nextTables,
    last_period: resolvedDraw.period_number,
    n_rolling_updates: Number(state.n_rolling_updates ?? 0) + 1,
  };
}