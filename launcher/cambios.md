# Cambios del launcher

## 1.3.0

**Versiones de los modpacks**

- Cada instancia se instala en su carpeta `latest`. Al actualizar puedes conservar la versión anterior (con sus mundos) o eliminarla.
- Las versiones anteriores se pueden descargar y jugar desde el selector de versión. Las instaladas llevan una marca ✓.
- Nuevo botón VERSIONES: muestra cuánto pesa cada versión instalada y permite abrirla o eliminarla.
- Tus instalaciones anteriores se mueven solas a `latest`, sin descargar nada de nuevo.
- Antes de instalar se comprueba que haya espacio en el disco.
- La versión anterior solo se toca cuando la nueva ya se descargó y descomprimió bien.

**Tus mundos y opciones**

- Cada instancia tiene una carpeta `persistent_data` con tus mundos y `options.txt`, que se copian a cada versión nueva que descargues.
- Si cambias tus opciones, al cerrar el juego puedes dejarlas como permanentes en ese modpack.
- Las instancias que se quitan del servidor ya no se borran de tu equipo: pasan a la carpeta `_eliminadas` y tú decides.
- Un apagado a mitad de una actualización o al guardar los ajustes ya no deja archivos cortados.
- No se puede jugar ni instalar mientras se mueve la carpeta de instancias.
- Si falla la subida de una versión, se puede volver a intentar.

- Al reorganizar las carpetas antiguas, una carpeta bloqueada ya no detiene las demás ni se sobrescribe nada: lo repetido queda como `-respaldo`.

**Solución de problemas**

- Si Minecraft no inicia por archivos vacíos o dañados, aparece un aviso para repararlos con una barra de progreso.
- También puedes usar REPARAR INSTALACION dentro de los ajustes de cada instancia.

**Soporte**

- Los reportes de bugs pueden adjuntar el registro de la última sesión de juego.
- Se puede escribir el motivo cuando eliges "Otro".

**Para moderadores**

- Se puede cambiar el nombre de una instancia.
- Cada versión del modpack puede usar una versión distinta del loader.
- Subir instancia: eliges "Nueva instancia" o una existente de la lista.
- El borrado está separado del botón de modificar y pide escribir el nombre para borrar una instancia.

**Correcciones**

- Las instancias que usan Java 8 o 17 (por ejemplo, Minecraft 1.20.1) vuelven a arrancar.
- Puedes elegir otro recolector de basura en los argumentos de Java sin que el juego falle al abrir.
- El modpack descargado se verifica antes de instalarlo y se vuelve a intentar si llega dañado.
- Las descargas fallidas o colgadas ahora muestran un error en vez de instalarse o quedarse esperando.
- Ya no se pueden abrir dos launchers a la vez.
- Soltar un archivo fuera de las zonas de subida ya no reemplaza la pantalla.
- Se corrigió el aviso del botón JUGAR y las listas de tareas en los registros de cambios.
- Los avisos y ventanas emergentes ahora también se ven en la pantalla de acceso.

**Seguridad**

- Cambiar o restablecer una contraseña cierra las sesiones abiertas en otros equipos.
- El bloqueo por intentos fallidos ya no se puede saltar probando muchas contraseñas a la vez.

**Actualizaciones**

- El launcher ahora se actualiza solo y muestra estas novedades después de actualizar.
- Busca actualizaciones al abrirse, incluso antes de iniciar sesión.
