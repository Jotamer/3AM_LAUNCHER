-- Bot de Discord. Se puede ejecutar más de una vez.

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
