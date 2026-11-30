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
import {
  FavoriteGroupService,
  type FavoriteGroup,
  type FavoriteGroupKind,
} from "./services/FavoriteGroupService";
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
let favoriteTypes: FavoriteGroup[] = [];
let favoriteCategories: FavoriteGroup[] = [];
let bookmarkTypeAssignments: Record<string, string> = {};
let viewedBookmarkIds = new Set<string>();
let hideViewedBookmarks = false;
let lastSavedFavoriteTypes = "";
let lastSavedFavoriteCategories = "";
let activeFolderId = "all";
let activeFolderName = "Todos los favoritos";
let activeGroupKind: FavoriteGroupKind = "type";
const UNREGISTERED_TYPE_FILTER = "__unregistered_type__";
const UNCATEGORIZED_FILTER = "__uncategorized__";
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
  getFavoriteTypes: () => favoriteTypes,
  onTypeChange: (bookmark, typeId) => void changeBookmarkType(bookmark, typeId),
  onEdit: (bookmark) => openEditDialog(bookmark),
  onDelete: (bookmark) => void deleteBookmark(bookmark),
  onMove: (bookmark) => void openMoveDialog(bookmark),
  onCaido: (bookmark) => void moveBookmarkToCaidos(bookmark),
  onOpen: (bookmark) => void openBookmark(bookmark),
  isViewed: (bookmark) => viewedBookmarkIds.has(bookmark.id),
  onToast: notify,
});

function addFavoriteTypes(
  bookmarks: BookmarkItem[],
  groups: FavoriteGroup[],
): BookmarkItem[] {
  return bookmarks.map((bookmark) => {
    const hasManualAssignment = Object.prototype.hasOwnProperty.call(
      bookmarkTypeAssignments,
      bookmark.id,
    );
    const manuallyAssignedTypeId = bookmarkTypeAssignments[bookmark.id];
    const manualType = groups.find(
      (group) => group.id === manuallyAssignedTypeId,
    );
    const matchingGroups = groups
        .filter((group) => groupContainsUrl(group, bookmark.url))
        .map((group) => group.name);
    return {
      ...bookmark,
      favoriteTypeId: hasManualAssignment
        ? manualType?.id
        : groups.find((group) => groupContainsUrl(group, bookmark.url))?.id,
      favoriteType: hasManualAssignment
        ? manualType?.name
        : matchingGroups.join(", ") || undefined,
    };
  });
}

function normalizeUrl(url: string): string {
  const trimmed = url.trim();
  try {
    return new URL(trimmed).href;
  } catch {
    return trimmed;
  }
}

function groupContainsUrl(group: FavoriteGroup, url: string): boolean {
  const normalizedUrl = normalizeUrl(url);
  return group.urls.some(
    (registeredUrl) => normalizedUrl.includes(normalizeUrl(registeredUrl)),
  );
}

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
      bookmark.favoriteType ?? "",
    ]
      .join(" ")
      .toLocaleLowerCase();

    const matches = filters.map((term) =>
      haystack.includes(term.toLocaleLowerCase()),
    );
    const matchesText =
      filters.length === 0 ||
      (searchMode === "AND"
        ? matches.every(Boolean)
        : matches.some(Boolean));
    const typeId = ($("#favorite-type-filter") as HTMLSelectElement).value;
    const categoryId = ($("#favorite-category-filter") as HTMLSelectElement).value;
    const hasFavoriteType = Boolean(bookmark.favoriteTypeId);
    const hasFavoriteCategory = favoriteCategories.some((group) =>
      groupContainsUrl(group, bookmark.url),
    );
    const matchesType =
      typeId === UNREGISTERED_TYPE_FILTER
        ? !hasFavoriteType
        : !typeId ||
          favoriteTypes.some(
            (group) =>
              group.id === typeId &&
              (Object.prototype.hasOwnProperty.call(
                bookmarkTypeAssignments,
                bookmark.id,
              )
                ? bookmarkTypeAssignments[bookmark.id] === typeId
                : groupContainsUrl(group, bookmark.url)),
          );
    const matchesCategory =
      categoryId === UNCATEGORIZED_FILTER
        ? !hasFavoriteCategory
        : !categoryId ||
          favoriteCategories.some(
            (group) =>
              group.id === categoryId &&
              groupContainsUrl(group, bookmark.url),
          );
    return (
      matchesText &&
      matchesType &&
      matchesCategory &&
      (!hideViewedBookmarks || !viewedBookmarkIds.has(bookmark.id))
    );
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

function renderTopDomains(bookmarks: BookmarkItem[]): void {
  const container = $("#top-domains-list");
  container.replaceChildren();

  const counts = new Map<string, number>();
  bookmarks.forEach((bookmark) => {
    const domain = safeDomain(bookmark.url).replace(/^www\./i, "");
    if (!domain) return;
    counts.set(domain, (counts.get(domain) ?? 0) + 1);
  });

  const topDomains = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es"))
    .slice(0, 10);

  if (topDomains.length === 0) {
    const empty = document.createElement("span");
    empty.className = "top-domains-empty";
    empty.textContent = "No hay dominios disponibles";
    container.append(empty);
    return;
  }

  topDomains.forEach(([domain, count]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "domain-chip";
    button.title = `Filtrar por ${domain}`;
    button.innerHTML = `<span class="domain-name">${domain}</span><span class="domain-count">${count} ${count === 1 ? "favorito" : "favoritos"}</span>`;
    button.addEventListener("click", () => {
      if (!filters.some((term) => term.toLocaleLowerCase() === domain.toLocaleLowerCase())) {
        filters.push(domain);
      }
      renderFilterTags();
      render();
    });
    container.append(button);
  });
}

function render(): void {
  const bookmarks = filterAndSort();
  grid.render(bookmarks);
  renderTopDomains(bookmarks);
  $("#bookmark-total").textContent = `${allBookmarks.length} favoritos`;
}

async function openBookmark(bookmark: BookmarkItem): Promise<void> {
  try {
    await chrome.tabs.create({ url: bookmark.url });
  } catch (error) {
    console.error(error);
    notify("No se pudo abrir el favorito.");
    return;
  }

  viewedBookmarkIds.add(bookmark.id);
  render();
  try {
    await chrome.storage.local.set({
      viewedBookmarkIds: [...viewedBookmarkIds],
    });
  } catch (error) {
    console.error(error);
    notify("El favorito se abrió, pero no se pudo guardar como visto.");
  }
}

function renderGroupFilters(): void {
  const typeSelect = $("#favorite-type-filter") as HTMLSelectElement;
  const categorySelect = $("#favorite-category-filter") as HTMLSelectElement;
  const selectedType = typeSelect.value;
  const selectedCategory = categorySelect.value;

  const fill = (
    select: HTMLSelectElement,
    groups: FavoriteGroup[],
    placeholder: string,
    unassignedLabel: string,
    unassignedValue: string,
    selected: string,
  ): void => {
    select.replaceChildren(new Option(placeholder, ""));
    const unassignedOption = document.createElement("option");
    unassignedOption.value = unassignedValue;
    unassignedOption.textContent = unassignedLabel;
    select.add(unassignedOption);
    groups.forEach(({ id, name }) => {
      const option = document.createElement("option");
      option.value = id;
      option.textContent = name;
      select.add(option);
    });
    select.value =
      selected === unassignedValue ||
      groups.some((group) => group.id === selected)
        ? selected
        : "";
  };

  fill(
    typeSelect,
    favoriteTypes,
    "Todos los tipos",
    "NO REGISTRADO",
    UNREGISTERED_TYPE_FILTER,
    selectedType,
  );
  fill(
    categorySelect,
    favoriteCategories,
    "Todas las categorías",
    "SIN CATEGORÍA",
    UNCATEGORIZED_FILTER,
    selectedCategory,
  );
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

async function changeBookmarkType(
  bookmark: BookmarkItem,
  typeId: string,
): Promise<void> {
  const previous = bookmarkTypeAssignments;
  const next = { ...previous };
  next[bookmark.id] = typeId;

  bookmarkTypeAssignments = next;
  allBookmarks = addFavoriteTypes(allBookmarks, favoriteTypes);
  currentBookmarks = addFavoriteTypes(currentBookmarks, favoriteTypes);
  render();

  try {
    await FavoriteGroupService.saveBookmarkTypeAssignments(next);
    notify(typeId ? "Tipo asignado al favorito." : "Tipo quitado del favorito.");
  } catch (error) {
    console.error(error);
    bookmarkTypeAssignments = previous;
    allBookmarks = addFavoriteTypes(allBookmarks, favoriteTypes);
    currentBookmarks = addFavoriteTypes(currentBookmarks, favoriteTypes);
    render();
    notify("No se pudo guardar el tipo del favorito.");
  }
}

async function refreshAll(): Promise<void> {
  const [snapshot, types, categories, assignments] = await Promise.all([
    BookmarkService.getSnapshot(),
    FavoriteGroupService.getGroups("type"),
    FavoriteGroupService.getGroups("category"),
    FavoriteGroupService.getBookmarkTypeAssignments(),
  ]);

  folders = snapshot.folders;
  favoriteTypes = types;
  favoriteCategories = categories;
  bookmarkTypeAssignments = assignments;
  allBookmarks = addFavoriteTypes(snapshot.bookmarks, favoriteTypes);
  renderGroupFilters();
  const sidebar = new FolderSidebar(sidebarElement, (id, name) => {
    void selectFolder(id, name);
  });
  sidebar.render(folders);

  if (activeFolderId === "all") {
    currentBookmarks = allBookmarks;
  } else {
    try {
      currentBookmarks = addFavoriteTypes(
        await BookmarkService.getFolderContents(activeFolderId),
        favoriteTypes,
      );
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
    id === "all"
      ? allBookmarks
      : addFavoriteTypes(
          await BookmarkService.getFolderContents(id),
          favoriteTypes,
        );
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

async function moveBookmarkToCaidos(bookmark: BookmarkItem): Promise<void> {
  try {
    const moved = await BookmarkService.moveToFallen(bookmark.id);
    if (!moved) {
      notify("Este favorito ya está en la carpeta Caidos.");
      return;
    }
    notify(`«${bookmark.title}» se movió a Caidos.`);
    scheduleRefresh();
  } catch (error) {
    console.error(error);
    notify("No se pudo mover el favorito a la carpeta Caidos.");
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
  const list = $<HTMLTableSectionElement>("#rules-list");
  list.replaceChildren();
  $("#rules-count").textContent = `${rules.length} reglas`;
  if (!rules.length) {
    const row = list.insertRow();
    const cell = row.insertCell();
    cell.colSpan = 5;
    cell.className = "text-center text-muted py-4";
    cell.textContent = "Aún no hay reglas registradas.";
    return;
  }

  rules.forEach((rule) => {
    const row = list.insertRow();
    const name = row.insertCell();
    name.textContent = rule.name;
    const domain = row.insertCell();
    domain.textContent = rule.domain ?? rule.pattern ?? "";
    const embed = row.insertCell();
    embed.textContent = rule.embed ?? rule.template ?? "";
    const status = row.insertCell();
    status.textContent = rule.enabled ? "Activa" : "Desactivada";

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
    row.insertCell().append(actions);
  });
}

function fillRuleForm(rule: PreviewRule): void {
  ($("#rule-id") as HTMLInputElement).value = rule.id;
  ($("#rule-name") as HTMLInputElement).value = rule.name;
  ($("#rule-domain") as HTMLInputElement).value = rule.domain ?? rule.pattern ?? "";
  ($("#rule-embed") as HTMLInputElement).value = rule.embed ?? rule.template ?? "";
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
  const views = {
    library: $("#library-view"),
    rules: $("#rules-view"),
    groups: $("#groups-view"),
  };
  views.library.hidden = false;
  views.rules.hidden = true;
  views.groups.hidden = true;
}

async function showRules(): Promise<void> {
  $("#library-view").hidden = true;
  $("#groups-view").hidden = true;
  $("#rules-view").hidden = false;
  await renderRules();
}

async function showGroups(kind: FavoriteGroupKind): Promise<void> {
  activeGroupKind = kind;
  $("#library-view").hidden = true;
  $("#rules-view").hidden = true;
  $("#groups-view").hidden = false;
  $("#groups-title").textContent =
    kind === "type" ? "Tipos de favorito" : "Categorías de favorito";
  $("#groups-subtitle").textContent =
    kind === "type"
      ? "Organiza favoritos por tipo y añade las URLs que pertenecen a cada tipo."
      : "Organiza favoritos por categoría y añade las URLs que pertenecen a cada categoría.";
  ($("#group-name") as HTMLInputElement).placeholder =
    kind === "type" ? "Ej. VIDEO, PÁGINA, BÚSQUEDA" : "Ej. ARTISTA, CARROS, TECNOLOGÍAS";
  await renderGroups();
}

async function renderGroups(): Promise<void> {
  await renderGroupsWithData(
    await FavoriteGroupService.getGroups(activeGroupKind),
  );
}

async function renderGroupsWithData(groups: FavoriteGroup[]): Promise<void> {
  if (activeGroupKind === "type") favoriteTypes = groups;
  else favoriteCategories = groups;
  renderGroupFilters();

  const list = $("#groups-list");
  list.replaceChildren();
  const responsive = document.createElement("div");
  responsive.className = "table-responsive";
  const table = document.createElement("table");
  table.className = "table groups-table align-middle";
  const head = table.createTHead();
  const header = head.insertRow();
  ["Nombre", "URLs registradas", "Agregar URL", "Acciones"].forEach((label) => {
    const cell = document.createElement("th");
    cell.scope = "col";
    cell.textContent = label;
    header.append(cell);
  });
  const body = table.createTBody();

  if (!groups.length) {
    const row = body.insertRow();
    const cell = row.insertCell();
    cell.colSpan = 4;
    cell.className = "text-center text-muted py-4";
    cell.textContent = "Aún no hay grupos. Agrega uno y después registra sus URLs.";
    responsive.append(table);
    list.append(responsive);
    return;
  }

  groups.forEach((group) => {
    const row = body.insertRow();
    const nameCell = row.insertCell();
    const renameForm = document.createElement("form");
    renameForm.className = "favorite-group-form";
    const nameInput = document.createElement("input");
    nameInput.className = "form-control form-control-sm";
    nameInput.value = group.name;
    nameInput.required = true;
    nameInput.maxLength = 100;
    nameInput.setAttribute("aria-label", `Nombre de ${group.name}`);
    const renameButton = document.createElement("button");
    renameButton.className = "btn btn-sm btn-outline-primary";
    renameButton.type = "submit";
    renameButton.textContent = "Guardar";
    renameForm.append(nameInput, renameButton);
    nameCell.append(renameForm);
    renameForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const name = nameInput.value.trim();
      if (!name) return;
      void updateGroup(group.id, { ...group, name }, "Nombre actualizado.");
    });

    const urlCell = row.insertCell();
    const urls = document.createElement("ul");
    urls.className = "favorite-url-list";
    group.urls.forEach((url) => {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = url;
      const removeUrl = document.createElement("button");
      removeUrl.className = "btn btn-sm btn-outline-danger";
      removeUrl.type = "button";
      removeUrl.setAttribute("aria-label", `Quitar ${url} de ${group.name}`);
      removeUrl.innerHTML = '<i class="bi bi-x-lg"></i>';
      removeUrl.addEventListener("click", () => {
        void updateGroup(
          group.id,
          { ...group, urls: group.urls.filter((itemUrl) => itemUrl !== url) },
          "URL eliminada.",
        );
      });
      item.append(link, removeUrl);
      urls.append(item);
    });
    if (!group.urls.length) {
      const empty = document.createElement("li");
      empty.className = "text-muted";
      empty.textContent = "Sin URLs";
      urls.append(empty);
    }
    urlCell.append(urls);

    const addUrlCell = row.insertCell();
    const urlForm = document.createElement("form");
    urlForm.className = "favorite-group-form";
    const urlInput = document.createElement("input");
    urlInput.className = "form-control form-control-sm";
    urlInput.type = "url";
    urlInput.required = true;
    urlInput.placeholder = "https://ejemplo.com/";
    urlInput.setAttribute("aria-label", `Agregar URL a ${group.name}`);
    const addUrl = document.createElement("button");
    addUrl.className = "btn btn-sm btn-primary";
    addUrl.type = "submit";
    addUrl.textContent = "Agregar URL";
    urlForm.append(urlInput, addUrl);
    addUrlCell.append(urlForm);
    urlForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const url = urlInput.value.trim();
      try {
        const parsed = new URL(url);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          throw new Error("Solo se admiten URLs HTTP o HTTPS");
        }
      } catch {
        notify("Ingresa una URL válida que comience con http:// o https://.");
        return;
      }
      if (groupContainsUrl(group, url)) {
        notify("Esa URL ya está en el grupo.");
        return;
      }
      void updateGroup(
        group.id,
        { ...group, urls: [...group.urls, normalizeUrl(url)] },
        "URL agregada.",
      );
    });

    const actionsCell = row.insertCell();
    const deleteGroup = document.createElement("button");
    deleteGroup.className = "btn btn-sm btn-outline-danger";
    deleteGroup.type = "button";
    deleteGroup.textContent = "Eliminar grupo";
    deleteGroup.setAttribute("aria-label", `Eliminar grupo ${group.name}`);
    deleteGroup.addEventListener("click", () => {
      if (!window.confirm(`¿Eliminar el grupo «${group.name}» y sus URLs?`)) return;
      void saveGroups(groups.filter((item) => item.id !== group.id), "Grupo eliminado.");
    });
    actionsCell.append(deleteGroup);
  });

  responsive.append(table);
  list.append(responsive);
}

async function updateGroup(
  id: string,
  updated: FavoriteGroup,
  successMessage: string,
): Promise<void> {
  try {
    const groups =
      activeGroupKind === "type" ? favoriteTypes : favoriteCategories;
    if (
      groups.some(
        (group) =>
          group.id !== id &&
          group.name.toLocaleLowerCase() === updated.name.toLocaleLowerCase(),
      )
    ) {
      notify("Ya existe un grupo con ese nombre.");
      return;
    }
    await saveGroups(
      groups.map((group) => (group.id === id ? updated : group)),
      successMessage,
    );
  } catch (error) {
    console.error(error);
    notify("No se pudieron guardar los cambios del grupo.");
  }
}

async function saveGroups(
  groups: FavoriteGroup[],
  successMessage: string,
): Promise<boolean> {
  try {
    await FavoriteGroupService.saveGroups(activeGroupKind, groups);
    if (activeGroupKind === "type") {
      favoriteTypes = groups;
      lastSavedFavoriteTypes = JSON.stringify(groups);
    } else {
      favoriteCategories = groups;
      lastSavedFavoriteCategories = JSON.stringify(groups);
    }
    allBookmarks = addFavoriteTypes(allBookmarks, favoriteTypes);
    currentBookmarks = addFavoriteTypes(currentBookmarks, favoriteTypes);
    renderGroupFilters();
    render();
    await renderGroupsWithData(groups);
    notify(successMessage);
    return true;
  } catch (error) {
    console.error(error);
    notify("No se pudieron guardar los cambios del grupo.");
    return false;
  }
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

$("#favorite-type-filter").addEventListener("change", render);
$("#favorite-category-filter").addEventListener("change", render);

const hideViewedFilter = $("#hide-viewed-filter") as HTMLInputElement;
hideViewedFilter.addEventListener("change", async () => {
  const previous = hideViewedBookmarks;
  hideViewedBookmarks = hideViewedFilter.checked;
  render();
  try {
    await chrome.storage.local.set({ hideViewedBookmarks });
  } catch (error) {
    console.error(error);
    hideViewedBookmarks = previous;
    hideViewedFilter.checked = previous;
    render();
    notify("No se pudo guardar el filtro de favoritos vistos.");
  }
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

function setGridSize(size: "small" | "medium" | "large"): void {
  grid.setGridSize(size);
  document.querySelectorAll(".grid-size-button").forEach((button) => {
    button.classList.toggle("active", button.id === `grid-size-${size}`);
  });
  void chrome.storage.local.set({ gridSize: size });
}

$("#grid-size-small").addEventListener("click", () => setGridSize("small"));
$("#grid-size-medium").addEventListener("click", () => setGridSize("medium"));
$("#grid-size-large").addEventListener("click", () => setGridSize("large"));

$("#clear-filters").addEventListener("click", () => {
  filters = [];
  renderFilterTags();
  render();
});

$("#export-backup").addEventListener("click", async () => {
  try {
    const data = await chrome.storage.local.get(null);
    const backup = {
      format: "bookmark-manager-storage",
      version: 1,
      exportedAt: new Date().toISOString(),
      data,
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(backup, null, 2)], {
        type: "application/json",
      }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `bookmark-manager-respaldo-${new Date()
      .toISOString()
      .slice(0, 10)}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify("Respaldo exportado.");
  } catch (error) {
    console.error(error);
    notify("No se pudo exportar el respaldo.");
  }
});

$("#import-backup").addEventListener("click", () => {
  ($("#backup-file") as HTMLInputElement).click();
});

$("#backup-file").addEventListener("change", async (event) => {
  const input = event.currentTarget as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;

  try {
    const backup: unknown = JSON.parse(await file.text());
    if (
      typeof backup !== "object" ||
      backup === null ||
      !("format" in backup) ||
      backup.format !== "bookmark-manager-storage" ||
      !("version" in backup) ||
      backup.version !== 1 ||
      !("data" in backup) ||
      typeof backup.data !== "object" ||
      backup.data === null ||
      Array.isArray(backup.data)
    ) {
      throw new Error("Formato de respaldo no válido.");
    }

    if (
      !window.confirm(
        "Importar este respaldo reemplazará todos los datos locales de Bookmark Manager. ¿Deseas continuar?",
      )
    ) {
      return;
    }

    const previousData = await chrome.storage.local.get(null);
    await chrome.storage.local.clear();
    try {
      await chrome.storage.local.set(backup.data);
    } catch (restoreError) {
      await chrome.storage.local.clear();
      await chrome.storage.local.set(previousData);
      throw restoreError;
    }

    notify("Respaldo restaurado. Recargando…");
    window.setTimeout(() => window.location.reload(), 700);
  } catch (error) {
    console.error(error);
    notify(
      error instanceof SyntaxError
        ? "El archivo no contiene un JSON válido."
        : "No se pudo restaurar el respaldo.",
    );
  }
});

$("#refresh-button").addEventListener("click", () => {
  void refreshAll().then(() => notify("Favoritos actualizados."));
});

async function initializeTheme(): Promise<void> {
  const stored = await chrome.storage.local.get(["theme", "gridSize"]);
  const theme =
    stored.theme ??
    (window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light");
  if (typeof theme === "string") {
    document.documentElement.dataset.theme = theme;
  }
  const gridSize =
    stored.gridSize === "small" || stored.gridSize === "large"
      ? stored.gridSize
      : "medium";
  setGridSize(gridSize);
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
$("#open-library").addEventListener("click", showLibrary);
$("#open-types").addEventListener("click", () => {
  void showGroups("type");
});
$("#open-categories").addEventListener("click", () => {
  void showGroups("category");
});
$("#back-library").addEventListener("click", showLibrary);
$("#back-groups-library").addEventListener("click", showLibrary);
$("#cancel-rule-edit").addEventListener("click", resetRuleForm);
$("#rule-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const id = ($("#rule-id") as HTMLInputElement).value || crypto.randomUUID();
  const name = ($("#rule-name") as HTMLInputElement).value.trim();
  const domain = ($("#rule-domain") as HTMLInputElement).value.trim();
  const embed = ($("#rule-embed") as HTMLInputElement).value.trim();
  const enabled = ($("#rule-enabled") as HTMLInputElement).checked;
  if (!name || !domain || !embed) {
    notify("Completa el nombre, DOMINIO y EMBED.");
    return;
  }
  try {
    const rules = await ThumbnailService.getRules();
    const existing = rules.find((rule) => rule.id === id);
    const next: PreviewRule =
      existing?.pattern === domain && existing.template === embed
        ? { ...existing, name, enabled }
        : { id, name, domain, embed, enabled };
    const exists = Boolean(existing);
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

$("#group-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const nameInput = $("#group-name") as HTMLInputElement;
  const name = nameInput.value.trim();
  if (!name) return;
  try {
    const groups =
      activeGroupKind === "type" ? favoriteTypes : favoriteCategories;
    if (groups.some((group) => group.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      notify("Ya existe un grupo con ese nombre.");
      return;
    }
    const saved = await saveGroups(
      [...groups, { id: crypto.randomUUID(), name, urls: [] }],
      "Grupo agregado.",
    );
    if (saved) ($("#group-form") as HTMLFormElement).reset();
  } catch (error) {
    console.error(error);
    notify("No se pudo agregar el grupo.");
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local") {
    if (changes.viewedBookmarkIds) {
      const ids = changes.viewedBookmarkIds.newValue;
      viewedBookmarkIds = new Set(
        Array.isArray(ids)
          ? ids.filter((id): id is string => typeof id === "string")
          : [],
      );
      render();
    }
    if (changes.hideViewedBookmarks) {
      hideViewedBookmarks = changes.hideViewedBookmarks.newValue === true;
      hideViewedFilter.checked = hideViewedBookmarks;
      render();
    }
    if (changes.bookmarkFavoriteTypeAssignments) {
      const assignments = changes.bookmarkFavoriteTypeAssignments.newValue;
      bookmarkTypeAssignments =
        assignments && typeof assignments === "object" && !Array.isArray(assignments)
          ? assignments as Record<string, string>
          : {};
      allBookmarks = addFavoriteTypes(allBookmarks, favoriteTypes);
      currentBookmarks = addFavoriteTypes(currentBookmarks, favoriteTypes);
      render();
    }
    if (changes.previewRules && !$("#rules-view").hidden) void renderRules();
    if (changes.favoriteTypes || changes.favoriteCategories) {
      void (async () => {
        if (changes.favoriteTypes) {
          if (JSON.stringify(changes.favoriteTypes.newValue ?? []) === lastSavedFavoriteTypes) {
            lastSavedFavoriteTypes = "";
          } else {
          favoriteTypes = await FavoriteGroupService.getGroups("type");
          allBookmarks = addFavoriteTypes(allBookmarks, favoriteTypes);
          currentBookmarks = addFavoriteTypes(currentBookmarks, favoriteTypes);
          }
        }
        if (changes.favoriteCategories) {
          if (JSON.stringify(changes.favoriteCategories.newValue ?? []) !== lastSavedFavoriteCategories) {
          favoriteCategories = await FavoriteGroupService.getGroups("category");
          }
          lastSavedFavoriteCategories = "";
        }
        renderGroupFilters();
        render();
        if (!$("#groups-view").hidden) {
          await renderGroupsWithData(
            activeGroupKind === "type" ? favoriteTypes : favoriteCategories,
          );
        }
      })().catch((error) => {
        console.error(error);
        notify("No se pudieron sincronizar los tipos y categorías.");
      });
    } else if (changes.previewRules) {
      void refreshAll();
    }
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
    const stored = await chrome.storage.local.get([
      "viewedBookmarkIds",
      "hideViewedBookmarks",
    ]);
    const storedViewedIds = stored.viewedBookmarkIds;
    viewedBookmarkIds = new Set(
      Array.isArray(storedViewedIds)
        ? storedViewedIds.filter((id): id is string => typeof id === "string")
        : [],
    );
    hideViewedBookmarks = stored.hideViewedBookmarks === true;
    hideViewedFilter.checked = hideViewedBookmarks;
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
