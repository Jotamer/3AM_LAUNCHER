-- Ejecuta esto UNA vez en Supabase > SQL Editor, ANTES de desplegar las funciones.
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
