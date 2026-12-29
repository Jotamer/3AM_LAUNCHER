# Cambios del launcher

## 1.3.2

### Novedades y cambios generales
- **Nueva sección Cambios:** Aquí queda el historial completo de actualizaciones del launcher. En Inicio también se muestra lo último que se actualizó.
- **Insignias y perfiles:** Los moderadores ahora pueden crear insignias y entregarlas por jugar, ganar u organizar eventos. Si haces clic en un usuario conectado puedes ver su perfil + sus insignias.
- **Discord:** Desde tu Perfil puedes vincular tu Discord para recuperar tu contraseña y usar los comandos del bot.
- **Nuevas variantes "Optimizadas":** Aparecen en el selector junto a la versión común para que puedas elegir.
- **Botón ENTRAR AL SERVIDOR:** Abre Minecraft y te conecta directo, siempre que la instancia tenga servidor configurado.
- **Opciones al jugar:** Ahora puedes iniciar Minecraft maximizado, ocultar el launcher al jugar y volver a mostrarlo cuando cierras el juego.
- **Soporte e informes:** Si Minecraft crashea o se cierra con error, puedes ver el informe o enviarlo directo a Soporte desde el mismo aviso.
- **Respuestas de soporte:** Los moderadores ahora pueden responder tus mensajes; los vas a poder revisar en `Soporte > Mis mensajes`.

### Modpacks y descargas
- **Reorganización en 3 pestañas:** Cada instancia ahora se divide en **Jugar**, **Administrar** y **Notas de cambios**.
  - En **Jugar** se ve si el servidor está prendido + un aviso cuando hay actualización disponible.
  - En **Administrar**, los argumentos JVM y la memoria RAM se guardan solos, con opción de volver a los ajustes globales.
- **Gestión del modpack:** Puedes reinstalar el modpack y borrar una o todas las versiones que tengas instaladas.
- **Pausar y retomar:** Si cancelas la descarga de un modpack, después la puedes retomar justo donde quedó.
- **Protección de configuraciones y mods:** Al recibir una corrección de versión, puedes mantener tu configuración + los mods que agregaste. Además, la opción de reparar ya no te pisa tu config.
- **Aviso de disco desconectado:** Si no está conectado el disco donde tienes las instancias, el launcher te avisa en vez de ponerse a bajar todo de nuevo.
- **Orden de versiones:** Ahora se ordenan por número de versión y no por la fecha en que se subieron.

### Interfaz (UI)
- **Íconos por rol:** Moderador, Beta Tester y Jugador ahora tienen cada uno su propio ícono.
- **Mejor visualización:** La imagen de la instancia y las pestañas se ven completas en ventanas grandes.
- **Legibilidad y teclado:** Los textos secundarios se leen mejor y los diálogos responden bien usando el teclado.
- **Progreso claro:** La barra de progreso de instalación ahora indica claramente a qué instancia pertenece.

### Rendimiento
- **Inicio más rápido:** La pantalla de carga sale altiro y el resto del launcher se va cargando por detrás mientras se ve.
- **Actualizaciones diferenciales:** Cuando es posible, las actualizaciones solo bajan los archivos que cambiaron.
- **Menos carga al servidor:** El launcher hace menos consultas al servidor, sobre todo cuando está minimizado o mientras estás jugando.
- **Uso de RAM:** Minecraft ya no reserva toda la memoria de golpe al arrancar.

### Seguridad
- **Verificación de descargas:** Java se descarga verificado, y si una instalación de Java o NeoForge queda a medias, ya no se da por buena.
- **Confirmación al cerrar:** El launcher te pregunta antes de cerrarse si hay algún proceso corriendo.
- **Contraseñas temporales:** Ahora se pide cambiarlas en el primer inicio de sesión.
- **Protección contra bloqueos:** Un tercero ya no puede bloquear tu cuenta fallando la contraseña desde su propia conexión.

### Cambios exclusivos para Moderadores
- **Sección Moderación:** Nuevo botón en la barra lateral que reúne **Subir Instancia**, **Administración de Usuarios** e **Insignias** en pestañas. Antes estaban repartidas entre Ajustes y Perfil.
- **Administrar cuentas:** Las opciones de cada usuario quedan debajo de su nombre y ya no se desordenan si el nombre es muy largo.
- **Configuración de servidor:** La dirección del servidor de la instancia ahora se ajusta en `Modificar Instancia`.
- **Gestión de testing:** Las versiones testing se marcan con una casilla y se pueden publicar para todos sin tener que subirlas de nuevo.
- **Nuevas utilidades:** Se suma cuenta propietaria, registro de acciones, Discord por cuenta, revisión del `.zip` antes de subir y botón `"Cargar más"` en Mensajes.
