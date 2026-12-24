-- Ejecuta esto UNA vez en Supabase > SQL Editor, ANTES de desplegar la función `publish`.

-- Crea la instancia (si es nueva) y su versión en una sola transacción
create or replace function publish_version(p_instance jsonb, p_version jsonb) returns void language plpgsql as $$
begin
  if p_instance ? 'code' then
    insert into instances (code, name, mc_version, loader, loader_version)
    select code, name, mc_version, loader, loader_version from jsonb_populate_record(null::instances, p_instance);
  end if;
  insert into instance_versions (loader_version, instance_code, version, channel, github_asset_id, changelog_asset_id, sha256, size, created_by)
  select loader_version, instance_code, version, channel, github_asset_id, changelog_asset_id, sha256, size, created_by
  from jsonb_populate_record(null::instance_versions, p_version);
end $$;

revoke execute on function publish_version(jsonb, jsonb) from public, anon, authenticated;
grant execute on function publish_version(jsonb, jsonb) to service_role;

-- Limpia las instancias que quedaron sin ninguna versión por una publicación fallida (no se ven en el launcher)
delete from instances i where not exists (select 1 from instance_versions v where v.instance_code = i.code);
