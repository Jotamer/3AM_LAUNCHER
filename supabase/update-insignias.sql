-- 1.3.2: insignias. Ejecútalo una vez en el editor SQL de Supabase (se puede repetir sin problema).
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
