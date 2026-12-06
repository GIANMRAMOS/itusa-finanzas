-- Simulador mínimo de Supabase para probar las migraciones en un Postgres local (sin Docker).
-- Uso: ver documentacion/03-modelo-datos.md, sección Pruebas.
create schema auth; create schema extensions;
grant usage on schema auth, extensions, public to anon, authenticated;
create table auth.users (id uuid primary key default gen_random_uuid(), email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated;
-- Simula los permisos por defecto que Supabase da en public
alter default privileges in schema public grant all on tables to anon, authenticated;
