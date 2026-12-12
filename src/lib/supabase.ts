import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://lihxhfcduoaftsvxhsio.supabase.co'
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_5nov7U2W5WelFQnB_c8vJQ_4D8gI4Sh'

export const supabase = createClient(supabaseUrl, supabaseAnonKey)
