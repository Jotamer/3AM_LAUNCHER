-- Esquema de la base (proyecto "EXP LauncHer"), exportado el 2026-12-24 con todas las migraciones update-*.sql aplicadas.
-- Sirve para crear una base NUEVA desde cero. No lo ejecutes sobre la base actual.

create table users (
  id bigint generated always as identity primary key,
  username text not null constraint users_username_check check (username ~ '^[A-Za-z0-9_]{3,16}$'),
  username_lower text generated always as (lower(username)) stored constraint users_username_lower_key unique,
  password_hash text not null,
  role text not null default 'player' constraint users_role_check check (role in ('player','beta','moderator')),
  active boolean not null default true,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  minecraft_uuid text,
  created_at timestamptz not null default now(),
  last_login timestamptz,
  last_seen timestamptz,
  avatar_v bigint,
  token_version integer not null default 0
);
create index users_last_seen_idx on users (last_seen desc) where last_seen is not null;

create table instances (
  code integer primary key,
  name text not null,
  created_at timestamptz not null default now(),
  mc_version text,
  loader text constraint instances_loader_check check (loader in ('fabric','neoforge')),
  loader_version text
);

create table instance_versions (
  id bigint generated always as identity primary key,
  instance_code integer not null references instances(code) on delete cascade,
  version text not null,
  channel text not null constraint instance_versions_channel_check check (channel in ('stable','testing')),
  github_asset_id bigint not null,
  sha256 text not null,
  size bigint not null,
  created_by bigint references users(id) on delete set null,
  created_at timestamptz not null default now(),
  loader_version text,
  revision integer not null default 0,
  updated_at timestamptz not null default now(),
  changelog_asset_id bigint,
  unique (instance_code, version)
);

create table app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by bigint references users(id) on delete set null
);

create table support_messages (
  id bigint generated always as identity primary key,
  user_id bigint references users(id) on delete set null,
  username text not null,
  message text not null constraint support_messages_message_check check (char_length(message) between 3 and 1000),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  read_by_name text,
  role text not null default 'player',
  type text not null default 'Comentario/Idea' constraint support_messages_type_check
    check (type in ('Solicitud','Reporte de Bugs','Pregunta','Comentario/Idea','Reporte de Jugador','Otro')),
  ip_hash text,
  type_detail text constraint support_messages_type_detail_check check (type_detail is null or char_length(type_detail) <= 60),
  log text,
  has_log boolean generated always as (log is not null) stored
);
create index support_messages_user_idx on support_messages (user_id, created_at desc);
create index support_messages_ip_idx on support_messages (ip_hash, created_at desc) where ip_hash is not null;
create index support_messages_unread_idx on support_messages (created_at desc) where read_at is null;

-- RLS activado y sin políticas: solo las funciones (service_role) acceden a las tablas
alter table users enable row level security;
alter table instances enable row level security;
alter table instance_versions enable row level security;
alter table app_settings enable row level security;
alter table support_messages enable row level security;

create function publish_version(p_instance jsonb, p_version jsonb) returns void language plpgsql as $$
begin
  if p_instance ? 'code' then
    insert into instances (code, name, mc_version, loader, loader_version)
    select code, name, mc_version, loader, loader_version from jsonb_populate_record(null::instances, p_instance);
  end if;
  insert into instance_versions (loader_version, instance_code, version, channel, github_asset_id, changelog_asset_id, sha256, size, created_by)
  select loader_version, instance_code, version, channel, github_asset_id, changelog_asset_id, sha256, size, created_by
  from jsonb_populate_record(null::instance_versions, p_version);
end $$;

create function reserve_login_attempt(uid bigint) returns boolean language plpgsql as $$
begin
  update users set
    failed_attempts = case when failed_attempts >= 4 then 0 else failed_attempts + 1 end,
    locked_until = case when failed_attempts >= 4 then now() + interval '5 minutes' else locked_until end
  where id = uid and (locked_until is null or locked_until <= now());
  return found;
end $$;

revoke execute on function publish_version(jsonb, jsonb), reserve_login_attempt(bigint) from public, anon, authenticated;
grant execute on function publish_version(jsonb, jsonb), reserve_login_attempt(bigint) to service_role;

-- Bucket privado de las fotos de perfil (no sale en la exportación del esquema)
insert into storage.buckets (id, name, public, file_size_limit) values ('Profile Pictures', 'Profile Pictures', false, 2097152)
on conflict (id) do nothing;
