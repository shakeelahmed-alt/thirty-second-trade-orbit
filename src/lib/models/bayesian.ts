import type { BayesianMixtureState, BayesianOrderDetail, DrawRow, SizeLabel } from "./types";

export interface BayesianPrediction {
  pick: SizeLabel;
  edge: number;
  confidence: number;
  p_big: number;
  p_small: number;
  abstained: boolean;
  rule: string;
  details: BayesianOrderDetail[];
}

function contextKey(labels: number[], order: number): string {
  return labels.slice(-order).join(",");
}

/**
 * Exact port of scripts/research/_bayesian_mixture.py::predict
 */
export function predictBayesian(
  state: BayesianMixtureState,
  historyNumbers: number[],
): BayesianPrediction {
  const labels = historyNumbers.map((n) => (n >= 5 ? 1 : 0));
  let weightedEdge = 0;
  let totalWeight = 0;
  const details: BayesianOrderDetail[] = [];
  const alpha = Number(state.alpha);
  const tau = Number(state.tau);
  const maxOrder = Math.trunc(Number(state.max_order));

  for (let order = 1; order <= maxOrder; order++) {
    const table = state.tables[order] ?? {};
    const key = contextKey(labels, order);
    const counts: [number, number] = table[key] ?? [0, 0];
    const support = counts[0] + counts[1];
    const probabilityBig = support > 0 ? (counts[1] + alpha) / (support + 2 * alpha) : 0.5;
    const weight = support / (support + tau);
    const edge = probabilityBig - 0.5;
    weightedEdge += weight * edge;
    totalWeight += weight;
    details.push({ order, counts: [counts[0], counts[1]], support, weight, edge });
  }

  const edge = totalWeight > 0 ? weightedEdge / totalWeight : 0;
  const pick: SizeLabel = edge >= 0 ? "big" : "small";
  const threshold = Number(state.minimum_edge);
  const pBig = Math.min(1, Math.max(0, 0.5 + edge));

  return {
    pick,
    edge,
    confidence: Math.abs(edge),
    p_big: pBig,
    p_small: 1 - pBig,
    abstained: Math.abs(edge) < threshold,
    rule: `bayesian_order_mixture_edge_${Math.abs(edge).toFixed(8)}`,
    details,
  };
}

/**
 * Exact port of scripts/research/_bayesian_mixture.py::update_at (immutable clone on affected keys)
 */
export function updateBayesianState(
  state: BayesianMixtureState,
  precedingNumbers: number[],
  resolvedDraw: DrawRow,
): BayesianMixtureState {
  const maxOrder = Math.trunc(Number(state.max_order));
  if (precedingNumbers.length < maxOrder) return state;
  if (state.last_period && BigInt(resolvedDraw.period_number) <= BigInt(state.last_period)) {
    return state;
  }

  const history = precedingNumbers.slice(-maxOrder).map((n) => (n >= 5 ? 1 : 0));
  const target = resolvedDraw.result_number >= 5 ? 1 : 0;
  const nextTables = state.tables.map((t) => ({ ...t }));

  for (let order = 1; order <= maxOrder; order++) {
    const table = nextTables[order] ?? {};
    const key = contextKey(history, order);
    const existing = table[key] ?? [0, 0];
    const updated: [number, number] = [existing[0], existing[1]];
    updated[target] += 1;
    table[key] = updated;
    nextTables[order] = table;
  }

  return {
    ...state,
    tables: nextTables,
    last_period: resolvedDraw.period_number,
    n_rolling_updates: Number(state.n_rolling_updates ?? 0) + 1,
  };
}