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
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      activity: {
        Row: {
          actor: string
          actor_user: string | null
          kind: string | null
          at: string
          created_at: string
          firm_id: string
          id: string
          seq: number
          student_id: string | null
          text: string
          updated_at: string
        }
        Insert: {
          actor: string
          actor_user?: string | null
          kind?: string | null
          at?: string
          created_at?: string
          firm_id: string
          id?: string
          seq?: number
          student_id?: string | null
          text: string
          updated_at?: string
        }
        Update: {
          actor?: string
          actor_user?: string | null
          kind?: string | null
          at?: string
          created_at?: string
          firm_id?: string
          id?: string
          seq?: number
          student_id?: string | null
          text?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "activity_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_firm_id_student_id_fkey"
            columns: ["firm_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["firm_id", "id"]
          },
        ]
      }
      agent_messages: {
        Row: {
          essay_id: string | null
          content: Json
          created_at: string
          firm_id: string
          id: string
          input_tokens: number | null
          output_tokens: number | null
          role: string
          thread_id: string
        }
        Insert: {
          essay_id?: string | null
          content: Json
          created_at?: string
          firm_id: string
          id?: string
          input_tokens?: number | null
          output_tokens?: number | null
          role: string
          thread_id: string
        }
        Update: {
          essay_id?: string | null
          content?: Json
          created_at?: string
          firm_id?: string
          id?: string
          input_tokens?: number | null
          output_tokens?: number | null
          role?: string
          thread_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_messages_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_messages_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "agent_threads"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_proposals: {
        Row: {
          created_at: string
          decided_at: string | null
          decided_by: string | null
          firm_id: string
          id: string
          kind: string
          payload: Json
          rationale: string
          sources: Json
          status: string
          student_id: string
          thread_id: string
        }
        Insert: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          firm_id: string
          id?: string
          kind: string
          payload: Json
          rationale?: string
          sources?: Json
          status?: string
          student_id: string
          thread_id: string
        }
        Update: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          firm_id?: string
          id?: string
          kind?: string
          payload?: Json
          rationale?: string
          sources?: Json
          status?: string
          student_id?: string
          thread_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_proposals_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_proposals_firm_id_student_id_fkey"
            columns: ["firm_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["firm_id", "id"]
          },
          {
            foreignKeyName: "agent_proposals_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "agent_threads"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_threads: {
        Row: {
          counselor_id: string
          created_at: string
          firm_id: string
          id: string
          student_id: string | null
          title: string | null
          updated_at: string
        }
        Insert: {
          counselor_id: string
          created_at?: string
          firm_id: string
          id?: string
          student_id?: string | null
          title?: string | null
          updated_at?: string
        }
        Update: {
          counselor_id?: string
          created_at?: string
          firm_id?: string
          id?: string
          student_id?: string | null
          title?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_threads_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_threads_firm_id_student_id_fkey"
            columns: ["firm_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["firm_id", "id"]
          },
        ]
      }
      agent_usage: {
        Row: {
          calls: number
          day: string
          firm_id: string
        }
        Insert: {
          calls?: number
          day: string
          firm_id: string
        }
        Update: {
          calls?: number
          day?: string
          firm_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_usage_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
        ]
      }
      college_directory: {
        Row: {
          act_25: number | null
          act_50: number | null
          act_75: number | null
          admit_rate: number | null
          aliases: string[]
          avg_net_price: number | null
          city: string | null
          completion_rate: number | null
          control: string | null
          imported_at: string
          is_active: boolean
          lat: number | null
          level: string | null
          locale: string | null
          lon: number | null
          median_earnings: number | null
          name: string
          open_admissions: boolean | null
          pct_submitting_act: number | null
          pct_submitting_sat: number | null
          region: string | null
          sat_ebrw_25: number | null
          sat_ebrw_50: number | null
          sat_ebrw_75: number | null
          sat_math_25: number | null
          sat_math_50: number | null
          sat_math_75: number | null
          search_text: string
          sources: Json
          state: string | null
          test_policy: string | null
          test_policy_code: number | null
          tuition_in_state: number | null
          tuition_out_of_state: number | null
          undergrad_size: number | null
          unitid: number
          url: string | null
        }
        Insert: {
          act_25?: number | null
          act_50?: number | null
          act_75?: number | null
          admit_rate?: number | null
          aliases?: string[]
          avg_net_price?: number | null
          city?: string | null
          completion_rate?: number | null
          control?: string | null
          imported_at?: string
          is_active?: boolean
          lat?: number | null
          level?: string | null
          locale?: string | null
          lon?: number | null
          median_earnings?: number | null
          name: string
          open_admissions?: boolean | null
          pct_submitting_act?: number | null
          pct_submitting_sat?: number | null
          region?: string | null
          sat_ebrw_25?: number | null
          sat_ebrw_50?: number | null
          sat_ebrw_75?: number | null
          sat_math_25?: number | null
          sat_math_50?: number | null
          sat_math_75?: number | null
          search_text?: string
          sources?: Json
          state?: string | null
          test_policy?: string | null
          test_policy_code?: number | null
          tuition_in_state?: number | null
          tuition_out_of_state?: number | null
          undergrad_size?: number | null
          unitid: number
          url?: string | null
        }
        Update: {
          act_25?: number | null
          act_50?: number | null
          act_75?: number | null
          admit_rate?: number | null
          aliases?: string[]
          avg_net_price?: number | null
          city?: string | null
          completion_rate?: number | null
          control?: string | null
          imported_at?: string
          is_active?: boolean
          lat?: number | null
          level?: string | null
          locale?: string | null
          lon?: number | null
          median_earnings?: number | null
          name?: string
          open_admissions?: boolean | null
          pct_submitting_act?: number | null
          pct_submitting_sat?: number | null
          region?: string | null
          sat_ebrw_25?: number | null
          sat_ebrw_50?: number | null
          sat_ebrw_75?: number | null
          sat_math_25?: number | null
          sat_math_50?: number | null
          sat_math_75?: number | null
          search_text?: string
          sources?: Json
          state?: string | null
          test_policy?: string | null
          test_policy_code?: number | null
          tuition_in_state?: number | null
          tuition_out_of_state?: number | null
          undergrad_size?: number | null
          unitid?: number
          url?: string | null
        }
        Relationships: []
      }
      college_list_draft_items: {
        Row: {
          ai_explained: boolean
          created_at: string
          draft_id: string
          firm_id: string
          fit: string
          fit_basis: Json
          fit_set_by: string
          id: string
          kept: boolean
          position: number
          reason: string
          unitid: number
          updated_at: string
        }
        Insert: {
          ai_explained?: boolean
          created_at?: string
          draft_id: string
          firm_id: string
          fit: string
          fit_basis?: Json
          fit_set_by?: string
          id?: string
          kept?: boolean
          position?: number
          reason?: string
          unitid: number
          updated_at?: string
        }
        Update: {
          ai_explained?: boolean
          created_at?: string
          draft_id?: string
          firm_id?: string
          fit?: string
          fit_basis?: Json
          fit_set_by?: string
          id?: string
          kept?: boolean
          position?: number
          reason?: string
          unitid?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "college_list_draft_items_firm_id_draft_id_fkey"
            columns: ["firm_id", "draft_id"]
            isOneToOne: false
            referencedRelation: "college_list_drafts"
            referencedColumns: ["firm_id", "id"]
          },
          {
            foreignKeyName: "college_list_draft_items_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "college_list_draft_items_unitid_fkey"
            columns: ["unitid"]
            isOneToOne: false
            referencedRelation: "college_directory"
            referencedColumns: ["unitid"]
          },
        ]
      }
      college_list_drafts: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          approved_by_name: string | null
          created_at: string
          created_by: string | null
          firm_id: string
          id: string
          note: string | null
          preferences: Json
          seq: number
          source: Json | null
          status: string
          student_id: string
          updated_at: string
        }
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          approved_by_name?: string | null
          created_at?: string
          created_by?: string | null
          firm_id: string
          id?: string
          note?: string | null
          preferences?: Json
          seq?: number
          source?: Json | null
          status?: string
          student_id: string
          updated_at?: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          approved_by_name?: string | null
          created_at?: string
          created_by?: string | null
          firm_id?: string
          id?: string
          note?: string | null
          preferences?: Json
          seq?: number
          source?: Json | null
          status?: string
          student_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "college_list_drafts_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "college_list_drafts_firm_id_student_id_fkey"
            columns: ["firm_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["firm_id", "id"]
          },
        ]
      }
      college_programs: {
        Row: {
          cip_code: string
          cip_title: string
          credential_level: number
          unitid: number
        }
        Insert: {
          cip_code: string
          cip_title: string
          credential_level?: number
          unitid: number
        }
        Update: {
          cip_code?: string
          cip_title?: string
          credential_level?: number
          unitid?: number
        }
        Relationships: [
          {
            foreignKeyName: "college_programs_unitid_fkey"
            columns: ["unitid"]
            isOneToOne: false
            referencedRelation: "college_directory"
            referencedColumns: ["unitid"]
          },
        ]
      }
      colleges: {
        Row: {
          created_at: string
          deadline: string | null
          directory_unitid: number | null
          firm_id: string
          fit: string
          fit_reason: string | null
          fit_set_by: string | null
          id: string
          name: string
          note: string | null
          plan: string | null
          seq: number
          status: string
          student_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          deadline?: string | null
          directory_unitid?: number | null
          firm_id: string
          fit: string
          fit_reason?: string | null
          fit_set_by?: string | null
          id?: string
          name: string
          note?: string | null
          plan?: string | null
          seq?: number
          status: string
          student_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          deadline?: string | null
          directory_unitid?: number | null
          firm_id?: string
          fit?: string
          fit_reason?: string | null
          fit_set_by?: string | null
          id?: string
          name?: string
          note?: string | null
          plan?: string | null
          seq?: number
          status?: string
          student_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "colleges_directory_unitid_fkey"
            columns: ["directory_unitid"]
            isOneToOne: false
            referencedRelation: "college_directory"
            referencedColumns: ["unitid"]
          },
          {
            foreignKeyName: "colleges_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "colleges_firm_id_student_id_fkey"
            columns: ["firm_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["firm_id", "id"]
          },
        ]
      }
      contact_consents: {
        Row: {
          agreed_by: string
          agreed_on: string
          channel: string
          contact_kind: string
          firm_id: string
          id: string
          note: string | null
          parent_id: string | null
          recorded_at: string
          recorded_by: string | null
          student_id: string
          withdrawn_at: string | null
          withdrawn_by: string | null
          wording_version: string
        }
        Insert: {
          agreed_by: string
          agreed_on: string
          channel?: string
          contact_kind: string
          firm_id: string
          id?: string
          note?: string | null
          parent_id?: string | null
          recorded_at?: string
          recorded_by?: string | null
          student_id: string
          withdrawn_at?: string | null
          withdrawn_by?: string | null
          wording_version: string
        }
        Update: {
          agreed_by?: string
          agreed_on?: string
          channel?: string
          contact_kind?: string
          firm_id?: string
          id?: string
          note?: string | null
          parent_id?: string | null
          recorded_at?: string
          recorded_by?: string | null
          student_id?: string
          withdrawn_at?: string | null
          withdrawn_by?: string | null
          wording_version?: string
        }
        Relationships: [
          {
            foreignKeyName: "contact_consents_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_consents_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "parents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_consents_firm_id_student_id_fkey"
            columns: ["firm_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["firm_id", "id"]
          },
        ]
      }
      contact_stops: {
        Row: {
          added_at: string
          added_by: string | null
          channel: string
          firm_id: string
          id: string
          note: string | null
          value: string
        }
        Insert: {
          added_at?: string
          added_by?: string | null
          channel: string
          firm_id: string
          id?: string
          note?: string | null
          value: string
        }
        Update: {
          added_at?: string
          added_by?: string | null
          channel?: string
          firm_id?: string
          id?: string
          note?: string | null
          value?: string
        }
        Relationships: [
          {
            foreignKeyName: "contact_stops_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
        ]
      }
      counselor_profiles: {
        Row: {
          auto_record: boolean
          created_at: string
          firm_id: string
          learned: Json
          learned_at: string | null
          stated: Json
          updated_at: string
          user_id: string
        }
        Insert: {
          auto_record?: boolean
          created_at?: string
          firm_id: string
          learned?: Json
          learned_at?: string | null
          stated?: Json
          updated_at?: string
          user_id: string
        }
        Update: {
          auto_record?: boolean
          created_at?: string
          firm_id?: string
          learned?: Json
          learned_at?: string | null
          stated?: Json
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "counselor_profiles_firm_id_user_id_fkey"
            columns: ["firm_id", "user_id"]
            isOneToOne: false
            referencedRelation: "firm_members"
            referencedColumns: ["firm_id", "user_id"]
          },
        ]
      }
      counselor_touches: {
        Row: {
          count: number
          day: string
          firm_id: string
          kind: string
          student_id: string
          user_id: string
        }
        Insert: {
          count?: number
          day: string
          firm_id: string
          kind: string
          student_id: string
          user_id: string
        }
        Update: {
          count?: number
          day?: string
          firm_id?: string
          kind?: string
          student_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "counselor_touches_firm_id_user_id_fkey"
            columns: ["firm_id", "user_id"]
            isOneToOne: false
            referencedRelation: "firm_members"
            referencedColumns: ["firm_id", "user_id"]
          },
          {
            foreignKeyName: "counselor_touches_firm_id_student_id_fkey"
            columns: ["firm_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["firm_id", "id"]
          },
        ]
      }
      daily_briefs: {
        Row: {
          created_at: string
          day: string
          firm_id: string
          lines: Json
          model: string
          state: string
          updated_at: string
          user_id: string
          writes: number
          written_at: string | null
        }
        Insert: {
          created_at?: string
          day: string
          firm_id: string
          lines?: Json
          model?: string
          state?: string
          updated_at?: string
          user_id: string
          writes?: number
          written_at?: string | null
        }
        Update: {
          created_at?: string
          day?: string
          firm_id?: string
          lines?: Json
          model?: string
          state?: string
          updated_at?: string
          user_id?: string
          writes?: number
          written_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "daily_briefs_firm_id_user_id_fkey"
            columns: ["firm_id", "user_id"]
            isOneToOne: false
            referencedRelation: "firm_members"
            referencedColumns: ["firm_id", "user_id"]
          },
        ]
      }
      document_events: {
        Row: {
          action: string
          actor_kind: string
          actor_user: string | null
          created_at: string
          detail: Json
          document_id: string
          firm_id: string
          id: string
        }
        Insert: {
          action: string
          actor_kind: string
          actor_user?: string | null
          created_at?: string
          detail?: Json
          document_id: string
          firm_id: string
          id?: string
        }
        Update: {
          action?: string
          actor_kind?: string
          actor_user?: string | null
          created_at?: string
          detail?: Json
          document_id?: string
          firm_id?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "document_events_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
        ]
      }
      document_types: {
        Row: {
          archived_at: string | null
          created_at: string
          description: string
          firm_id: string
          id: string
          name: string
          position: number
          scope: string
          sensitivity: string
          system_key: string | null
          updated_at: string
        }
        Insert: {
          archived_at?: string | null
          created_at?: string
          description?: string
          firm_id: string
          id?: string
          name: string
          position?: number
          scope?: string
          sensitivity?: string
          system_key?: string | null
          updated_at?: string
        }
        Update: {
          archived_at?: string | null
          created_at?: string
          description?: string
          firm_id?: string
          id?: string
          name?: string
          position?: number
          scope?: string
          sensitivity?: string
          system_key?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "document_types_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
        ]
      }
      documents: {
        Row: {
          essay_deadline: string | null
          essay_limit_unit: string | null
          essay_prompt_kind: string | null
          google_doc_checked_at: string | null
          google_doc_shared_with: string | null
          google_doc_owner: string | null
          google_doc_revision: string | null
          added_by: string
          added_on: string
          ai_suggestion: Json | null
          category: string
          college_id: string | null
          content_hash: string | null
          created_at: string
          current_version_id: string | null
          drafts: Json | null
          drive_checked_at: string | null
          drive_file_id: string | null
          drive_modified_at: string | null
          drive_state: string | null
          drive_url: string | null
          essay_group: string | null
          essay_prompt: string | null
          feedback: Json | null
          file_status: string | null
          firm_id: string
          id: string
          kind: string
          library: string | null
          mime_type: string | null
          name: string
          needs_check: boolean
          note: string | null
          opened_at: string | null
          original_filename: string | null
          school_year: string | null
          seq: number
          shared_with_student: boolean
          size_bytes: number | null
          sorted_by: string | null
          source: string | null
          status: string | null
          storage_path: string | null
          student_id: string | null
          student_link_id: string | null
          target: string | null
          task_id: string | null
          title: string | null
          topic: string | null
          type_id: string | null
          updated_at: string
          uploaded_by_kind: string | null
          uploaded_by_user: string | null
          url: string | null
          word_limit: number | null
        }
        Insert: {
          essay_deadline?: string | null
          essay_limit_unit?: string | null
          essay_prompt_kind?: string | null
          google_doc_checked_at?: string | null
          google_doc_shared_with?: string | null
          google_doc_owner?: string | null
          google_doc_revision?: string | null
          added_by: string
          added_on?: string
          ai_suggestion?: Json | null
          category: string
          college_id?: string | null
          content_hash?: string | null
          created_at?: string
          current_version_id?: string | null
          drafts?: Json | null
          drive_checked_at?: string | null
          drive_file_id?: string | null
          drive_modified_at?: string | null
          drive_state?: string | null
          drive_url?: string | null
          essay_group?: string | null
          essay_prompt?: string | null
          feedback?: Json | null
          file_status?: string | null
          firm_id: string
          id?: string
          kind: string
          library?: string | null
          mime_type?: string | null
          name: string
          needs_check?: boolean
          note?: string | null
          opened_at?: string | null
          original_filename?: string | null
          school_year?: string | null
          seq?: number
          shared_with_student?: boolean
          size_bytes?: number | null
          sorted_by?: string | null
          source?: string | null
          status?: string | null
          storage_path?: string | null
          student_id?: string | null
          student_link_id?: string | null
          target?: string | null
          task_id?: string | null
          title?: string | null
          topic?: string | null
          type_id?: string | null
          updated_at?: string
          uploaded_by_kind?: string | null
          uploaded_by_user?: string | null
          url?: string | null
          word_limit?: number | null
        }
        Update: {
          essay_deadline?: string | null
          essay_limit_unit?: string | null
          essay_prompt_kind?: string | null
          google_doc_checked_at?: string | null
          google_doc_shared_with?: string | null
          google_doc_owner?: string | null
          google_doc_revision?: string | null
          added_by?: string
          added_on?: string
          ai_suggestion?: Json | null
          category?: string
          college_id?: string | null
          content_hash?: string | null
          created_at?: string
          current_version_id?: string | null
          drafts?: Json | null
          drive_checked_at?: string | null
          drive_file_id?: string | null
          drive_modified_at?: string | null
          drive_state?: string | null
          drive_url?: string | null
          essay_group?: string | null
          essay_prompt?: string | null
          feedback?: Json | null
          file_status?: string | null
          firm_id?: string
          id?: string
          kind?: string
          library?: string | null
          mime_type?: string | null
          name?: string
          needs_check?: boolean
          note?: string | null
          opened_at?: string | null
          original_filename?: string | null
          school_year?: string | null
          seq?: number
          shared_with_student?: boolean
          size_bytes?: number | null
          sorted_by?: string | null
          source?: string | null
          status?: string | null
          storage_path?: string | null
          student_id?: string | null
          student_link_id?: string | null
          target?: string | null
          task_id?: string | null
          title?: string | null
          topic?: string | null
          type_id?: string | null
          updated_at?: string
          uploaded_by_kind?: string | null
          uploaded_by_user?: string | null
          url?: string | null
          word_limit?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "documents_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_firm_id_student_id_fkey"
            columns: ["firm_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["firm_id", "id"]
          },
          {
            foreignKeyName: "documents_student_link_id_fkey"
            columns: ["student_link_id"]
            isOneToOne: false
            referencedRelation: "student_links"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_type_fkey"
            columns: ["firm_id", "type_id"]
            isOneToOne: false
            referencedRelation: "document_types"
            referencedColumns: ["firm_id", "id"]
          },
        ]
      }
      early_access_requests: {
        Row: {
          counselors: string
          created_at: string
          email: string
          emailed_at: string | null
          id: string
          name: string
          practice: string
        }
        Insert: {
          counselors: string
          created_at?: string
          email: string
          emailed_at?: string | null
          id?: string
          name: string
          practice: string
        }
        Update: {
          counselors?: string
          created_at?: string
          email?: string
          emailed_at?: string | null
          id?: string
          name?: string
          practice?: string
        }
        Relationships: []
      }
      essay_comments: {
        Row: {
          review_id: string | null
          author_student_id: string | null
          author_user: string | null
          body: string
          counselor_only: boolean
          created_at: string
          document_id: string
          end_offset: number
          firm_id: string
          id: string
          kind: string
          quote: string
          resolved_at: string | null
          start_offset: number
          student_id: string
          version_id: string
        }
        Insert: {
          review_id?: string | null
          author_student_id?: string | null
          author_user?: string | null
          body: string
          counselor_only?: boolean
          created_at?: string
          document_id: string
          end_offset: number
          firm_id: string
          id?: string
          kind: string
          quote: string
          resolved_at?: string | null
          start_offset: number
          student_id: string
          version_id: string
        }
        Update: {
          review_id?: string | null
          author_student_id?: string | null
          author_user?: string | null
          body?: string
          counselor_only?: boolean
          created_at?: string
          document_id?: string
          end_offset?: number
          firm_id?: string
          id?: string
          kind?: string
          quote?: string
          resolved_at?: string | null
          start_offset?: number
          student_id?: string
          version_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "essay_comments_firm_id_document_id_fkey"
            columns: ["firm_id", "document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["firm_id", "id"]
          },
          {
            foreignKeyName: "essay_comments_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "essay_comments_firm_id_student_id_fkey"
            columns: ["firm_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["firm_id", "id"]
          },
          {
            foreignKeyName: "essay_comments_firm_id_version_id_fkey"
            columns: ["firm_id", "version_id"]
            isOneToOne: false
            referencedRelation: "essay_versions"
            referencedColumns: ["firm_id", "id"]
          },
        ]
      }
      essay_plans: {
        Row: {
          body: string
          body_rich: Json | null
          build_problem: string | null
          built_at: string | null
          built_from: string | null
          checked_at: string | null
          checked_version_id: string | null
          created_at: string
          document_id: string
          firm_id: string
          goal: string | null
          id: string
          saved_at: string | null
          saved_by_student_id: string | null
          saved_by_user: string | null
          student_id: string
          summary: string | null
          updated_at: string
        }
        Insert: {
          body?: string
          body_rich?: Json | null
          build_problem?: string | null
          built_at?: string | null
          built_from?: string | null
          checked_at?: string | null
          checked_version_id?: string | null
          created_at?: string
          document_id: string
          firm_id: string
          goal?: string | null
          id?: string
          saved_at?: string | null
          saved_by_student_id?: string | null
          saved_by_user?: string | null
          student_id: string
          summary?: string | null
          updated_at?: string
        }
        Update: {
          body?: string
          body_rich?: Json | null
          build_problem?: string | null
          built_at?: string | null
          built_from?: string | null
          checked_at?: string | null
          checked_version_id?: string | null
          created_at?: string
          document_id?: string
          firm_id?: string
          goal?: string | null
          id?: string
          saved_at?: string | null
          saved_by_student_id?: string | null
          saved_by_user?: string | null
          student_id?: string
          summary?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      essay_points: {
        Row: {
          checked_version_id: string | null
          created_at: string
          document_id: string
          firm_id: string
          id: string
          in_draft: boolean
          made_by: string
          marked_by: string
          position: number
          removed_at: string | null
          source_span: string | null
          state: string
          story_id: string | null
          student_id: string
          text: string
          updated_at: string
        }
        Insert: {
          checked_version_id?: string | null
          created_at?: string
          document_id: string
          firm_id: string
          id?: string
          in_draft?: boolean
          made_by: string
          marked_by?: string
          position?: number
          removed_at?: string | null
          source_span?: string | null
          state?: string
          story_id?: string | null
          student_id: string
          text: string
          updated_at?: string
        }
        Update: {
          checked_version_id?: string | null
          created_at?: string
          document_id?: string
          firm_id?: string
          id?: string
          in_draft?: boolean
          made_by?: string
          marked_by?: string
          position?: number
          removed_at?: string | null
          source_span?: string | null
          state?: string
          story_id?: string | null
          student_id?: string
          text?: string
          updated_at?: string
        }
        Relationships: []
      }
      essay_review_items: {
        Row: {
          author_name: string | null
          author_student_id: string | null
          author_user: string | null
          before_text: string
          comment: string | null
          created_at: string
          document_id: string
          firm_id: string
          google_id: string | null
          id: string
          kind: string
          place: string
          quote: string
          replacement: string | null
          replies: Json
          review_id: string | null
          settled_at: string | null
          settled_by_student_id: string | null
          settled_by_user: string | null
          settled_name: string | null
          state: string
          student_id: string
          updated_at: string
        }
        Insert: {
          author_name?: string | null
          author_student_id?: string | null
          author_user?: string | null
          before_text?: string
          comment?: string | null
          created_at?: string
          document_id: string
          firm_id: string
          google_id?: string | null
          id?: string
          kind: string
          place?: string
          quote?: string
          replacement?: string | null
          replies?: Json
          review_id?: string | null
          settled_at?: string | null
          settled_by_student_id?: string | null
          settled_by_user?: string | null
          settled_name?: string | null
          state?: string
          student_id: string
          updated_at?: string
        }
        Update: {
          author_name?: string | null
          author_student_id?: string | null
          author_user?: string | null
          before_text?: string
          comment?: string | null
          created_at?: string
          document_id?: string
          firm_id?: string
          google_id?: string | null
          id?: string
          kind?: string
          place?: string
          quote?: string
          replacement?: string | null
          replies?: Json
          review_id?: string | null
          settled_at?: string | null
          settled_by_student_id?: string | null
          settled_by_user?: string | null
          settled_name?: string | null
          state?: string
          student_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      essay_reviews: {
        Row: {
          document_id: string
          finished_at: string | null
          firm_id: string
          id: string
          line: string | null
          sent_at: string
          sent_by: string | null
          student_id: string
        }
        Insert: {
          document_id: string
          finished_at?: string | null
          firm_id: string
          id?: string
          line?: string | null
          sent_at?: string
          sent_by?: string | null
          student_id: string
        }
        Update: {
          document_id?: string
          finished_at?: string | null
          firm_id?: string
          id?: string
          line?: string | null
          sent_at?: string
          sent_by?: string | null
          student_id?: string
        }
        Relationships: []
      }
      saved_comments: {
        Row: {
          created_at: string
          firm_id: string
          id: string
          position: number
          text: string
          user_id: string
        }
        Insert: {
          created_at?: string
          firm_id: string
          id?: string
          position?: number
          text: string
          user_id: string
        }
        Update: {
          created_at?: string
          firm_id?: string
          id?: string
          position?: number
          text?: string
          user_id?: string
        }
        Relationships: []
      }
      student_stories: {
        Row: {
          author_student_id: string | null
          author_user: string | null
          body: string
          body_rich: Json | null
          created_at: string
          firm_id: string
          id: string
          kept_at: string | null
          kept_by: string | null
          meeting_id: string | null
          source: string
          status: string
          student_can_see: boolean
          student_id: string
          title: string
          updated_at: string
        }
        Insert: {
          author_student_id?: string | null
          author_user?: string | null
          body?: string
          body_rich?: Json | null
          created_at?: string
          firm_id: string
          id?: string
          kept_at?: string | null
          kept_by?: string | null
          meeting_id?: string | null
          source: string
          status?: string
          student_can_see?: boolean
          student_id: string
          title: string
          updated_at?: string
        }
        Update: {
          author_student_id?: string | null
          author_user?: string | null
          body?: string
          body_rich?: Json | null
          created_at?: string
          firm_id?: string
          id?: string
          kept_at?: string | null
          kept_by?: string | null
          meeting_id?: string | null
          source?: string
          status?: string
          student_can_see?: boolean
          student_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      workspace_links: {
        Row: {
          created_at: string
          firm_id: string
          from_id: string
          from_kind: string
          id: string
          made_by_student_id: string | null
          made_by_user: string | null
          relation: string
          student_id: string
          to_id: string
          to_kind: string
        }
        Insert: {
          created_at?: string
          firm_id: string
          from_id: string
          from_kind: string
          id?: string
          made_by_student_id?: string | null
          made_by_user?: string | null
          relation: string
          student_id: string
          to_id: string
          to_kind: string
        }
        Update: {
          created_at?: string
          firm_id?: string
          from_id?: string
          from_kind?: string
          id?: string
          made_by_student_id?: string | null
          made_by_user?: string | null
          relation?: string
          student_id?: string
          to_id?: string
          to_kind?: string
        }
        Relationships: []
      }
      essay_views: {
        Row: {
          document_id: string
          firm_id: string
          id: string
          last_seen_at: string
          last_seen_version_id: string | null
          student_id: string
          viewer_kind: string
          viewer_student_id: string | null
          viewer_user: string | null
        }
        Insert: {
          document_id: string
          firm_id: string
          id?: string
          last_seen_at?: string
          last_seen_version_id?: string | null
          student_id: string
          viewer_kind: string
          viewer_student_id?: string | null
          viewer_user?: string | null
        }
        Update: {
          document_id?: string
          firm_id?: string
          id?: string
          last_seen_at?: string
          last_seen_version_id?: string | null
          student_id?: string
          viewer_kind?: string
          viewer_student_id?: string | null
          viewer_user?: string | null
        }
        Relationships: []
      }
      essay_versions: {
        Row: {
          body_rich: Json | null
          name: string | null
          author_student_id: string | null
          author_user: string | null
          body: string
          created_at: string
          document_id: string
          firm_id: string
          id: string
          source: string
          student_id: string
          word_count: number
        }
        Insert: {
          body_rich?: Json | null
          name?: string | null
          author_student_id?: string | null
          author_user?: string | null
          body: string
          created_at?: string
          document_id: string
          firm_id: string
          id?: string
          source: string
          student_id: string
          word_count: number
        }
        Update: {
          body_rich?: Json | null
          name?: string | null
          author_student_id?: string | null
          author_user?: string | null
          body?: string
          created_at?: string
          document_id?: string
          firm_id?: string
          id?: string
          source?: string
          student_id?: string
          word_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "essay_versions_firm_id_document_id_fkey"
            columns: ["firm_id", "document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["firm_id", "id"]
          },
          {
            foreignKeyName: "essay_versions_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "essay_versions_firm_id_student_id_fkey"
            columns: ["firm_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["firm_id", "id"]
          },
        ]
      }
      firm_members: {
        Row: {
          created_at: string
          display_name: string
          firm_id: string
          id: string
          role: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          display_name: string
          firm_id: string
          id?: string
          role: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          display_name?: string
          firm_id?: string
          id?: string
          role?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "firm_members_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
        ]
      }
      firms: {
        Row: {
          created_at: string
          default_video_provider: string
          id: string
          name: string
          sort_files_automatically: boolean
          time_zone: string
          updated_at: string
          weekly_text_day: number
        }
        Insert: {
          created_at?: string
          default_video_provider?: string
          id?: string
          name: string
          sort_files_automatically?: boolean
          time_zone?: string
          updated_at?: string
          weekly_text_day?: number
        }
        Update: {
          created_at?: string
          default_video_provider?: string
          id?: string
          name?: string
          sort_files_automatically?: boolean
          time_zone?: string
          updated_at?: string
          weekly_text_day?: number
        }
        Relationships: []
      }
      google_connections: {
        Row: {
          connected_at: string
          firm_id: string
          google_address: string
          last_error: string | null
          refresh_token_encrypted: string
          replies_checked_at: string | null
          scopes: string[]
          updated_at: string
          user_id: string
        }
        Insert: {
          connected_at?: string
          firm_id: string
          google_address: string
          last_error?: string | null
          refresh_token_encrypted: string
          replies_checked_at?: string | null
          scopes?: string[]
          updated_at?: string
          user_id: string
        }
        Update: {
          connected_at?: string
          firm_id?: string
          google_address?: string
          last_error?: string | null
          refresh_token_encrypted?: string
          replies_checked_at?: string | null
          scopes?: string[]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "google_connections_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
        ]
      }
      invitations: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          created_at: string
          created_by: string | null
          email: string
          expires_at: string
          firm_id: string
          id: string
          kind: string
          revoked_at: string | null
          student_id: string | null
          token_hash: string
        }
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          created_by?: string | null
          email: string
          expires_at?: string
          firm_id: string
          id?: string
          kind: string
          revoked_at?: string | null
          student_id?: string | null
          token_hash: string
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          created_by?: string | null
          email?: string
          expires_at?: string
          firm_id?: string
          id?: string
          kind?: string
          revoked_at?: string | null
          student_id?: string | null
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "invitations_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invitations_firm_id_student_id_fkey"
            columns: ["firm_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["firm_id", "id"]
          },
        ]
      }
      meeting_promises: {
        Row: {
          agreement_index: number | null
          at_seconds: number | null
          created_at: string
          created_by: string | null
          done_at: string | null
          dropped_reason: string | null
          due: string | null
          firm_id: string
          id: string
          link_kind: string | null
          meeting_id: string
          name: string | null
          parent_id: string | null
          status: string
          student_id: string
          task_id: string | null
          touched_at: string | null
          transcript_id: string | null
          updated_at: string
          what: string
          who: string
        }
        Insert: {
          agreement_index?: number | null
          at_seconds?: number | null
          created_at?: string
          created_by?: string | null
          done_at?: string | null
          dropped_reason?: string | null
          due?: string | null
          firm_id: string
          id?: string
          link_kind?: string | null
          meeting_id: string
          name?: string | null
          parent_id?: string | null
          status?: string
          student_id: string
          task_id?: string | null
          touched_at?: string | null
          transcript_id?: string | null
          updated_at?: string
          what: string
          who: string
        }
        Update: {
          agreement_index?: number | null
          at_seconds?: number | null
          created_at?: string
          created_by?: string | null
          done_at?: string | null
          dropped_reason?: string | null
          due?: string | null
          firm_id?: string
          id?: string
          link_kind?: string | null
          meeting_id?: string
          name?: string | null
          parent_id?: string | null
          status?: string
          student_id?: string
          task_id?: string | null
          touched_at?: string | null
          transcript_id?: string | null
          updated_at?: string
          what?: string
          who?: string
        }
        Relationships: [
          {
            foreignKeyName: "meeting_promises_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meeting_promises_firm_id_student_id_fkey"
            columns: ["firm_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["firm_id", "id"]
          },
          {
            foreignKeyName: "meeting_promises_firm_id_student_id_meeting_id_fkey"
            columns: ["firm_id", "student_id", "meeting_id"]
            isOneToOne: false
            referencedRelation: "meetings"
            referencedColumns: ["firm_id", "student_id", "id"]
          },
          {
            foreignKeyName: "meeting_promises_firm_id_transcript_id_fkey"
            columns: ["firm_id", "transcript_id"]
            isOneToOne: false
            referencedRelation: "meeting_transcripts"
            referencedColumns: ["firm_id", "id"]
          },
          {
            foreignKeyName: "meeting_promises_firm_id_student_id_parent_id_fkey"
            columns: ["firm_id", "student_id", "parent_id"]
            isOneToOne: false
            referencedRelation: "parents"
            referencedColumns: ["firm_id", "student_id", "id"]
          },
          {
            foreignKeyName: "meeting_promises_firm_id_student_id_task_id_fkey"
            columns: ["firm_id", "student_id", "task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["firm_id", "student_id", "id"]
          },
        ]
      }
      meeting_transcripts: {
        Row: {
          agreements: Json | null
          ai_units: number
          audio_seconds: number | null
          body: string | null
          capture: string | null
          condensed: string | null
          consent_ticked: boolean
          created_at: string
          created_by: string | null
          draft_error: string | null
          draft_status: string | null
          drafted_at: string | null
          error_code: string | null
          failed_at: string | null
          firm_id: string
          id: string
          language: string | null
          meeting_id: string
          parts: Json | null
          ready_at: string | null
          segments: Json | null
          source: string
          status: string
          student_id: string
        }
        Insert: {
          agreements?: Json | null
          ai_units?: number
          audio_seconds?: number | null
          body?: string | null
          capture?: string | null
          condensed?: string | null
          consent_ticked?: boolean
          created_at?: string
          created_by?: string | null
          draft_error?: string | null
          draft_status?: string | null
          drafted_at?: string | null
          error_code?: string | null
          failed_at?: string | null
          firm_id: string
          id?: string
          language?: string | null
          meeting_id: string
          parts?: Json | null
          ready_at?: string | null
          segments?: Json | null
          source: string
          status: string
          student_id: string
        }
        Update: {
          agreements?: Json | null
          ai_units?: number
          audio_seconds?: number | null
          body?: string | null
          capture?: string | null
          condensed?: string | null
          consent_ticked?: boolean
          created_at?: string
          created_by?: string | null
          draft_error?: string | null
          draft_status?: string | null
          drafted_at?: string | null
          error_code?: string | null
          failed_at?: string | null
          firm_id?: string
          id?: string
          language?: string | null
          meeting_id?: string
          parts?: Json | null
          ready_at?: string | null
          segments?: Json | null
          source?: string
          status?: string
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "meeting_transcripts_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meeting_transcripts_firm_id_meeting_id_fkey"
            columns: ["firm_id", "meeting_id"]
            isOneToOne: false
            referencedRelation: "meetings"
            referencedColumns: ["firm_id", "id"]
          },
          {
            foreignKeyName: "meeting_transcripts_firm_id_student_id_fkey"
            columns: ["firm_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["firm_id", "id"]
          },
        ]
      }
      meetings: {
        Row: {
          agenda: Json | null
          ai: Json | null
          counselor_id: string | null
          brief: Json | null
          created_at: string
          date: string
          duration_min: number
          firm_id: string
          google_event_id: string | null
          google_sync: string | null
          id: string
          location: string | null
          recap: Json | null
          seq: number
          status: string
          student_id: string
          time: string
          title: string
          transcript: string | null
          updated_at: string
          video_external_id: string | null
          video_link: string | null
          video_provider: string | null
        }
        Insert: {
          agenda?: Json | null
          ai?: Json | null
          counselor_id?: string | null
          brief?: Json | null
          created_at?: string
          date: string
          duration_min?: number
          firm_id: string
          google_event_id?: string | null
          google_sync?: string | null
          id?: string
          location?: string | null
          recap?: Json | null
          seq?: number
          status: string
          student_id: string
          time: string
          title: string
          transcript?: string | null
          updated_at?: string
          video_external_id?: string | null
          video_link?: string | null
          video_provider?: string | null
        }
        Update: {
          agenda?: Json | null
          ai?: Json | null
          counselor_id?: string | null
          brief?: Json | null
          created_at?: string
          date?: string
          duration_min?: number
          firm_id?: string
          google_event_id?: string | null
          google_sync?: string | null
          id?: string
          location?: string | null
          recap?: Json | null
          seq?: number
          status?: string
          student_id?: string
          time?: string
          title?: string
          transcript?: string | null
          updated_at?: string
          video_external_id?: string | null
          video_link?: string | null
          video_provider?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "meetings_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meetings_firm_id_student_id_fkey"
            columns: ["firm_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["firm_id", "id"]
          },
        ]
      }
      inbound_messages: {
        Row: {
          attachments: number
          body: string
          channel: string
          created_at: string
          firm_id: string
          from_address: string
          from_name: string | null
          gmail_message_id: string
          id: string
          outbox_id: string
          owner_user: string | null
          received_at: string
          seen_at: string | null
          student_id: string
        }
        Insert: {
          attachments?: number
          body: string
          channel?: string
          created_at?: string
          firm_id: string
          from_address: string
          from_name?: string | null
          gmail_message_id: string
          id?: string
          outbox_id: string
          owner_user?: string | null
          received_at: string
          seen_at?: string | null
          student_id: string
        }
        Update: {
          attachments?: number
          body?: string
          channel?: string
          created_at?: string
          firm_id?: string
          from_address?: string
          from_name?: string | null
          gmail_message_id?: string
          id?: string
          outbox_id?: string
          owner_user?: string | null
          received_at?: string
          seen_at?: string | null
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inbound_messages_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbound_messages_firm_id_student_id_fkey"
            columns: ["firm_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["firm_id", "id"]
          },
          {
            foreignKeyName: "inbound_messages_outbox_id_fkey"
            columns: ["outbox_id"]
            isOneToOne: false
            referencedRelation: "outbox"
            referencedColumns: ["id"]
          },
        ]
      }
      message_drafts: {
        Row: {
          approval: Json | null
          batch_id: string
          body: string
          channel: string
          created_at: string
          firm_id: string
          id: string
          kind: string
          language: string
          parent_id: string | null
          seq: number
          status: string
          student_id: string
          subject: string | null
          template_id: string | null
          to_kind: string
          to_name: string
          untranslated: boolean
          updated_at: string
        }
        Insert: {
          approval?: Json | null
          batch_id: string
          body: string
          channel: string
          created_at?: string
          firm_id: string
          id?: string
          kind: string
          language: string
          parent_id?: string | null
          seq?: number
          status?: string
          student_id: string
          subject?: string | null
          template_id?: string | null
          to_kind: string
          to_name: string
          untranslated?: boolean
          updated_at?: string
        }
        Update: {
          approval?: Json | null
          batch_id?: string
          body?: string
          channel?: string
          created_at?: string
          firm_id?: string
          id?: string
          kind?: string
          language?: string
          parent_id?: string | null
          seq?: number
          status?: string
          student_id?: string
          subject?: string | null
          template_id?: string | null
          to_kind?: string
          to_name?: string
          untranslated?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_drafts_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_drafts_firm_id_student_id_fkey"
            columns: ["firm_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["firm_id", "id"]
          },
          {
            foreignKeyName: "message_drafts_firm_id_template_id_fkey"
            columns: ["firm_id", "template_id"]
            isOneToOne: false
            referencedRelation: "templates"
            referencedColumns: ["firm_id", "id"]
          },
        ]
      }
      observations: {
        Row: {
          created_at: string
          decided_at: string | null
          fact: Json
          firm_id: string
          id: string
          key: string
          kind: string
          snooze_until: string | null
          status: string
          student_id: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          decided_at?: string | null
          fact?: Json
          firm_id: string
          id?: string
          key: string
          kind: string
          snooze_until?: string | null
          status?: string
          student_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          decided_at?: string | null
          fact?: Json
          firm_id?: string
          id?: string
          key?: string
          kind?: string
          snooze_until?: string | null
          status?: string
          student_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "observations_firm_id_user_id_fkey"
            columns: ["firm_id", "user_id"]
            isOneToOne: false
            referencedRelation: "firm_members"
            referencedColumns: ["firm_id", "user_id"]
          },
          {
            foreignKeyName: "observations_firm_id_student_id_fkey"
            columns: ["firm_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["firm_id", "id"]
          },
        ]
      }
      outbox: {
        Row: {
          approval: Json | null
          approved_at: string | null
          approved_by: string | null
          body: string
          body_en: string | null
          channel: string
          created_at: string
          dedupe_key: string | null
          delivery_detail: string | null
          error: string | null
          firm_id: string
          gmail_thread_id: string | null
          id: string
          kind: string
          language: string
          meeting_id: string | null
          note: string | null
          parent_id: string | null
          provider_message_id: string | null
          send_after: string
          sent_at: string
          seq: number
          status: string
          student_id: string
          task_id: string | null
          to_kind: string
          to_name: string
          to_address_hash: string | null
          trigger: string
          updated_at: string
        }
        Insert: {
          approval?: Json | null
          approved_at?: string | null
          approved_by?: string | null
          body: string
          body_en?: string | null
          channel: string
          created_at?: string
          dedupe_key?: string | null
          delivery_detail?: string | null
          error?: string | null
          firm_id: string
          gmail_thread_id?: string | null
          id?: string
          kind: string
          language: string
          meeting_id?: string | null
          note?: string | null
          parent_id?: string | null
          provider_message_id?: string | null
          send_after: string
          sent_at?: string
          seq?: number
          status?: string
          student_id: string
          task_id?: string | null
          to_kind: string
          to_name: string
          to_address_hash?: string | null
          trigger: string
          updated_at?: string
        }
        Update: {
          approval?: Json | null
          approved_at?: string | null
          approved_by?: string | null
          body?: string
          body_en?: string | null
          channel?: string
          created_at?: string
          dedupe_key?: string | null
          delivery_detail?: string | null
          error?: string | null
          firm_id?: string
          gmail_thread_id?: string | null
          id?: string
          kind?: string
          language?: string
          meeting_id?: string | null
          note?: string | null
          parent_id?: string | null
          provider_message_id?: string | null
          send_after?: string
          sent_at?: string
          seq?: number
          status?: string
          student_id?: string
          task_id?: string | null
          to_kind?: string
          to_name?: string
          to_address_hash?: string | null
          trigger?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "outbox_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outbox_firm_id_student_id_fkey"
            columns: ["firm_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["firm_id", "id"]
          },
          {
            foreignKeyName: "outbox_meeting_in_firm"
            columns: ["firm_id", "meeting_id"]
            isOneToOne: false
            referencedRelation: "meetings"
            referencedColumns: ["firm_id", "id"]
          },
        ]
      }
      parents: {
        Row: {
          channel: string
          created_at: string
          email: string | null
          firm_id: string
          id: string
          is_primary: boolean
          language: string
          line_id: string | null
          local_name: string | null
          name: string
          note: string | null
          phone: string | null
          relationship: string
          seq: number
          student_id: string
          updated_at: string
          wechat_id: string | null
        }
        Insert: {
          channel: string
          created_at?: string
          email?: string | null
          firm_id: string
          id?: string
          is_primary?: boolean
          language: string
          line_id?: string | null
          local_name?: string | null
          name: string
          note?: string | null
          phone?: string | null
          relationship: string
          seq?: number
          student_id: string
          updated_at?: string
          wechat_id?: string | null
        }
        Update: {
          channel?: string
          created_at?: string
          email?: string | null
          firm_id?: string
          id?: string
          is_primary?: boolean
          language?: string
          line_id?: string | null
          local_name?: string | null
          name?: string
          note?: string | null
          phone?: string | null
          relationship?: string
          seq?: number
          student_id?: string
          updated_at?: string
          wechat_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "parents_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parents_firm_id_student_id_fkey"
            columns: ["firm_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["firm_id", "id"]
          },
        ]
      }
      personal_notes: {
        Row: {
          approval: Json
          created_at: string
          event_date: string | null
          event_date_approx: boolean
          firm_id: string
          id: string
          meeting_id: string | null
          seq: number
          source: string
          student_id: string
          text: string
          updated_at: string
          uses: Json
        }
        Insert: {
          approval: Json
          created_at?: string
          event_date?: string | null
          event_date_approx?: boolean
          firm_id: string
          id?: string
          meeting_id?: string | null
          seq?: number
          source: string
          student_id: string
          text: string
          updated_at?: string
          uses?: Json
        }
        Update: {
          approval?: Json
          created_at?: string
          event_date?: string | null
          event_date_approx?: boolean
          firm_id?: string
          id?: string
          meeting_id?: string | null
          seq?: number
          source?: string
          student_id?: string
          text?: string
          updated_at?: string
          uses?: Json
        }
        Relationships: [
          {
            foreignKeyName: "personal_notes_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "personal_notes_firm_id_student_id_fkey"
            columns: ["firm_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["firm_id", "id"]
          },
          {
            foreignKeyName: "personal_notes_meeting_id_fkey"
            columns: ["meeting_id"]
            isOneToOne: false
            referencedRelation: "meetings"
            referencedColumns: ["id"]
          },
        ]
      }
      phone_devices: {
        Row: {
          counselor_id: string
          created_at: string
          firm_id: string
          first_seen_at: string | null
          id: string
          key_expires_at: string
          key_hash: string
          label: string
          last_seen_at: string | null
          last_wake_at: string | null
          notice_shown_at: string | null
          own_phone: string | null
          platform: string
          revoked_at: string | null
          wake_email: string
        }
        Insert: {
          counselor_id: string
          created_at?: string
          firm_id: string
          first_seen_at?: string | null
          id?: string
          key_expires_at: string
          key_hash: string
          label: string
          last_seen_at?: string | null
          last_wake_at?: string | null
          notice_shown_at?: string | null
          own_phone?: string | null
          platform?: string
          revoked_at?: string | null
          wake_email: string
        }
        Update: {
          counselor_id?: string
          created_at?: string
          firm_id?: string
          first_seen_at?: string | null
          id?: string
          key_expires_at?: string
          key_hash?: string
          label?: string
          last_seen_at?: string | null
          last_wake_at?: string | null
          notice_shown_at?: string | null
          own_phone?: string | null
          platform?: string
          revoked_at?: string | null
          wake_email?: string
        }
        Relationships: [
          {
            foreignKeyName: "phone_devices_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
        ]
      }
      phone_job_events: {
        Row: {
          actor: string
          actor_id: string | null
          at: string
          from_status: string | null
          id: string
          job_id: string
          late: boolean
          to_status: string
        }
        Insert: {
          actor: string
          actor_id?: string | null
          at?: string
          from_status?: string | null
          id?: string
          job_id: string
          late?: boolean
          to_status: string
        }
        Update: {
          actor?: string
          actor_id?: string | null
          at?: string
          from_status?: string | null
          id?: string
          job_id?: string
          late?: boolean
          to_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "phone_job_events_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "phone_send_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      phone_send_jobs: {
        Row: {
          body: string | null
          claim_id: string | null
          claimed_at: string | null
          created_at: string
          device_id: string
          error: string | null
          expires_at: string
          id: string
          lease_expires_at: string | null
          outbox_id: string | null
          reported_at: string | null
          status: string
          to_phone: string
        }
        Insert: {
          body?: string | null
          claim_id?: string | null
          claimed_at?: string | null
          created_at?: string
          device_id: string
          error?: string | null
          expires_at?: string
          id?: string
          lease_expires_at?: string | null
          outbox_id?: string | null
          reported_at?: string | null
          status?: string
          to_phone: string
        }
        Update: {
          body?: string | null
          claim_id?: string | null
          claimed_at?: string | null
          created_at?: string
          device_id?: string
          error?: string | null
          expires_at?: string
          id?: string
          lease_expires_at?: string | null
          outbox_id?: string | null
          reported_at?: string | null
          status?: string
          to_phone?: string
        }
        Relationships: [
          {
            foreignKeyName: "phone_send_jobs_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "phone_devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "phone_send_jobs_outbox_id_fkey"
            columns: ["outbox_id"]
            isOneToOne: true
            referencedRelation: "outbox"
            referencedColumns: ["id"]
          },
        ]
      }
      phone_setup_codes: {
        Row: {
          code_hash: string
          counselor_id: string
          created_at: string
          expires_at: string
          firm_id: string
          id: string
          label: string
          notice_shown: boolean
          used_at: string | null
        }
        Insert: {
          code_hash: string
          counselor_id: string
          created_at?: string
          expires_at: string
          firm_id: string
          id?: string
          label: string
          notice_shown?: boolean
          used_at?: string | null
        }
        Update: {
          code_hash?: string
          counselor_id?: string
          created_at?: string
          expires_at?: string
          firm_id?: string
          id?: string
          label?: string
          notice_shown?: boolean
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "phone_setup_codes_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_limits: {
        Row: { hits: number; key: string; window_start: string }
        Insert: { hits?: number; key: string; window_start: string }
        Update: { hits?: number; key?: string; window_start?: string }
        Relationships: []
      }
      recordings_to_remove: {
        Row: { firm_id: string; id: number; noted_at: string; prefix: string }
        Insert: { firm_id: string; id?: number; noted_at?: string; prefix: string }
        Update: { firm_id?: string; id?: number; noted_at?: string; prefix?: string }
        Relationships: []
      }
      reminder_rules: {
        Row: {
          created_at: string
          days: number
          firm_id: string
          id: string
          mode: string
          rule: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          days: number
          firm_id: string
          id?: string
          mode: string
          rule: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          days?: number
          firm_id?: string
          id?: string
          mode?: string
          rule?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reminder_rules_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
        ]
      }
      reminder_edits: {
        Row: {
          body: Json
          edited_at: string
          edited_by: string | null
          firm_id: string
          reminder_key: string
          rule_text_hash: string
        }
        Insert: {
          body: Json
          edited_at?: string
          edited_by?: string | null
          firm_id: string
          reminder_key: string
          rule_text_hash: string
        }
        Update: {
          body?: Json
          edited_at?: string
          edited_by?: string | null
          firm_id?: string
          reminder_key?: string
          rule_text_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "reminder_edits_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
        ]
      }
      reminder_skips: {
        Row: {
          dedupe_key: string
          firm_id: string
          id: string
          skipped_at: string
          skipped_by: string | null
          until: string | null
        }
        Insert: {
          dedupe_key: string
          firm_id: string
          id?: string
          skipped_at?: string
          skipped_by?: string | null
          until?: string | null
        }
        Update: {
          dedupe_key?: string
          firm_id?: string
          id?: string
          skipped_at?: string
          skipped_by?: string | null
          until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "reminder_skips_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
        ]
      }
      reports: {
        Row: {
          approval: Json | null
          body_en: string
          body_local: string | null
          channel: string
          created_at: string
          created_on: string
          facts: Json | null
          firm_id: string
          id: string
          language: string
          meeting_id: string | null
          parent_id: string
          sent_on: string | null
          seq: number
          source: Json | null
          status: string
          student_id: string
          subject: string
          updated_at: string
        }
        Insert: {
          approval?: Json | null
          body_en: string
          body_local?: string | null
          channel: string
          created_at?: string
          created_on?: string
          facts?: Json | null
          firm_id: string
          id?: string
          language: string
          meeting_id?: string | null
          parent_id: string
          sent_on?: string | null
          seq?: number
          source?: Json | null
          status: string
          student_id: string
          subject: string
          updated_at?: string
        }
        Update: {
          approval?: Json | null
          body_en?: string
          body_local?: string | null
          channel?: string
          created_at?: string
          created_on?: string
          facts?: Json | null
          firm_id?: string
          id?: string
          language?: string
          meeting_id?: string | null
          parent_id?: string
          sent_on?: string | null
          seq?: number
          source?: Json | null
          status?: string
          student_id?: string
          subject?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reports_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_firm_id_student_id_fkey"
            columns: ["firm_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["firm_id", "id"]
          },
          {
            foreignKeyName: "reports_meeting_id_fkey"
            columns: ["meeting_id"]
            isOneToOne: false
            referencedRelation: "meetings"
            referencedColumns: ["id"]
          },
        ]
      }
      stored_files_to_remove: {
        Row: { firm_id: string; id: number; noted_at: string; path: string }
        Insert: { firm_id: string; id?: number; noted_at?: string; path: string }
        Update: { firm_id?: string; id?: number; noted_at?: string; path?: string }
        Relationships: []
      }
      student_account_consents: {
        Row: {
          at: string
          by_user: string
          firm_id: string
          id: string
          invitation_id: string | null
          kind: string
          student_id: string
          wording_version: string
        }
        Insert: {
          at?: string
          by_user: string
          firm_id: string
          id?: string
          invitation_id?: string | null
          kind: string
          student_id: string
          wording_version: string
        }
        Update: {
          at?: string
          by_user?: string
          firm_id?: string
          id?: string
          invitation_id?: string | null
          kind?: string
          student_id?: string
          wording_version?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_account_consents_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
        ]
      }
      student_accounts: {
        Row: {
          created_at: string
          disabled_at: string | null
          disabled_by: string | null
          firm_id: string
          invitation_id: string | null
          student_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          disabled_at?: string | null
          disabled_by?: string | null
          firm_id: string
          invitation_id?: string | null
          student_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          disabled_at?: string | null
          disabled_by?: string | null
          firm_id?: string
          invitation_id?: string | null
          student_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_accounts_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_accounts_firm_id_student_id_fkey"
            columns: ["firm_id", "student_id"]
            isOneToOne: true
            referencedRelation: "students"
            referencedColumns: ["firm_id", "id"]
          },
          {
            foreignKeyName: "student_accounts_invitation_id_fkey"
            columns: ["invitation_id"]
            isOneToOne: false
            referencedRelation: "invitations"
            referencedColumns: ["id"]
          },
        ]
      }
      student_drive_folders: {
        Row: {
          created_at: string
          drive_folder_id: string
          drive_url: string | null
          firm_id: string
          folder_name: string
          id: string
          last_error: string | null
          last_synced_at: string | null
          lease_until: string | null
          linked_by: string | null
          missing_file_ids: string[]
          progress_done: number
          progress_total: number
          removed_here_count: number
          skipped: Json
          status: string
          student_id: string
          sync_state: Json
          updated_at: string
        }
        Insert: {
          created_at?: string
          drive_folder_id: string
          drive_url?: string | null
          firm_id: string
          folder_name: string
          id?: string
          last_error?: string | null
          last_synced_at?: string | null
          lease_until?: string | null
          linked_by?: string | null
          missing_file_ids?: string[]
          progress_done?: number
          progress_total?: number
          removed_here_count?: number
          skipped?: Json
          status?: string
          student_id: string
          sync_state?: Json
          updated_at?: string
        }
        Update: {
          created_at?: string
          drive_folder_id?: string
          drive_url?: string | null
          firm_id?: string
          folder_name?: string
          id?: string
          last_error?: string | null
          last_synced_at?: string | null
          lease_until?: string | null
          linked_by?: string | null
          missing_file_ids?: string[]
          progress_done?: number
          progress_total?: number
          removed_here_count?: number
          skipped?: Json
          status?: string
          student_id?: string
          sync_state?: Json
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_drive_folders_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_drive_folders_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      student_links: {
        Row: {
          created_at: string
          created_by: string | null
          expires_at: string
          firm_id: string
          id: string
          revoked_at: string | null
          student_id: string
          token_hash: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          expires_at?: string
          firm_id: string
          id?: string
          revoked_at?: string | null
          student_id: string
          token_hash: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          expires_at?: string
          firm_id?: string
          id?: string
          revoked_at?: string | null
          student_id?: string
          token_hash?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_links_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_links_firm_id_student_id_fkey"
            columns: ["firm_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["firm_id", "id"]
          },
        ]
      }
      student_messages: {
        Row: {
          author_kind: string
          author_user: string | null
          body: string
          created_at: string
          firm_id: string
          id: string
          proposal_id: string | null
          read_by_firm_at: string | null
          read_by_student_at: string | null
          student_id: string
        }
        Insert: {
          author_kind: string
          author_user?: string | null
          body: string
          created_at?: string
          firm_id: string
          id?: string
          proposal_id?: string | null
          read_by_firm_at?: string | null
          read_by_student_at?: string | null
          student_id: string
        }
        Update: {
          author_kind?: string
          author_user?: string | null
          body?: string
          created_at?: string
          firm_id?: string
          id?: string
          proposal_id?: string | null
          read_by_firm_at?: string | null
          read_by_student_at?: string | null
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_messages_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_messages_firm_id_student_id_fkey"
            columns: ["firm_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["firm_id", "id"]
          },
        ]
      }
      students: {
        Row: {
          activities: Json
          archived: boolean
          city: string
          counselor_notes: string
          created_at: string
          email: string | null
          firm_id: string
          first_name: string
          gpa: number | null
          gpa_weighted: number | null
          grad_year: number
          id: string
          interests: Json
          language: string
          recording_consent_at: string | null
          recording_consent_by: string | null
          recording_consent_method: string | null
          recording_consent_parent_id: string | null
          recording_consent_party: string | null
          recording_opt_out: boolean
          last_name: string
          local_name: string | null
          majors: Json
          onboarded_on: string
          parent_copy: string
          phone: string | null
          preferred_channel: string | null
          report_settings: Json
          school: string
          seq: number
          tests: Json
          updated_at: string
          weekly_text: boolean
        }
        Insert: {
          activities?: Json
          archived?: boolean
          city?: string
          counselor_notes?: string
          created_at?: string
          email?: string | null
          firm_id: string
          first_name: string
          gpa?: number | null
          gpa_weighted?: number | null
          grad_year: number
          id?: string
          interests?: Json
          language?: string
          recording_consent_at?: string | null
          recording_consent_by?: string | null
          recording_consent_method?: string | null
          recording_consent_parent_id?: string | null
          recording_consent_party?: string | null
          recording_opt_out?: boolean
          last_name: string
          local_name?: string | null
          majors?: Json
          onboarded_on?: string
          parent_copy?: string
          phone?: string | null
          preferred_channel?: string | null
          report_settings?: Json
          school?: string
          seq?: number
          tests?: Json
          updated_at?: string
          weekly_text?: boolean
        }
        Update: {
          activities?: Json
          archived?: boolean
          city?: string
          counselor_notes?: string
          created_at?: string
          email?: string | null
          firm_id?: string
          first_name?: string
          gpa?: number | null
          gpa_weighted?: number | null
          grad_year?: number
          id?: string
          interests?: Json
          language?: string
          recording_consent_at?: string | null
          recording_consent_by?: string | null
          recording_consent_method?: string | null
          recording_consent_parent_id?: string | null
          recording_consent_party?: string | null
          recording_opt_out?: boolean
          last_name?: string
          local_name?: string | null
          majors?: Json
          onboarded_on?: string
          parent_copy?: string
          phone?: string | null
          preferred_channel?: string | null
          report_settings?: Json
          school?: string
          seq?: number
          tests?: Json
          updated_at?: string
          weekly_text?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "students_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          essay_id: string | null
          approval: Json | null
          attachments: Json
          category: string
          completed_by: string | null
          completed_on: string | null
          created_at: string
          created_on: string
          detail: string | null
          due_date: string
          expects_document: string | null
          firm_id: string
          id: string
          meeting_id: string | null
          owner: string
          owner_parent_id: string | null
          progress_note: string | null
          seq: number
          source: string
          status: string
          student_id: string
          template_id: string | null
          title: string
          updated_at: string
        }
        Insert: {
          essay_id?: string | null
          approval?: Json | null
          attachments?: Json
          category: string
          completed_by?: string | null
          completed_on?: string | null
          created_at?: string
          created_on?: string
          detail?: string | null
          due_date: string
          expects_document?: string | null
          firm_id: string
          id?: string
          meeting_id?: string | null
          owner: string
          owner_parent_id?: string | null
          progress_note?: string | null
          seq?: number
          source: string
          status: string
          student_id: string
          template_id?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          essay_id?: string | null
          approval?: Json | null
          attachments?: Json
          category?: string
          completed_by?: string | null
          completed_on?: string | null
          created_at?: string
          created_on?: string
          detail?: string | null
          due_date?: string
          expects_document?: string | null
          firm_id?: string
          id?: string
          meeting_id?: string | null
          owner?: string
          owner_parent_id?: string | null
          progress_note?: string | null
          seq?: number
          source?: string
          status?: string
          student_id?: string
          template_id?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_firm_id_student_id_fkey"
            columns: ["firm_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["firm_id", "id"]
          },
          {
            foreignKeyName: "tasks_meeting_id_fkey"
            columns: ["meeting_id"]
            isOneToOne: false
            referencedRelation: "meetings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_owner_parent_id_fkey"
            columns: ["owner_parent_id"]
            isOneToOne: false
            referencedRelation: "parents"
            referencedColumns: ["id"]
          },
        ]
      }
      templates: {
        Row: {
          archived: boolean
          content: Json
          created_at: string
          created_by: string | null
          firm_id: string
          id: string
          kind: string
          name: string
          seq: number
          updated_at: string
        }
        Insert: {
          archived?: boolean
          content: Json
          created_at?: string
          created_by?: string | null
          firm_id: string
          id?: string
          kind: string
          name: string
          seq?: number
          updated_at?: string
        }
        Update: {
          archived?: boolean
          content?: Json
          created_at?: string
          created_by?: string | null
          firm_id?: string
          id?: string
          kind?: string
          name?: string
          seq?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "templates_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
        ]
      }
      weekly_texts: {
        Row: {
          approval: Json | null
          body: string
          created_at: string
          facts: Json | null
          firm_id: string
          id: string
          lead: Json | null
          parent_copy: Json | null
          sent_via: string | null
          seq: number
          source: Json | null
          status: string
          student_id: string
          updated_at: string
          used_note: Json | null
          week_start: string
        }
        Insert: {
          approval?: Json | null
          body?: string
          created_at?: string
          facts?: Json | null
          firm_id: string
          id?: string
          lead?: Json | null
          parent_copy?: Json | null
          sent_via?: string | null
          seq?: number
          source?: Json | null
          status: string
          student_id: string
          updated_at?: string
          used_note?: Json | null
          week_start: string
        }
        Update: {
          approval?: Json | null
          body?: string
          created_at?: string
          facts?: Json | null
          firm_id?: string
          id?: string
          lead?: Json | null
          parent_copy?: Json | null
          sent_via?: string | null
          seq?: number
          source?: Json | null
          status?: string
          student_id?: string
          updated_at?: string
          used_note?: Json | null
          week_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "weekly_texts_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "weekly_texts_firm_id_student_id_fkey"
            columns: ["firm_id", "student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["firm_id", "id"]
          },
        ]
      }
      zoom_connections: {
        Row: {
          connected_at: string
          firm_id: string
          last_error: string | null
          refresh_token_encrypted: string
          scopes: string[]
          updated_at: string
          user_id: string
        }
        Insert: {
          connected_at?: string
          firm_id: string
          last_error?: string | null
          refresh_token_encrypted: string
          scopes?: string[]
          updated_at?: string
          user_id: string
        }
        Update: {
          connected_at?: string
          firm_id?: string
          last_error?: string | null
          refresh_token_encrypted?: string
          scopes?: string[]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "zoom_connections_firm_id_user_id_fkey"
            columns: ["firm_id", "user_id"]
            isOneToOne: false
            referencedRelation: "firm_members"
            referencedColumns: ["firm_id", "user_id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      delete_firm: { Args: { confirm_name: string }; Returns: undefined }
      accept_counselor_invitation: {
        Args: { display_name: string; hash: string; person: string }
        Returns: Json
      }
      accept_student_invitation: {
        Args: { age_version: string; hash: string; person: string }
        Returns: Json
      }
      add_essay_version: {
        Args: { p_body: string; p_document: string; p_expected: string | null; p_id: string | null; p_source: string; p_word_count: number }
        Returns: Json
      }
      add_draft_to_college_list: { Args: { draft: string }; Returns: number }
      apply_changes: {
        Args: { changes: Json; firm: string }
        Returns: undefined
      }
      cancel_message: { Args: { id: string }; Returns: Json }
      claim_phone_send_job: {
        Args: { device: string }
        Returns: {
          body: string | null
          claim_id: string | null
          claimed_at: string | null
          created_at: string
          device_id: string
          error: string | null
          expires_at: string
          id: string
          lease_expires_at: string | null
          outbox_id: string | null
          reported_at: string | null
          status: string
          to_phone: string
        }[]
        SetofOptions: {
          from: "*"
          to: "phone_send_jobs"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      create_firm: {
        Args: { display_name: string; name: string }
        Returns: string
      }
      decide_agent_proposal: {
        Args: { decision: string; proposal: string }
        Returns: boolean
      }
      document_is_owner_only: {
        Args: {
          file_status: string
          kind: string
          storage_path: string
          type_id: string
        }
        Returns: boolean
      }
      document_is_readable: { Args: { document: string }; Returns: boolean }
      document_type_is_open: { Args: { type: string }; Returns: boolean }
      edit_agent_proposal: {
        Args: { payload: Json; proposal: string }
        Returns: boolean
      }
      file_document: {
        Args: {
          action?: string
          document: string
          library?: string
          school_year?: string
          student?: string
          title: string
          type: string
        }
        Returns: undefined
      }
      document_is_others_mine: { Args: { library: string; uploaded_by_user: string }; Returns: boolean }
      file_link: { Args: { p_document: string; p_type: string; p_title: string; p_student?: string; p_library?: string }; Returns: undefined }
      move_document: { Args: { p_document: string; p_type: string }; Returns: undefined }
      set_document_library: { Args: { p_document: string; p_library: string }; Returns: undefined }
      is_firm_member: { Args: { firm: string }; Returns: boolean }
      is_firm_owner: { Args: { firm: string }; Returns: boolean }
      log_meeting_drafts_ready: { Args: { meeting: string }; Returns: Json }
      mark_reply_seen: { Args: { reply: string }; Returns: undefined }
      mark_student_messages_read: { Args: { p_student: string }; Returns: number }
      add_essay_version_rich: { Args: { p_id: string | null; p_document: string; p_body: string; p_body_rich: Json | null; p_word_count: number; p_source: string; p_expected: string | null }; Returns: Json }
      name_essay_version: { Args: { p_version: string; p_name: string | null }; Returns: string | null }
      mark_essay_seen: { Args: { p_document: string; p_version: string | null }; Returns: string }
      set_document_shared: { Args: { p_document: string; p_shared: boolean }; Returns: boolean }
      set_essay_comment_resolved: { Args: { p_comment: string; p_resolved: boolean }; Returns: string | null }
      set_recording_consent: {
        Args: { p_student: string; p_method: string | null; p_at: string | null; p_opt_out: boolean; p_party: string | null; p_parent: string | null }
        Returns: Json
      }
      ready_transcript: {
        Args: { p_transcript: string; p_body: string; p_segments: Json | null; p_language: string | null; p_seconds: number | null }
        Returns: string
      }
      owner_only_file_count: {
        Args: { firm: string; students?: string[] }
        Returns: number
      }
      path_uuid: { Args: { path: string; segment: number }; Returns: string }
      queue_message: { Args: { payload: Json; p_meeting_id?: string }; Returns: Json }
      record_touches: { Args: { touches: Json }; Returns: number }
      add_transcript_ai_units: {
        Args: { p_transcript: string; p_units: number }
        Returns: number | null
      }
      claim_meeting: {
        Args: { p_meeting: string }
        Returns: Json
      }
      set_promise_status: {
        Args: { p_promise: string; p_status: string; p_reason?: string | null }
        Returns: Json
      }
      link_promise: {
        Args: { p_promise: string; p_task: string; p_kind: string }
        Returns: Json
      }
      unlink_promise: {
        Args: { p_promise: string }
        Returns: Json
      }
      transcript_ai_units_week: {
        Args: { p_firm: string }
        Returns: Json
      }
      save_transcript_drafts: {
        Args: { p_transcript: string; p_meeting_updated_at: string | null; p_ai: Json | null; p_recap: Json | null; p_agreements: Json | null; p_complete_meeting: boolean }
        Returns: Json
      }
      save_changes: {
        Args: { firm: string; changes: Json; messages?: Json }
        Returns: Json
      }
      take_rate_limit: {
        Args: { max_hits: number; rate_key: string; window_seconds: number }
        Returns: boolean
      }
      reserve_agent_call: {
        Args: { day_limit: number; firm: string }
        Returns: boolean
      }
      invite_counselor: {
        Args: { email: string; replace?: string; token_hash: string }
        Returns: Json
      }
      invite_student: {
        Args: {
          consent_version?: string
          email: string
          replace?: string
          student: string
          token_hash: string
        }
        Returns: Json
      }
      leave_firm: { Args: never; Returns: Json }
      member_removal_summary: { Args: { member: string }; Returns: Json }
      remove_member: { Args: { member: string }; Returns: Json }
      record_export: { Args: { student?: string }; Returns: undefined }
      rename_self: { Args: { display_name: string }; Returns: undefined }
      revoke_invitation: { Args: { invitation: string }; Returns: undefined }
      set_member_role: {
        Args: { member: string; new_role: string }
        Returns: undefined
      }
      set_student_account_disabled: {
        Args: { disabled: boolean; student: string }
        Returns: undefined
      }
      transcript_agreements_valid: { Args: { p: Json }; Returns: boolean }
      student_grade: {
        Args: { grad_year: number; on_day?: string }
        Returns: number
      }
      seed_document_types: { Args: { firm: string }; Returns: undefined }
      student_link_write: {
        Args: {
          p_activity: string
          p_document?: Json
          p_firm: string
          p_patch: Json
          p_student: string
          p_task: string
        }
        Returns: undefined
      }
    }
    Enums: {
      [_ in never]: never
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
    Enums: {},
  },
} as const
