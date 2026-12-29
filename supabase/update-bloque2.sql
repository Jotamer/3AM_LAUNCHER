-- Ejecuta esto UNA vez en Supabase > SQL Editor, ANTES de desplegar las funciones.
-- Si despliegas sin ejecutarlo, nadie podrá usar el launcher.

alter table users add column if not exists discord text;
alter table users add column if not exists must_change_password boolean not null default false;
alter table users add column if not exists is_owner boolean not null default false;

-- D4: límite de intentos por conexión, por conexión+cuenta y por cuenta
create table if not exists login_throttle (key text primary key, count integer not null, window_start timestamptz not null default now());
create or replace function login_allowed(p_key text, p_max integer, p_minutes integer) returns boolean language sql as $$
  insert into login_throttle as t (key, count) values (p_key, 1)
  on conflict (key) do update set
    count = case when t.window_start < now() - make_interval(mins => p_minutes) then 1 else t.count + 1 end,
    window_start = case when t.window_start < now() - make_interval(mins => p_minutes) then now() else t.window_start end
  returning count <= p_max;
$$;

-- D9: quién hizo qué
create table if not exists audit_log (
  id bigint generated always as identity primary key,
  actor_id bigint references users(id) on delete set null,
  actor text not null,
  action text not null,
  target text not null,
  created_at timestamptz not null default now()
);

alter table login_throttle enable row level security;
alter table audit_log enable row level security;

-- E6: el launcher solo usa las funciones; las claves públicas no necesitan ningún permiso
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on function login_allowed(text, integer, integer) from public, anon, authenticated;
grant execute on function login_allowed(text, integer, integer) to service_role;

-- D9: elige al propietario (nadie podrá quitarle el rol). Cambia el nombre, quita los "--" y ejecútalo:
-- update users set is_owner = true where username_lower = 'tu_usuario_en_minusculas';
