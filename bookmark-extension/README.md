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

## Artistas

| Sección del menú | ID de carpeta | Ruta alternativa | Sexo predeterminado |
| --- | --- | --- | --- |
| Artistas · Mujeres | `62150` | `Barra de favoritos/art` | Mujer |
| Artistas · Hombres | `66795` | `Barra de favoritos/artH` | Hombre |

1. Elige una de las dos secciones. Cada grupo tiene sus propios lotes, nombres por revisar, características y prioridades de webs. Se incluyen las subcarpetas y se excluye Caídos. Los nombres iguales en grupos distintos conservan fichas independientes. Se respetan los valores de **Sexo** que ya hayas escrito.
2. Ajusta **NumArt** y pulsa **Formar artistas**. Cada pulsación procesa como máximo esa cantidad de favoritos pendientes (10 por defecto). El nombre se obtiene localmente del título o de la ruta del perfil. Revisa los casos sin nombre en **Nombres por revisar**.
3. Despliega **Webs oficiales**. Los dominios se ordenan por cantidad de favoritos de la carpeta elegida, de mayor a menor. La primera web coincidente es la principal. Al editar la lista, el orden manual se conserva entre lotes y los dominios nuevos se agregan al final. Usa **Volver al orden por cantidad** para restablecer el orden automático. Quitar un dominio de la lista conserva los favoritos asociados.
4. Filtra el listado por dominio, una o varias webs, presencia de posts guardados y características. Los botones de dominio cuentan artistas distintos y muestran primero los dominios con más artistas. Incluyen las webs secundarias. Las fichas se ordenan por cantidad de webs y también puedes ordenarlas por posts o nombre.
5. Pulsa la imagen o el nombre para abrir la ficha. Puedes corregir el nombre, reasignar webs y completar los campos **Sexo**, **Piel** y **Años**. **Agregar característica** crea otro campo y su filtro para los artistas del grupo. La URL de la tarjeta abre la web principal en otra pestaña.
6. La web principal aparece como tarjeta completa junto a las características. Las demás se muestran en **Otras webs oficiales**. Pulsa **Buscar posts** para actualizar y guardar los posts del artista. La búsqueda conserva las asignaciones manuales.
7. Al buscar o filtrar en **Biblioteca**, el gestor identifica artistas solo en posts sin asociaciones. Compara los nombres con los títulos, las rutas, los parámetros de las URL y las categorías de los favoritos. Omite los perfiles y los enlaces de Caídos. Guarda las coincidencias de todas las páginas de resultados por URL. Las tarjetas muestran primero los enlaces a las fichas de mujeres y debajo los de hombres. Se conservan al quitar los filtros.
8. Pulsa **Agregar artista** en un post para buscar por nombre o URL. Selecciona uno o varios artistas en la cuadrícula y confirma con **Agregar**. Los artistas que ya tiene el post aparecen como **Ya asociado**.
9. Combina **Con artista** o **Sin artista** con **Tipo de favorito** y **Origen**. El tipo **Art** incluye los perfiles de ambas carpetas, incluso los pendientes, y los favoritos marcados manualmente como Art. Usa **Buscar artista** para filtrar por nombre y **Más artistas** para ordenar los favoritos de mayor a menor cantidad de artistas asociados.
10. En el filtro **Artistas**, **Mujeres** y **Hombres** incluyen perfiles del grupo y posts con al menos un artista del grupo elegido. **Ambos** muestra los posts que tienen artistas de los dos grupos.
11. Pulsa el lápiz junto al nombre en Biblioteca para renombrar la ficha y sus enlaces. Se conservan los títulos de los favoritos. También puedes usar **Editar nombre del artista** en el menú de una web oficial.
12. Para reclasificar un favorito, abre su menú y elige **No es un artista**. Selecciona otro tipo y, si quieres, marca la casilla para aplicarlo a todos los favoritos de la ficha. Se conservan los favoritos en sus carpetas y se excluyen de los siguientes lotes. Si retiras la web principal, la siguiente pasa a ocupar su lugar. Si retiras todas, la ficha se oculta. Para recuperar un perfil, vuelve a seleccionar **Art** en su tarjeta de Biblioteca.

La base local IndexedDB de la extensión guarda artistas, referencias a favoritos, características, prioridades y resultados. La formación no envía los títulos a un servicio de reconocimiento ni modifica los favoritos de Chrome. Para importar cambios hechos en Chrome, usa **Actualizar favoritos**. Si cambió el título o la URL de un perfil, aparecerá de nuevo entre los pendientes.

## Depurar

Ejecuta `npm run build:debug` y recarga la extensión. Los demás comandos de compilación y pruebas reemplazan esta versión con la de producción.

- Para la interfaz, abre DevTools en la pestaña del gestor. En **Sources** busca el archivo TypeScript por nombre y coloca un punto de interrupción.
- Para las comprobaciones de enlaces, abre el inspector del **service worker** desde la ficha de la extensión en `chrome://extensions`.
- Para reproducir una pausa, inicia un escaneo, detenlo con solicitudes en curso y vuelve a iniciarlo. Comprueba los identificadores de `checkedBookmarkIds` en `dead_url_scan_state`. Las respuestas pueden llegar fuera de orden y `nextIndex` representa un conteo.

| Función | Punto de entrada |
| --- | --- |
| Navegación y vistas | `src/components/BookmarkView.tsx` |
| Tarjetas de favoritos, posts y webs oficiales | `src/components/BookmarkCard.tsx`, `src/components/artists/ProfileActions.tsx` y `src/theme/bookmarks.css` |
| Artistas y almacenamiento local | `src/components/artists/`, `src/utils/artists.ts`, `src/utils/artistNames.ts` y `src/utils/artistDatabase.ts` |
| Filtros y paginación | `src/hooks/useLibrary.ts` y `src/utils/library.ts` |
| Solicitudes al escáner y progreso | `src/utils/scanClient.ts` y `src/hooks/useScan.ts` |
| Ejecución y recuperación | `src/background.ts` y `src/utils/scanQueue.ts` |
| Estados HTTP y páginas de error | `src/utils/urlAvailability.ts` |
| Miniaturas y reproductores | `src/components/BookmarkMedia.tsx` y `src/utils/media/` |
| Apariencia y diseño adaptable | `src/theme/` |
