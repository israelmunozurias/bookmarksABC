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

La sección **Artistas** reúne las fichas de ambas carpetas. Al entrar, el filtro **Sexo** muestra **Mujer**. La segunda opción es **Hombre** y la tercera, **Todos**, muestra el catálogo completo. Las fichas, sus enlaces y las asignaciones a posts se conservan sin mover los favoritos.

| Sexo | ID de carpeta | Ruta alternativa |
| --- | --- | --- |
| Mujer | `62150` | `Barra de favoritos/art` |
| Hombre | `66795` | `Barra de favoritos/artH` |

1. La carpeta del perfil determina el sexo que se muestra en la ficha, en los filtros y en los artistas relacionados de **Biblioteca**. Se incluyen las subcarpetas y se excluye Caídos. Los valores antiguos de **Sexo** se conservan en los datos. Los nombres iguales en grupos distintos mantienen fichas independientes.
2. La extensión registra los perfiles de ambas carpetas al instalarse, al iniciar Chrome y al abrir el gestor. Al crear, mover o editar un favorito, busca una ficha existente o crea una con el nombre detectado. Cada 15 minutos vuelve a comprobar si quedan perfiles sin asignar, incluso con el gestor cerrado. El contador **sin procesar** indica cuántos favoritos de ambas carpetas aún esperan su primera revisión. **Perfiles revisados sin asignar** reúne los que ya se analizaron y siguen sin nombre fiable, tienen un nombre descartado o coinciden con varias fichas. Usa **Asignar nombre** para crear la ficha o vincular una existente. El apartado desaparece al resolver el último caso.
3. Despliega **Webs oficiales** para gestionar la misma lista para mujeres y hombres. **Filtrar por nombre** conserva los puestos de la lista completa. Las flechas intercambian una web principal con la anterior o la siguiente. **Dejar de ser principal** libera un puesto y mantiene el dominio en la lista, ordenado con los demás de mayor a menor número de favoritos. **Hacer principal** pone el dominio al inicio. Si ya hay diez principales, primero debes liberar un puesto.
4. El filtro **Sexo** está después de **Ordenar por**. Puedes combinarlo con la búsqueda por nombre o URL, los dominios y las características. Los botones de dominio cuentan artistas distintos e incluyen las webs secundarias. En **Ordenar por** puedes elegir más o menos webs, más o menos posts o nombre. **Menos posts primero** incluye las fichas sin posts al principio. Los empates se ordenan alfabéticamente.
5. Las tarjetas de artista usan un marco vertical para mostrar imágenes altas sin recortarlas. Pulsa la imagen o el nombre para abrir la ficha. Puedes corregir el nombre, reasignar webs y completar **Piel** y **Años**. **Sexo** es de solo lectura. **Agregar característica** crea otro campo y su filtro para el grupo seleccionado o para ambos si elegiste **Todos**. La URL de la tarjeta abre la web principal en otra pestaña.
6. Cada ficha tiene una sola web principal. Por defecto se elige la primera coincidencia de la lista compartida. En **Otras webs oficiales**, pulsa **Hacer principal** para elegir una URL solo para ese artista. La anterior pasa a las secundarias. **Mover a pending 2** traslada el favorito de la tarjeta a `Barra de favoritos/pending 2`. El gestor crea esa carpeta si hace falta. Si queda otra copia de la misma URL en la ficha, la web seguirá apareciendo. Si la URL elegida deja de estar disponible, se vuelve a usar la prioridad general. Pulsa **Buscar posts** para actualizar los posts sin perder las asignaciones manuales.
7. **Todos los favoritos**, las búsquedas y los filtros de **Biblioteca** omiten los favoritos de `art`, `artH` y sus subcarpetas, incluidos los reclasificados. Puedes abrir esas carpetas directamente o buscar perfiles en **Artistas**. Los posts guardados en otras carpetas siguen apareciendo.
   El proceso en segundo plano vincula los posts guardados con las fichas de artistas al iniciar, al cambiar favoritos y en la revisión periódica. Compara nombres con títulos, rutas, parámetros de URL y categorías, incluso si un post ya está vinculado con otro artista. Omite perfiles y enlaces de Caídos, y conserva las asignaciones manuales. Las tarjetas muestran primero los enlaces a las fichas de mujeres y debajo los de hombres.
8. Pulsa **Agregar artista** en un post para buscar por nombre o URL. Selecciona uno o varios artistas en la cuadrícula y confirma con **Agregar**. Los artistas que ya tiene el post aparecen como **Ya asociado**.
9. Combina **Con artista** o **Sin artista** con **Tipo de favorito** y **Origen**. El filtro **Art** encuentra los favoritos marcados como Art fuera de las carpetas de artistas. Usa **Buscar artista** para filtrar por nombre y **Más artistas** para ordenar los favoritos de mayor a menor cantidad de artistas asociados.
10. En el filtro **Artistas**, **Mujeres** y **Hombres** incluyen posts con al menos un artista del grupo elegido. **Ambos** muestra los posts que tienen artistas de los dos grupos.
11. Para reclasificar un favorito, abre su menú y elige **Cambiar tipo de favorito**. Selecciona otro tipo y, si quieres, marca la casilla para aplicarlo a todos los favoritos de la ficha. Los favoritos siguen en sus carpetas y se excluyen del registro automático. Si retiras la web principal, la siguiente pasa a ocupar su lugar. Si retiras todas, la ficha se oculta. Para recuperar un perfil, vuelve a seleccionar **Art** en su tarjeta de Biblioteca.

Al eliminar un favorito en Chrome o en el gestor, si todavía hay una copia de la misma URL en la ficha se usa esa copia. Si se pierde la web principal, la web disponible con mayor prioridad ocupa su lugar. Si un dominio principal pierde su último favorito entre ambas carpetas, el dominio disponible con más favoritos del resto de la lista ocupa ese puesto. Los puestos liberados manualmente permanecen vacíos.

### Comprobar el registro automático

En **Artistas**, pulsa **Asignar webs oficiales y videos** para cargar las webs oficiales y ejecutar **Buscar posts** en todas las fichas de `art` y `artH`, incluso las que quedan fuera de los filtros. Esta búsqueda conserva las asignaciones manuales y reemplaza las automáticas con las coincidencias actuales. Al terminar muestra el total de fichas, webs oficiales y vínculos a videos. Un video compartido cuenta una vez por artista.

Al abrir el gestor se pide una revisión al proceso de fondo. La hora que aparece en **Artistas** corresponde al último ciclo completado, incluso si no hubo cambios. La extensión comprueba la alarma al activarse y la restablece si falta. Si falla una revisión, el gestor muestra el error y el proceso programa un reintento para un minuto después. Si Chrome no confirma la comunicación, recarga la extensión desde `chrome://extensions` y abre de nuevo el gestor.

También se revisan las fichas sin asignar cuando se reciben nuevos datos. El detector puede extraer nombres de rutas como `/artist/412/luis-lara` y parámetros como `?username=rita_luz`. Un identificador numérico sin más datos queda sin asignar hasta que pueda reconocerse el nombre o se asigne a mano.

### Corregir o descartar un nombre

- **Editar nombre del artista** está en el menú de la tarjeta. También puedes editar el nombre en la ficha o pulsar el lápiz en **Biblioteca**. Al guardarlo se conservan los enlaces y se buscan más coincidencias en las webs pendientes o por revisar del grupo y en los posts de toda la Biblioteca, incluidos los que ya tienen otro artista. Las webs asignadas a otra ficha conservan su asignación.
- Si el nombre coincide con otra ficha del mismo grupo, **Unir fichas** combina las webs y los posts sin repetir URL. Se conservan las asociaciones manuales. Las características con valor en la ficha de destino tienen prioridad y se completan las que estén vacías.
- **No es un artista** está en el menú de la ficha y en el editor de nombre de Biblioteca. Al confirmar **Descartar y revisar**, se retira la ficha y se buscan otros nombres en sus webs. Las que queden sin resolver pasan a **Perfiles revisados sin asignar**. Se vuelven a comparar sus posts con los artistas de ambos grupos, incluidos los recién detectados. Se mantienen las demás asociaciones. Si un post queda sin artista, puedes usar **Agregar artista** en Biblioteca.
- **Nombres descartados** recuerda los nombres omitidos en ese grupo, incluso con diferencias de acentos, mayúsculas o separadores. Quita un nombre de la lista para volver a permitirlo. Puedes asignarlo a mano a una web en revisión.

Al abrir un catálogo antiguo se combinan los dominios sin duplicados y se conservan hasta 10 prioridades del orden manual anterior. Si ambas listas se ordenaron a mano, se toma primero la de `art`. Sin prioridades previas, se usa la cantidad de favoritos hasta que se cambia el orden o la selección de principales.

La base local IndexedDB de la extensión guarda artistas, referencias a favoritos, características, prioridades y resultados. El registro reconoce nombres localmente a partir de los títulos y las URL sin modificar los favoritos de Chrome. Respeta los nombres descartados y los favoritos reclasificados. **Actualizar favoritos** permite volver a leer los datos de Chrome en cualquier momento.

## Respaldos en Google Drive

1. En el menú lateral pulsa **Respaldar** y **Elegir carpeta y respaldar**. Selecciona una carpeta privada que [Google Drive para ordenadores](https://support.google.com/drive/answer/10838124?hl=es) sincronice con tu cuenta. La extensión escribe en la carpeta elegida. Si seleccionas otra carpeta local, el archivo podría quedar solo en el equipo.
2. Concede acceso de lectura y escritura. Si Chrome ofrece [recordar el permiso](https://developer.chrome.com/blog/persistent-permissions-for-the-file-system-access-api), el permiso persistente permite guardar con el gestor cerrado. Si Chrome vuelve a solicitar acceso, usa **Respaldar ahora**.
3. La extensión consulta `BookmarkABC.json` al abrirse y comprueba cada 5 minutos si hay cambios que guardar mientras Chrome está en ejecución. **Respaldar ahora** fuerza una copia manual. La fecha mostrada corresponde al archivo local. Verifica la sincronización en Google Drive.
4. Una copia nueva o modificada desde fuera pausa las escrituras. **Restaurar copia** sustituye los datos de la extensión con tu confirmación. **Conservar datos locales** reemplaza la copia de la carpeta. La extensión rechaza archivos dañados o incompatibles. **Desconectar** detiene los respaldos sin borrar el archivo.

El JSON incluye las fichas, sus nombres y enlaces, posts, características, prioridades, perfiles sin asignar, nombres descartados, categorías, metadatos, tipos y reglas de miniaturas. El archivo es legible por cualquier persona con acceso a la carpeta. Los permisos y los procesos temporales quedan fuera del respaldo. El árbol de favoritos lo gestiona Chrome y las asociaciones usan sus identificadores locales. Restaurar la base no vuelve a crear favoritos eliminados.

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
