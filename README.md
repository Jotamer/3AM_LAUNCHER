# 3AM Studios Launcher

Launcher de Minecraft para los modpacks de 3AM Studios (NeoForge y Fabric, cualquier versión de Minecraft).
Electron en el equipo, Supabase como servidor y GitHub Releases para los archivos.

## Estructura
```
├─ launcher/                 app de escritorio
│  ├─ main.js, preload.js    arranque y puente con la interfaz
│  ├─ src/                   juego, carpetas, datos del jugador, reparación, actualizador...
│  ├─ src/ipc/               lo que la interfaz puede pedir, separado por área
│  ├─ renderer/              interfaz (renderer*.js por pantalla)
│  ├─ test/                  pruebas (npm test)
│  └─ cambios-x.y.z.md       novedades de cada versión
├─ supabase/
│  ├─ schema.sql             base completa, para crear una desde cero
│  ├─ update-*.sql           cambios para una base que ya existe
│  └─ functions/             auth, users, catalog, download, publish, manage, support, requests...
├─ tools/hash-password.js    SQL de la primera cuenta de moderador
└─ .github/workflows/        pruebas e instalador; respaldo diario de la base
```

## Desarrollar
```
cd launcher
npm install
npm start      # abre el launcher
npm test       # pruebas
npm run dist   # genera el instalador en dist/
```

## Instalar el servidor desde cero
1. Crea un repositorio **privado** para los modpacks (con al menos un commit) y dos tokens *fine-grained* solo para él:
   uno de lectura (va en Supabase) y uno de escritura por moderador (lo pega en el launcher), con caducidad.
2. En Supabase > SQL Editor ejecuta `supabase/schema.sql`.
3. ```
   npx supabase login
   npx supabase link --project-ref TU_REF
   npx supabase secrets set GH_TOKEN=token_de_lectura GH_REPO=usuario/modpacks SESSION_SECRET=clave_larga_aleatoria
   npx supabase functions deploy --no-verify-jwt
   ```
4. `node tools/hash-password.js TuNombre "TuContraseña"`, ejecuta el SQL que imprime y márcate como propietario:
   `update users set is_owner = true where username_lower = 'tunombre';`
5. En `launcher/config.json` pon `functionsUrl` y `githubRepo`.

## Formato del modpack (.zip, menos de 2 GiB)
```
mods/  config/  resourcepacks/  shaderpacks/
cambiosModpack.md      opcional: registro de cambios
modpack-banner.png     opcional: imagen 2:1 (también .jpg o .webp)
manifest.json          opcional, solo para instancias antiguas
```

## Carpetas en el equipo del jugador
- `instances/<id>/latest`: la última versión pública. Las demás tienen su propia carpeta.
- `instances/<id>/persistent_data`: mundos y `options.txt`, que se copian a cada versión descargada.
- `instances/_eliminadas`: instancias retiradas del servidor; no se borran solas.

## Publicar una versión del launcher
1. Sube `version` en `launcher/package.json` y crea `launcher/cambios-x.y.z.md`, que empiece con `## x.y.z`.
2. `npm install`, `npm test`, `npm run dist`.
3. En el repositorio **público** `Jotamer/3AM_Launcher` crea el Release `vX.Y.Z` con el `.exe`, el `.exe.blockmap` y `latest.yml`.
   No lo dejes como borrador ni prerelease. Una versión ya instalada no se vuelve a ofrecer.

## Seguridad: lo que el launcher no protege
La contraseña del launcher protege los modpacks, no el servidor de Minecraft. Con `online-mode=false`, cualquiera que
conozca un nombre de la whitelist puede entrar con otro launcher: limita el acceso al servidor por firewall o VPN,
o usa un mod de autenticación compatible con tu loader.
