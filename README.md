# James LaSangre Bot (V3)

Bot multipropósito de WhatsApp construido con Node.js (ESM) y [`@whiskeysockets/baileys`](https://github.com/WhiskeySockets/Baileys). Incluye comandos de grupo, economía, apuestas deportivas, ruleta, gacha de personajes, descargas multimedia, herramientas con IA y un agente conversacional (`lib/ai_agent.js`).

## Requisitos

- **Node.js** 20 o superior (probado con ESM)
- **ffmpeg** disponible en `PATH` (stickers y audio/video)
- **yt-dlp** disponible en `PATH` (descargas multimedia)

## Instalación

```bash
npm install
cp .env.example .env
# Completa las variables de entorno necesarias en .env
```

## Uso

```bash
# Ejecución directa
npm start

# Ejecución con supervisor y backoff de reinicio
npm run supervise

# Vincular con número directamente
node --use-system-ca index.js 521XXXXXXXXXX
```

## Scripts útiles

| Comando | Descripción |
| --- | --- |
| `npm start` | Inicia el bot (`index.js`). |
| `npm run supervise` | Inicia el bot con `start.js` (reinicio con backoff y límite de crashes). |
| `npm test` | Ejecuta las pruebas unitarias con `node --test`. |
| `npm run check` | Verifica la sintaxis de todos los archivos `.js`. |
| `npm run migrate` | Migra `settings`, `akinator_db`, `cuentas`, `profiles` y `afk` JSON a SQLite. |
| `npm run convert-webp` | Convierte imágenes JPG/PNG en `files/` a WebP. |

## Estructura del proyecto

```text
.
├── index.js              # Arranque, conexión Baileys, watchers y cierre limpio
├── start.js              # Supervisor de proceso con backoff exponencial
├── handler.js            # Pipeline de mensajes, permisos, firewall IA y ejecución
├── config.js             # Configuración global (dueños, mods, branding)
├── commands/             # Comandos organizados por categoría
│   ├── Descargas/
│   ├── Economia/
│   ├── Grupo/
│   ├── Herramientas/
│   ├── Juego/
│   ├── Owner/
│   ├── Social/
│   ├── info/
│   ├── main/
│   └── mod/
├── lib/                  # Lógica compartida
│   ├── json_store.js     # Lectura segura y escritura JSON atómica (sin dependencias)
│   ├── sqlite.js         # Conexión SQLite singleton (WAL)
│   ├── database.js       # Carga/guardado de JSON globales (users, timers, mods)
│   ├── intent_router.js  # Heurísticas y respaldo de enrutamiento de comandos IA
│   ├── economy.js        # Monedas, parsing de montos y resolución LID/JID
│   ├── profiles.js       # Perfiles y resolución de menciones
│   ├── roulette.js       # Motor de ruleta y estadísticas
│   ├── sportsbook.js     # Apuestas deportivas y monitor de liquidación
│   ├── ai_agent.js       # Agente IA (Groq / Gemini) con catálogo de herramientas
│   ├── web_search.js     # Búsqueda web de apoyo para la IA
│   ├── audio_sticker.js  # Soporte de stickers con audio
│   ├── media_dl.js       # Wrapper para yt-dlp / descargas
│   └── utils.js          # EXIF de stickers y utilidades
├── scripts/              # Utilidades de mantenimiento y verificación
└── test/                 # Pruebas unitarias (node:test)
```

## Recomendaciones de mantenimiento

- No subas al repositorio archivos de sesión (`auth_james_v3/`), `.env` ni archivos `*.db` (ya cubiertos en `.gitignore`).
- Si este repositorio es público, revisa si necesitas mantener bajo control de versiones archivos de datos operativos como `cuentas.json`, `numeros.json`, `economy.json`, `profiles.json` o `mods.json`, así como binarios pesados en `files/`.
