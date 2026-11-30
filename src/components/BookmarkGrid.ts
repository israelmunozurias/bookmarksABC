import type { BookmarkItem } from '../types/bookmark.types';
import { BookmarkCard, type BookmarkCardActions } from './BookmarkCard';

export class BookmarkGrid {
  private page = 1;
  private pageSize = 24;
  private bookmarks: BookmarkItem[] = [];
  private grid: HTMLElement;
  private pagination: HTMLElement;
  private resultsLabel: HTMLElement;
  private actions: BookmarkCardActions;

  constructor(
    grid: HTMLElement,
    pagination: HTMLElement,
    resultsLabel: HTMLElement,
    actions: BookmarkCardActions
  ) {
    this.grid = grid;
    this.pagination = pagination;
    this.resultsLabel = resultsLabel;
    this.actions = actions;
  }

  setPageSize(size: number): void {
    this.pageSize = size;
    this.page = 1;
    this.render(this.bookmarks);
  }

  setGridSize(size: 'small' | 'medium' | 'large'): void {
    this.grid.classList.remove('grid-size-small', 'grid-size-medium', 'grid-size-large');
    this.grid.classList.add(`grid-size-${size}`);
  }

  render(bookmarks: BookmarkItem[], resetPage = false): void {
    this.bookmarks = bookmarks;
    if (resetPage) this.page = 1;

    const totalPages = Math.max(1, Math.ceil(bookmarks.length / this.pageSize));
    this.page = Math.min(this.page, totalPages);

    const start = (this.page - 1) * this.pageSize;
    const items = bookmarks.slice(start, start + this.pageSize);

    this.grid.replaceChildren();

    if (items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.innerHTML = `
        <i class="bi bi-bookmark-x"></i>
        <h3>No hay favoritos para mostrar</h3>
        <p>Prueba con otra carpeta o modifica los filtros de búsqueda.</p>
      `;
      this.grid.append(empty);
    } else {
      items.forEach(bookmark => {
        this.grid.append(BookmarkCard.render(bookmark, this.actions));
      });
    }

    this.resultsLabel.textContent = bookmarks.length === 0
      ? '0 favoritos'
      : `Mostrando ${start + 1}–${Math.min(start + this.pageSize, bookmarks.length)} de ${bookmarks.length} favoritos`;

    this.renderPagination(totalPages);
  }

  private renderPagination(totalPages: number): void {
    this.pagination.replaceChildren();
    if (totalPages <= 1) return;

    const makeButton = (label: string, page: number, disabled: boolean, active = false) => {
      const button = document.createElement('button');
      button.className = `page-button${active ? ' active' : ''}`;
      button.type = 'button';
      button.textContent = label;
      button.disabled = disabled;
      button.addEventListener('click', () => {
        this.page = page;
        this.render(this.bookmarks);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
      return button;
    };

    this.pagination.append(
      makeButton('«', 1, this.page === 1),
      makeButton('‹', this.page - 1, this.page === 1)
    );

    const first = Math.max(1, this.page - 2);
    const last = Math.min(totalPages, this.page + 2);
    for (let p = first; p <= last; p++) {
      this.pagination.append(makeButton(String(p), p, false, p === this.page));
    }

    this.pagination.append(
      makeButton('›', this.page + 1, this.page === totalPages),
      makeButton('»', totalPages, this.page === totalPages)
    );
  }
}
