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
- Vistas previas personalizadas en iframe a partir de reglas DOMINIO → EMBED.
- Filtros por múltiples palabras con modos AND / OR.
- Grupos de tipos y categorías de favorito, con listas de URLs propias.
- Filtros simultáneos por texto, tipo y categoría.
- Marca favoritos abiertos como vistos y permite ocultarlos con el filtro «Ocultar vistos».
- Orden por fecha, nombre, URL, dominio, carpeta y tipo.
- Paginación configurable.
- Tema claro/oscuro persistente.
- Edición, eliminación y movimiento de favoritos.
- Acción para mover favoritos a la carpeta `Caidos` de la barra de favoritos.
- Sincronización mediante eventos de Chrome Bookmarks API.

## Reglas iniciales de vista previa

Se incluyen reglas compatibles con los formatos anteriores de YouTube, YouTube Shorts, enlaces `youtu.be`, Vimeo y Dailymotion. También es posible agregar reglas propias con el formato DOMINIO → EMBED.

## Notas

- Los cambios de edición, eliminación y movimiento afectan directamente los favoritos de Chrome.
- La extensión no envía tus favoritos a ningún servidor propio.
- La fecha disponible es `dateAdded`, proporcionada por Chrome.
- Para añadir proveedores de video, amplía `ThumbnailService.ts` y agrega los dominios necesarios en `host_permissions` y en la política CSP de `manifest.json`.

## Reglas, tipos y categorías de favoritos

Las reglas de vista previa se guardan en `chrome.storage.local` bajo `previewRules`. Cada regla conserva el nombre, DOMINIO, EMBED y estado habilitado. Al coincidir el texto DOMINIO con la URL del favorito, se reemplaza por EMBED y se conserva el resto de la URL; el resultado se muestra en un iframe. Si no coincide ninguna regla, se intenta mostrar la URL original. Las reglas antiguas basadas en patrones y plantillas siguen siendo compatibles.

Los **Tipos de favorito** y las **Categorías de favorito** permiten crear grupos propios (por ejemplo, VIDEO, PÁGINA, BÚSQUEDA, ARTISTA, CARROS o TECNOLOGÍAS) y agregar manualmente las URLs asociadas. Se muestran en tablas y se guardan en `chrome.storage.local` como `favoriteTypes` y `favoriteCategories`. Los filtros muestran solo los nombres de grupo y usan sus URLs asociadas para filtrar. También permiten filtrar favoritos `NO REGISTRADOS` y `SIN CATEGORÍA`. Las URLs se comparan en formato normalizado; el tipo asignado aparece en la tarjeta y, si no hay tipo, se muestra `NO REGISTRADO`.

Algunos sitios bloquean la inserción en iframes mediante `X-Frame-Options` o `Content-Security-Policy`; la extensión no puede anular esas restricciones.
