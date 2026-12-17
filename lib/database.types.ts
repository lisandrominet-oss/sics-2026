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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      app_settings: {
        Row: {
          key: string
          value: Json
        }
        Insert: {
          key: string
          value: Json
        }
        Update: {
          key?: string
          value?: Json
        }
        Relationships: []
      }
      contract_alerts: {
        Row: {
          attended_at: string
          attended_by: string | null
          kind: string
          target_id: string
        }
        Insert: {
          attended_at?: string
          attended_by?: string | null
          kind: string
          target_id: string
        }
        Update: {
          attended_at?: string
          attended_by?: string | null
          kind?: string
          target_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "contract_alerts_attended_by_fkey"
            columns: ["attended_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      contract_documents: {
        Row: {
          contract_id: string | null
          created_at: string
          doc_type: Database["public"]["Enums"]["contract_document_type"]
          expires_at: string | null
          file_name: string
          id: string
          installment_id: string | null
          provider_id: string | null
          storage_path: string
          uploaded_by: string | null
        }
        Insert: {
          contract_id?: string | null
          created_at?: string
          doc_type: Database["public"]["Enums"]["contract_document_type"]
          expires_at?: string | null
          file_name: string
          id?: string
          installment_id?: string | null
          provider_id?: string | null
          storage_path: string
          uploaded_by?: string | null
        }
        Update: {
          contract_id?: string | null
          created_at?: string
          doc_type?: Database["public"]["Enums"]["contract_document_type"]
          expires_at?: string | null
          file_name?: string
          id?: string
          installment_id?: string | null
          provider_id?: string | null
          storage_path?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "contract_documents_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: false
            referencedRelation: "contracts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_documents_installment_id_fkey"
            columns: ["installment_id"]
            isOneToOne: false
            referencedRelation: "contract_installments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_documents_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "providers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_documents_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      contract_events: {
        Row: {
          actor_id: string | null
          contract_id: string
          created_at: string
          event_type: string
          id: string
          new_value: Json | null
          note: string | null
          old_value: Json | null
        }
        Insert: {
          actor_id?: string | null
          contract_id: string
          created_at?: string
          event_type: string
          id?: string
          new_value?: Json | null
          note?: string | null
          old_value?: Json | null
        }
        Update: {
          actor_id?: string | null
          contract_id?: string
          created_at?: string
          event_type?: string
          id?: string
          new_value?: Json | null
          note?: string | null
          old_value?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "contract_events_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_events_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: false
            referencedRelation: "contracts"
            referencedColumns: ["id"]
          },
        ]
      }
      contract_installments: {
        Row: {
          contract_id: string
          created_at: string
          difference_accepted_amount: number | null
          difference_accepted_at: string | null
          difference_accepted_by: string | null
          difference_accepted_note: string | null
          id: string
          period_end: string
          period_start: string
          status: Database["public"]["Enums"]["contract_installment_status"]
        }
        Insert: {
          contract_id: string
          created_at?: string
          difference_accepted_amount?: number | null
          difference_accepted_at?: string | null
          difference_accepted_by?: string | null
          difference_accepted_note?: string | null
          id?: string
          period_end: string
          period_start: string
          status?: Database["public"]["Enums"]["contract_installment_status"]
        }
        Update: {
          contract_id?: string
          created_at?: string
          difference_accepted_amount?: number | null
          difference_accepted_at?: string | null
          difference_accepted_by?: string | null
          difference_accepted_note?: string | null
          id?: string
          period_end?: string
          period_start?: string
          status?: Database["public"]["Enums"]["contract_installment_status"]
        }
        Relationships: [
          {
            foreignKeyName: "contract_installments_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: false
            referencedRelation: "contracts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_installments_difference_accepted_by_fkey"
            columns: ["difference_accepted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      contract_item_rates: {
        Row: {
          created_at: string
          created_by: string | null
          excess_rule: string
          id: string
          included_hours: number | null
          item_id: string
          monthly_rate_usd: number
          note: string | null
          overage_rate_usd: number | null
          valid_from: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          excess_rule?: string
          id?: string
          included_hours?: number | null
          item_id: string
          monthly_rate_usd: number
          note?: string | null
          overage_rate_usd?: number | null
          valid_from: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          excess_rule?: string
          id?: string
          included_hours?: number | null
          item_id?: string
          monthly_rate_usd?: number
          note?: string | null
          overage_rate_usd?: number | null
          valid_from?: string
        }
        Relationships: [
          {
            foreignKeyName: "contract_item_rates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_item_rates_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "contract_items"
            referencedColumns: ["id"]
          },
        ]
      }
      contract_items: {
        Row: {
          chassis_number: string | null
          contract_id: string
          created_at: string
          description: string
          domain: string | null
          engine_number: string | null
          id: string
          identifier: string | null
          internal_number: string | null
          type: Database["public"]["Enums"]["contract_item_type"]
        }
        Insert: {
          chassis_number?: string | null
          contract_id: string
          created_at?: string
          description: string
          domain?: string | null
          engine_number?: string | null
          id?: string
          identifier?: string | null
          internal_number?: string | null
          type: Database["public"]["Enums"]["contract_item_type"]
        }
        Update: {
          chassis_number?: string | null
          contract_id?: string
          created_at?: string
          description?: string
          domain?: string | null
          engine_number?: string | null
          id?: string
          identifier?: string | null
          internal_number?: string | null
          type?: Database["public"]["Enums"]["contract_item_type"]
        }
        Relationships: [
          {
            foreignKeyName: "contract_items_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: false
            referencedRelation: "contracts"
            referencedColumns: ["id"]
          },
        ]
      }
      contract_usage: {
        Row: {
          created_at: string
          created_by: string | null
          hours: number
          id: string
          item_id: string
          manual_expected_usd: number | null
          manual_note: string | null
          period_end: string
          period_start: string
          report_file_name: string | null
          report_storage_path: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          hours: number
          id?: string
          item_id: string
          manual_expected_usd?: number | null
          manual_note?: string | null
          period_end: string
          period_start: string
          report_file_name?: string | null
          report_storage_path?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          hours?: number
          id?: string
          item_id?: string
          manual_expected_usd?: number | null
          manual_note?: string | null
          period_end?: string
          period_start?: string
          report_file_name?: string | null
          report_storage_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "contract_usage_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_usage_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "contract_items"
            referencedColumns: ["id"]
          },
        ]
      }
      contracts: {
        Row: {
          created_at: string
          created_by: string | null
          end_date: string
          id: string
          notes: string | null
          notice_days: number
          owner_id: string
          plant_id: string | null
          project_id: string | null
          provider_id: string
          renewal_months: number | null
          renewal_type: Database["public"]["Enums"]["contract_renewal_type"]
          return_note: string | null
          returned: boolean
          returned_at: string | null
          sic_id: string | null
          start_date: string
          updated_at: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          end_date: string
          id?: string
          notes?: string | null
          notice_days?: number
          owner_id: string
          plant_id?: string | null
          project_id?: string | null
          provider_id: string
          renewal_months?: number | null
          renewal_type: Database["public"]["Enums"]["contract_renewal_type"]
          return_note?: string | null
          returned?: boolean
          returned_at?: string | null
          sic_id?: string | null
          start_date: string
          updated_at?: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          end_date?: string
          id?: string
          notes?: string | null
          notice_days?: number
          owner_id?: string
          plant_id?: string | null
          project_id?: string | null
          provider_id?: string
          renewal_months?: number | null
          renewal_type?: Database["public"]["Enums"]["contract_renewal_type"]
          return_note?: string | null
          returned?: boolean
          returned_at?: string | null
          sic_id?: string | null
          start_date?: string
          updated_at?: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "contracts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_plant_id_fkey"
            columns: ["plant_id"]
            isOneToOne: false
            referencedRelation: "plants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_voided_by_fkey"
            columns: ["voided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "providers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_sic_id_fkey"
            columns: ["sic_id"]
            isOneToOne: false
            referencedRelation: "sics"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_events: {
        Row: {
          actor_id: string | null
          created_at: string
          employee_id: string | null
          event_type: string
          id: string
          new_value: Json | null
          note: string | null
          old_value: Json | null
        }
        Insert: {
          actor_id?: string | null
          created_at?: string
          employee_id?: string | null
          event_type: string
          id?: string
          new_value?: Json | null
          note?: string | null
          old_value?: Json | null
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          employee_id?: string | null
          event_type?: string
          id?: string
          new_value?: Json | null
          note?: string | null
          old_value?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "employee_events_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_events_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      employees: {
        Row: {
          birth_date: string | null
          cuil: string | null
          created_at: string
          created_by: string | null
          dni: string
          first_name: string
          hire_date: string | null
          id: string
          job_category: string | null
          last_name: string
          legajo: string | null
          plant_id: string | null
          position: string | null
          profile_id: string | null
          status: string
          termination_date: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          birth_date?: string | null
          cuil?: string | null
          created_at?: string
          created_by?: string | null
          dni: string
          first_name: string
          hire_date?: string | null
          id?: string
          job_category?: string | null
          last_name: string
          legajo?: string | null
          plant_id?: string | null
          position?: string | null
          profile_id?: string | null
          status?: string
          termination_date?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          birth_date?: string | null
          cuil?: string | null
          created_at?: string
          created_by?: string | null
          dni?: string
          first_name?: string
          hire_date?: string | null
          id?: string
          job_category?: string | null
          last_name?: string
          legajo?: string | null
          plant_id?: string | null
          position?: string | null
          profile_id?: string | null
          status?: string
          termination_date?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "employees_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employees_plant_id_fkey"
            columns: ["plant_id"]
            isOneToOne: false
            referencedRelation: "plants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employees_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employees_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      item_catalog: {
        Row: {
          active: boolean
          created_at: string
          created_by: string | null
          id: string
          last_used_at: string | null
          name: string
          name_norm: string | null
          uses_count: number
        }
        Insert: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          id?: string
          last_used_at?: string | null
          name: string
          name_norm?: string | null
          uses_count?: number
        }
        Update: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          id?: string
          last_used_at?: string | null
          name?: string
          name_norm?: string | null
          uses_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "item_catalog_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_reads: {
        Row: {
          profile_id: string
          read_at: string
          sic_id: string
        }
        Insert: {
          profile_id: string
          read_at?: string
          sic_id: string
        }
        Update: {
          profile_id?: string
          read_at?: string
          sic_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_reads_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_reads_sic_id_fkey"
            columns: ["sic_id"]
            isOneToOne: false
            referencedRelation: "sics"
            referencedColumns: ["id"]
          },
        ]
      }
      plants: {
        Row: {
          active: boolean
          created_at: string
          id: string
          manages_obras: boolean
          name: string
          prefix: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          manages_obras?: boolean
          name: string
          prefix: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          manages_obras?: boolean
          name?: string
          prefix?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          acting_as_role: Database["public"]["Enums"]["user_role"] | null
          active: boolean
          avatar_path: string | null
          module_overrides: Json
          created_at: string
          department: string | null
          email: string
          full_name: string | null
          id: string
          plant_id: string | null
          role: Database["public"]["Enums"]["user_role"] | null
        }
        Insert: {
          acting_as_role?: Database["public"]["Enums"]["user_role"] | null
          active?: boolean
          avatar_path?: string | null
          module_overrides?: Json
          created_at?: string
          department?: string | null
          email: string
          full_name?: string | null
          id: string
          plant_id?: string | null
          role?: Database["public"]["Enums"]["user_role"] | null
        }
        Update: {
          acting_as_role?: Database["public"]["Enums"]["user_role"] | null
          active?: boolean
          avatar_path?: string | null
          module_overrides?: Json
          created_at?: string
          department?: string | null
          email?: string
          full_name?: string | null
          id?: string
          plant_id?: string | null
          role?: Database["public"]["Enums"]["user_role"] | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_plant_id_fkey"
            columns: ["plant_id"]
            isOneToOne: false
            referencedRelation: "plants"
            referencedColumns: ["id"]
          },
        ]
      }
      project_node_changes: {
        Row: {
          actor_id: string | null
          change_type: string
          created_at: string
          detail: string | null
          id: string
          new_end: string | null
          new_start: string | null
          node_id: string | null
          old_end: string | null
          old_start: string | null
          origin: string
          project_id: string
          reason: string | null
        }
        Insert: {
          actor_id?: string | null
          change_type: string
          created_at?: string
          detail?: string | null
          id?: string
          new_end?: string | null
          new_start?: string | null
          node_id?: string | null
          old_end?: string | null
          old_start?: string | null
          origin?: string
          project_id: string
          reason?: string | null
        }
        Update: {
          actor_id?: string | null
          change_type?: string
          created_at?: string
          detail?: string | null
          id?: string
          new_end?: string | null
          new_start?: string | null
          node_id?: string | null
          old_end?: string | null
          old_start?: string | null
          origin?: string
          project_id?: string
          reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "project_node_changes_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_node_changes_node_id_fkey"
            columns: ["node_id"]
            isOneToOne: false
            referencedRelation: "project_nodes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_node_changes_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_nodes: {
        Row: {
          active: boolean
          baseline_end: string | null
          baseline_start: string | null
          code: string
          created_at: string
          current_end: string | null
          current_start: string | null
          depth: number
          external_id: string
          id: string
          kind: string
          name: string
          parent_id: string | null
          path: string[]
          position: number
          project_id: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          baseline_end?: string | null
          baseline_start?: string | null
          code: string
          created_at?: string
          current_end?: string | null
          current_start?: string | null
          depth?: number
          external_id: string
          id?: string
          kind: string
          name: string
          parent_id?: string | null
          path?: string[]
          position?: number
          project_id: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          baseline_end?: string | null
          baseline_start?: string | null
          code?: string
          created_at?: string
          current_end?: string | null
          current_start?: string | null
          depth?: number
          external_id?: string
          id?: string
          kind?: string
          name?: string
          parent_id?: string | null
          path?: string[]
          position?: number
          project_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_nodes_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "project_nodes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_nodes_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      projects: {
        Row: {
          active: boolean
          code: string | null
          created_at: string
          id: string
          imported_at: string | null
          imported_by: string | null
          name: string
          source: string
        }
        Insert: {
          active?: boolean
          code?: string | null
          created_at?: string
          id?: string
          imported_at?: string | null
          imported_by?: string | null
          name: string
          source?: string
        }
        Update: {
          active?: boolean
          code?: string | null
          created_at?: string
          id?: string
          imported_at?: string | null
          imported_by?: string | null
          name?: string
          source?: string
        }
        Relationships: []
      }
      provider_categories: {
        Row: {
          active: boolean
          created_at: string
          id: string
          name: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          name: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      provider_category_links: {
        Row: {
          category_id: string
          provider_id: string
        }
        Insert: {
          category_id: string
          provider_id: string
        }
        Update: {
          category_id?: string
          provider_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "provider_category_links_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "provider_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "provider_category_links_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "providers"
            referencedColumns: ["id"]
          },
        ]
      }
      provider_comments: {
        Row: {
          author_id: string | null
          comment: string
          created_at: string
          id: string
          provider_id: string
        }
        Insert: {
          author_id?: string | null
          comment: string
          created_at?: string
          id?: string
          provider_id: string
        }
        Update: {
          author_id?: string | null
          comment?: string
          created_at?: string
          id?: string
          provider_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "provider_comments_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "provider_comments_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "providers"
            referencedColumns: ["id"]
          },
        ]
      }
      provider_files: {
        Row: {
          created_at: string
          file_name: string
          id: string
          provider_id: string
          storage_path: string
          uploaded_by: string | null
        }
        Insert: {
          created_at?: string
          file_name: string
          id?: string
          provider_id: string
          storage_path: string
          uploaded_by?: string | null
        }
        Update: {
          created_at?: string
          file_name?: string
          id?: string
          provider_id?: string
          storage_path?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "provider_files_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "providers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "provider_files_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      provider_invoice_lines: {
        Row: {
          contract_id: string
          created_at: string
          id: string
          invoice_id: string
          item_id: string | null
          net_amount: number
          period_start: string
        }
        Insert: {
          contract_id: string
          created_at?: string
          id?: string
          invoice_id: string
          item_id?: string | null
          net_amount: number
          period_start: string
        }
        Update: {
          contract_id?: string
          created_at?: string
          id?: string
          invoice_id?: string
          item_id?: string | null
          net_amount?: number
          period_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "provider_invoice_lines_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: false
            referencedRelation: "contracts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "provider_invoice_lines_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "provider_invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "provider_invoice_lines_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "contract_items"
            referencedColumns: ["id"]
          },
        ]
      }
      provider_invoices: {
        Row: {
          created_at: string
          created_by: string | null
          file_name: string | null
          fx_rate: number | null
          id: string
          issue_date: string
          kind: Database["public"]["Enums"]["provider_invoice_kind"]
          net_amount: number | null
          number: string | null
          paid_invoice_id: string | null
          provider_id: string
          status: Database["public"]["Enums"]["provider_invoice_status"]
          storage_path: string | null
          total_amount: number
          vat_amount: number | null
          voided_at: string | null
          voided_by: string | null
          voided_reason: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          file_name?: string | null
          fx_rate?: number | null
          id?: string
          issue_date: string
          kind: Database["public"]["Enums"]["provider_invoice_kind"]
          net_amount?: number | null
          number?: string | null
          paid_invoice_id?: string | null
          provider_id: string
          status?: Database["public"]["Enums"]["provider_invoice_status"]
          storage_path?: string | null
          total_amount: number
          vat_amount?: number | null
          voided_at?: string | null
          voided_by?: string | null
          voided_reason?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          file_name?: string | null
          fx_rate?: number | null
          id?: string
          issue_date?: string
          kind?: Database["public"]["Enums"]["provider_invoice_kind"]
          net_amount?: number | null
          number?: string | null
          paid_invoice_id?: string | null
          provider_id?: string
          status?: Database["public"]["Enums"]["provider_invoice_status"]
          storage_path?: string | null
          total_amount?: number
          vat_amount?: number | null
          voided_at?: string | null
          voided_by?: string | null
          voided_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "provider_invoices_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "provider_invoices_paid_invoice_id_fkey"
            columns: ["paid_invoice_id"]
            isOneToOne: false
            referencedRelation: "provider_invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "provider_invoices_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "providers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "provider_invoices_voided_by_fkey"
            columns: ["voided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      providers: {
        Row: {
          active: boolean
          contact_name: string | null
          created_at: string
          created_by: string | null
          email: string | null
          favorite: boolean
          has_current_account: boolean
          id: string
          name: string
          payment_terms: string | null
          phone: string | null
          tax_id: string | null
          tax_status: string | null
        }
        Insert: {
          active?: boolean
          contact_name?: string | null
          created_at?: string
          created_by?: string | null
          email?: string | null
          favorite?: boolean
          has_current_account?: boolean
          id?: string
          name: string
          payment_terms?: string | null
          phone?: string | null
          tax_id?: string | null
          tax_status?: string | null
        }
        Update: {
          active?: boolean
          contact_name?: string | null
          created_at?: string
          created_by?: string | null
          email?: string | null
          favorite?: boolean
          has_current_account?: boolean
          id?: string
          name?: string
          payment_terms?: string | null
          phone?: string | null
          tax_id?: string | null
          tax_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "providers_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      roster_assignments: {
        Row: {
          alternate_shift: boolean
          anchor_date: string
          created_at: string
          created_by: string | null
          crew_id: string | null
          employee_id: string
          id: string
          pattern_id: string
          position_id: string | null
          shift: string
          site_id: string
          updated_at: string
          updated_by: string | null
          valid_from: string
          valid_to: string | null
        }
        Insert: {
          alternate_shift?: boolean
          anchor_date: string
          created_at?: string
          created_by?: string | null
          crew_id?: string | null
          employee_id: string
          id?: string
          pattern_id: string
          position_id?: string | null
          shift?: string
          site_id: string
          updated_at?: string
          updated_by?: string | null
          valid_from: string
          valid_to?: string | null
        }
        Update: {
          alternate_shift?: boolean
          anchor_date?: string
          created_at?: string
          created_by?: string | null
          crew_id?: string | null
          employee_id?: string
          id?: string
          pattern_id?: string
          position_id?: string | null
          shift?: string
          site_id?: string
          updated_at?: string
          updated_by?: string | null
          valid_from?: string
          valid_to?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "roster_assignments_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "roster_assignments_crew_id_fkey"
            columns: ["crew_id"]
            isOneToOne: false
            referencedRelation: "roster_crews"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "roster_assignments_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "roster_assignments_pattern_id_fkey"
            columns: ["pattern_id"]
            isOneToOne: false
            referencedRelation: "roster_patterns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "roster_assignments_position_id_fkey"
            columns: ["position_id"]
            isOneToOne: false
            referencedRelation: "roster_positions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "roster_assignments_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "roster_sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "roster_assignments_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      roster_crews: {
        Row: {
          active: boolean
          created_at: string
          id: string
          name: string
          site_id: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          name: string
          site_id: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          name?: string
          site_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "roster_crews_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "roster_sites"
            referencedColumns: ["id"]
          },
        ]
      }
      roster_closures: {
        Row: {
          closed_at: string
          closed_by: string | null
          date_from: string
          date_to: string
          id: string
          note: string | null
          reopen_reason: string | null
          reopened_at: string | null
          reopened_by: string | null
          site_id: string | null
        }
        Insert: {
          closed_at?: string
          closed_by?: string | null
          date_from: string
          date_to: string
          id?: string
          note?: string | null
          reopen_reason?: string | null
          reopened_at?: string | null
          reopened_by?: string | null
          site_id?: string | null
        }
        Update: {
          closed_at?: string
          closed_by?: string | null
          date_from?: string
          date_to?: string
          id?: string
          note?: string | null
          reopen_reason?: string | null
          reopened_at?: string | null
          reopened_by?: string | null
          site_id?: string | null
        }
        Relationships: []
      }
      roster_day_records: {
        Row: {
          assignment_id: string
          created_at: string
          created_by: string | null
          day: string
          employee_id: string
          hours_extra100: number
          hours_extra50: number
          hours_night: number
          hours_normal: number
          hours_travel: number
          id: string
          note: string | null
          reason: string | null
          shift: string | null
          site_id: string
          state: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          assignment_id: string
          created_at?: string
          created_by?: string | null
          day: string
          employee_id: string
          hours_extra100?: number
          hours_extra50?: number
          hours_night?: number
          hours_normal?: number
          hours_travel?: number
          id?: string
          note?: string | null
          reason?: string | null
          shift?: string | null
          site_id: string
          state: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          assignment_id?: string
          created_at?: string
          created_by?: string | null
          day?: string
          employee_id?: string
          hours_extra100?: number
          hours_extra50?: number
          hours_night?: number
          hours_normal?: number
          hours_travel?: number
          id?: string
          note?: string | null
          reason?: string | null
          shift?: string | null
          site_id?: string
          state?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      roster_holidays: {
        Row: {
          active: boolean
          created_at: string
          day: string
          id: string
          name: string
          scope: string
          site_id: string | null
        }
        Insert: {
          active?: boolean
          created_at?: string
          day: string
          id?: string
          name: string
          scope?: string
          site_id?: string | null
        }
        Update: {
          active?: boolean
          created_at?: string
          day?: string
          id?: string
          name?: string
          scope?: string
          site_id?: string | null
        }
        Relationships: []
      }
      roster_pay_rules: {
        Row: {
          holiday_all_hours: boolean
          holiday_extra_pct: number
          id: boolean
          night_end: string
          night_start: string
          normal_hours_per_day: number
          sunday_as_holiday: boolean
          travel_day_hours: number
          updated_at: string
          updated_by: string | null
          weekday_extra_pct: number
        }
        Insert: {
          holiday_all_hours?: boolean
          holiday_extra_pct?: number
          id?: boolean
          night_end?: string
          night_start?: string
          normal_hours_per_day?: number
          sunday_as_holiday?: boolean
          travel_day_hours?: number
          updated_at?: string
          updated_by?: string | null
          weekday_extra_pct?: number
        }
        Update: {
          holiday_all_hours?: boolean
          holiday_extra_pct?: number
          id?: boolean
          night_end?: string
          night_start?: string
          normal_hours_per_day?: number
          sunday_as_holiday?: boolean
          travel_day_hours?: number
          updated_at?: string
          updated_by?: string | null
          weekday_extra_pct?: number
        }
        Relationships: []
      }
      roster_rates: {
        Row: {
          created_at: string
          created_by: string | null
          currency: string
          employee_id: string | null
          hourly_rate: number
          id: string
          job_category: string | null
          note: string | null
          valid_from: string
          valid_to: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          currency?: string
          employee_id?: string | null
          hourly_rate: number
          id?: string
          job_category?: string | null
          note?: string | null
          valid_from: string
          valid_to?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          currency?: string
          employee_id?: string | null
          hourly_rate?: number
          id?: string
          job_category?: string | null
          note?: string | null
          valid_from?: string
          valid_to?: string | null
        }
        Relationships: []
      }
      roster_events: {
        Row: {
          actor_id: string | null
          created_at: string
          entity: string
          entity_id: string | null
          event_type: string
          id: string
          new_value: Json | null
          note: string | null
          old_value: Json | null
        }
        Insert: {
          actor_id?: string | null
          created_at?: string
          entity: string
          entity_id?: string | null
          event_type: string
          id?: string
          new_value?: Json | null
          note?: string | null
          old_value?: Json | null
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          entity?: string
          entity_id?: string | null
          event_type?: string
          id?: string
          new_value?: Json | null
          note?: string | null
          old_value?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "roster_events_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      roster_exceptions: {
        Row: {
          covers_employee_id: string | null
          created_at: string
          created_by: string | null
          date_from: string
          date_to: string
          employee_id: string
          id: string
          kind: string
          note: string | null
          reason: string | null
        }
        Insert: {
          covers_employee_id?: string | null
          created_at?: string
          created_by?: string | null
          date_from: string
          date_to: string
          employee_id: string
          id?: string
          kind: string
          note?: string | null
          reason?: string | null
        }
        Update: {
          covers_employee_id?: string | null
          created_at?: string
          created_by?: string | null
          date_from?: string
          date_to?: string
          employee_id?: string
          id?: string
          kind?: string
          note?: string | null
          reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "roster_exceptions_covers_employee_id_fkey"
            columns: ["covers_employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "roster_exceptions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "roster_exceptions_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      roster_patterns: {
        Row: {
          active: boolean
          created_at: string
          id: string
          name: string
          rest_days: number
          travel_in_days: number
          travel_inside_cycle: boolean
          travel_out_days: number
          work_days: number
        }
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          name: string
          rest_days: number
          travel_in_days?: number
          travel_inside_cycle?: boolean
          travel_out_days?: number
          work_days: number
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          name?: string
          rest_days?: number
          travel_in_days?: number
          travel_inside_cycle?: boolean
          travel_out_days?: number
          work_days?: number
        }
        Relationships: []
      }
      roster_positions: {
        Row: {
          active: boolean
          created_at: string
          id: string
          name: string
          required_count: number
          shift: string
          site_id: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          name: string
          required_count?: number
          shift?: string
          site_id: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          name?: string
          required_count?: number
          shift?: string
          site_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "roster_positions_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "roster_sites"
            referencedColumns: ["id"]
          },
        ]
      }
      roster_rules: {
        Row: {
          day_shift_start: string
          id: boolean
          max_consecutive_nights: number
          max_consecutive_work_days: number
          min_rest_hours: number
          night_shift_start: string
          shift_hours: number
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          day_shift_start?: string
          id?: boolean
          max_consecutive_nights?: number
          max_consecutive_work_days?: number
          min_rest_hours?: number
          night_shift_start?: string
          shift_hours?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          day_shift_start?: string
          id?: boolean
          max_consecutive_nights?: number
          max_consecutive_work_days?: number
          min_rest_hours?: number
          night_shift_start?: string
          shift_hours?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "roster_rules_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      roster_sites: {
        Row: {
          active: boolean
          code: string | null
          created_at: string
          id: string
          name: string
        }
        Insert: {
          active?: boolean
          code?: string | null
          created_at?: string
          id?: string
          name: string
        }
        Update: {
          active?: boolean
          code?: string | null
          created_at?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      sic_counters: {
        Row: {
          last_seq: number
          plant_id: string
          year: number
        }
        Insert: {
          last_seq?: number
          plant_id: string
          year: number
        }
        Update: {
          last_seq?: number
          plant_id?: string
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "sic_counters_plant_id_fkey"
            columns: ["plant_id"]
            isOneToOne: false
            referencedRelation: "plants"
            referencedColumns: ["id"]
          },
        ]
      }
      sic_events: {
        Row: {
          actor_id: string | null
          created_at: string
          from_status: Database["public"]["Enums"]["sic_status"] | null
          id: string
          kind: string
          note: string | null
          sic_id: string
          to_status: Database["public"]["Enums"]["sic_status"]
        }
        Insert: {
          actor_id?: string | null
          created_at?: string
          from_status?: Database["public"]["Enums"]["sic_status"] | null
          id?: string
          kind?: string
          note?: string | null
          sic_id: string
          to_status: Database["public"]["Enums"]["sic_status"]
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          from_status?: Database["public"]["Enums"]["sic_status"] | null
          id?: string
          kind?: string
          note?: string | null
          sic_id?: string
          to_status?: Database["public"]["Enums"]["sic_status"]
        }
        Relationships: [
          {
            foreignKeyName: "sic_events_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sic_events_sic_id_fkey"
            columns: ["sic_id"]
            isOneToOne: false
            referencedRelation: "sics"
            referencedColumns: ["id"]
          },
        ]
      }
      sic_files: {
        Row: {
          created_at: string
          file_name: string
          file_type: Database["public"]["Enums"]["sic_file_type"]
          id: string
          item_id: string | null
          order_id: string | null
          sic_id: string
          storage_path: string
          uploaded_by: string | null
        }
        Insert: {
          created_at?: string
          file_name: string
          file_type: Database["public"]["Enums"]["sic_file_type"]
          id?: string
          item_id?: string | null
          order_id?: string | null
          sic_id: string
          storage_path: string
          uploaded_by?: string | null
        }
        Update: {
          created_at?: string
          file_name?: string
          file_type?: Database["public"]["Enums"]["sic_file_type"]
          id?: string
          item_id?: string | null
          order_id?: string | null
          sic_id?: string
          storage_path?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sic_files_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "sic_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sic_files_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "sic_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sic_files_sic_id_fkey"
            columns: ["sic_id"]
            isOneToOne: false
            referencedRelation: "sics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sic_files_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      sic_finance: {
        Row: {
          approved_amount: number | null
          final_amount: number | null
          sic_id: string
          updated_at: string
        }
        Insert: {
          approved_amount?: number | null
          final_amount?: number | null
          sic_id: string
          updated_at?: string
        }
        Update: {
          approved_amount?: number | null
          final_amount?: number | null
          sic_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sic_finance_sic_id_fkey"
            columns: ["sic_id"]
            isOneToOne: true
            referencedRelation: "sics"
            referencedColumns: ["id"]
          },
        ]
      }
      sic_items: {
        Row: {
          cancelled_quantity: number
          created_at: string
          description: string
          id: string
          order_id: string | null
          position: number
          quantity: number
          received_quantity: number
          reference_link: string | null
          rejected_at: string | null
          released_from_order_id: string | null
          requires_quality_cert: boolean
          returned_quantity: number
          review_note: string | null
          review_status: string
          sic_id: string
          specs: string | null
        }
        Insert: {
          cancelled_quantity?: number
          created_at?: string
          description: string
          id?: string
          order_id?: string | null
          position: number
          quantity: number
          received_quantity?: number
          reference_link?: string | null
          rejected_at?: string | null
          released_from_order_id?: string | null
          requires_quality_cert?: boolean
          returned_quantity?: number
          review_note?: string | null
          review_status?: string
          sic_id: string
          specs?: string | null
        }
        Update: {
          cancelled_quantity?: number
          created_at?: string
          description?: string
          id?: string
          order_id?: string | null
          position?: number
          quantity?: number
          received_quantity?: number
          reference_link?: string | null
          rejected_at?: string | null
          released_from_order_id?: string | null
          requires_quality_cert?: boolean
          returned_quantity?: number
          review_note?: string | null
          review_status?: string
          sic_id?: string
          specs?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sic_items_released_from_order_id_fkey"
            columns: ["released_from_order_id"]
            isOneToOne: false
            referencedRelation: "sic_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sic_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "sic_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sic_items_sic_id_fkey"
            columns: ["sic_id"]
            isOneToOne: false
            referencedRelation: "sics"
            referencedColumns: ["id"]
          },
        ]
      }
      sic_message_reads: {
        Row: {
          last_read_at: string
          profile_id: string
          sic_id: string
        }
        Insert: {
          last_read_at?: string
          profile_id: string
          sic_id: string
        }
        Update: {
          last_read_at?: string
          profile_id?: string
          sic_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sic_message_reads_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sic_message_reads_sic_id_fkey"
            columns: ["sic_id"]
            isOneToOne: false
            referencedRelation: "sics"
            referencedColumns: ["id"]
          },
        ]
      }
      sic_messages: {
        Row: {
          author_id: string
          body: string
          created_at: string
          id: string
          sic_id: string
        }
        Insert: {
          author_id: string
          body: string
          created_at?: string
          id?: string
          sic_id: string
        }
        Update: {
          author_id?: string
          body?: string
          created_at?: string
          id?: string
          sic_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sic_messages_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sic_messages_sic_id_fkey"
            columns: ["sic_id"]
            isOneToOne: false
            referencedRelation: "sics"
            referencedColumns: ["id"]
          },
        ]
      }
      sic_order_finance: {
        Row: {
          amount: number | null
          approved_amount: number | null
          order_id: string
          sic_id: string
          updated_at: string
        }
        Insert: {
          amount?: number | null
          approved_amount?: number | null
          order_id: string
          sic_id: string
          updated_at?: string
        }
        Update: {
          amount?: number | null
          approved_amount?: number | null
          order_id?: string
          sic_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sic_order_finance_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "sic_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sic_order_finance_sic_id_fkey"
            columns: ["sic_id"]
            isOneToOne: false
            referencedRelation: "sics"
            referencedColumns: ["id"]
          },
        ]
      }
      sic_orders: {
        Row: {
          created_at: string
          id: string
          is_service: boolean
          issued_at: string | null
          po_number: string | null
          position: number
          provider_id: string | null
          purchase_type: string
          sic_id: string
          status: string
        }
        Insert: {
          created_at?: string
          id?: string
          is_service?: boolean
          issued_at?: string | null
          po_number?: string | null
          position: number
          provider_id?: string | null
          purchase_type?: string
          sic_id: string
          status?: string
        }
        Update: {
          created_at?: string
          id?: string
          is_service?: boolean
          issued_at?: string | null
          po_number?: string | null
          position?: number
          provider_id?: string | null
          purchase_type?: string
          sic_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "sic_orders_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "providers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sic_orders_sic_id_fkey"
            columns: ["sic_id"]
            isOneToOne: false
            referencedRelation: "sics"
            referencedColumns: ["id"]
          },
        ]
      }
      sics: {
        Row: {
          code: string
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          department: string | null
          description: string | null
          estimated_amount: number | null
          final_amount: number | null
          id: string
          is_service: boolean
          needed_by_date: string | null
          on_behalf_of: string | null
          parent_sic_id: string | null
          pending_order_step: string | null
          plant_id: string
          po_number: string | null
          project_id: string | null
          project_node_id: string | null
          provider_id: string | null
          purchase_type: string
          requester_id: string
          sequence: number
          status: Database["public"]["Enums"]["sic_status"]
          subject: string
          updated_at: string
          year: number
        }
        Insert: {
          code: string
          created_at?: string
          currency?: Database["public"]["Enums"]["currency_code"]
          department?: string | null
          description?: string | null
          estimated_amount?: number | null
          final_amount?: number | null
          id?: string
          is_service?: boolean
          needed_by_date?: string | null
          on_behalf_of?: string | null
          parent_sic_id?: string | null
          pending_order_step?: string | null
          plant_id: string
          po_number?: string | null
          project_id?: string | null
          project_node_id?: string | null
          provider_id?: string | null
          purchase_type?: string
          requester_id: string
          sequence: number
          status?: Database["public"]["Enums"]["sic_status"]
          subject: string
          updated_at?: string
          year: number
        }
        Update: {
          code?: string
          created_at?: string
          currency?: Database["public"]["Enums"]["currency_code"]
          department?: string | null
          description?: string | null
          estimated_amount?: number | null
          final_amount?: number | null
          id?: string
          is_service?: boolean
          needed_by_date?: string | null
          on_behalf_of?: string | null
          parent_sic_id?: string | null
          pending_order_step?: string | null
          plant_id?: string
          po_number?: string | null
          project_id?: string | null
          project_node_id?: string | null
          provider_id?: string | null
          purchase_type?: string
          requester_id?: string
          sequence?: number
          status?: Database["public"]["Enums"]["sic_status"]
          subject?: string
          updated_at?: string
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "sics_project_node_id_fkey"
            columns: ["project_node_id"]
            isOneToOne: false
            referencedRelation: "project_nodes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sics_parent_sic_id_fkey"
            columns: ["parent_sic_id"]
            isOneToOne: false
            referencedRelation: "sics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sics_plant_id_fkey"
            columns: ["plant_id"]
            isOneToOne: false
            referencedRelation: "plants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sics_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sics_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "providers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sics_requester_id_fkey"
            columns: ["requester_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_management_log: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          detail: Json | null
          id: string
          target_email: string | null
        }
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          detail?: Json | null
          id?: string
          target_email?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          detail?: Json | null
          id?: string
          target_email?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "user_management_log_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_provisioning: {
        Row: {
          active: boolean
          created_at: string
          department: string | null
          email: string
          full_name: string | null
          id: string
          plant_id: string | null
          role: Database["public"]["Enums"]["user_role"]
        }
        Insert: {
          active?: boolean
          created_at?: string
          department?: string | null
          email: string
          full_name?: string | null
          id?: string
          plant_id?: string | null
          role: Database["public"]["Enums"]["user_role"]
        }
        Update: {
          active?: boolean
          created_at?: string
          department?: string | null
          email?: string
          full_name?: string | null
          id?: string
          plant_id?: string | null
          role?: Database["public"]["Enums"]["user_role"]
        }
        Relationships: [
          {
            foreignKeyName: "user_provisioning_plant_id_fkey"
            columns: ["plant_id"]
            isOneToOne: false
            referencedRelation: "plants"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      approve_order: {
        Args: { p_aprobar: boolean; p_note?: string; p_order_id: string }
        Returns: Database["public"]["Tables"]["sics"]["Row"]
      }
      award_released_items: {
        Args: { p_note?: string; p_orders: Json; p_sic_id: string }
        Returns: Database["public"]["Tables"]["sics"]["Row"]
      }
      cancel_order: {
        Args: { p_note: string; p_order_id: string }
        Returns: Database["public"]["Tables"]["sics"]["Row"]
      }
      correct_delivery: {
        Args: { p_items: Json; p_note: string; p_sic_id: string }
        Returns: Database["public"]["Tables"]["sics"]["Row"]
      }
      correct_order: {
        Args: { p_note: string; p_order_id: string; p_po_number: string }
        Returns: Database["public"]["Tables"]["sics"]["Row"]
      }
      gerencia_return_sic: {
        Args: { p_note: string; p_sic_id: string }
        Returns: Database["public"]["Tables"]["sics"]["Row"]
      }
      register_return: {
        Args: {
          p_items: Json
          p_note?: string
          p_order_amounts?: Json
          p_replace: boolean
          p_sic_id: string
        }
        Returns: Database["public"]["Tables"]["sics"]["Row"]
      }
      reopen_rejected_sic: {
        Args: { p_note: string; p_sic_id: string }
        Returns: Database["public"]["Tables"]["sics"]["Row"]
      }
      validate_order: {
        Args: { p_aprobar: boolean; p_note?: string; p_order_id: string }
        Returns: Database["public"]["Tables"]["sics"]["Row"]
      }
      can_manage_obras: { Args: never; Returns: boolean }
      can_view_obras: { Args: never; Returns: boolean }
      obra_import: {
        Args: { p_nodes: Json; p_project: Json; p_project_id?: string | null }
        Returns: string
      }
      obra_node_create: {
        Args: {
          p_code: string
          p_end: string | null
          p_kind: string
          p_name: string
          p_parent_id: string | null
          p_project_id: string
          p_start: string | null
        }
        Returns: string
      }
      obra_node_rename: {
        Args: { p_code: string; p_name: string; p_node_id: string }
        Returns: undefined
      }
      obra_node_reschedule: {
        Args: { p_end: string; p_node_id: string; p_reason: string; p_start: string }
        Returns: undefined
      }
      obra_node_set_active: {
        Args: { p_active: boolean; p_node_id: string; p_reason: string }
        Returns: undefined
      }
      obra_node_shift: {
        Args: { p_days: number; p_node_id: string; p_reason: string }
        Returns: number
      }
      obra_plan_delete: { Args: { p_project_id: string }; Returns: undefined }
      obra_reimport: {
        Args: { p_nodes: Json; p_project_id: string; p_reason: string }
        Returns: Json
      }
      obra_project_update: {
        Args: { p_code: string | null; p_name: string; p_project_id: string }
        Returns: undefined
      }
      obras_access: { Args: never; Returns: string | null }
      set_sic_project_node: {
        Args: { p_node_id: string | null; p_sic_id: string }
        Returns: Database["public"]["Tables"]["sics"]["Row"]
      }
      sic_event_kind: {
        Args: {
          p_from: Database["public"]["Enums"]["sic_status"]
          p_note: string
          p_to: Database["public"]["Enums"]["sic_status"]
        }
        Returns: string
      }
      accept_installment_difference: {
        Args: { p_amount: number; p_installment_id: string; p_note: string }
        Returns: {
          contract_id: string
          created_at: string
          difference_accepted_amount: number | null
          difference_accepted_at: string | null
          difference_accepted_by: string | null
          difference_accepted_note: string | null
          id: string
          period_end: string
          period_start: string
          status: Database["public"]["Enums"]["contract_installment_status"]
        }
        SetofOptions: {
          from: "*"
          to: "contract_installments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      add_contract_item_rate: {
        Args: {
          p_excess_rule: string
          p_included_hours: number
          p_item_id: string
          p_monthly_rate_usd: number
          p_note: string
          p_overage_rate_usd: number
          p_valid_from: string
        }
        Returns: {
          created_at: string
          created_by: string | null
          excess_rule: string
          id: string
          included_hours: number | null
          item_id: string
          monthly_rate_usd: number
          note: string | null
          overage_rate_usd: number | null
          valid_from: string
        }
        SetofOptions: {
          from: "*"
          to: "contract_item_rates"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      attach_file: {
        Args: {
          p_file_name: string
          p_file_type: Database["public"]["Enums"]["sic_file_type"]
          p_item_id?: string
          p_order_id?: string
          p_sic_id: string
          p_storage_path: string
        }
        Returns: {
          created_at: string
          file_name: string
          file_type: Database["public"]["Enums"]["sic_file_type"]
          id: string
          item_id: string | null
          order_id: string | null
          sic_id: string
          storage_path: string
          uploaded_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "sic_files"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      award_sic: {
        Args: { p_note?: string; p_orders: Json; p_sic_id: string }
        Returns: {
          code: string
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          department: string | null
          description: string | null
          estimated_amount: number | null
          final_amount: number | null
          id: string
          is_service: boolean
          needed_by_date: string | null
          on_behalf_of: string | null
          parent_sic_id: string | null
          pending_order_step: string | null
          plant_id: string
          po_number: string | null
          project_id: string | null
          project_node_id: string | null
          provider_id: string | null
          purchase_type: string
          requester_id: string
          sequence: number
          status: Database["public"]["Enums"]["sic_status"]
          subject: string
          updated_at: string
          year: number
        }
        SetofOptions: {
          from: "*"
          to: "sics"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      can_read_sic: { Args: { p_sic_id: string }; Returns: boolean }
      can_read_sic_file: {
        Args: { p_file_type: string; p_sic_id: string }
        Returns: boolean
      }
      can_read_sic_file_path: { Args: { p_name: string }; Returns: boolean }
      can_read_sic_finance: { Args: { p_sic_id: string }; Returns: boolean }
      cancel_sic: {
        Args: { p_note: string; p_sic_id: string }
        Returns: {
          code: string
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          department: string | null
          description: string | null
          estimated_amount: number | null
          final_amount: number | null
          id: string
          is_service: boolean
          needed_by_date: string | null
          on_behalf_of: string | null
          parent_sic_id: string | null
          pending_order_step: string | null
          plant_id: string
          po_number: string | null
          project_id: string | null
          project_node_id: string | null
          provider_id: string | null
          purchase_type: string
          requester_id: string
          sequence: number
          status: Database["public"]["Enums"]["sic_status"]
          subject: string
          updated_at: string
          year: number
        }
        SetofOptions: {
          from: "*"
          to: "sics"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      catalog_norm: { Args: { p_text: string }; Returns: string }
      catalog_register: {
        Args: { p_count: boolean; p_names: string[] }
        Returns: undefined
      }
      catalog_save: {
        Args: { p_id: string; p_name: string }
        Returns: {
          active: boolean
          created_at: string
          created_by: string | null
          id: string
          last_used_at: string | null
          name: string
          name_norm: string | null
          uses_count: number
        }
        SetofOptions: {
          from: "*"
          to: "item_catalog"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      catalog_set_active: {
        Args: { p_active: boolean; p_id: string }
        Returns: {
          active: boolean
          created_at: string
          created_by: string | null
          id: string
          last_used_at: string | null
          name: string
          name_norm: string | null
          uses_count: number
        }
        SetofOptions: {
          from: "*"
          to: "item_catalog"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      classify_sic_current_account: {
        Args: { p_note?: string; p_provider_id: string; p_sic_id: string }
        Returns: {
          code: string
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          department: string | null
          description: string | null
          estimated_amount: number | null
          final_amount: number | null
          id: string
          is_service: boolean
          needed_by_date: string | null
          on_behalf_of: string | null
          parent_sic_id: string | null
          pending_order_step: string | null
          plant_id: string
          po_number: string | null
          project_id: string | null
          project_node_id: string | null
          provider_id: string | null
          purchase_type: string
          requester_id: string
          sequence: number
          status: Database["public"]["Enums"]["sic_status"]
          subject: string
          updated_at: string
          year: number
        }
        SetofOptions: {
          from: "*"
          to: "sics"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      classify_sic_direct: {
        Args: {
          p_amount: number
          p_note?: string
          p_provider_id?: string
          p_sic_id: string
        }
        Returns: {
          code: string
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          department: string | null
          description: string | null
          estimated_amount: number | null
          final_amount: number | null
          id: string
          is_service: boolean
          needed_by_date: string | null
          on_behalf_of: string | null
          parent_sic_id: string | null
          pending_order_step: string | null
          plant_id: string
          po_number: string | null
          project_id: string | null
          project_node_id: string | null
          provider_id: string | null
          purchase_type: string
          requester_id: string
          sequence: number
          status: Database["public"]["Enums"]["sic_status"]
          subject: string
          updated_at: string
          year: number
        }
        SetofOptions: {
          from: "*"
          to: "sics"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      close_sic: {
        Args: { p_note?: string; p_sic_id: string }
        Returns: {
          code: string
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          department: string | null
          description: string | null
          estimated_amount: number | null
          final_amount: number | null
          id: string
          is_service: boolean
          needed_by_date: string | null
          on_behalf_of: string | null
          parent_sic_id: string | null
          pending_order_step: string | null
          plant_id: string
          po_number: string | null
          project_id: string | null
          project_node_id: string | null
          provider_id: string | null
          purchase_type: string
          requester_id: string
          sequence: number
          status: Database["public"]["Enums"]["sic_status"]
          subject: string
          updated_at: string
          year: number
        }
        SetofOptions: {
          from: "*"
          to: "sics"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      compras_edit_sic_items: {
        Args: {
          p_items: Json
          p_note: string
          p_sic_id: string
        }
        Returns: {
          code: string
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          department: string | null
          description: string | null
          estimated_amount: number | null
          final_amount: number | null
          id: string
          is_service: boolean
          needed_by_date: string | null
          on_behalf_of: string | null
          parent_sic_id: string | null
          pending_order_step: string | null
          plant_id: string
          po_number: string | null
          project_id: string | null
          project_node_id: string | null
          provider_id: string | null
          purchase_type: string
          requester_id: string
          sequence: number
          status: Database["public"]["Enums"]["sic_status"]
          subject: string
          updated_at: string
          year: number
        }
        SetofOptions: {
          from: "*"
          to: "sics"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      compras_review_sic: {
        Args: {
          p_decision: Database["public"]["Enums"]["compras_decision"]
          p_note?: string
          p_sic_id: string
        }
        Returns: {
          code: string
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          department: string | null
          description: string | null
          estimated_amount: number | null
          final_amount: number | null
          id: string
          is_service: boolean
          needed_by_date: string | null
          on_behalf_of: string | null
          parent_sic_id: string | null
          pending_order_step: string | null
          plant_id: string
          po_number: string | null
          project_id: string | null
          project_node_id: string | null
          provider_id: string | null
          purchase_type: string
          requester_id: string
          sequence: number
          status: Database["public"]["Enums"]["sic_status"]
          subject: string
          updated_at: string
          year: number
        }
        SetofOptions: {
          from: "*"
          to: "sics"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_contract: {
        Args: {
          p_end_date: string
          p_items?: Json
          p_notes: string
          p_notice_days: number
          p_plant_id: string
          p_project_id: string
          p_provider_id: string
          p_renewal_months: number
          p_renewal_type: Database["public"]["Enums"]["contract_renewal_type"]
          p_sic_id: string
          p_start_date: string
        }
        Returns: {
          created_at: string
          created_by: string | null
          end_date: string
          id: string
          notes: string | null
          notice_days: number
          owner_id: string
          plant_id: string | null
          project_id: string | null
          provider_id: string
          renewal_months: number | null
          renewal_type: Database["public"]["Enums"]["contract_renewal_type"]
          return_note: string | null
          returned: boolean
          returned_at: string | null
          sic_id: string | null
          start_date: string
          updated_at: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "contracts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_employee: {
        Args: { p_data: Json }
        Returns: {
          birth_date: string | null
          cuil: string | null
          created_at: string
          created_by: string | null
          dni: string
          first_name: string
          hire_date: string | null
          id: string
          job_category: string | null
          last_name: string
          legajo: string | null
          plant_id: string | null
          position: string | null
          profile_id: string | null
          status: string
          termination_date: string | null
          updated_at: string
          updated_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "employees"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_sic: {
        Args: {
          p_currency?: Database["public"]["Enums"]["currency_code"]
          p_items?: Json
          p_needed_by_date: string
          p_on_behalf_of?: string
          p_plant_id?: string
          p_project_id: string
          p_project_node_id?: string | null
          p_subject: string
        }
        Returns: {
          code: string
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          department: string | null
          description: string | null
          estimated_amount: number | null
          final_amount: number | null
          id: string
          is_service: boolean
          needed_by_date: string | null
          on_behalf_of: string | null
          parent_sic_id: string | null
          pending_order_step: string | null
          plant_id: string
          po_number: string | null
          project_id: string | null
          project_node_id: string | null
          provider_id: string | null
          purchase_type: string
          requester_id: string
          sequence: number
          status: Database["public"]["Enums"]["sic_status"]
          subject: string
          updated_at: string
          year: number
        }
        SetofOptions: {
          from: "*"
          to: "sics"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      delete_sic_file: { Args: { p_file_id: string }; Returns: undefined }
      effective_role: {
        Args: never
        Returns: Database["public"]["Enums"]["user_role"]
      }
      gerencia_decision: {
        Args: { p_aprobar: boolean; p_note?: string; p_sic_id: string }
        Returns: {
          code: string
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          department: string | null
          description: string | null
          estimated_amount: number | null
          final_amount: number | null
          id: string
          is_service: boolean
          needed_by_date: string | null
          on_behalf_of: string | null
          parent_sic_id: string | null
          pending_order_step: string | null
          plant_id: string
          po_number: string | null
          project_id: string | null
          project_node_id: string | null
          provider_id: string | null
          purchase_type: string
          requester_id: string
          sequence: number
          status: Database["public"]["Enums"]["sic_status"]
          subject: string
          updated_at: string
          year: number
        }
        SetofOptions: {
          from: "*"
          to: "sics"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      get_contract_debt_usd: {
        Args: never
        Returns: {
          contract_id: string
          remaining_usd: number
        }[]
      }
      get_contract_installment_expected_usd: {
        Args: { p_contract_id: string; p_period_start: string }
        Returns: number
      }
      get_message_notifications: {
        Args: { p_limit?: number }
        Returns: {
          code: string
          id: string
          last_message_at: string
          status: Database["public"]["Enums"]["sic_status"]
          subject: string
        }[]
      }
      get_sic_messages: {
        Args: { p_sic_id: string }
        Returns: {
          author_id: string
          author_name: string
          body: string
          created_at: string
          id: string
        }[]
      }
      get_pending_notifications: {
        Args: { p_limit?: number }
        Returns: {
          code: string
          id: string
          status: Database["public"]["Enums"]["sic_status"]
          subject: string
          updated_at: string
        }[]
      }
      get_pending_quality_certificates: {
        Args: never
        Returns: {
          code: string
          item_description: string
          item_id: string
          sic_id: string
          status: Database["public"]["Enums"]["sic_status"]
          subject: string
          updated_at: string
        }[]
      }
      is_area_member_of_plant: {
        Args: { p_plant_id: string }
        Returns: boolean
      }
      has_module: {
        Args: { p_effective?: boolean; p_module: string }
        Returns: boolean
      }
      import_employees: {
        Args: { p_rows: Json }
        Returns: Json
      }
      is_jefe_of_plant: { Args: { p_plant_id: string }; Returns: boolean }
      sic_order_providers: {
        Args: { p_sic_id: string }
        Returns: {
          order_id: string
          provider_name: string
        }[]
      }
      issue_order: {
        Args: {
          p_is_service?: boolean
          p_note?: string
          p_order_id: string
          p_po_number?: string
          p_provider_id?: string
        }
        Returns: {
          code: string
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          department: string | null
          description: string | null
          estimated_amount: number | null
          final_amount: number | null
          id: string
          is_service: boolean
          needed_by_date: string | null
          on_behalf_of: string | null
          parent_sic_id: string | null
          pending_order_step: string | null
          plant_id: string
          po_number: string | null
          project_id: string | null
          project_node_id: string | null
          provider_id: string | null
          purchase_type: string
          requester_id: string
          sequence: number
          status: Database["public"]["Enums"]["sic_status"]
          subject: string
          updated_at: string
          year: number
        }
      }
      issue_po: {
        Args: {
          p_is_service?: boolean
          p_note?: string
          p_po_number?: string
          p_sic_id: string
        }
        Returns: {
          code: string
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          department: string | null
          description: string | null
          estimated_amount: number | null
          final_amount: number | null
          id: string
          is_service: boolean
          needed_by_date: string | null
          on_behalf_of: string | null
          parent_sic_id: string | null
          pending_order_step: string | null
          plant_id: string
          po_number: string | null
          project_id: string | null
          project_node_id: string | null
          provider_id: string | null
          purchase_type: string
          requester_id: string
          sequence: number
          status: Database["public"]["Enums"]["sic_status"]
          subject: string
          updated_at: string
          year: number
        }
        SetofOptions: {
          from: "*"
          to: "sics"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      jefe_review_sic: {
        Args: {
          p_decision: Database["public"]["Enums"]["compras_decision"]
          p_note?: string
          p_sic_id: string
        }
        Returns: {
          code: string
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          department: string | null
          description: string | null
          estimated_amount: number | null
          final_amount: number | null
          id: string
          is_service: boolean
          needed_by_date: string | null
          on_behalf_of: string | null
          parent_sic_id: string | null
          pending_order_step: string | null
          plant_id: string
          po_number: string | null
          project_id: string | null
          project_node_id: string | null
          provider_id: string | null
          purchase_type: string
          requester_id: string
          sequence: number
          status: Database["public"]["Enums"]["sic_status"]
          subject: string
          updated_at: string
          year: number
        }
        SetofOptions: {
          from: "*"
          to: "sics"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      log_employee_export: {
        Args: { p_count: number }
        Returns: undefined
      }
      mark_sic_messages_read: { Args: { p_sic_id: string }; Returns: undefined }
      post_sic_message: {
        Args: { p_body: string; p_sic_id: string }
        Returns: string
      }
      module_default: {
        Args: {
          p_module: string
          p_role: Database["public"]["Enums"]["user_role"]
        }
        Returns: boolean
      }
      my_plant_id: { Args: never; Returns: string }
      my_role: {
        Args: never
        Returns: Database["public"]["Enums"]["user_role"]
      }
      record_contract_usage: {
        Args: {
          p_hours: number
          p_item_id: string
          p_manual_expected_usd?: number
          p_manual_note?: string
          p_period_end: string
          p_period_start: string
          p_report_file_name: string
          p_report_storage_path: string
        }
        Returns: {
          created_at: string
          created_by: string | null
          hours: number
          id: string
          item_id: string
          manual_expected_usd: number | null
          manual_note: string | null
          period_end: string
          period_start: string
          report_file_name: string | null
          report_storage_path: string | null
        }
        SetofOptions: {
          from: "*"
          to: "contract_usage"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      record_delivery: {
        Args: {
          p_deliveries: Json
          p_note?: string
          p_order_id?: string
          p_sic_id: string
        }
        Returns: {
          code: string
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          department: string | null
          description: string | null
          estimated_amount: number | null
          final_amount: number | null
          id: string
          is_service: boolean
          needed_by_date: string | null
          on_behalf_of: string | null
          parent_sic_id: string | null
          pending_order_step: string | null
          plant_id: string
          po_number: string | null
          project_id: string | null
          project_node_id: string | null
          provider_id: string | null
          purchase_type: string
          requester_id: string
          sequence: number
          status: Database["public"]["Enums"]["sic_status"]
          subject: string
          updated_at: string
          year: number
        }
        SetofOptions: {
          from: "*"
          to: "sics"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      record_provider_invoice: {
        Args: {
          p_file_name: string
          p_fx_rate: number
          p_issue_date: string
          p_kind: Database["public"]["Enums"]["provider_invoice_kind"]
          p_lines?: Json
          p_net_amount: number
          p_number: string
          p_paid_invoice_id: string
          p_provider_id: string
          p_storage_path: string
          p_total_amount: number
          p_vat_amount: number
        }
        Returns: {
          created_at: string
          created_by: string | null
          file_name: string | null
          fx_rate: number | null
          id: string
          issue_date: string
          kind: Database["public"]["Enums"]["provider_invoice_kind"]
          net_amount: number | null
          number: string | null
          paid_invoice_id: string | null
          provider_id: string
          status: Database["public"]["Enums"]["provider_invoice_status"]
          storage_path: string | null
          total_amount: number
          vat_amount: number | null
          voided_at: string | null
          voided_by: string | null
          voided_reason: string | null
        }
        SetofOptions: {
          from: "*"
          to: "provider_invoices"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      register_shortfall: {
        Args: {
          p_create_child?: boolean
          p_items: Json
          p_new_amount?: number
          p_note?: string
          p_order_amounts?: Json
          p_sic_id: string
        }
        Returns: {
          code: string
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          department: string | null
          description: string | null
          estimated_amount: number | null
          final_amount: number | null
          id: string
          is_service: boolean
          needed_by_date: string | null
          on_behalf_of: string | null
          parent_sic_id: string | null
          pending_order_step: string | null
          plant_id: string
          po_number: string | null
          project_id: string | null
          project_node_id: string | null
          provider_id: string | null
          purchase_type: string
          requester_id: string
          sequence: number
          status: Database["public"]["Enums"]["sic_status"]
          subject: string
          updated_at: string
          year: number
        }
        SetofOptions: {
          from: "*"
          to: "sics"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      renew_contract: {
        Args: { p_contract_id: string; p_new_end_date: string; p_note?: string }
        Returns: {
          created_at: string
          created_by: string | null
          end_date: string
          id: string
          notes: string | null
          notice_days: number
          owner_id: string
          plant_id: string | null
          project_id: string | null
          provider_id: string
          renewal_months: number | null
          renewal_type: Database["public"]["Enums"]["contract_renewal_type"]
          return_note: string | null
          returned: boolean
          returned_at: string | null
          sic_id: string | null
          start_date: string
          updated_at: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "contracts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      return_contract: {
        Args: {
          p_act_file_name: string
          p_act_storage_path: string
          p_contract_id: string
          p_note: string
          p_return_date: string
        }
        Returns: {
          created_at: string
          created_by: string | null
          end_date: string
          id: string
          notes: string | null
          notice_days: number
          owner_id: string
          plant_id: string | null
          project_id: string | null
          provider_id: string
          renewal_months: number | null
          renewal_type: Database["public"]["Enums"]["contract_renewal_type"]
          return_note: string | null
          returned: boolean
          returned_at: string | null
          sic_id: string | null
          start_date: string
          updated_at: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "contracts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      void_contract: {
        Args: {
          p_contract_id: string
          p_reason: string
        }
        Returns: {
          created_at: string
          created_by: string | null
          end_date: string
          id: string
          notes: string | null
          notice_days: number
          owner_id: string
          plant_id: string | null
          project_id: string | null
          provider_id: string
          renewal_months: number | null
          renewal_type: Database["public"]["Enums"]["contract_renewal_type"]
          return_note: string | null
          returned: boolean
          returned_at: string | null
          sic_id: string | null
          start_date: string
          updated_at: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "contracts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      revert_sic_to_normal: {
        Args: { p_note?: string; p_sic_id: string }
        Returns: {
          code: string
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          department: string | null
          description: string | null
          estimated_amount: number | null
          final_amount: number | null
          id: string
          is_service: boolean
          needed_by_date: string | null
          on_behalf_of: string | null
          parent_sic_id: string | null
          pending_order_step: string | null
          plant_id: string
          po_number: string | null
          project_id: string | null
          project_node_id: string | null
          provider_id: string | null
          purchase_type: string
          requester_id: string
          sequence: number
          status: Database["public"]["Enums"]["sic_status"]
          subject: string
          updated_at: string
          year: number
        }
        SetofOptions: {
          from: "*"
          to: "sics"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      review_sic_items: {
        Args: { p_decisions: Json; p_note?: string; p_sic_id: string }
        Returns: {
          code: string
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          department: string | null
          description: string | null
          estimated_amount: number | null
          final_amount: number | null
          id: string
          is_service: boolean
          needed_by_date: string | null
          on_behalf_of: string | null
          parent_sic_id: string | null
          pending_order_step: string | null
          plant_id: string
          po_number: string | null
          project_id: string | null
          project_node_id: string | null
          provider_id: string | null
          purchase_type: string
          requester_id: string
          sequence: number
          status: Database["public"]["Enums"]["sic_status"]
          subject: string
          updated_at: string
          year: number
        }
        SetofOptions: {
          from: "*"
          to: "sics"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      roster_add_exception: {
        Args: {
          p_covers_employee_id?: string
          p_employee_id: string
          p_from: string
          p_kind: string
          p_note?: string
          p_reason?: string
          p_to: string
        }
        Returns: {
          covers_employee_id: string | null
          created_at: string
          created_by: string | null
          date_from: string
          date_to: string
          employee_id: string
          id: string
          kind: string
          note: string | null
          reason: string | null
        }
        SetofOptions: {
          from: "*"
          to: "roster_exceptions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      roster_assign_crew: {
        Args: { p_data: Json; p_employee_ids: string[] }
        Returns: number
      }
      roster_assignments_list: {
        Args: {
          p_from?: string
          p_only_current?: boolean
          p_site_id?: string
          p_to?: string
        }
        Returns: {
          alternate_shift: boolean
          anchor_date: string
          crew_id: string | null
          crew_name: string | null
          employee_id: string
          employee_status: string
          first_name: string
          id: string
          last_name: string
          legajo: string | null
          pattern_id: string
          pattern_name: string
          position_id: string | null
          position_name: string | null
          shift: string
          site_id: string
          site_name: string
          valid_from: string
          valid_to: string | null
        }[]
      }
      roster_change_assignment: {
        Args: { p_data: Json; p_effective_from: string; p_id: string }
        Returns: {
          alternate_shift: boolean
          anchor_date: string
          created_at: string
          created_by: string | null
          crew_id: string | null
          employee_id: string
          id: string
          pattern_id: string
          position_id: string | null
          shift: string
          site_id: string
          updated_at: string
          updated_by: string | null
          valid_from: string
          valid_to: string | null
        }
        SetofOptions: {
          from: "*"
          to: "roster_assignments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      roster_create_assignment: {
        Args: { p_data: Json }
        Returns: {
          alternate_shift: boolean
          anchor_date: string
          created_at: string
          created_by: string | null
          crew_id: string | null
          employee_id: string
          id: string
          pattern_id: string
          position_id: string | null
          shift: string
          site_id: string
          updated_at: string
          updated_by: string | null
          valid_from: string
          valid_to: string | null
        }
        SetofOptions: {
          from: "*"
          to: "roster_assignments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      roster_delete_exception: {
        Args: { p_id: string }
        Returns: undefined
      }
      roster_employee_options: {
        Args: never
        Returns: {
          first_name: string
          id: string
          last_name: string
          legajo: string | null
          status: string
        }[]
      }
      roster_save_crew: {
        Args: {
          p_active?: boolean
          p_id: string | null
          p_name: string
          p_site_id: string
        }
        Returns: {
          active: boolean
          created_at: string
          id: string
          name: string
          site_id: string
        }
        SetofOptions: {
          from: "*"
          to: "roster_crews"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      roster_save_pattern: {
        Args: {
          p_active?: boolean
          p_id: string | null
          p_name: string
          p_rest_days: number
          p_travel_in_days?: number
          p_travel_inside_cycle?: boolean
          p_travel_out_days?: number
          p_work_days: number
        }
        Returns: {
          active: boolean
          created_at: string
          id: string
          name: string
          rest_days: number
          travel_in_days: number
          travel_inside_cycle: boolean
          travel_out_days: number
          work_days: number
        }
        SetofOptions: {
          from: "*"
          to: "roster_patterns"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      roster_save_position: {
        Args: {
          p_active?: boolean
          p_id: string | null
          p_name: string
          p_required_count?: number
          p_shift?: string
          p_site_id: string
        }
        Returns: {
          active: boolean
          created_at: string
          id: string
          name: string
          required_count: number
          shift: string
          site_id: string
        }
        SetofOptions: {
          from: "*"
          to: "roster_positions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      roster_save_site: {
        Args: {
          p_active?: boolean
          p_code?: string
          p_id: string | null
          p_name: string
        }
        Returns: {
          active: boolean
          code: string | null
          created_at: string
          id: string
          name: string
        }
        SetofOptions: {
          from: "*"
          to: "roster_sites"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      roster_state: {
        Args: { p_from: string; p_site_id?: string; p_to: string }
        Returns: {
          assignment_id: string
          base_state: string
          crew_id: string | null
          day: string
          employee_id: string
          extended: boolean
          position_id: string | null
          shift: string | null
          site_id: string
          state: string
        }[]
      }
      roster_void_assignment: { Args: { p_id: string; p_reason?: string }; Returns: undefined }
      roster_actual_state: {
        Args: { p_from: string; p_site_id?: string; p_to: string }
        Returns: {
          assignment_id: string
          base_state: string
          closed: boolean
          confirmed: boolean
          crew_id: string | null
          day: string
          differs: boolean
          employee_id: string
          extended: boolean
          holiday_name: string | null
          hours_extra100: number
          hours_extra50: number
          hours_night: number
          hours_normal: number
          hours_travel: number
          is_holiday: boolean
          note: string | null
          plan_shift: string | null
          plan_state: string
          position_id: string | null
          reason: string | null
          shift: string | null
          site_id: string
          state: string
        }[]
      }
      roster_hours_summary: {
        Args: { p_from: string; p_site_id?: string; p_to: string }
        Returns: {
          crew_name: string | null
          days_absent: number
          days_holiday_worked: number
          days_license: number
          days_other: number
          days_rest: number
          days_sick: number
          days_travel: number
          days_unconfirmed: number
          days_vacation: number
          days_worked: number
          employee_id: string
          first_name: string
          hours_extra100: number
          hours_extra50: number
          hours_night: number
          hours_normal: number
          hours_total: number
          hours_travel: number
          last_name: string
          legajo: string | null
          site_names: string | null
        }[]
      }
      roster_cost_summary: {
        Args: { p_from: string; p_site_id?: string; p_to: string }
        Returns: {
          cost: number
          currency: string | null
          days_without_rate: number
          employee_id: string
          rate: number | null
        }[]
      }
      roster_job_categories: { Args: never; Returns: { job_category: string }[] }
      roster_rates_list: {
        Args: never
        Returns: {
          currency: string
          employee_id: string | null
          first_name: string | null
          hourly_rate: number
          id: string
          job_category: string | null
          last_name: string | null
          legajo: string | null
          note: string | null
          valid_from: string
          valid_to: string | null
        }[]
      }
      roster_save_rate: {
        Args: { p_currency: string; p_employee_id: string; p_from: string; p_job_category: string; p_note?: string; p_rate: number }
        Returns: Database["public"]["Tables"]["roster_rates"]["Row"]
      }
      roster_delete_rate: { Args: { p_id: string }; Returns: undefined }
      roster_save_day_record: {
        Args: { p_data: Json; p_day: string; p_employee_id: string }
        Returns: Database["public"]["Tables"]["roster_day_records"]["Row"]
      }
      roster_delete_day_record: { Args: { p_day: string; p_employee_id: string }; Returns: undefined }
      roster_confirm_range: {
        Args: { p_crew_id?: string; p_employee_ids?: string[]; p_from: string; p_site_id: string; p_to: string }
        Returns: number
      }
      roster_save_holiday: {
        Args: { p_active?: boolean; p_day: string; p_id: string; p_name: string; p_scope?: string; p_site_id?: string }
        Returns: Database["public"]["Tables"]["roster_holidays"]["Row"]
      }
      roster_delete_holiday: { Args: { p_id: string }; Returns: undefined }
      roster_save_pay_rules: {
        Args: { p_data: Json }
        Returns: Database["public"]["Tables"]["roster_pay_rules"]["Row"]
      }
      roster_close_period: {
        Args: { p_from: string; p_note?: string; p_site_id?: string; p_to: string }
        Returns: Database["public"]["Tables"]["roster_closures"]["Row"]
      }
      roster_reopen_period: {
        Args: { p_id: string; p_reason: string }
        Returns: Database["public"]["Tables"]["roster_closures"]["Row"]
      }
      roster_update_assignment: {
        Args: { p_data: Json; p_id: string }
        Returns: {
          alternate_shift: boolean
          anchor_date: string
          created_at: string
          created_by: string | null
          crew_id: string | null
          employee_id: string
          id: string
          pattern_id: string
          position_id: string | null
          shift: string
          site_id: string
          updated_at: string
          updated_by: string | null
          valid_from: string
          valid_to: string | null
        }
        SetofOptions: {
          from: "*"
          to: "roster_assignments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_contract_alert_attended: {
        Args: { p_attended: boolean; p_kind: string; p_target_id: string }
        Returns: undefined
      }
      set_contract_item_internal_number: {
        Args: { p_internal_number: string; p_item_id: string }
        Returns: {
          chassis_number: string | null
          contract_id: string
          created_at: string
          description: string
          domain: string | null
          engine_number: string | null
          id: string
          identifier: string | null
          internal_number: string | null
          type: Database["public"]["Enums"]["contract_item_type"]
        }
        SetofOptions: {
          from: "*"
          to: "contract_items"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_my_avatar: { Args: { p_path?: string }; Returns: undefined }
      set_employee_status: {
        Args: {
          p_date?: string
          p_id: string
          p_note?: string
          p_status: string
        }
        Returns: {
          birth_date: string | null
          cuil: string | null
          created_at: string
          created_by: string | null
          dni: string
          first_name: string
          hire_date: string | null
          id: string
          job_category: string | null
          last_name: string
          legajo: string | null
          plant_id: string | null
          position: string | null
          profile_id: string | null
          status: string
          termination_date: string | null
          updated_at: string
          updated_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "employees"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_order_amount: {
        Args: { p_amount: number; p_note?: string; p_order_id: string }
        Returns: {
          code: string
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          department: string | null
          description: string | null
          estimated_amount: number | null
          final_amount: number | null
          id: string
          is_service: boolean
          needed_by_date: string | null
          on_behalf_of: string | null
          parent_sic_id: string | null
          pending_order_step: string | null
          plant_id: string
          po_number: string | null
          project_id: string | null
          project_node_id: string | null
          provider_id: string | null
          purchase_type: string
          requester_id: string
          sequence: number
          status: Database["public"]["Enums"]["sic_status"]
          subject: string
          updated_at: string
          year: number
        }
        SetofOptions: {
          from: "*"
          to: "sics"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_sic_current_account_amount: {
        Args: { p_amount: number; p_note?: string; p_sic_id: string }
        Returns: {
          code: string
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          department: string | null
          description: string | null
          estimated_amount: number | null
          final_amount: number | null
          id: string
          is_service: boolean
          needed_by_date: string | null
          on_behalf_of: string | null
          parent_sic_id: string | null
          pending_order_step: string | null
          plant_id: string
          po_number: string | null
          project_id: string | null
          project_node_id: string | null
          provider_id: string | null
          purchase_type: string
          requester_id: string
          sequence: number
          status: Database["public"]["Enums"]["sic_status"]
          subject: string
          updated_at: string
          year: number
        }
        SetofOptions: {
          from: "*"
          to: "sics"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      staff_add_user_access: {
        Args: {
          p_department?: string
          p_email: string
          p_full_name: string
          p_plant_id?: string
          p_role: Database["public"]["Enums"]["user_role"]
        }
        Returns: {
          active: boolean
          created_at: string
          department: string | null
          email: string
          full_name: string | null
          id: string
          plant_id: string | null
          role: Database["public"]["Enums"]["user_role"]
        }
        SetofOptions: {
          from: "*"
          to: "user_provisioning"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      staff_delete_user_access: { Args: { p_id: string }; Returns: undefined }
      staff_set_user_modules: {
        Args: { p_overrides: Json; p_profile_id: string }
        Returns: {
          acting_as_role: Database["public"]["Enums"]["user_role"] | null
          active: boolean
          avatar_path: string | null
          created_at: string
          department: string | null
          email: string
          full_name: string | null
          id: string
          module_overrides: Json
          plant_id: string | null
          role: Database["public"]["Enums"]["user_role"] | null
        }
        SetofOptions: {
          from: "*"
          to: "profiles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      staff_update_user: {
        Args: {
          p_active: boolean
          p_department: string
          p_plant_id: string
          p_profile_id: string
          p_role: Database["public"]["Enums"]["user_role"]
        }
        Returns: {
          acting_as_role: Database["public"]["Enums"]["user_role"] | null
          active: boolean
          avatar_path: string | null
          module_overrides: Json
          created_at: string
          department: string | null
          email: string
          full_name: string | null
          id: string
          plant_id: string | null
          role: Database["public"]["Enums"]["user_role"] | null
        }
        SetofOptions: {
          from: "*"
          to: "profiles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      staff_update_user_access: {
        Args: {
          p_active: boolean
          p_department: string
          p_full_name: string
          p_id: string
          p_plant_id: string
          p_role: Database["public"]["Enums"]["user_role"]
        }
        Returns: {
          active: boolean
          created_at: string
          department: string | null
          email: string
          full_name: string | null
          id: string
          plant_id: string | null
          role: Database["public"]["Enums"]["user_role"]
        }
        SetofOptions: {
          from: "*"
          to: "user_provisioning"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      submit_quotes: {
        Args: {
          p_final_amount?: number
          p_note?: string
          p_orders?: Json
          p_sic_id: string
        }
        Returns: {
          code: string
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          department: string | null
          description: string | null
          estimated_amount: number | null
          final_amount: number | null
          id: string
          is_service: boolean
          needed_by_date: string | null
          on_behalf_of: string | null
          parent_sic_id: string | null
          pending_order_step: string | null
          plant_id: string
          po_number: string | null
          project_id: string | null
          project_node_id: string | null
          provider_id: string | null
          purchase_type: string
          requester_id: string
          sequence: number
          status: Database["public"]["Enums"]["sic_status"]
          subject: string
          updated_at: string
          year: number
        }
        SetofOptions: {
          from: "*"
          to: "sics"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      technical_review: {
        Args: { p_aprobar: boolean; p_note?: string; p_sic_id: string }
        Returns: {
          code: string
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          department: string | null
          description: string | null
          estimated_amount: number | null
          final_amount: number | null
          id: string
          is_service: boolean
          needed_by_date: string | null
          on_behalf_of: string | null
          parent_sic_id: string | null
          pending_order_step: string | null
          plant_id: string
          po_number: string | null
          project_id: string | null
          project_node_id: string | null
          provider_id: string | null
          purchase_type: string
          requester_id: string
          sequence: number
          status: Database["public"]["Enums"]["sic_status"]
          subject: string
          updated_at: string
          year: number
        }
        SetofOptions: {
          from: "*"
          to: "sics"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      update_contract: {
        Args: {
          p_contract_id: string
          p_end_date: string
          p_notes: string
          p_notice_days: number
          p_renewal_months: number
          p_renewal_type: Database["public"]["Enums"]["contract_renewal_type"]
          p_start_date: string
        }
        Returns: {
          created_at: string
          created_by: string | null
          end_date: string
          id: string
          notes: string | null
          notice_days: number
          owner_id: string
          plant_id: string | null
          project_id: string | null
          provider_id: string
          renewal_months: number | null
          renewal_type: Database["public"]["Enums"]["contract_renewal_type"]
          return_note: string | null
          returned: boolean
          returned_at: string | null
          sic_id: string | null
          start_date: string
          updated_at: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "contracts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      update_contract_item: {
        Args: {
          p_chassis_number: string
          p_description: string
          p_domain: string
          p_engine_number: string
          p_identifier: string
          p_item_id: string
        }
        Returns: {
          chassis_number: string | null
          contract_id: string
          created_at: string
          description: string
          domain: string | null
          engine_number: string | null
          id: string
          identifier: string | null
          internal_number: string | null
          type: Database["public"]["Enums"]["contract_item_type"]
        }
        SetofOptions: {
          from: "*"
          to: "contract_items"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      update_employee: {
        Args: { p_data: Json; p_id: string }
        Returns: {
          birth_date: string | null
          cuil: string | null
          created_at: string
          created_by: string | null
          dni: string
          first_name: string
          hire_date: string | null
          id: string
          job_category: string | null
          last_name: string
          legajo: string | null
          plant_id: string | null
          position: string | null
          profile_id: string | null
          status: string
          termination_date: string | null
          updated_at: string
          updated_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "employees"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      update_provider_invoice: {
        Args: {
          p_file_name: string
          p_fx_rate: number
          p_invoice_id: string
          p_issue_date: string
          p_net_amount: number
          p_number: string
          p_storage_path: string
          p_total_amount: number
          p_vat_amount: number
        }
        Returns: {
          created_at: string
          created_by: string | null
          file_name: string | null
          fx_rate: number | null
          id: string
          issue_date: string
          kind: Database["public"]["Enums"]["provider_invoice_kind"]
          net_amount: number | null
          number: string | null
          paid_invoice_id: string | null
          provider_id: string
          status: Database["public"]["Enums"]["provider_invoice_status"]
          storage_path: string | null
          total_amount: number
          vat_amount: number | null
          voided_at: string | null
          voided_by: string | null
          voided_reason: string | null
        }
        SetofOptions: {
          from: "*"
          to: "provider_invoices"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      update_sic_details: {
        Args: {
          p_items: Json
          p_needed_by_date: string
          p_project_id: string
          p_project_node_id?: string | null
          p_set_project_node?: boolean
          p_sic_id: string
          p_subject: string
        }
        Returns: {
          code: string
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          department: string | null
          description: string | null
          estimated_amount: number | null
          final_amount: number | null
          id: string
          is_service: boolean
          needed_by_date: string | null
          on_behalf_of: string | null
          parent_sic_id: string | null
          pending_order_step: string | null
          plant_id: string
          po_number: string | null
          project_id: string | null
          project_node_id: string | null
          provider_id: string | null
          purchase_type: string
          requester_id: string
          sequence: number
          status: Database["public"]["Enums"]["sic_status"]
          subject: string
          updated_at: string
          year: number
        }
        SetofOptions: {
          from: "*"
          to: "sics"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      void_provider_invoice: {
        Args: { p_invoice_id: string; p_reason: string }
        Returns: {
          created_at: string
          created_by: string | null
          file_name: string | null
          fx_rate: number | null
          id: string
          issue_date: string
          kind: Database["public"]["Enums"]["provider_invoice_kind"]
          net_amount: number | null
          number: string | null
          paid_invoice_id: string | null
          provider_id: string
          status: Database["public"]["Enums"]["provider_invoice_status"]
          storage_path: string | null
          total_amount: number
          vat_amount: number | null
          voided_at: string | null
          voided_by: string | null
          voided_reason: string | null
        }
        SetofOptions: {
          from: "*"
          to: "provider_invoices"
          isOneToOne: true
          isSetofReturn: false
        }
      }
    }
    Enums: {
      compras_decision: "aceptar" | "rechazar" | "observar"
      contract_document_type:
        | "contrato"
        | "adenda"
        | "condiciones"
        | "seguro"
        | "acta_devolucion"
        | "informe_horas"
        | "otro"
      contract_installment_status:
        | "pendiente_de_factura"
        | "facturada"
        | "pagada"
        | "con_diferencia"
        | "diferencia_aceptada"
      contract_item_type: "maquina" | "camioneta" | "herramienta"
      contract_renewal_type: "automatica" | "expresa" | "sin_renovacion"
      currency_code: "ARS" | "USD"
      provider_invoice_kind: "factura" | "nota_credito" | "pago"
      provider_invoice_status: "vigente" | "anulado"
      sic_file_type:
        | "cotizacion"
        | "comparacion"
        | "orden_compra"
        | "remito"
        | "factura"
        | "otro"
        | "referencia"
        | "certificado_calidad"
      sic_status:
        | "enviada"
        | "en_observacion"
        | "rechazada_compras"
        | "cotizando"
        | "pendiente_validacion_tecnica"
        | "pendiente_aprobacion_gerencia"
        | "rechazada_gerencia"
        | "aprobada"
        | "orden_emitida"
        | "recibida"
        | "cerrada"
        | "anulada"
        | "pendiente_aprobacion_jefe"
        | "rechazada_jefe"
      user_role:
        | "admin"
        | "gerencia"
        | "compras"
        | "panol"
        | "area"
        | "operativo"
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
      compras_decision: ["aceptar", "rechazar", "observar"],
      contract_document_type: [
        "contrato",
        "adenda",
        "condiciones",
        "seguro",
        "acta_devolucion",
        "informe_horas",
        "otro",
      ],
      contract_installment_status: [
        "pendiente_de_factura",
        "facturada",
        "pagada",
        "con_diferencia",
        "diferencia_aceptada",
      ],
      contract_item_type: ["maquina", "camioneta", "herramienta"],
      contract_renewal_type: ["automatica", "expresa", "sin_renovacion"],
      currency_code: ["ARS", "USD"],
      provider_invoice_kind: ["factura", "nota_credito", "pago"],
      provider_invoice_status: ["vigente", "anulado"],
      sic_file_type: [
        "cotizacion",
        "comparacion",
        "orden_compra",
        "remito",
        "factura",
        "otro",
        "referencia",
        "certificado_calidad",
      ],
      sic_status: [
        "enviada",
        "en_observacion",
        "rechazada_compras",
        "cotizando",
        "pendiente_validacion_tecnica",
        "pendiente_aprobacion_gerencia",
        "rechazada_gerencia",
        "aprobada",
        "orden_emitida",
        "recibida",
        "cerrada",
        "anulada",
        "pendiente_aprobacion_jefe",
        "rechazada_jefe",
      ],
      user_role: ["admin", "gerencia", "compras", "panol", "area", "operativo"],
    },
  },
} as const
