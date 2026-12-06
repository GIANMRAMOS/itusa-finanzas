import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const claveAnonima = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!url || !claveAnonima) {
  throw new Error('Faltan VITE_SUPABASE_URL o VITE_SUPABASE_ANON_KEY en .env.local')
}

/** Único cliente de Supabase de la app. Usa solo la anon key: nunca la service role. */
export const supabase = createClient(url, claveAnonima, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
})
