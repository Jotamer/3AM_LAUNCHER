-- Ejecuta esto UNA vez en Supabase > SQL Editor, ANTES de desplegar las funciones `catalog` y `manage`.
-- Dirección del servidor de cada instancia, para el botón "Entrar al servidor".
alter table instances add column if not exists server_address text
  constraint instances_server_address_check check (server_address is null or server_address ~ '^[A-Za-z0-9.-]{1,253}(:[0-9]{1,5})?$');
