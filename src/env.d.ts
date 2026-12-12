/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string
  readonly VITE_SUPABASE_ANON_KEY: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

/** Versión de package.json, inyectada por Vite en el build. */
declare const __VERSION_APP__: string
/** Commit corto del build (vacío si no hay git ni Vercel). */
declare const __COMMIT_APP__: string
