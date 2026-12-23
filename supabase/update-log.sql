-- Ejecuta esto UNA vez en Supabase > SQL Editor, ANTES de desplegar la función `support` actualizada.
-- No borra nada. Permite adjuntar el registro del juego a los reportes de bugs.
alter table support_messages add column if not exists log text;
alter table support_messages add column if not exists has_log boolean generated always as (log is not null) stored;
