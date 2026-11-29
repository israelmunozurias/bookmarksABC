# Bookmark Manager

Extensión de Google Chrome para administrar favoritos mediante una interfaz de pestaña completa.

## Tecnologías

- TypeScript
- Vite
- Bootstrap 5
- Bootstrap Icons
- Chrome Extension Manifest V3
- Chrome Bookmarks API y Storage API

## Requisitos

- Node.js 20.19+ o 22.12+
- Yarn
- Google Chrome

## Instalación y compilación

```bash
yarn install
yarn build
```

La extensión compilada queda en `dist/`.

## Cargar en Chrome

1. Abre `chrome://extensions/`.
2. Activa **Modo de desarrollador**.
3. Selecciona **Cargar descomprimida**.
4. Elige la carpeta `dist`.
5. Pulsa el icono de la extensión para abrir el administrador.

## Desarrollo

```bash
yarn dev
```

El servidor Vite sirve la interfaz para desarrollo, pero las APIs `chrome.bookmarks` y `chrome.storage` solo estarán disponibles al ejecutar la extensión cargada en Chrome. Para probar las funciones de extensión, compila y carga `dist`.

## Funciones incluidas

- Vista Grid adaptable.
- Barra lateral fija con carpetas y subcarpetas.
- Navegación por carpetas; muestra favoritos de la carpeta y sus descendientes.
- Favicon del sitio en la esquina superior izquierda de la miniatura.
- Miniaturas estáticas de YouTube.
- Miniaturas de Vimeo y Dailymotion mediante oEmbed.
- Fallback al favicon cuando no se obtiene miniatura.
- No utiliza iframes ni reproduce videos.
- Filtros por múltiples palabras con modos AND / OR.
- Orden por fecha, nombre, URL, dominio, carpeta y tipo.
- Paginación configurable.
- Tema claro/oscuro persistente.
- Edición, eliminación y movimiento de favoritos.
- Sincronización mediante eventos de Chrome Bookmarks API.

## Plataformas de video

Actualmente se reconocen:
- YouTube / youtu.be
- Vimeo
- Dailymotion / dai.ly

La disponibilidad de miniaturas de plataformas externas depende de que su servicio oEmbed responda y permita la consulta desde la extensión. Cuando no se obtiene una miniatura, se utiliza el favicon como alternativa.

## Notas

- Los cambios de edición, eliminación y movimiento afectan directamente los favoritos de Chrome.
- La extensión no envía tus favoritos a ningún servidor propio.
- La fecha disponible es `dateAdded`, proporcionada por Chrome.
- Para añadir proveedores de video, amplía `ThumbnailService.ts` y agrega los dominios necesarios en `host_permissions` y en la política CSP de `manifest.json`.

## Reglas personalizadas de vista previa (v1.2.0)

En la barra lateral abre **Reglas de vista previa** para registrar sitios y definir cómo construir su vista previa. Las reglas se guardan localmente en `chrome.storage.local` bajo la clave `previewRules`; no se envían a ningún servidor.

Cada regla contiene:

- **Nombre:** identificador legible de la plataforma.
- **URL original / patrón:** patrón que debe coincidir con el favorito. `*` representa cualquier secuencia de caracteres. Ejemplo: `https://www.youtube.com/watch*`.
- **Plantilla de destino:** URL final del recurso o del reproductor embebido.
- **Tipo:** `iframe` para mostrar la página/reproductor dentro de la tarjeta, o `image` para cargar una imagen directa.
- **Habilitada:** permite pausar una regla sin eliminarla.

Variables disponibles en la plantilla:

- `{url}`, `{origin}`, `{hostname}`, `{pathname}`, `{search}`, `{hash}`
- `{query:v}` obtiene el parámetro `v` de la cadena de consulta.
- `{path:0}` obtiene el segmento de ruta indicado (índice desde cero).

Ejemplos:

| Plataforma | Patrón | Plantilla | Tipo |
|---|---|---|---|
| YouTube | `https://www.youtube.com/watch*` | `https://www.youtube.com/embed/{query:v}` | iframe |
| Twitch (video) | `https://www.twitch.tv/videos/*` | `https://player.twitch.tv/?video={path:1}&parent=www.twitch.tv` | iframe |
| Imagen genérica | `https://cdn.ejemplo.com/*` | `{url}` | image |

Se crean reglas iniciales para YouTube, YouTube Shorts, enlaces `youtu.be`, Vimeo y Dailymotion. Si ninguna regla coincide, la tarjeta intenta mostrar la página original en un iframe. El favicon se mantiene como icono superpuesto.

**Limitación del navegador:** algunos sitios impiden mostrarse dentro de iframes mediante `X-Frame-Options` o `Content-Security-Policy`; en esos casos Chrome no permite forzar la vista previa y se mostrará el aviso/bloqueo que emita el propio sitio. En modo `image`, la plantilla debe resolver a una URL de imagen accesible.
