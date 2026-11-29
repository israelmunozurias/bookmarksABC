import "bootstrap/dist/css/bootstrap.min.css";
import "bootstrap-icons/font/bootstrap-icons.css";
import { Toast, Modal } from "bootstrap";
import "./styles/main.scss";

import { BookmarkService } from "./services/BookmarkService";
import { FolderSidebar } from "./components/FolderSidebar";
import { BookmarkGrid } from "./components/BookmarkGrid";
import {
  ThumbnailService,
  type PreviewRule,
} from "./services/ThumbnailService";
import type {
  BookmarkFolder,
  BookmarkItem,
  SearchMode,
  SortDirection,
  SortField,
} from "./types/bookmark.types";

const $ = <T extends HTMLElement>(selector: string): T => {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`No se encontró el elemento ${selector}`);
  return element;
};

const gridElement = $("#bookmark-grid");
const paginationElement = $("#pagination");
const resultsLabel = $("#results-label");
const sidebarElement = $("#folder-sidebar");
const toastElement = $("#app-toast");
const toast = Toast.getOrCreateInstance(toastElement, { delay: 2600 });

let allBookmarks: BookmarkItem[] = [];
let currentBookmarks: BookmarkItem[] = [];
let folders: BookmarkFolder[] = [];
let activeFolderId = "all";
let activeFolderName = "Todos los favoritos";
let filters: string[] = [];
let searchMode: SearchMode = "AND";
let sortField: SortField = "dateAdded";
let sortDirection: SortDirection = "desc";
let refreshTimer: number | undefined;

const notify = (message: string): void => {
  $("#toast-message").textContent = message;
  toast.show();
};

const grid = new BookmarkGrid(gridElement, paginationElement, resultsLabel, {
  onEdit: (bookmark) => openEditDialog(bookmark),
  onDelete: (bookmark) => void deleteBookmark(bookmark),
  onMove: (bookmark) => void openMoveDialog(bookmark),
  onToast: notify,
});

function flattenFolders(items: BookmarkFolder[]): BookmarkItem[] {
  const result: BookmarkItem[] = [];
  const visit = (folder: BookmarkFolder): void => {
    result.push(...folder.bookmarks);
    folder.children.forEach(visit);
  };
  items.forEach(visit);
  return result;
}

function filterAndSort(): BookmarkItem[] {
  const filtered = currentBookmarks.filter((bookmark) => {
    if (filters.length === 0) return true;

    let domain = "";
    try {
      domain = new URL(bookmark.url).hostname;
    } catch {
      /* URL inválida */
    }

    const haystack = [
      bookmark.title,
      bookmark.url,
      domain,
      bookmark.folderName,
      bookmark.type,
    ]
      .join(" ")
      .toLocaleLowerCase();

    const matches = filters.map((term) =>
      haystack.includes(term.toLocaleLowerCase()),
    );
    return searchMode === "AND"
      ? matches.every(Boolean)
      : matches.some(Boolean);
  });

  return filtered.sort((a, b) => {
    let comparison = 0;
    switch (sortField) {
      case "title":
        comparison = a.title.localeCompare(b.title, "es", {
          sensitivity: "base",
        });
        break;
      case "url":
        comparison = a.url.localeCompare(b.url);
        break;
      case "domain": {
        const domainA = safeDomain(a.url);
        const domainB = safeDomain(b.url);
        comparison = domainA.localeCompare(domainB);
        break;
      }
      case "folder":
        comparison = a.folderName.localeCompare(b.folderName, "es", {
          sensitivity: "base",
        });
        break;
      case "type":
        comparison = a.type.localeCompare(b.type);
        break;
      case "dateAdded":
      default:
        comparison = (a.dateAdded ?? 0) - (b.dateAdded ?? 0);
    }
    return sortDirection === "asc" ? comparison : -comparison;
  });
}

function safeDomain(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

function render(): void {
  grid.render(filterAndSort());
  $("#bookmark-total").textContent = `${allBookmarks.length} favoritos`;
}

function renderFilterTags(): void {
  const container = $("#filter-tags");
  container.replaceChildren();

  filters.forEach((term, index) => {
    const chip = document.createElement("span");
    chip.className = "filter-chip";
    const text = document.createElement("span");
    text.textContent = term;

    const remove = document.createElement("button");
    remove.type = "button";
    remove.setAttribute("aria-label", `Eliminar filtro ${term}`);
    remove.innerHTML = '<i class="bi bi-x"></i>';
    remove.addEventListener("click", () => {
      filters.splice(index, 1);
      renderFilterTags();
      render();
    });

    chip.append(text, remove);
    container.append(chip);
  });

  $("#clear-filters").hidden = filters.length === 0;
}

async function refreshAll(): Promise<void> {
  const [tree, bookmarks] = await Promise.all([
    BookmarkService.getTree(),
    BookmarkService.getAll(),
  ]);

  folders = tree;
  allBookmarks = bookmarks;
  const sidebar = new FolderSidebar(sidebarElement, (id, name) => {
    void selectFolder(id, name);
  });
  sidebar.render(folders);

  if (activeFolderId === "all") {
    currentBookmarks = allBookmarks;
  } else {
    try {
      currentBookmarks =
        await BookmarkService.getFolderContents(activeFolderId);
    } catch {
      activeFolderId = "all";
      activeFolderName = "Todos los favoritos";
      currentBookmarks = allBookmarks;
      $("#current-folder").textContent = activeFolderName;
    }
  }

  render();
}

async function selectFolder(id: string, name: string): Promise<void> {
  activeFolderId = id;
  activeFolderName = name;
  $("#current-folder").textContent = name;
  currentBookmarks =
    id === "all" ? allBookmarks : await BookmarkService.getFolderContents(id);
  render();
}

function scheduleRefresh(): void {
  if (refreshTimer) window.clearTimeout(refreshTimer);
  refreshTimer = window.setTimeout(() => {
    void refreshAll().catch((error) => {
      console.error(error);
      notify("No se pudieron sincronizar los favoritos.");
    });
  }, 180);
}

function openEditDialog(bookmark: BookmarkItem): void {
  const modal = createModal(`
    <div class="modal-header">
      <h5 class="modal-title">Editar favorito</h5>
      <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Cerrar"></button>
    </div>
    <form id="edit-bookmark-form">
      <div class="modal-body">
        <label class="form-label" for="edit-title">Nombre</label>
        <input id="edit-title" class="form-control mb-3" required maxlength="512">
        <label class="form-label" for="edit-url">URL</label>
        <input id="edit-url" class="form-control" type="url" required>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Cancelar</button>
        <button type="submit" class="btn btn-primary">Guardar cambios</button>
      </div>
    </form>
  `);

  (modal.querySelector("#edit-title") as HTMLInputElement).value =
    bookmark.title;
  (modal.querySelector("#edit-url") as HTMLInputElement).value = bookmark.url;

  modal
    .querySelector("#edit-bookmark-form")!
    .addEventListener("submit", async (event) => {
      event.preventDefault();
      const title = (
        modal.querySelector("#edit-title") as HTMLInputElement
      ).value.trim();
      const url = (
        modal.querySelector("#edit-url") as HTMLInputElement
      ).value.trim();
      try {
        await BookmarkService.update(bookmark.id, title, url);
        bootstrapModal(modal).hide();
        notify("Favorito actualizado.");
        scheduleRefresh();
      } catch {
        notify("No se pudo actualizar el favorito.");
      }
    });

  bootstrapModal(modal).show();
}

async function deleteBookmark(bookmark: BookmarkItem): Promise<void> {
  const confirmed = window.confirm(
    `¿Eliminar "${bookmark.title}" de tus favoritos de Chrome?`,
  );
  if (!confirmed) return;
  try {
    await BookmarkService.remove(bookmark.id);
    notify("Favorito eliminado.");
    scheduleRefresh();
  } catch {
    notify("No se pudo eliminar el favorito.");
  }
}

async function openMoveDialog(bookmark: BookmarkItem): Promise<void> {
  const targets = await BookmarkService.getFolderTargets();
  const modal = createModal(`
    <div class="modal-header">
      <h5 class="modal-title">Mover favorito</h5>
      <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Cerrar"></button>
    </div>
    <form id="move-bookmark-form">
      <div class="modal-body">
        <p class="small text-muted">Selecciona la carpeta de destino para «${escapeHtml(bookmark.title)}».</p>
        <label class="form-label" for="move-folder">Carpeta de destino</label>
        <select id="move-folder" class="form-select" required></select>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Cancelar</button>
        <button type="submit" class="btn btn-primary">Mover favorito</button>
      </div>
    </form>
  `);

  const select = modal.querySelector("#move-folder") as HTMLSelectElement;
  targets.forEach((target) => {
    const option = document.createElement("option");
    option.value = target.id;
    option.textContent = target.title;
    select.append(option);
  });

  modal
    .querySelector("#move-bookmark-form")!
    .addEventListener("submit", async (event) => {
      event.preventDefault();
      try {
        await BookmarkService.move(bookmark.id, select.value);
        bootstrapModal(modal).hide();
        notify("Favorito movido.");
        scheduleRefresh();
      } catch {
        notify("No se pudo mover el favorito.");
      }
    });

  bootstrapModal(modal).show();
}

async function renderRules(): Promise<void> {
  const rules = await ThumbnailService.getRules();
  const list = $("#rules-list");
  list.replaceChildren();
  $("#rules-count").textContent = `${rules.length} reglas`;
  if (!rules.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.innerHTML =
      '<i class="bi bi-sliders"></i><h3>Aún no hay reglas</h3><p>Agrega una regla para convertir URLs de plataformas en imágenes o reproductores embebidos.</p>';
    list.append(empty);
    return;
  }

  rules.forEach((rule) => {
    const item = document.createElement("article");
    item.className = "rule-item";
    const info = document.createElement("div");
    const name = document.createElement("div");
    name.className = "rule-item-title";
    name.textContent = `${rule.name} · ${rule.enabled ? "Activa" : "Desactivada"}`;
    const pattern = document.createElement("div");
    pattern.className = "rule-item-meta";
    pattern.textContent = `Coincide: ${rule.pattern}`;
    const template = document.createElement("div");
    template.className = "rule-item-meta";
    template.textContent = `Destino (${rule.mode}): ${rule.template}`;
    info.append(name, pattern, template);

    const actions = document.createElement("div");
    actions.className = "rule-item-actions";
    const edit = document.createElement("button");
    edit.type = "button";
    edit.textContent = "Editar";
    edit.addEventListener("click", () => fillRuleForm(rule));
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.textContent = rule.enabled ? "Desactivar" : "Activar";
    toggle.addEventListener("click", async () => {
      await ThumbnailService.saveRules(
        rules.map((item) =>
          item.id === rule.id ? { ...item, enabled: !item.enabled } : item,
        ),
      );
      await renderRules();
      await refreshAll();
    });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Eliminar";
    remove.addEventListener("click", async () => {
      if (!window.confirm(`¿Eliminar la regla «${rule.name}»?`)) return;
      await ThumbnailService.saveRules(
        rules.filter((item) => item.id !== rule.id),
      );
      await renderRules();
      await refreshAll();
      notify("Regla eliminada.");
    });
    actions.append(edit, toggle, remove);
    item.append(info, actions);
    list.append(item);
  });
}

function fillRuleForm(rule: PreviewRule): void {
  ($("#rule-id") as HTMLInputElement).value = rule.id;
  ($("#rule-name") as HTMLInputElement).value = rule.name;
  ($("#rule-pattern") as HTMLInputElement).value = rule.pattern;
  ($("#rule-template") as HTMLInputElement).value = rule.template;
  ($("#rule-mode") as HTMLSelectElement).value = rule.mode;
  ($("#rule-enabled") as HTMLInputElement).checked = rule.enabled;
  $("#cancel-rule-edit").hidden = false;
  const submit = $("#rule-form").querySelector<HTMLButtonElement>(
    'button[type="submit"]',
  );
  if (submit) submit.textContent = "Guardar cambios";
  $("#rule-form").scrollIntoView({ behavior: "smooth", block: "start" });
}

function resetRuleForm(): void {
  ($("#rule-form") as HTMLFormElement).reset();
  ($("#rule-id") as HTMLInputElement).value = "";
  ($("#rule-enabled") as HTMLInputElement).checked = true;
  $("#cancel-rule-edit").hidden = true;
  const submit = $("#rule-form").querySelector<HTMLButtonElement>(
    'button[type="submit"]',
  );
  if (submit)
    submit.innerHTML = '<i class="bi bi-plus-lg me-1"></i>Guardar regla';
}

function showLibrary(): void {
  $("#rules-view").hidden = true;
  $("#library-view").hidden = false;
}

async function showRules(): Promise<void> {
  $("#library-view").hidden = true;
  $("#rules-view").hidden = false;
  await renderRules();
}

function createModal(content: string): HTMLElement {
  const wrapper = document.createElement("div");
  wrapper.className = "modal fade";
  wrapper.tabIndex = -1;
  wrapper.innerHTML = `<div class="modal-dialog modal-dialog-centered"><div class="modal-content">${content}</div></div>`;
  document.body.append(wrapper);
  wrapper.addEventListener("hidden.bs.modal", () => wrapper.remove(), {
    once: true,
  });
  return wrapper;
}

function bootstrapModal(element: HTMLElement): Modal {
  return Modal.getOrCreateInstance(element);
}

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;",
      })[char] ?? char,
  );
}

$("#search-input").addEventListener("keydown", (event) => {
  const keyboard = event as KeyboardEvent;
  const input = keyboard.currentTarget as HTMLInputElement;
  if (keyboard.key !== "Enter") return;
  const term = input.value.trim();
  if (!term) return;
  if (
    !filters.some(
      (item) => item.toLocaleLowerCase() === term.toLocaleLowerCase(),
    )
  ) {
    filters.push(term);
  }
  input.value = "";
  renderFilterTags();
  render();
});

$("#search-mode").addEventListener("change", (event) => {
  searchMode = (event.currentTarget as HTMLSelectElement).value as SearchMode;
  render();
});

$("#sort-field").addEventListener("change", (event) => {
  sortField = (event.currentTarget as HTMLSelectElement).value as SortField;
  render();
});

$("#sort-direction").addEventListener("click", () => {
  sortDirection = sortDirection === "asc" ? "desc" : "asc";
  $("#sort-direction").innerHTML =
    sortDirection === "asc"
      ? '<i class="bi bi-sort-up"></i>'
      : '<i class="bi bi-sort-down"></i>';
  render();
});

$("#page-size").addEventListener("change", (event) => {
  grid.setPageSize(Number((event.currentTarget as HTMLSelectElement).value));
});

$("#clear-filters").addEventListener("click", () => {
  filters = [];
  renderFilterTags();
  render();
});

$("#refresh-button").addEventListener("click", () => {
  void refreshAll().then(() => notify("Favoritos actualizados."));
});

async function initializeTheme(): Promise<void> {
  const stored = await chrome.storage.local.get("theme");
  const theme =
    stored.theme ??
    (window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light");
  if (typeof theme === "string") {
    document.documentElement.dataset.theme = theme;
  }
}

function updateThemeButton(theme: string): void {
  $("#theme-toggle").innerHTML =
    theme === "dark"
      ? '<i class="bi bi-sun"></i>'
      : '<i class="bi bi-moon-stars"></i>';
}

$("#theme-toggle").addEventListener("click", async () => {
  const next =
    document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  updateThemeButton(next);
  await chrome.storage.local.set({ theme: next });
});

$("#open-rules").addEventListener("click", () => {
  void showRules();
});
$("#back-library").addEventListener("click", showLibrary);
$("#cancel-rule-edit").addEventListener("click", resetRuleForm);
$("#rule-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const id = ($("#rule-id") as HTMLInputElement).value || crypto.randomUUID();
  const name = ($("#rule-name") as HTMLInputElement).value.trim();
  const pattern = ($("#rule-pattern") as HTMLInputElement).value.trim();
  const template = ($("#rule-template") as HTMLInputElement).value.trim();
  const mode = ($("#rule-mode") as HTMLSelectElement)
    .value as PreviewRule["mode"];
  const enabled = ($("#rule-enabled") as HTMLInputElement).checked;
  if (!name || !pattern || !template || !/^https?:\/\//i.test(template)) {
    notify(
      "Completa los campos. La plantilla debe comenzar con http:// o https://",
    );
    return;
  }
  try {
    const rules = await ThumbnailService.getRules();
    const next: PreviewRule = { id, name, pattern, template, mode, enabled };
    const exists = rules.some((rule) => rule.id === id);
    await ThumbnailService.saveRules(
      exists
        ? rules.map((rule) => (rule.id === id ? next : rule))
        : [...rules, next],
    );
    resetRuleForm();
    await renderRules();
    await refreshAll();
    notify(exists ? "Regla actualizada." : "Regla guardada.");
  } catch (error) {
    console.error(error);
    notify("No se pudo guardar la regla.");
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.previewRules) {
    if (!$("#rules-view").hidden) void renderRules();
    void refreshAll();
  }
});

chrome.bookmarks.onCreated.addListener(scheduleRefresh);
chrome.bookmarks.onRemoved.addListener(scheduleRefresh);
chrome.bookmarks.onChanged.addListener(scheduleRefresh);
chrome.bookmarks.onMoved.addListener(scheduleRefresh);
chrome.bookmarks.onChildrenReordered.addListener(scheduleRefresh);
chrome.bookmarks.onImportEnded.addListener(scheduleRefresh);

async function start(): Promise<void> {
  try {
    await initializeTheme();
    await refreshAll();
  } catch (error) {
    console.error("Error inicializando Bookmark Manager:", error);
    gridElement.innerHTML = `
      <div class="empty-state">
        <i class="bi bi-exclamation-triangle"></i>
        <h3>No se pudieron cargar los favoritos</h3>
        <p>Comprueba que la extensión tenga permiso para acceder a los favoritos.</p>
      </div>
    `;
  }
}

void start();
