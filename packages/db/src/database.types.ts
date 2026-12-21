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
    PostgrestVersion: "14.17"
  }
  public: {
    Tables: {
      admin_audit_log: {
        Row: {
          action: string
          actor_email: string | null
          actor_id: string
          after: Json | null
          before: Json | null
          created_at: string
          id: string
          ip: string | null
          summary: string
          target_id: string | null
          target_type: string | null
        }
        Insert: {
          action: string
          actor_email?: string | null
          actor_id: string
          after?: Json | null
          before?: Json | null
          created_at?: string
          id?: string
          ip?: string | null
          summary: string
          target_id?: string | null
          target_type?: string | null
        }
        Update: {
          action?: string
          actor_email?: string | null
          actor_id?: string
          after?: Json | null
          before?: Json | null
          created_at?: string
          id?: string
          ip?: string | null
          summary?: string
          target_id?: string | null
          target_type?: string | null
        }
        Relationships: []
      }
      api_keys: {
        Row: {
          created_at: string
          expires_at: string | null
          id: string
          is_active: boolean
          key_hash: string
          key_prefix: string
          label: string | null
          last_used_at: string | null
          scopes: string[]
          store_id: string
        }
        Insert: {
          created_at?: string
          expires_at?: string | null
          id?: string
          is_active?: boolean
          key_hash: string
          key_prefix: string
          label?: string | null
          last_used_at?: string | null
          scopes?: string[]
          store_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string | null
          id?: string
          is_active?: boolean
          key_hash?: string
          key_prefix?: string
          label?: string | null
          last_used_at?: string | null
          scopes?: string[]
          store_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "api_keys_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      auth_handoff_tickets: {
        Row: {
          code_challenge: string | null
          created_at: string
          expires_at: string
          id: string
          redirect_to: string
          sealed_tokens: string
          used_at: string | null
        }
        Insert: {
          code_challenge?: string | null
          created_at?: string
          expires_at: string
          id: string
          redirect_to?: string
          sealed_tokens: string
          used_at?: string | null
        }
        Update: {
          code_challenge?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          redirect_to?: string
          sealed_tokens?: string
          used_at?: string | null
        }
        Relationships: []
      }
      beta_signups: {
        Row: {
          created_at: string | null
          email: string
          group_added_at: string | null
          group_error: string | null
          group_status: string
          id: string
          source: string | null
        }
        Insert: {
          created_at?: string | null
          email: string
          group_added_at?: string | null
          group_error?: string | null
          group_status?: string
          id?: string
          source?: string | null
        }
        Update: {
          created_at?: string | null
          email?: string
          group_added_at?: string | null
          group_error?: string | null
          group_status?: string
          id?: string
          source?: string | null
        }
        Relationships: []
      }
      blog_authors: {
        Row: {
          avatar_url: string | null
          bio: string | null
          created_at: string
          id: string
          name: string
          store_id: string
          updated_at: string
          user_id: string | null
        }
        Insert: {
          avatar_url?: string | null
          bio?: string | null
          created_at?: string
          id?: string
          name: string
          store_id: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          avatar_url?: string | null
          bio?: string | null
          created_at?: string
          id?: string
          name?: string
          store_id?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "blog_authors_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blog_authors_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      blog_posts: {
        Row: {
          author_id: string | null
          content: string
          cover_image: string | null
          created_at: string
          excerpt: string | null
          id: string
          is_published: boolean
          metadata: Json
          published_at: string | null
          reading_time_minutes: number | null
          slug: string
          store_id: string
          tags: string[]
          title: string
          updated_at: string
        }
        Insert: {
          author_id?: string | null
          content?: string
          cover_image?: string | null
          created_at?: string
          excerpt?: string | null
          id?: string
          is_published?: boolean
          metadata?: Json
          published_at?: string | null
          reading_time_minutes?: number | null
          slug: string
          store_id: string
          tags?: string[]
          title: string
          updated_at?: string
        }
        Update: {
          author_id?: string | null
          content?: string
          cover_image?: string | null
          created_at?: string
          excerpt?: string | null
          id?: string
          is_published?: boolean
          metadata?: Json
          published_at?: string | null
          reading_time_minutes?: number | null
          slug?: string
          store_id?: string
          tags?: string[]
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "blog_posts_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "blog_authors"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blog_posts_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      collection_products: {
        Row: {
          collection_id: string
          created_at: string | null
          position: number | null
          product_id: string
        }
        Insert: {
          collection_id: string
          created_at?: string | null
          position?: number | null
          product_id: string
        }
        Update: {
          collection_id?: string
          created_at?: string | null
          position?: number | null
          product_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "collection_products_collection_id_fkey"
            columns: ["collection_id"]
            isOneToOne: false
            referencedRelation: "collections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "collection_products_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      collections: {
        Row: {
          created_at: string | null
          description: string | null
          id: string
          image_url: string | null
          is_active: boolean | null
          metadata: Json | null
          name: string
          position: number | null
          slug: string
          store_id: string
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          description?: string | null
          id?: string
          image_url?: string | null
          is_active?: boolean | null
          metadata?: Json | null
          name: string
          position?: number | null
          slug: string
          store_id: string
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          description?: string | null
          id?: string
          image_url?: string | null
          is_active?: boolean | null
          metadata?: Json | null
          name?: string
          position?: number | null
          slug?: string
          store_id?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "collections_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_submissions: {
        Row: {
          created_at: string
          email: string | null
          id: string
          message: string
          name: string
          order_ref: string | null
          phone: string | null
          store_id: string
        }
        Insert: {
          created_at?: string
          email?: string | null
          id?: string
          message: string
          name: string
          order_ref?: string | null
          phone?: string | null
          store_id: string
        }
        Update: {
          created_at?: string
          email?: string | null
          id?: string
          message?: string
          name?: string
          order_ref?: string | null
          phone?: string | null
          store_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "contact_submissions_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          addresses: Json | null
          company: string | null
          created_at: string | null
          email: string | null
          first_name: string | null
          id: string
          last_name: string | null
          metadata: Json | null
          mpesa_phone: string | null
          notes: string | null
          order_count: number | null
          phone: string | null
          store_id: string
          tags: string[] | null
          total_spent: number | null
          updated_at: string | null
          whatsapp_number: string | null
        }
        Insert: {
          addresses?: Json | null
          company?: string | null
          created_at?: string | null
          email?: string | null
          first_name?: string | null
          id?: string
          last_name?: string | null
          metadata?: Json | null
          mpesa_phone?: string | null
          notes?: string | null
          order_count?: number | null
          phone?: string | null
          store_id: string
          tags?: string[] | null
          total_spent?: number | null
          updated_at?: string | null
          whatsapp_number?: string | null
        }
        Update: {
          addresses?: Json | null
          company?: string | null
          created_at?: string | null
          email?: string | null
          first_name?: string | null
          id?: string
          last_name?: string | null
          metadata?: Json | null
          mpesa_phone?: string | null
          notes?: string | null
          order_count?: number | null
          phone?: string | null
          store_id?: string
          tags?: string[] | null
          total_spent?: number | null
          updated_at?: string | null
          whatsapp_number?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customers_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_options: {
        Row: {
          courier_name: string
          created_at: string
          id: string
          is_active: boolean
          notes: string | null
          store_id: string
          tracking_url_template: string | null
          updated_at: string
        }
        Insert: {
          courier_name: string
          created_at?: string
          id?: string
          is_active?: boolean
          notes?: string | null
          store_id: string
          tracking_url_template?: string | null
          updated_at?: string
        }
        Update: {
          courier_name?: string
          created_at?: string
          id?: string
          is_active?: boolean
          notes?: string | null
          store_id?: string
          tracking_url_template?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "delivery_options_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_zones: {
        Row: {
          available: boolean
          created_at: string
          id: string
          location_name: string
          rate: number | null
          store_id: string
          updated_at: string
        }
        Insert: {
          available?: boolean
          created_at?: string
          id?: string
          location_name: string
          rate?: number | null
          store_id: string
          updated_at?: string
        }
        Update: {
          available?: boolean
          created_at?: string
          id?: string
          location_name?: string
          rate?: number | null
          store_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "delivery_zones_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      device_push_tokens: {
        Row: {
          app: string | null
          expo_push_token: string
          id: string
          platform: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          app?: string | null
          expo_push_token: string
          id?: string
          platform?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          app?: string | null
          expo_push_token?: string
          id?: string
          platform?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      discount_codes: {
        Row: {
          code: string
          created_at: string | null
          ends_at: string | null
          id: string
          is_active: boolean | null
          minimum_purchase_amount: number | null
          starts_at: string | null
          store_id: string
          type: string
          updated_at: string | null
          usage_count: number | null
          usage_limit: number | null
          value: number
        }
        Insert: {
          code: string
          created_at?: string | null
          ends_at?: string | null
          id?: string
          is_active?: boolean | null
          minimum_purchase_amount?: number | null
          starts_at?: string | null
          store_id: string
          type: string
          updated_at?: string | null
          usage_count?: number | null
          usage_limit?: number | null
          value: number
        }
        Update: {
          code?: string
          created_at?: string | null
          ends_at?: string | null
          id?: string
          is_active?: boolean | null
          minimum_purchase_amount?: number | null
          starts_at?: string | null
          store_id?: string
          type?: string
          updated_at?: string | null
          usage_count?: number | null
          usage_limit?: number | null
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "discount_codes_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      docs_pages: {
        Row: {
          data: Json
          id: string
          position: number
          updated_at: string
        }
        Insert: {
          data: Json
          id: string
          position?: number
          updated_at?: string
        }
        Update: {
          data?: Json
          id?: string
          position?: number
          updated_at?: string
        }
        Relationships: []
      }
      docs_pages_backup_20261023: {
        Row: {
          data: Json | null
          id: string | null
          position: number | null
          updated_at: string | null
        }
        Insert: {
          data?: Json | null
          id?: string | null
          position?: number | null
          updated_at?: string | null
        }
        Update: {
          data?: Json | null
          id?: string | null
          position?: number | null
          updated_at?: string | null
        }
        Relationships: []
      }
      nuru_chat_messages: {
        Row: {
          context_note_ids: string[]
          created_at: string
          id: string
          role: string
          session_id: string | null
          text: string
          user_id: string
        }
        Insert: {
          context_note_ids?: string[]
          created_at?: string
          id?: string
          role: string
          session_id?: string | null
          text: string
          user_id: string
        }
        Update: {
          context_note_ids?: string[]
          created_at?: string
          id?: string
          role?: string
          session_id?: string | null
          text?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "nuru_chat_messages_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "nuru_chat_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nuru_chat_messages_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      nuru_chat_sessions: {
        Row: {
          created_at: string
          id: string
          title: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          title?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "nuru_chat_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      nuru_note_chunks: {
        Row: {
          chunk_index: number
          content: string
          embedding: string
          id: string
          note_id: string
          status: string
          uploader_id: string
        }
        Insert: {
          chunk_index: number
          content: string
          embedding: string
          id?: string
          note_id: string
          status?: string
          uploader_id: string
        }
        Update: {
          chunk_index?: number
          content?: string
          embedding?: string
          id?: string
          note_id?: string
          status?: string
          uploader_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "nuru_note_chunks_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: false
            referencedRelation: "nuru_notes"
            referencedColumns: ["id"]
          },
        ]
      }
      nuru_notes: {
        Row: {
          created_at: string
          extraction_status: string
          file_url: string | null
          id: string
          original_content: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          source: string
          status: string
          subject: string | null
          title: string | null
          uploader_id: string
        }
        Insert: {
          created_at?: string
          extraction_status?: string
          file_url?: string | null
          id?: string
          original_content?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          source: string
          status?: string
          subject?: string | null
          title?: string | null
          uploader_id: string
        }
        Update: {
          created_at?: string
          extraction_status?: string
          file_url?: string | null
          id?: string
          original_content?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          source?: string
          status?: string
          subject?: string | null
          title?: string | null
          uploader_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "nuru_notes_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nuru_notes_uploader_id_fkey"
            columns: ["uploader_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      oauth_states: {
        Row: {
          created_at: string
          expires_at: string
          state: string
        }
        Insert: {
          created_at?: string
          expires_at?: string
          state: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          state?: string
        }
        Relationships: []
      }
      order_items: {
        Row: {
          created_at: string | null
          id: string
          image_url: string | null
          metadata: Json | null
          order_id: string
          price: number
          product_id: string | null
          quantity: number
          sku: string | null
          title: string
          total: number
          variant_id: string | null
          variant_title: string | null
        }
        Insert: {
          created_at?: string | null
          id?: string
          image_url?: string | null
          metadata?: Json | null
          order_id: string
          price: number
          product_id?: string | null
          quantity: number
          sku?: string | null
          title: string
          total: number
          variant_id?: string | null
          variant_title?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          image_url?: string | null
          metadata?: Json | null
          order_id?: string
          price?: number
          product_id?: string | null
          quantity?: number
          sku?: string | null
          title?: string
          total?: number
          variant_id?: string | null
          variant_title?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          billing_address: Json | null
          created_at: string | null
          currency: string
          customer_email: string | null
          customer_id: string | null
          customer_phone: string | null
          delivery_option_id: string | null
          delivery_zone_id: string | null
          discount: number | null
          fulfillment_status: string | null
          id: string
          metadata: Json | null
          notes: string | null
          order_number: string
          shipping: number | null
          shipping_address: Json | null
          source: string | null
          status: string
          store_id: string
          subtotal: number
          tags: string[] | null
          tax: number | null
          total: number
          tracking_number: string | null
          updated_at: string | null
        }
        Insert: {
          billing_address?: Json | null
          created_at?: string | null
          currency?: string
          customer_email?: string | null
          customer_id?: string | null
          customer_phone?: string | null
          delivery_option_id?: string | null
          delivery_zone_id?: string | null
          discount?: number | null
          fulfillment_status?: string | null
          id?: string
          metadata?: Json | null
          notes?: string | null
          order_number: string
          shipping?: number | null
          shipping_address?: Json | null
          source?: string | null
          status?: string
          store_id: string
          subtotal?: number
          tags?: string[] | null
          tax?: number | null
          total: number
          tracking_number?: string | null
          updated_at?: string | null
        }
        Update: {
          billing_address?: Json | null
          created_at?: string | null
          currency?: string
          customer_email?: string | null
          customer_id?: string | null
          customer_phone?: string | null
          delivery_option_id?: string | null
          delivery_zone_id?: string | null
          discount?: number | null
          fulfillment_status?: string | null
          id?: string
          metadata?: Json | null
          notes?: string | null
          order_number?: string
          shipping?: number | null
          shipping_address?: Json | null
          source?: string | null
          status?: string
          store_id?: string
          subtotal?: number
          tags?: string[] | null
          tax?: number | null
          total?: number
          tracking_number?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_delivery_option_id_fkey"
            columns: ["delivery_option_id"]
            isOneToOne: false
            referencedRelation: "delivery_options"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_delivery_zone_id_fkey"
            columns: ["delivery_zone_id"]
            isOneToOne: false
            referencedRelation: "delivery_zones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      org_integrations: {
        Row: {
          config: Json
          created_at: string
          id: string
          is_active: boolean
          org_id: string
          provider: string
          updated_at: string
          webhook_secret: string | null
        }
        Insert: {
          config?: Json
          created_at?: string
          id?: string
          is_active?: boolean
          org_id: string
          provider: string
          updated_at?: string
          webhook_secret?: string | null
        }
        Update: {
          config?: Json
          created_at?: string
          id?: string
          is_active?: boolean
          org_id?: string
          provider?: string
          updated_at?: string
          webhook_secret?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "org_integrations_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      org_invites: {
        Row: {
          accepted_at: string | null
          created_at: string | null
          email: string
          expires_at: string
          id: string
          invited_by: string | null
          org_id: string
          role: string
          token: string
        }
        Insert: {
          accepted_at?: string | null
          created_at?: string | null
          email: string
          expires_at?: string
          id?: string
          invited_by?: string | null
          org_id: string
          role: string
          token?: string
        }
        Update: {
          accepted_at?: string | null
          created_at?: string | null
          email?: string
          expires_at?: string
          id?: string
          invited_by?: string | null
          org_id?: string
          role?: string
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "org_invites_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_invites_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      org_members: {
        Row: {
          created_at: string
          id: string
          org_id: string
          permissions: Json
          role: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          org_id: string
          permissions?: Json
          role?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          org_id?: string
          permissions?: Json
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "org_members_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      org_wallets: {
        Row: {
          balance_cents: number
          created_at: string
          org_id: string
          updated_at: string
        }
        Insert: {
          balance_cents?: number
          created_at?: string
          org_id: string
          updated_at?: string
        }
        Update: {
          balance_cents?: number
          created_at?: string
          org_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "org_wallets_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      orgs: {
        Row: {
          created_at: string
          icon_url: string | null
          id: string
          logo_url: string | null
          name: string
          owner_id: string
          public_id: string | null
          settings: Json
          slug: string
          type: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          icon_url?: string | null
          id?: string
          logo_url?: string | null
          name: string
          owner_id: string
          public_id?: string | null
          settings?: Json
          slug: string
          type?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          icon_url?: string | null
          id?: string
          logo_url?: string | null
          name?: string
          owner_id?: string
          public_id?: string | null
          settings?: Json
          slug?: string
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "orgs_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      pages: {
        Row: {
          created_at: string | null
          id: string
          is_published: boolean
          position: number
          sections: Json
          show_in_nav: boolean
          slug: string
          store_id: string
          title: string
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          id?: string
          is_published?: boolean
          position?: number
          sections?: Json
          show_in_nav?: boolean
          slug: string
          store_id: string
          title: string
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          is_published?: boolean
          position?: number
          sections?: Json
          show_in_nav?: boolean
          slug?: string
          store_id?: string
          title?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pages_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_links: {
        Row: {
          amount: number
          created_at: string | null
          currency: string
          description: string | null
          expires_at: string | null
          id: string
          metadata: Json | null
          order_id: string | null
          paid_at: string | null
          payment_provider: string | null
          status: string
          store_id: string
          token: string
          updated_at: string | null
        }
        Insert: {
          amount: number
          created_at?: string | null
          currency: string
          description?: string | null
          expires_at?: string | null
          id?: string
          metadata?: Json | null
          order_id?: string | null
          paid_at?: string | null
          payment_provider?: string | null
          status?: string
          store_id: string
          token?: string
          updated_at?: string | null
        }
        Update: {
          amount?: number
          created_at?: string | null
          currency?: string
          description?: string | null
          expires_at?: string | null
          id?: string
          metadata?: Json | null
          order_id?: string | null
          paid_at?: string | null
          payment_provider?: string | null
          status?: string
          store_id?: string
          token?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_links_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_links_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_transactions: {
        Row: {
          amount: number
          created_at: string | null
          currency: string
          error_message: string | null
          id: string
          metadata: Json | null
          order_id: string
          provider: string
          status: string
          store_id: string
          transaction_id: string | null
          updated_at: string | null
        }
        Insert: {
          amount: number
          created_at?: string | null
          currency: string
          error_message?: string | null
          id?: string
          metadata?: Json | null
          order_id: string
          provider: string
          status?: string
          store_id: string
          transaction_id?: string | null
          updated_at?: string | null
        }
        Update: {
          amount?: number
          created_at?: string | null
          currency?: string
          error_message?: string | null
          id?: string
          metadata?: Json | null
          order_id?: string
          provider?: string
          status?: string
          store_id?: string
          transaction_id?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_transactions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_transactions_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      product_reviews: {
        Row: {
          author_name: string | null
          author_place: string | null
          body: string | null
          created_at: string
          customer_id: string | null
          helpful_count: number
          id: string
          image_url: string | null
          is_published: boolean
          is_verified_purchase: boolean
          order_id: string | null
          product_id: string | null
          rating: number
          store_id: string
          title: string | null
          updated_at: string
        }
        Insert: {
          author_name?: string | null
          author_place?: string | null
          body?: string | null
          created_at?: string
          customer_id?: string | null
          helpful_count?: number
          id?: string
          image_url?: string | null
          is_published?: boolean
          is_verified_purchase?: boolean
          order_id?: string | null
          product_id?: string | null
          rating: number
          store_id: string
          title?: string | null
          updated_at?: string
        }
        Update: {
          author_name?: string | null
          author_place?: string | null
          body?: string | null
          created_at?: string
          customer_id?: string | null
          helpful_count?: number
          id?: string
          image_url?: string | null
          is_published?: boolean
          is_verified_purchase?: boolean
          order_id?: string | null
          product_id?: string | null
          rating?: number
          store_id?: string
          title?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_reviews_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_reviews_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_reviews_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_reviews_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      product_variants: {
        Row: {
          barcode: string | null
          compare_at_price: number | null
          cost_per_item: number | null
          created_at: string | null
          id: string
          image_url: string | null
          inventory_quantity: number | null
          is_active: boolean | null
          name: string
          options: Json
          position: number | null
          price: number
          product_id: string
          sku: string | null
          updated_at: string | null
          weight: number | null
        }
        Insert: {
          barcode?: string | null
          compare_at_price?: number | null
          cost_per_item?: number | null
          created_at?: string | null
          id?: string
          image_url?: string | null
          inventory_quantity?: number | null
          is_active?: boolean | null
          name: string
          options?: Json
          position?: number | null
          price: number
          product_id: string
          sku?: string | null
          updated_at?: string | null
          weight?: number | null
        }
        Update: {
          barcode?: string | null
          compare_at_price?: number | null
          cost_per_item?: number | null
          created_at?: string | null
          id?: string
          image_url?: string | null
          inventory_quantity?: number | null
          is_active?: boolean | null
          name?: string
          options?: Json
          position?: number | null
          price?: number
          product_id?: string
          sku?: string | null
          updated_at?: string | null
          weight?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "product_variants_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          barcode: string | null
          compare_at_price: number | null
          cost_per_item: number | null
          created_at: string | null
          description: string | null
          id: string
          images: Json | null
          inventory_quantity: number | null
          is_active: boolean | null
          metadata: Json | null
          name: string
          price: number
          requires_shipping: boolean | null
          sku: string | null
          slug: string
          store_id: string
          track_inventory: boolean | null
          updated_at: string | null
          weight: number | null
        }
        Insert: {
          barcode?: string | null
          compare_at_price?: number | null
          cost_per_item?: number | null
          created_at?: string | null
          description?: string | null
          id?: string
          images?: Json | null
          inventory_quantity?: number | null
          is_active?: boolean | null
          metadata?: Json | null
          name: string
          price: number
          requires_shipping?: boolean | null
          sku?: string | null
          slug: string
          store_id: string
          track_inventory?: boolean | null
          updated_at?: string | null
          weight?: number | null
        }
        Update: {
          barcode?: string | null
          compare_at_price?: number | null
          cost_per_item?: number | null
          created_at?: string | null
          description?: string | null
          id?: string
          images?: Json | null
          inventory_quantity?: number | null
          is_active?: boolean | null
          metadata?: Json | null
          name?: string
          price?: number
          requires_shipping?: boolean | null
          sku?: string | null
          slug?: string
          store_id?: string
          track_inventory?: boolean | null
          updated_at?: string | null
          weight?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "products_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      reach_areas: {
        Row: {
          active: boolean
          created_at: string
          id: string
          lat: number | null
          lng: number | null
          name: string
          parent_id: string | null
          slug: string
          sort: number
        }
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          lat?: number | null
          lng?: number | null
          name: string
          parent_id?: string | null
          slug: string
          sort?: number
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          lat?: number | null
          lng?: number | null
          name?: string
          parent_id?: string | null
          slug?: string
          sort?: number
        }
        Relationships: [
          {
            foreignKeyName: "reach_areas_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "reach_areas"
            referencedColumns: ["id"]
          },
        ]
      }
      reach_courier_keys: {
        Row: {
          active: boolean
          created_at: string
          created_by: string | null
          id: string
          key: string
          label: string
          revoked_at: string | null
          vendor_id: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          id?: string
          key: string
          label: string
          revoked_at?: string | null
          vendor_id: string
        }
        Update: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          id?: string
          key?: string
          label?: string
          revoked_at?: string | null
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reach_courier_keys_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reach_courier_keys_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "reach_vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      reach_payments: {
        Row: {
          amount_kes: number
          created_at: string
          failure_reason: string | null
          id: string
          mpesa_receipt: string | null
          order_id: string
          palpluss_transaction_id: string | null
          phone: string
          settled_at: string | null
          shopper_id: string | null
          status: string
          user_id: string | null
        }
        Insert: {
          amount_kes: number
          created_at?: string
          failure_reason?: string | null
          id?: string
          mpesa_receipt?: string | null
          order_id: string
          palpluss_transaction_id?: string | null
          phone: string
          settled_at?: string | null
          shopper_id?: string | null
          status?: string
          user_id?: string | null
        }
        Update: {
          amount_kes?: number
          created_at?: string
          failure_reason?: string | null
          id?: string
          mpesa_receipt?: string | null
          order_id?: string
          palpluss_transaction_id?: string | null
          phone?: string
          settled_at?: string | null
          shopper_id?: string | null
          status?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "reach_payments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reach_payments_shopper_id_fkey"
            columns: ["shopper_id"]
            isOneToOne: false
            referencedRelation: "reach_shoppers"
            referencedColumns: ["id"]
          },
        ]
      }
      reach_product_vendors: {
        Row: {
          product_id: string
          vendor_id: string
        }
        Insert: {
          product_id: string
          vendor_id: string
        }
        Update: {
          product_id?: string
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reach_product_vendors_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: true
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reach_product_vendors_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "reach_vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      reach_profiles: {
        Row: {
          avatar_url: string | null
          marketing_push_opt_out: boolean
          name: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          avatar_url?: string | null
          marketing_push_opt_out?: boolean
          name?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          avatar_url?: string | null
          marketing_push_opt_out?: boolean
          name?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      reach_shoppers: {
        Row: {
          auth_user_id: string
          created_at: string
          email: string
          id: string
          legacy_user_id: string | null
          mpesa_number: string | null
          name: string | null
          updated_at: string
        }
        Insert: {
          auth_user_id: string
          created_at?: string
          email: string
          id?: string
          legacy_user_id?: string | null
          mpesa_number?: string | null
          name?: string | null
          updated_at?: string
        }
        Update: {
          auth_user_id?: string
          created_at?: string
          email?: string
          id?: string
          legacy_user_id?: string | null
          mpesa_number?: string | null
          name?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reach_shoppers_legacy_user_id_fkey"
            columns: ["legacy_user_id"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      reach_users: {
        Row: {
          created_at: string
          mpesa_number: string | null
          name: string | null
          role: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          mpesa_number?: string | null
          name?: string | null
          role: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          mpesa_number?: string | null
          name?: string | null
          role?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reach_users_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      reach_vendor_areas: {
        Row: {
          area_id: string
          vendor_id: string
        }
        Insert: {
          area_id: string
          vendor_id: string
        }
        Update: {
          area_id?: string
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reach_vendor_areas_area_id_fkey"
            columns: ["area_id"]
            isOneToOne: false
            referencedRelation: "reach_areas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reach_vendor_areas_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "reach_vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      reach_vendor_members: {
        Row: {
          created_at: string
          key_id: string | null
          user_id: string
          vendor_id: string
        }
        Insert: {
          created_at?: string
          key_id?: string | null
          user_id: string
          vendor_id: string
        }
        Update: {
          created_at?: string
          key_id?: string | null
          user_id?: string
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reach_vendor_members_key_id_fkey"
            columns: ["key_id"]
            isOneToOne: false
            referencedRelation: "reach_courier_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reach_vendor_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reach_vendor_members_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "reach_vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      reach_vendor_payouts: {
        Row: {
          amount_kes: number
          id: string
          order_id: string
          paid_out_at: string | null
          paid_out_by: string | null
          payout_ref: string | null
          released_at: string | null
          status: string
          vendor_id: string
        }
        Insert: {
          amount_kes: number
          id?: string
          order_id: string
          paid_out_at?: string | null
          paid_out_by?: string | null
          payout_ref?: string | null
          released_at?: string | null
          status?: string
          vendor_id: string
        }
        Update: {
          amount_kes?: number
          id?: string
          order_id?: string
          paid_out_at?: string | null
          paid_out_by?: string | null
          payout_ref?: string | null
          released_at?: string | null
          status?: string
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reach_vendor_payouts_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reach_vendor_payouts_paid_out_by_fkey"
            columns: ["paid_out_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reach_vendor_payouts_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "reach_vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      reach_vendors: {
        Row: {
          active: boolean
          approval_status: string
          area_id: string | null
          created_at: string
          id: string
          listed: boolean
          listed_at: string | null
          name: string
          payout_phone: string | null
          requested_at: string | null
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          store_id: string | null
        }
        Insert: {
          active?: boolean
          approval_status?: string
          area_id?: string | null
          created_at?: string
          id?: string
          listed?: boolean
          listed_at?: string | null
          name: string
          payout_phone?: string | null
          requested_at?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          store_id?: string | null
        }
        Update: {
          active?: boolean
          approval_status?: string
          area_id?: string | null
          created_at?: string
          id?: string
          listed?: boolean
          listed_at?: string | null
          name?: string
          payout_phone?: string | null
          requested_at?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          store_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "reach_vendors_area_id_fkey"
            columns: ["area_id"]
            isOneToOne: false
            referencedRelation: "reach_areas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reach_vendors_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reach_vendors_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      server_agent_enrolments: {
        Row: {
          created_at: string
          created_by: string | null
          expires_at: string
          id: string
          server_id: string
          token_hash: string
          used_at: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          expires_at: string
          id?: string
          server_id: string
          token_hash: string
          used_at?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          server_id?: string
          token_hash?: string
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "server_agent_enrolments_server_id_fkey"
            columns: ["server_id"]
            isOneToOne: false
            referencedRelation: "servers"
            referencedColumns: ["id"]
          },
        ]
      }
      server_billing: {
        Row: {
          created_at: string
          hourly_rate_cents: number
          last_billed_at: string
          org_id: string
          server_id: string
          suspended_at: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          hourly_rate_cents: number
          last_billed_at?: string
          org_id: string
          server_id: string
          suspended_at?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          hourly_rate_cents?: number
          last_billed_at?: string
          org_id?: string
          server_id?: string
          suspended_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "server_billing_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "server_billing_server_id_fkey"
            columns: ["server_id"]
            isOneToOne: true
            referencedRelation: "servers"
            referencedColumns: ["id"]
          },
        ]
      }
      servers: {
        Row: {
          agent_cert_pem: string | null
          agent_enrolled_at: string | null
          agent_last_seen_at: string | null
          agent_version: string | null
          backend: string
          created_at: string
          created_by: string | null
          deleting_since: string | null
          id: string
          kind: string
          lifecycle: string
          lifecycle_error: string | null
          org_id: string
          public_ipv4: string | null
          plan: string
          synced_at: string | null
          state: string
          title: string
          upcloud_uuid: string | null
          updated_at: string
          zone: string
        }
        Insert: {
          agent_cert_pem?: string | null
          agent_enrolled_at?: string | null
          agent_last_seen_at?: string | null
          agent_version?: string | null
          backend?: string
          created_at?: string
          created_by?: string | null
          deleting_since?: string | null
          id?: string
          kind?: string
          lifecycle?: string
          lifecycle_error?: string | null
          org_id: string
          public_ipv4?: string | null
          plan: string
          synced_at?: string | null
          state?: string
          title: string
          upcloud_uuid?: string | null
          updated_at?: string
          zone: string
        }
        Update: {
          agent_cert_pem?: string | null
          agent_enrolled_at?: string | null
          agent_last_seen_at?: string | null
          agent_version?: string | null
          backend?: string
          created_at?: string
          created_by?: string | null
          deleting_since?: string | null
          id?: string
          kind?: string
          lifecycle?: string
          lifecycle_error?: string | null
          org_id?: string
          public_ipv4?: string | null
          plan?: string
          synced_at?: string | null
          state?: string
          title?: string
          upcloud_uuid?: string | null
          updated_at?: string
          zone?: string
        }
        Relationships: [
          {
            foreignKeyName: "servers_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "servers_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      service_packages: {
        Row: {
          created_at: string | null
          deliverables: string[] | null
          delivery_days: number | null
          description: string | null
          id: string
          is_featured: boolean | null
          name: string
          price: number
          revisions: number | null
          service_id: string | null
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          deliverables?: string[] | null
          delivery_days?: number | null
          description?: string | null
          id?: string
          is_featured?: boolean | null
          name: string
          price: number
          revisions?: number | null
          service_id?: string | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          deliverables?: string[] | null
          delivery_days?: number | null
          description?: string | null
          id?: string
          is_featured?: boolean | null
          name?: string
          price?: number
          revisions?: number | null
          service_id?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "service_packages_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
        ]
      }
      services: {
        Row: {
          availability: string | null
          compare_at_price: number | null
          created_at: string | null
          description: string | null
          id: string
          is_active: boolean | null
          item_type: string
          media: Json | null
          metadata: Json | null
          name: string
          price: number
          sku: string | null
          slug: string
          store_id: string | null
          updated_at: string | null
        }
        Insert: {
          availability?: string | null
          compare_at_price?: number | null
          created_at?: string | null
          description?: string | null
          id?: string
          is_active?: boolean | null
          item_type: string
          media?: Json | null
          metadata?: Json | null
          name: string
          price: number
          sku?: string | null
          slug: string
          store_id?: string | null
          updated_at?: string | null
        }
        Update: {
          availability?: string | null
          compare_at_price?: number | null
          created_at?: string | null
          description?: string | null
          id?: string
          is_active?: boolean | null
          item_type?: string
          media?: Json | null
          metadata?: Json | null
          name?: string
          price?: number
          sku?: string | null
          slug?: string
          store_id?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "services_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      shopper_handoff_tickets: {
        Row: {
          bind_hash: string
          created_at: string
          email: string
          expires_at: string
          origin: string
          return_url: string
          store_id: string
          token_hash: string
          user_id: string
        }
        Insert: {
          bind_hash: string
          created_at?: string
          email: string
          expires_at: string
          origin: string
          return_url: string
          store_id: string
          token_hash: string
          user_id: string
        }
        Update: {
          bind_hash?: string
          created_at?: string
          email?: string
          expires_at?: string
          origin?: string
          return_url?: string
          store_id?: string
          token_hash?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shopper_handoff_tickets_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      shopper_terms_acceptances: {
        Row: {
          accepted_at: string
          email: string
          store_id: string | null
          terms_version: string
          user_id: string
        }
        Insert: {
          accepted_at?: string
          email: string
          store_id?: string | null
          terms_version: string
          user_id: string
        }
        Update: {
          accepted_at?: string
          email?: string
          store_id?: string | null
          terms_version?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shopper_terms_acceptances_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      store_analytics: {
        Row: {
          country_code: string | null
          created_at: string
          device_type: string | null
          event: Database["public"]["Enums"]["analytics_event_type"]
          id: string
          order_id: string | null
          product_id: string | null
          referrer: string | null
          session_id: string | null
          store_id: string
          utm_campaign: string | null
          utm_medium: string | null
          utm_source: string | null
        }
        Insert: {
          country_code?: string | null
          created_at?: string
          device_type?: string | null
          event: Database["public"]["Enums"]["analytics_event_type"]
          id?: string
          order_id?: string | null
          product_id?: string | null
          referrer?: string | null
          session_id?: string | null
          store_id: string
          utm_campaign?: string | null
          utm_medium?: string | null
          utm_source?: string | null
        }
        Update: {
          country_code?: string | null
          created_at?: string
          device_type?: string | null
          event?: Database["public"]["Enums"]["analytics_event_type"]
          id?: string
          order_id?: string | null
          product_id?: string | null
          referrer?: string | null
          session_id?: string | null
          store_id?: string
          utm_campaign?: string | null
          utm_medium?: string | null
          utm_source?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "store_analytics_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "store_analytics_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "store_analytics_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      store_integrations: {
        Row: {
          config: Json
          created_at: string | null
          id: string
          inherited_from_org: boolean
          is_active: boolean | null
          provider: string
          store_id: string
          updated_at: string | null
          webhook_secret: string | null
        }
        Insert: {
          config?: Json
          created_at?: string | null
          id?: string
          inherited_from_org?: boolean
          is_active?: boolean | null
          provider: string
          store_id: string
          updated_at?: string | null
          webhook_secret?: string | null
        }
        Update: {
          config?: Json
          created_at?: string | null
          id?: string
          inherited_from_org?: boolean
          is_active?: boolean | null
          provider?: string
          store_id?: string
          updated_at?: string | null
          webhook_secret?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "store_integrations_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      store_invites: {
        Row: {
          accepted_at: string | null
          created_at: string
          email: string
          expires_at: string
          id: string
          invited_by: string
          role: string
          store_id: string
          token: string
        }
        Insert: {
          accepted_at?: string | null
          created_at?: string
          email: string
          expires_at?: string
          id?: string
          invited_by: string
          role: string
          store_id: string
          token?: string
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          invited_by?: string
          role?: string
          store_id?: string
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "store_invites_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "store_invites_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      store_join_requests: {
        Row: {
          created_at: string | null
          email: string | null
          full_name: string
          id: string
          message: string | null
          phone: string
          status: string
          store_id: string
        }
        Insert: {
          created_at?: string | null
          email?: string | null
          full_name: string
          id?: string
          message?: string | null
          phone: string
          status?: string
          store_id: string
        }
        Update: {
          created_at?: string | null
          email?: string | null
          full_name?: string
          id?: string
          message?: string | null
          phone?: string
          status?: string
          store_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "store_join_requests_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      store_members: {
        Row: {
          created_at: string | null
          id: string
          permissions: Json | null
          role: string
          store_id: string
          user_id: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          permissions?: Json | null
          role: string
          store_id: string
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          permissions?: Json | null
          role?: string
          store_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "store_members_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "store_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      store_subscriptions: {
        Row: {
          amount: number
          created_at: string | null
          currency: string
          google_play_order_id: string | null
          google_play_product_id: string | null
          google_play_purchase_token: string | null
          id: string
          period_end: string | null
          period_start: string | null
          plan: string | null
          provider: string | null
          status: string
          store_id: string
        }
        Insert: {
          amount: number
          created_at?: string | null
          currency?: string
          google_play_order_id?: string | null
          google_play_product_id?: string | null
          google_play_purchase_token?: string | null
          id?: string
          period_end?: string | null
          period_start?: string | null
          plan?: string | null
          provider?: string | null
          status?: string
          store_id: string
        }
        Update: {
          amount?: number
          created_at?: string | null
          currency?: string
          google_play_order_id?: string | null
          google_play_product_id?: string | null
          google_play_purchase_token?: string | null
          id?: string
          period_end?: string | null
          period_start?: string | null
          plan?: string | null
          provider?: string | null
          status?: string
          store_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "store_subscriptions_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      store_themes: {
        Row: {
          accent_color: string
          background_color: string
          body_font: string
          colors: Json | null
          border_radius: string
          created_at: string | null
          dark_accent_color: string
          dark_background_color: string
          dark_foreground_color: string
          dark_muted_color: string
          dark_primary_color: string
          dark_secondary_color: string
          font_scale: string
          foreground_color: string
          heading_font: string
          id: string
          muted_color: string
          primary_color: string
          puck_content: Json | null
          puck_pages: Json | null
          secondary_color: string
          store_id: string
          theme_id: string
          updated_at: string | null
        }
        Insert: {
          accent_color?: string
          background_color?: string
          body_font?: string
          colors?: Json | null
          border_radius?: string
          created_at?: string | null
          dark_accent_color?: string
          dark_background_color?: string
          dark_foreground_color?: string
          dark_muted_color?: string
          dark_primary_color?: string
          dark_secondary_color?: string
          font_scale?: string
          foreground_color?: string
          heading_font?: string
          id?: string
          muted_color?: string
          primary_color?: string
          puck_content?: Json | null
          puck_pages?: Json | null
          secondary_color?: string
          store_id: string
          theme_id?: string
          updated_at?: string | null
        }
        Update: {
          accent_color?: string
          background_color?: string
          body_font?: string
          colors?: Json | null
          border_radius?: string
          created_at?: string | null
          dark_accent_color?: string
          dark_background_color?: string
          dark_foreground_color?: string
          dark_muted_color?: string
          dark_primary_color?: string
          dark_secondary_color?: string
          font_scale?: string
          foreground_color?: string
          heading_font?: string
          id?: string
          muted_color?: string
          primary_color?: string
          puck_content?: Json | null
          puck_pages?: Json | null
          secondary_color?: string
          store_id?: string
          theme_id?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "store_themes_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: true
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      store_visits: {
        Row: {
          store_id: string
          user_id: string
          visited_at: string
        }
        Insert: {
          store_id: string
          user_id: string
          visited_at?: string
        }
        Update: {
          store_id?: string
          user_id?: string
          visited_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "store_visits_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      stores: {
        Row: {
          created_at: string | null
          currency: string
          custom_domain: string | null
          description: string | null
          icon_url: string | null
          id: string
          is_active: boolean | null
          is_pro: boolean
          logo_url: string | null
          name: string
          org_id: string | null
          owner_id: string
          pro_expires_at: string | null
          pro_since: string | null
          settings: Json | null
          slug: string
          timezone: string | null
          type: string
          updated_at: string | null
          views: number | null
        }
        Insert: {
          created_at?: string | null
          currency?: string
          custom_domain?: string | null
          description?: string | null
          icon_url?: string | null
          id?: string
          is_active?: boolean | null
          is_pro?: boolean
          logo_url?: string | null
          name: string
          org_id?: string | null
          owner_id: string
          pro_expires_at?: string | null
          pro_since?: string | null
          settings?: Json | null
          slug: string
          timezone?: string | null
          type?: string
          updated_at?: string | null
          views?: number | null
        }
        Update: {
          created_at?: string | null
          currency?: string
          custom_domain?: string | null
          description?: string | null
          icon_url?: string | null
          id?: string
          is_active?: boolean | null
          is_pro?: boolean
          logo_url?: string | null
          name?: string
          org_id?: string | null
          owner_id?: string
          pro_expires_at?: string | null
          pro_since?: string | null
          settings?: Json | null
          slug?: string
          timezone?: string | null
          type?: string
          updated_at?: string | null
          views?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "stores_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stores_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      trading_apps: {
        Row: {
          affiliate_link: string | null
          brand_name: string
          created_at: string | null
          custom_domain: string | null
          deriv_app_id: string
          deriv_oauth_scopes: string | null
          deriv_redirect_uri: string
          enabled_apps: Json | null
          faq_affiliate_link: string | null
          id: string
          is_active: boolean | null
          logo_url: string | null
          org_id: string | null
          primary_color: string | null
          slug: string
          support_email: string | null
          support_whatsapp: string | null
          updated_at: string | null
        }
        Insert: {
          affiliate_link?: string | null
          brand_name: string
          created_at?: string | null
          custom_domain?: string | null
          deriv_app_id: string
          deriv_oauth_scopes?: string | null
          deriv_redirect_uri: string
          enabled_apps?: Json | null
          faq_affiliate_link?: string | null
          id?: string
          is_active?: boolean | null
          logo_url?: string | null
          org_id?: string | null
          primary_color?: string | null
          slug: string
          support_email?: string | null
          support_whatsapp?: string | null
          updated_at?: string | null
        }
        Update: {
          affiliate_link?: string | null
          brand_name?: string
          created_at?: string | null
          custom_domain?: string | null
          deriv_app_id?: string
          deriv_oauth_scopes?: string | null
          deriv_redirect_uri?: string
          enabled_apps?: Json | null
          faq_affiliate_link?: string | null
          id?: string
          is_active?: boolean | null
          logo_url?: string | null
          org_id?: string | null
          primary_color?: string | null
          slug?: string
          support_email?: string | null
          support_whatsapp?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "trading_apps_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      users: {
        Row: {
          avatar_url: string | null
          created_at: string | null
          email: string | null
          id: string
          mpesa_number: string | null
          name: string | null
          role: string
          updated_at: string | null
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string | null
          email?: string | null
          id: string
          mpesa_number?: string | null
          name?: string | null
          role?: string
          updated_at?: string | null
        }
        Update: {
          avatar_url?: string | null
          created_at?: string | null
          email?: string | null
          id?: string
          mpesa_number?: string | null
          name?: string | null
          role?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      waitlist: {
        Row: {
          created_at: string
          email: string
          id: string
          product: string
          wants_updates: boolean
        }
        Insert: {
          created_at?: string
          email: string
          id?: string
          product: string
          wants_updates?: boolean
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          product?: string
          wants_updates?: boolean
        }
        Relationships: []
      }
      wallet_ledger_entries: {
        Row: {
          amount_cents: number
          balance_after_cents: number
          created_at: string
          id: string
          kind: string
          metadata: Json
          org_id: string
          reference: string | null
          server_id: string | null
          store_id: string | null
        }
        Insert: {
          amount_cents: number
          balance_after_cents: number
          created_at?: string
          id?: string
          kind: string
          metadata?: Json
          org_id: string
          reference?: string | null
          server_id?: string | null
          store_id?: string | null
        }
        Update: {
          amount_cents?: number
          balance_after_cents?: number
          created_at?: string
          id?: string
          kind?: string
          metadata?: Json
          org_id?: string
          reference?: string | null
          server_id?: string | null
          store_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "wallet_ledger_entries_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_ledger_entries_server_id_fkey"
            columns: ["server_id"]
            isOneToOne: false
            referencedRelation: "servers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_ledger_entries_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_topups: {
        Row: {
          amount_cents: number
          created_at: string
          id: string
          mpesa_receipt: string | null
          org_id: string
          palpluss_transaction_id: string | null
          phone: string
          requested_by: string | null
          result_desc: string | null
          status: string
          updated_at: string
        }
        Insert: {
          amount_cents: number
          created_at?: string
          id?: string
          mpesa_receipt?: string | null
          org_id: string
          palpluss_transaction_id?: string | null
          phone: string
          requested_by?: string | null
          result_desc?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          id?: string
          mpesa_receipt?: string | null
          org_id?: string
          palpluss_transaction_id?: string | null
          phone?: string
          requested_by?: string | null
          result_desc?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "wallet_topups_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_topups_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_logs: {
        Row: {
          created_at: string | null
          error_message: string | null
          event_type: string
          headers: Json | null
          id: string
          payload: Json
          processed_at: string | null
          provider: string
          status: string
          store_id: string | null
        }
        Insert: {
          created_at?: string | null
          error_message?: string | null
          event_type: string
          headers?: Json | null
          id?: string
          payload: Json
          processed_at?: string | null
          provider: string
          status: string
          store_id?: string | null
        }
        Update: {
          created_at?: string | null
          error_message?: string | null
          event_type?: string
          headers?: Json | null
          id?: string
          payload?: Json
          processed_at?: string | null
          provider?: string
          status?: string
          store_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "webhook_logs_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_conversations: {
        Row: {
          created_at: string | null
          customer_id: string | null
          id: string
          last_message_at: string | null
          metadata: Json | null
          phone_number: string
          status: string | null
          store_id: string
          updated_at: string | null
          wa_conversation_id: string | null
        }
        Insert: {
          created_at?: string | null
          customer_id?: string | null
          id?: string
          last_message_at?: string | null
          metadata?: Json | null
          phone_number: string
          status?: string | null
          store_id: string
          updated_at?: string | null
          wa_conversation_id?: string | null
        }
        Update: {
          created_at?: string | null
          customer_id?: string | null
          id?: string
          last_message_at?: string | null
          metadata?: Json | null
          phone_number?: string
          status?: string | null
          store_id?: string
          updated_at?: string | null
          wa_conversation_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_conversations_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_conversations_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_inbound_ids: {
        Row: {
          created_at: string
          id: string
        }
        Insert: {
          created_at?: string
          id: string
        }
        Update: {
          created_at?: string
          id?: string
        }
        Relationships: []
      }
      whatsapp_link_attempts: {
        Row: {
          created_at: string
          id: number
          wa_id: string
        }
        Insert: {
          created_at?: string
          id?: never
          wa_id: string
        }
        Update: {
          created_at?: string
          id?: never
          wa_id?: string
        }
        Relationships: []
      }
      whatsapp_link_codes: {
        Row: {
          code_hash: string
          created_at: string
          expires_at: string
          id: string
          used_at: string | null
          user_id: string
        }
        Insert: {
          code_hash: string
          created_at?: string
          expires_at: string
          id?: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          code_hash?: string
          created_at?: string
          expires_at?: string
          id?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_link_codes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_links: {
        Row: {
          id: string
          linked_at: string
          revoked_at: string | null
          user_id: string
          wa_id: string
        }
        Insert: {
          id?: string
          linked_at?: string
          revoked_at?: string | null
          user_id: string
          wa_id: string
        }
        Update: {
          id?: string
          linked_at?: string
          revoked_at?: string | null
          user_id?: string
          wa_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_links_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_messages: {
        Row: {
          content: string | null
          conversation_id: string
          created_at: string | null
          delivered_at: string | null
          direction: string
          id: string
          media_url: string | null
          message_type: string
          metadata: Json | null
          order_id: string | null
          read_at: string | null
          sent_at: string | null
          status: string | null
          wa_message_id: string | null
        }
        Insert: {
          content?: string | null
          conversation_id: string
          created_at?: string | null
          delivered_at?: string | null
          direction: string
          id?: string
          media_url?: string | null
          message_type: string
          metadata?: Json | null
          order_id?: string | null
          read_at?: string | null
          sent_at?: string | null
          status?: string | null
          wa_message_id?: string | null
        }
        Update: {
          content?: string | null
          conversation_id?: string
          created_at?: string | null
          delivered_at?: string | null
          direction?: string
          id?: string
          media_url?: string | null
          message_type?: string
          metadata?: Json | null
          order_id?: string | null
          read_at?: string | null
          sent_at?: string | null
          status?: string | null
          wa_message_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "whatsapp_conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_messages_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_sessions: {
        Row: {
          state: Json
          updated_at: string
          wa_id: string
        }
        Insert: {
          state?: Json
          updated_at?: string
          wa_id: string
        }
        Update: {
          state?: Json
          updated_at?: string
          wa_id?: string
        }
        Relationships: []
      }
      wishlists: {
        Row: {
          created_at: string | null
          customer_id: string
          id: string
          product_id: string
          store_id: string
        }
        Insert: {
          created_at?: string | null
          customer_id: string
          id?: string
          product_id: string
          store_id: string
        }
        Update: {
          created_at?: string | null
          customer_id?: string
          id?: string
          product_id?: string
          store_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wishlists_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wishlists_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wishlists_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      adjust_org_wallet: {
        Args: {
          p_amount_cents: number
          p_kind: string
          p_metadata?: Json
          p_org_id: string
          p_reference?: string
          p_server_id?: string
        }
        Returns: number
      }
      check_bill_servers_token: { Args: { token: string }; Returns: boolean }
      close_org: { Args: { p_actor: string; p_org_id: string }; Returns: Json }
      delete_store_cascade: { Args: { p_store_id: string }; Returns: undefined }
      delete_user_account: { Args: { p_user_id: string }; Returns: Json }
      enrol_server_agent: {
        Args: { p_cert_pem: string; p_token_hash: string; p_version: string }
        Returns: string
      }
      expire_store_subscriptions: {
        Args: { p_store_id?: string }
        Returns: number
      }
      get_store_analytics: {
        Args: { p_end: string; p_start: string; p_store_id: string }
        Returns: Json
      }
      get_upcloud_api_key: { Args: never; Returns: string }
      increment_store_views: { Args: { store_id: string }; Returns: undefined }
      match_nuru_chunks: {
        Args: {
          p_match_count?: number
          p_query_embedding: string
          p_user_id: string
        }
        Returns: {
          content: string
          note_id: string
          similarity: number
        }[]
      }
      purchase_store_plan: {
        Args: {
          p_amount_cents: number
          p_org_id: string
          p_plan: string
          p_store_id: string
        }
        Returns: {
          new_balance_cents: number
          period_end: string
          period_start: string
        }[]
      }
      reach_confirm_vendor: {
        Args: { p_key: string; p_user_id: string }
        Returns: string
      }
      reach_finance_summary: { Args: { p_since?: string }; Returns: Json }
      reach_join_as_owner: {
        Args: { p_user_id: string; p_vendor_id: string }
        Returns: string
      }
      reach_mark_vendor_paid: {
        Args: { p_admin: string; p_ref: string; p_vendor_id: string }
        Returns: number
      }
      reach_revoke_courier_key: { Args: { p_key: string }; Returns: undefined }
      reach_settle_payment: {
        Args: {
          p_payment_id: string
          p_reason?: string
          p_receipt?: string
          p_status: string
        }
        Returns: boolean
      }
      reach_update_vendor_product: {
        Args: {
          p_description?: string
          p_images?: Json
          p_inventory_quantity?: number
          p_price?: number
          p_product_id: string
          p_track_inventory?: boolean
          p_vendor_id: string
        }
        Returns: undefined
      }
      reach_verify_courier_key: {
        Args: { p_key: string }
        Returns: {
          label: string
          vendor_id: string
          vendor_name: string
        }[]
      }
      store_has_unpaid_payouts: {
        Args: { p_store_id: string }
        Returns: boolean
      }
      store_overview_totals: {
        Args: { p_since: string; p_store_id: string }
        Returns: Json
      }
      store_top_product: {
        Args: { p_since: string; p_store_id: string }
        Returns: Json
      }
      whatsapp_redeem_link_code: {
        Args: { p_code_hash: string; p_wa_id: string }
        Returns: Json
      }
    }
    Enums: {
      analytics_event_type:
        | "view"
        | "add_to_cart"
        | "checkout_started"
        | "order_placed"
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
      analytics_event_type: [
        "view",
        "add_to_cart",
        "checkout_started",
        "order_placed",
      ],
    },
  },
} as const
