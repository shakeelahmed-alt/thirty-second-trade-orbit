export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      bet_executions: {
        Row: {
          account_id: string
          bet_content: string
          created_at: string
          dry_run: boolean
          id: string
          is_demo: boolean
          model_id: string
          owner_user_id: string | null
          period_number: string
          predicted_size: string
          prediction_id: string | null
          response_summary: string | null
          signal_age_sec: number | null
          stake_inr: number
          status: string
          ts_utc: string
        }
        Insert: {
          account_id: string
          bet_content: string
          created_at?: string
          dry_run?: boolean
          id?: string
          is_demo?: boolean
          model_id: string
          owner_user_id?: string | null
          period_number: string
          predicted_size: string
          prediction_id?: string | null
          response_summary?: string | null
          signal_age_sec?: number | null
          stake_inr?: number
          status: string
          ts_utc?: string
        }
        Update: {
          account_id?: string
          bet_content?: string
          created_at?: string
          dry_run?: boolean
          id?: string
          is_demo?: boolean
          model_id?: string
          owner_user_id?: string | null
          period_number?: string
          predicted_size?: string
          prediction_id?: string | null
          response_summary?: string | null
          signal_age_sec?: number | null
          stake_inr?: number
          status?: string
          ts_utc?: string
        }
        Relationships: [
          {
            foreignKeyName: "bet_executions_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "betting_accounts"
            referencedColumns: ["account_id"]
          },
        ]
      }
      betting_accounts: {
        Row: {
          account_id: string
          created_at: string
          dry_run: boolean
          game_code: string
          id: string
          is_demo: boolean
          label: string
          live: boolean
          max_basant_lottery_rpm: number
          model_id: string
          owner_user_id: string | null
          require_period_match: boolean
          signal_fresh_seconds: number
          signal_mode: string
          stake_inr: number
          updated_at: string
          watermark_period: string | null
        }
        Insert: {
          account_id: string
          created_at?: string
          dry_run?: boolean
          game_code?: string
          id?: string
          is_demo?: boolean
          label: string
          live?: boolean
          max_basant_lottery_rpm?: number
          model_id: string
          owner_user_id?: string | null
          require_period_match?: boolean
          signal_fresh_seconds?: number
          signal_mode?: string
          stake_inr?: number
          updated_at?: string
          watermark_period?: string | null
        }
        Update: {
          account_id?: string
          created_at?: string
          dry_run?: boolean
          game_code?: string
          id?: string
          is_demo?: boolean
          label?: string
          live?: boolean
          max_basant_lottery_rpm?: number
          model_id?: string
          owner_user_id?: string | null
          require_period_match?: boolean
          signal_fresh_seconds?: number
          signal_mode?: string
          stake_inr?: number
          updated_at?: string
          watermark_period?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "betting_accounts_model_id_fkey"
            columns: ["model_id"]
            isOneToOne: false
            referencedRelation: "model_configs"
            referencedColumns: ["model_id"]
          },
        ]
      }
      data_ingestion_logs: {
        Row: {
          conflict_count: number
          conflicts_json: Json
          connection_status: string
          created_at: string
          duplicate_count: number
          endpoint_used: string
          error_message: string | null
          historical_gap_count: number
          id: string
          inserted_count: number
          latency_ms: number
          latest_color: string | null
          latest_drawn_at: string | null
          latest_number: number | null
          latest_period: string | null
          latest_size: string | null
          live_gap_count: number
          missing_periods_total: number
          rejected_count: number
          synced_at: string
          total_stored_records: number
          trigger_source: string
        }
        Insert: {
          conflict_count?: number
          conflicts_json?: Json
          connection_status: string
          created_at?: string
          duplicate_count?: number
          endpoint_used: string
          error_message?: string | null
          historical_gap_count?: number
          id?: string
          inserted_count?: number
          latency_ms: number
          latest_color?: string | null
          latest_drawn_at?: string | null
          latest_number?: number | null
          latest_period?: string | null
          latest_size?: string | null
          live_gap_count?: number
          missing_periods_total?: number
          rejected_count?: number
          synced_at?: string
          total_stored_records?: number
          trigger_source?: string
        }
        Update: {
          conflict_count?: number
          conflicts_json?: Json
          connection_status?: string
          created_at?: string
          duplicate_count?: number
          endpoint_used?: string
          error_message?: string | null
          historical_gap_count?: number
          id?: string
          inserted_count?: number
          latency_ms?: number
          latest_color?: string | null
          latest_drawn_at?: string | null
          latest_number?: number | null
          latest_period?: string | null
          latest_size?: string | null
          live_gap_count?: number
          missing_periods_total?: number
          rejected_count?: number
          synced_at?: string
          total_stored_records?: number
          trigger_source?: string
        }
        Relationships: []
      }
      draws: {
        Row: {
          color: string
          created_at: string
          drawn_at: string | null
          game: string
          id: string
          interval: string
          period_number: string
          result_number: number
          size: string
          source: string
        }
        Insert: {
          color: string
          created_at?: string
          drawn_at?: string | null
          game?: string
          id?: string
          interval?: string
          period_number: string
          result_number: number
          size: string
          source?: string
        }
        Update: {
          color?: string
          created_at?: string
          drawn_at?: string | null
          game?: string
          id?: string
          interval?: string
          period_number?: string
          result_number?: number
          size?: string
          source?: string
        }
        Relationships: []
      }
      eval_reports: {
        Row: {
          accuracy: number | null
          category: string
          coverage: number | null
          created_at: string
          created_by: string | null
          edge_claim: boolean | null
          eval_key: string
          id: string
          model_id: string | null
          n_eval: number | null
          n_played: number | null
          p_value: number | null
          summary_json: Json
          title: string
        }
        Insert: {
          accuracy?: number | null
          category?: string
          coverage?: number | null
          created_at?: string
          created_by?: string | null
          edge_claim?: boolean | null
          eval_key: string
          id?: string
          model_id?: string | null
          n_eval?: number | null
          n_played?: number | null
          p_value?: number | null
          summary_json?: Json
          title: string
        }
        Update: {
          accuracy?: number | null
          category?: string
          coverage?: number | null
          created_at?: string
          created_by?: string | null
          edge_claim?: boolean | null
          eval_key?: string
          id?: string
          model_id?: string | null
          n_eval?: number | null
          n_played?: number | null
          p_value?: number | null
          summary_json?: Json
          title?: string
        }
        Relationships: []
      }
      hourly_runs: {
        Row: {
          abstains: number
          accuracy: number | null
          bets: number
          coverage: number | null
          created_at: string
          exit_code: number | null
          hits: number
          hour_local: string
          id: string
          model_id: string
          steps_requested: number
          stop_kind: string | null
          stop_reason: string | null
          stopped_early: boolean
          track: string
        }
        Insert: {
          abstains?: number
          accuracy?: number | null
          bets?: number
          coverage?: number | null
          created_at?: string
          exit_code?: number | null
          hits?: number
          hour_local: string
          id?: string
          model_id: string
          steps_requested?: number
          stop_kind?: string | null
          stop_reason?: string | null
          stopped_early?: boolean
          track: string
        }
        Update: {
          abstains?: number
          accuracy?: number | null
          bets?: number
          coverage?: number | null
          created_at?: string
          exit_code?: number | null
          hits?: number
          hour_local?: string
          id?: string
          model_id?: string
          steps_requested?: number
          stop_kind?: string | null
          stop_reason?: string | null
          stopped_early?: boolean
          track?: string
        }
        Relationships: []
      }
      model_configs: {
        Row: {
          config_json: Json
          cumulative_abstains: number
          cumulative_bets: number
          cumulative_hits: number
          display_name: string
          family: string
          game: string
          interval: string
          model_id: string
          n_rolling_updates: number
          online_update: boolean
          state_json: Json | null
          status: string
          target: string
          updated_at: string
          watermark_period: string | null
        }
        Insert: {
          config_json?: Json
          cumulative_abstains?: number
          cumulative_bets?: number
          cumulative_hits?: number
          display_name: string
          family: string
          game?: string
          interval?: string
          model_id: string
          n_rolling_updates?: number
          online_update?: boolean
          state_json?: Json | null
          status?: string
          target?: string
          updated_at?: string
          watermark_period?: string | null
        }
        Update: {
          config_json?: Json
          cumulative_abstains?: number
          cumulative_bets?: number
          cumulative_hits?: number
          display_name?: string
          family?: string
          game?: string
          interval?: string
          model_id?: string
          n_rolling_updates?: number
          online_update?: boolean
          state_json?: Json | null
          status?: string
          target?: string
          updated_at?: string
          watermark_period?: string | null
        }
        Relationships: []
      }
      model_runtime_states: {
        Row: {
          baseline_updates_count: number
          baseline_watermark_period: string | null
          duplicate_skips_count: number
          experimental_updates_count: number
          family: string
          gap_halts_count: number
          initialized_at: string
          last_gap_boundary: Json | null
          model_id: string
          run_mode: string
          runtime_watermark_period: string | null
          schema_version: number
          state_json: Json
          state_mode: string
          updated_at: string
        }
        Insert: {
          baseline_updates_count?: number
          baseline_watermark_period?: string | null
          duplicate_skips_count?: number
          experimental_updates_count?: number
          family: string
          gap_halts_count?: number
          initialized_at?: string
          last_gap_boundary?: Json | null
          model_id: string
          run_mode?: string
          runtime_watermark_period?: string | null
          schema_version?: number
          state_json: Json
          state_mode?: string
          updated_at?: string
        }
        Update: {
          baseline_updates_count?: number
          baseline_watermark_period?: string | null
          duplicate_skips_count?: number
          experimental_updates_count?: number
          family?: string
          gap_halts_count?: number
          initialized_at?: string
          last_gap_boundary?: Json | null
          model_id?: string
          run_mode?: string
          runtime_watermark_period?: string | null
          schema_version?: number
          state_json?: Json
          state_mode?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "model_runtime_states_model_id_fkey"
            columns: ["model_id"]
            isOneToOne: true
            referencedRelation: "model_configs"
            referencedColumns: ["model_id"]
          },
        ]
      }
      predictions: {
        Row: {
          abstained: boolean
          actual_number: number | null
          actual_size: string | null
          agreement: number | null
          candidate_size: string | null
          confidence: number | null
          created_at: string
          created_by: string | null
          data_through_period: string | null
          details_json: Json | null
          edge: number | null
          hit: boolean | null
          id: string
          issued_at_utc: string
          model_id: string
          p_big: number | null
          p_small: number | null
          period_number: string
          predicted_size: string | null
          prediction_id: string
          resolved_at_utc: string | null
          rule: string | null
          run_mode: string
          votes: number | null
        }
        Insert: {
          abstained?: boolean
          actual_number?: number | null
          actual_size?: string | null
          agreement?: number | null
          candidate_size?: string | null
          confidence?: number | null
          created_at?: string
          created_by?: string | null
          data_through_period?: string | null
          details_json?: Json | null
          edge?: number | null
          hit?: boolean | null
          id?: string
          issued_at_utc?: string
          model_id: string
          p_big?: number | null
          p_small?: number | null
          period_number: string
          predicted_size?: string | null
          prediction_id: string
          resolved_at_utc?: string | null
          rule?: string | null
          run_mode?: string
          votes?: number | null
        }
        Update: {
          abstained?: boolean
          actual_number?: number | null
          actual_size?: string | null
          agreement?: number | null
          candidate_size?: string | null
          confidence?: number | null
          created_at?: string
          created_by?: string | null
          data_through_period?: string | null
          details_json?: Json | null
          edge?: number | null
          hit?: boolean | null
          id?: string
          issued_at_utc?: string
          model_id?: string
          p_big?: number | null
          p_small?: number | null
          period_number?: string
          predicted_size?: string | null
          prediction_id?: string
          resolved_at_utc?: string | null
          rule?: string | null
          run_mode?: string
          votes?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "predictions_model_id_fkey"
            columns: ["model_id"]
            isOneToOne: false
            referencedRelation: "model_configs"
            referencedColumns: ["model_id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
    }
    Enums: {
      app_role: "admin" | "operator" | "user"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "operator", "user"],
    },
  },
} as const
