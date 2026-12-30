# Bookmark Manager ABC

Extensión de Chrome para organizar favoritos, configurar miniaturas y revisar enlaces.

## Compilar y probar

Desde `bookmark-extension`, instala las dependencias con `npm ci` si aún no las tienes.

| Comando | Resultado |
| --- | --- |
| `npm run build` | Compilación de producción en `dist/` |
| `npm run build:debug` | Compilación sin minificar con mapas de código fuente en `dist/` |
| `npm test` | Compilación de producción y pruebas con datos simulados |
| `npm run bench:scan` | Comparación local de tiempos y peticiones con 360 favoritos simulados |

En `chrome://extensions`, activa el modo de desarrollador y carga `dist/` como extensión sin empaquetar. Si ya está instalada, recárgala y vuelve a abrir el gestor después de compilar. El servidor de Vite permite revisar estilos, pero las funciones de favoritos necesitan las API de Chrome.

## Depurar

Ejecuta `npm run build:debug` y recarga la extensión. Los demás comandos de compilación y pruebas reemplazan esta versión con la de producción.

- Para la interfaz, abre DevTools en la pestaña del gestor. En **Sources** busca el archivo TypeScript por nombre y coloca un punto de interrupción.
- Para las comprobaciones de enlaces, abre el inspector del **service worker** desde la ficha de la extensión en `chrome://extensions`.
- Para reproducir una pausa, inicia un escaneo, detenlo con solicitudes en curso y vuelve a iniciarlo. Comprueba los identificadores de `checkedBookmarkIds` en `dead_url_scan_state`. Las respuestas pueden llegar fuera de orden y `nextIndex` representa un conteo.

| Función | Punto de entrada |
| --- | --- |
| Navegación y vistas | `src/components/BookmarkView.tsx` |
| Filtros y paginación | `src/hooks/useLibrary.ts` y `src/utils/library.ts` |
| Solicitudes al escáner y progreso | `src/utils/scanClient.ts` y `src/hooks/useScan.ts` |
| Ejecución y recuperación | `src/background.ts` y `src/utils/scanQueue.ts` |
| Estados HTTP y páginas de error | `src/utils/urlAvailability.ts` |
| Miniaturas y reproductores | `src/components/BookmarkMedia.tsx` y `src/utils/media/` |
| Apariencia y diseño adaptable | `src/theme/` |
