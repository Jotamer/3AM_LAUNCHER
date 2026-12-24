-- Ejecuta esto UNA vez en Supabase > SQL Editor, ANTES de desplegar las funciones.
-- Si despliegas sin ejecutarlo, nadie podrá usar el launcher.

-- Sesiones que se pueden cerrar
alter table users add column if not exists token_version integer not null default 0;

-- Cuenta el intento de inicio de sesión antes de comprobar la contraseña (5 intentos; luego 5 minutos de espera)
create or replace function reserve_login_attempt(uid bigint) returns boolean language plpgsql as $$
begin
  update users set
    failed_attempts = case when failed_attempts >= 4 then 0 else failed_attempts + 1 end,
    locked_until = case when failed_attempts >= 4 then now() + interval '5 minutes' else locked_until end
  where id = uid and (locked_until is null or locked_until <= now());
  return found;
end $$;

revoke execute on function reserve_login_attempt(bigint) from public, anon, authenticated;
grant execute on function reserve_login_attempt(bigint) to service_role;
