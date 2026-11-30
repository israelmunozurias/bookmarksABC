import { Modal } from 'bootstrap';
import type { BookmarkItem } from '../types/bookmark.types';
import { ThumbnailService } from '../services/ThumbnailService';
import type { FavoriteGroup } from '../services/FavoriteGroupService';

export interface BookmarkCardActions {
  getFavoriteTypes: () => FavoriteGroup[];
  onTypeChange: (bookmark: BookmarkItem, typeId: string) => void;
  onEdit: (bookmark: BookmarkItem) => void;
  onDelete: (bookmark: BookmarkItem) => void;
  onMove: (bookmark: BookmarkItem) => void;
  onCaido: (bookmark: BookmarkItem) => void;
  onOpen: (bookmark: BookmarkItem) => void;
  isViewed: (bookmark: BookmarkItem) => boolean;
  onToast: (message: string) => void;
}

export class BookmarkCard {
  static render(bookmark: BookmarkItem, actions: BookmarkCardActions): HTMLElement {
    const card = document.createElement('article');
    card.className = 'bookmark-card';

    const imageWrap = document.createElement('div');
    imageWrap.className = 'bookmark-image-container';

    const preview = document.createElement('div');
    preview.className = 'bookmark-preview';
    const thumbnail = document.createElement('img');
    thumbnail.className = 'bookmark-thumbnail';
    thumbnail.src = bookmark.favicon;
    thumbnail.alt = `Vista previa de ${bookmark.title}`;
    thumbnail.loading = 'lazy';
    thumbnail.referrerPolicy = 'no-referrer';
    thumbnail.onerror = () => { thumbnail.onerror = null; thumbnail.classList.add('thumbnail-fallback'); };

    const favicon = document.createElement('img');
    favicon.className = 'bookmark-favicon';
    favicon.src = bookmark.favicon;
    favicon.alt = 'Favicon';
    favicon.title = 'Icono del sitio';
    favicon.onerror = () => favicon.remove();

    if (actions.isViewed(bookmark)) {
      const viewed = document.createElement('span');
      viewed.className = 'bookmark-viewed-indicator';
      viewed.title = 'Visto';
      viewed.setAttribute('aria-label', 'Visto');
      viewed.innerHTML = '<i class="bi bi-eye-fill" aria-hidden="true"></i>';
      imageWrap.append(viewed);
    }

    const type = document.createElement('span');
    type.className = `bookmark-type ${bookmark.type}`;
    type.textContent = bookmark.favoriteType || 'NO REGISTRADO';

    preview.append(thumbnail);
    imageWrap.append(preview, favicon, type);

    const body = document.createElement('div');
    body.className = 'bookmark-card-body';

    const date = document.createElement('div');
    date.className = 'bookmark-date';
    date.textContent = bookmark.dateAdded
      ? new Date(bookmark.dateAdded).toLocaleDateString('es-MX', {
          year: 'numeric', month: 'short', day: 'numeric'
        })
      : 'Fecha no disponible';

    const typeControl = document.createElement('label');
    typeControl.className = 'bookmark-type-control';
    const typeLabel = document.createElement('span');
    typeLabel.textContent = 'Tipo';
    const typeSelect = document.createElement('select');
    typeSelect.className = 'form-select form-select-sm';
    typeSelect.setAttribute('aria-label', `Asignar tipo a ${bookmark.title}`);
    typeSelect.add(new Option('Sin tipo', ''));
    actions.getFavoriteTypes().forEach(({ id, name }) => {
      typeSelect.add(new Option(name, id));
    });
    typeSelect.value = bookmark.favoriteTypeId ?? '';
    typeSelect.addEventListener('change', (event) => {
      event.stopPropagation();
      actions.onTypeChange(bookmark, typeSelect.value);
    });
    typeControl.append(typeLabel, typeSelect);

    const title = document.createElement('h2');
    title.className = 'bookmark-title';
    title.textContent = bookmark.title;
    title.title = bookmark.title;

    const folder = document.createElement('div');
    folder.className = 'bookmark-folder';
    folder.innerHTML = '<i class="bi bi-folder2"></i>';
    const folderText = document.createElement('span');
    folderText.textContent = bookmark.folderName;
    folder.append(folderText);

    const footer = document.createElement('div');
    footer.className = 'bookmark-footer';

    const shortUrl = document.createElement('span');
    shortUrl.className = 'bookmark-url';
    shortUrl.textContent = bookmark.url;
    shortUrl.title = bookmark.url;

    const urlButton = document.createElement('button');
    urlButton.className = 'icon-button';
    urlButton.type = 'button';
    urlButton.title = 'Mostrar URL completa';
    urlButton.setAttribute('aria-label', 'Mostrar URL completa');
    urlButton.innerHTML = '<i class="bi bi-three-dots"></i>';

    const details = document.createElement('div');
    details.className = 'bookmark-url-details';
    details.hidden = true;

    const fullUrl = document.createElement('a');
    fullUrl.href = bookmark.url;
    fullUrl.target = '_blank';
    fullUrl.rel = 'noopener noreferrer';
    fullUrl.textContent = bookmark.url;
    fullUrl.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      actions.onOpen(bookmark);
    });

    const copy = document.createElement('button');
    copy.className = 'btn btn-sm btn-outline-secondary mt-2';
    copy.type = 'button';
    copy.innerHTML = '<i class="bi bi-copy me-1"></i>Copiar URL';
    copy.addEventListener('click', async event => {
      event.stopPropagation();
      try {
        await navigator.clipboard.writeText(bookmark.url);
        actions.onToast('URL copiada al portapapeles.');
      } catch {
        actions.onToast('No se pudo copiar la URL.');
      }
    });

    details.append(fullUrl, copy);
    urlButton.addEventListener('click', event => {
      event.stopPropagation();
      details.hidden = !details.hidden;
      urlButton.innerHTML = details.hidden
        ? '<i class="bi bi-three-dots"></i>'
        : '<i class="bi bi-chevron-up"></i>';
    });

    footer.append(shortUrl, urlButton);

    const actionsRow = document.createElement('div');
    actionsRow.className = 'bookmark-actions';

    const edit = this.actionButton('Editar', 'bi-pencil', () => actions.onEdit(bookmark));
    const move = this.actionButton('Mover', 'bi-folder-symlink', () => actions.onMove(bookmark));
    const remove = this.actionButton('Eliminar', 'bi-trash', () => actions.onDelete(bookmark));
    const caido = this.actionButton('Caido', 'bi-archive', () => actions.onCaido(bookmark));
    actionsRow.append(edit, move, remove, caido);

    body.append(date, typeControl, title, folder, footer, details, actionsRow);
    card.append(imageWrap, body);

    card.addEventListener('click', event => {
      const target = event.target as HTMLElement;
      if (target.closest('button, a, input, select')) return;
      actions.onOpen(bookmark);
    });
    card.title = 'Abrir en una pestaña nueva';

    // La miniatura se resuelve de forma asíncrona; la tarjeta no espera la API del proveedor.
    void ThumbnailService.resolvePreview(bookmark.url).then(result => {
      if (!preview.isConnected) return;
      if (result.mode === 'iframe') {
        const frame = document.createElement('iframe');
        frame.className = 'bookmark-page-frame';
        frame.src = result.src;
        frame.loading = 'lazy';
        frame.title = `Vista previa de ${bookmark.title}`;
        frame.referrerPolicy = 'no-referrer';
        frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms');
        preview.replaceChildren(frame);
      } else {
        thumbnail.src = result.src;
        thumbnail.classList.remove('thumbnail-fallback');
      }
    }).catch(() => { /* La miniatura conserva el favicon si no se puede resolver. */ });

    return card;
  }

  private static actionButton(
    label: string,
    icon: string,
    callback: () => void
  ): HTMLButtonElement {
    const button = document.createElement('button');
    button.className = 'bookmark-action-button';
    button.type = 'button';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.innerHTML = `<i class="bi ${icon}"></i><span>${label}</span>`;
    button.addEventListener('click', event => {
      event.stopPropagation();
      callback();
    });
    return button;
  }
}
