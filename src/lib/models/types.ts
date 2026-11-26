export type SizeLabel = "big" | "small";

export interface DrawRow {
  period_number: string;
  result_number: number;
  color: string;
  size: SizeLabel;
  drawn_at?: string | null;
}

export type ModelFamily =
  | "bayesian_mixture"
  | "accuracy_champion"
  | "lut_rolling"
  | "lut_frozen"
  | "markov_v2"
  | "markov_v1";

export interface BayesianOrderDetail {
  order: number;
  counts: [number, number];
  support: number;
  weight: number;
  edge: number;
}

export interface BayesianMixtureState {
  model_id: string;
  max_order: number;
  tau: number;
  alpha: number;
  minimum_edge: number;
  tables: Array<Record<string, [number, number]>>;
  seed_rows?: number;
  last_period: string;
  n_rolling_updates: number;
}

export interface ChampionMemberSpec {
  name: string;
  family: "size" | "digit";
  order: number;
  rolling: boolean;
}

export interface ChampionMemberVote {
  member: string;
  pick: SizeLabel;
  counts: [number, number];
}

export interface AccuracyChampionState {
  model_id: string;
  members: ChampionMemberSpec[];
  minimum_agreement: number;
  fallback: number;
  tables: Record<string, Record<string, [number, number]>>;
  seed_rows?: number;
  last_period: string;
  n_rolling_updates: number;
}

export interface LutFrozenTables {
  digit2: Record<string, { big: number; small: number }>;
  size2: Record<string, { big: number; small: number }>;
  size3: Record<string, { big: number; small: number }>;
  color2: Record<string, { big: number; small: number }>;
}

export interface LutStatePayload {
  meta?: {
    last_period?: string;
    n_rolling_updates?: number;
    [key: string]: unknown;
  };
  tables: LutFrozenTables;
}

export interface MarkovConfig {
  model_id: string;
  train_window_draws?: number;
  features?: {
    markov_size_order_1?: { weight?: number };
    markov_size_order_2?: { weight?: number };
    recency_size_window?: { weight?: number; window?: number };
    digit_to_next_size?: { weight?: number };
    streak_assist?: { enabled?: boolean };
  };
  calibration?: {
    rolling_big_window?: number;
    shrink_toward_base_rate?: number;
    symmetrize_extreme_bias?: boolean;
    bias_pull_threshold?: number;
  };
  abstain?: {
    enabled?: boolean;
    min_edge?: number;
  };
}

export interface LutFeatureDetail {
  key: string;
  pick: SizeLabel | null;
  conf: number;
  big: number;
  small: number;
}

export interface LutDetails {
  digit2: LutFeatureDetail;
  size2: LutFeatureDetail;
  size3: LutFeatureDetail;
  color2: LutFeatureDetail;
}

export class ModelValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ModelValidationError";
  }
}

export type SignalDetails =
  | BayesianOrderDetail[]
  | ChampionMemberVote[]
  | LutDetails
  | { probs: { big: number; small: number } }
  | null;

export interface ModelSignal {
  model_id: string;
  display_name: string;
  family: ModelFamily;
  period_number: string;
  data_through_period: string;
  predicted_size: SizeLabel | null;
  candidate_size: SizeLabel;
  abstained: boolean;
  edge: number | null;
  confidence: number | null;
  p_big: number | null;
  p_small: number | null;
  agreement: number | null;
  votes: number | null;
  rule: string;
  details: SignalDetails;
}

export function sizeOf(resultNumber: number): SizeLabel {
  return Math.trunc(resultNumber) >= 5 ? "big" : "small";
}

export function colorOfDigit(resultNumber: number): string {
  const n = Math.trunc(resultNumber);
  if (n === 0) return "red,violet";
  if (n === 5) return "green,violet";
  return n % 2 === 0 ? "red" : "green";
}