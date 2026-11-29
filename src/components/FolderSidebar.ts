import type { BookmarkFolder } from '../types/bookmark.types';

export class FolderSidebar {
  constructor(
    private container: HTMLElement,
    private onSelect: (id: string, name: string) => void
  ) {}

  render(folders: BookmarkFolder[]): void {
    this.container.replaceChildren();

    const all = document.createElement('button');
    all.className = 'folder-item active';
    all.innerHTML = '<i class="bi bi-collection"></i><span>Todos los favoritos</span>';
    all.addEventListener('click', () => {
      this.onSelect('all', 'Todos los favoritos');
      this.setActive(all);
    });
    this.container.append(all);

    folders.forEach(folder => this.renderFolder(folder, 0));
  }

  private renderFolder(folder: BookmarkFolder, depth: number): void {
    const row = document.createElement('div');
    row.className = 'folder-tree-row';

    const button = document.createElement('button');
    button.className = 'folder-item';
    button.style.paddingLeft = `${12 + depth * 17}px`;
    button.innerHTML = `<i class="bi bi-folder2"></i><span></span>`;
    const label = button.querySelector('span')!;
    label.textContent = folder.title;
    button.title = folder.title;

    button.addEventListener('click', () => {
      this.onSelect(folder.id, folder.title);
      this.setActive(button);
    });

    row.append(button);
    this.container.append(row);

    folder.children.forEach(child => this.renderFolder(child, depth + 1));
  }

  private setActive(selected: HTMLElement): void {
    this.container.querySelectorAll('.folder-item').forEach(item => {
      item.classList.remove('active');
    });
    selected.classList.add('active');
  }
}
