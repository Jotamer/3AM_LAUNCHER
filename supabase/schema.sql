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
  loader_version text,
  server_address text constraint instances_server_address_check check (server_address is null or server_address ~ '^[A-Za-z0-9.-]{1,253}(:[0-9]{1,5})?$')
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

-- ---- Cambios de update-bloque2.sql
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

-- ---- Cambios de update-ideas.sql
alter table instance_versions add column if not exists variant text not null default 'normal'
  constraint instance_versions_variant_check check (variant in ('normal','optimizada'));

-- El release de GitHub de cada versión se guarda: no cambia al promover una testing
alter table instance_versions add column if not exists release_tag text;
update instance_versions set release_tag = 'inst-' || instance_code || '-' || regexp_replace(version, '\s+', '-', 'g') where release_tag is null;

-- "testing 1.2.0" pasa a ser la versión 1.2.0 en el canal testing
update instance_versions v set version = substr(v.version, 9), channel = 'testing'
where v.version like 'testing %'
  and not exists (select 1 from instance_versions o where o.instance_code = v.instance_code and o.version = substr(v.version, 9));

alter table instance_versions drop constraint if exists instance_versions_instance_code_version_key;
alter table instance_versions drop constraint if exists instance_versions_number_variant_key;
alter table instance_versions add constraint instance_versions_number_variant_key unique (instance_code, version, variant);

create or replace function publish_version(p_instance jsonb, p_version jsonb) returns void language plpgsql as $$
begin
  if p_instance ? 'code' then
    insert into instances (code, name, mc_version, loader, loader_version)
    select code, name, mc_version, loader, loader_version from jsonb_populate_record(null::instances, p_instance);
  end if;
  insert into instance_versions (loader_version, instance_code, version, variant, channel, release_tag, github_asset_id, changelog_asset_id, sha256, size, created_by)
  select loader_version, instance_code, version, coalesce(variant, 'normal'), channel, release_tag, github_asset_id, changelog_asset_id, sha256, size, created_by
  from jsonb_populate_record(null::instance_versions, p_version);
end $$;
revoke execute on function publish_version(jsonb, jsonb) from public, anon, authenticated;
grant execute on function publish_version(jsonb, jsonb) to service_role;

-- Respuestas de los moderadores a los mensajes
alter table support_messages add column if not exists reply text constraint support_messages_reply_check check (reply is null or char_length(reply) <= 1000);
alter table support_messages add column if not exists replied_by text;
alter table support_messages add column if not exists replied_at timestamptz;
alter table support_messages add column if not exists reply_seen_at timestamptz;

-- ---- Cambios de update-insignias.sql
create table if not exists badges (
  id bigint generated always as identity primary key,
  name text not null constraint badges_name_check check (char_length(name) between 1 and 40),
  description text not null default '' constraint badges_description_check check (char_length(description) <= 50),
  image_url text not null default '',   -- ruta de la imagen dentro del bucket "Insignias"
  badge_type text not null constraint badges_type_check check (badge_type in ('played_event','won_event','hosted_event')),
  event_name text not null constraint badges_event_check check (char_length(event_name) between 1 and 80),   -- solo texto: sobrevive a la instancia
  created_by bigint references users(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists user_badges (
  id bigint generated always as identity primary key,
  user_id bigint not null references users(id) on delete cascade,
  badge_id bigint not null references badges(id) on delete cascade,
  awarded_by bigint references users(id) on delete set null,
  awarded_at timestamptz not null default now(),
  unique (user_id, badge_id)
);
-- RLS activado y sin políticas: solo las funciones (service_role) acceden
alter table badges enable row level security;
alter table user_badges enable row level security;
revoke all on badges, user_badges from anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit) values ('Insignias', 'Insignias', false, 1048576)
on conflict (id) do nothing;

-- ---- Cambios de update-discord.sql
-- Cuenta del launcher <-> cuenta de Discord (por ID, que no se puede inventar)
alter table users add column if not exists discord_id text;
create unique index if not exists users_discord_id_idx on users (discord_id) where discord_id is not null;

-- Códigos de un solo uso para /vincular
create table if not exists discord_link_codes (
  user_id bigint primary key references users(id) on delete cascade,
  code text not null unique,
  expires_at timestamptz not null
);

-- Canal de avisos elegido en cada servidor
create table if not exists discord_channels (
  guild_id text primary key,
  channel_id text not null,
  updated_at timestamptz not null default now()
);

-- Avisos ya enviados (GitHub puede repetir el mismo aviso)
create table if not exists discord_announcements (
  key text primary key,
  created_at timestamptz not null default now()
);

-- Datos de las solicitudes de cuenta, para los botones Aprobar / Rechazar
alter table support_messages add column if not exists request jsonb;
alter table support_messages add column if not exists resolved_at timestamptz;

alter table discord_link_codes enable row level security;
alter table discord_channels enable row level security;
alter table discord_announcements enable row level security;
revoke all on discord_link_codes, discord_channels, discord_announcements from anon, authenticated;
