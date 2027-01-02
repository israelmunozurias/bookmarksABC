import { createSlice, createAsyncThunk, PayloadAction } from "@reduxjs/toolkit";
import {
  Bookmark,
  BookmarkMetadata,
  Category,
  FolderNode,
} from "../types/bookmark";
import {
  loadBookmarks,
  saveBookmarks,
  loadCategories,
  saveCategories,
} from "../utils/chromeStorage";
import {
  getAllFolders,
  buildFolderBreadcrumbs,
} from "../utils/bookmarkUtils";
import { getDeadFolderIds, loadBookmarkSnapshot } from "../utils/bookmarkSnapshot";
import { runWithConcurrency } from "../utils/urlAvailability";

interface BookmarkState {
  bookmarks: Bookmark[];
  folders: FolderNode[];
  breadcrumbs: { id: string; title: string }[];
  categories: Category[];
  loading: boolean;
  error: string | null;
  searchQuery: string;
  currentFolderId: string;
  rootFolderId: string;
  treeRequest?: string;
  currentPage: number;
  pageSize: number;
}

const initialState: BookmarkState = {
  bookmarks: [],
  folders: [],
  breadcrumbs: [],
  categories: [],
  loading: false,
  error: null,
  searchQuery: "",
  currentFolderId: "",
  rootFolderId: "",
  currentPage: 1,
  pageSize: 20,
};

async function getOrCreateDeadFolder() {
  const tree = await chrome.bookmarks.getTree();
  const other = tree[0]?.children?.find(node => node.id === "2" ||
    ["other bookmarks", "otros favoritos", "otros marcadores"].includes(
      node.title.toLocaleLowerCase(),
    ));
  if (!other) throw new Error("No se encontró la carpeta Otros favoritos");
  return other.children?.find(node => !node.url && node.title === "Caídos") ??
    chrome.bookmarks.create({ parentId: other.id, title: "Caídos" });
}

const upsertStoredBookmark = (
  storedBookmarks: BookmarkMetadata[],
  bookmark: Bookmark,
): BookmarkMetadata[] => {
  const metadata: BookmarkMetadata = {
    id: bookmark.id,
    isViewed: bookmark.isViewed,
    categories: bookmark.categories,
    favoriteType: bookmark.favoriteType,
    contentType: bookmark.contentType,
    rating: bookmark.rating,
  };
  const index = storedBookmarks.findIndex((item) => item.id === bookmark.id);
  if (index < 0) return [...storedBookmarks, metadata];
  return storedBookmarks.map((item, itemIndex) =>
    itemIndex === index ? metadata : item,
  );
};

const replaceBookmarkInState = (
  state: BookmarkState,
  bookmark: Bookmark,
): void => {
  const index = state.bookmarks.findIndex((item) => item.id === bookmark.id);
  if (index >= 0) state.bookmarks[index] = bookmark;
};

const DEFAULT_CATEGORIES: Category[] = [
  { id: "1", name: "Trabajo", color: "#1976d2", usageCount: 0 },
  { id: "2", name: "Personal", color: "#388e3c", usageCount: 0 },
  { id: "3", name: "Desarrollo", color: "#f57c00", usageCount: 0 },
  { id: "4", name: "Noticias", color: "#7b1fa2", usageCount: 0 },
  { id: "5", name: "Herramientas", color: "#0097a7", usageCount: 0 },
  { id: "6", name: "Educación", color: "#c62828", usageCount: 0 },
  { id: "7", name: "Entretenimiento", color: "#fbc02d", usageCount: 0 },
];

/** Load the bookmark tree and all bookmark metadata once for folder filtering. */
export const fetchTreeAndBookmarks = createAsyncThunk(
  "bookmarks/fetchTreeAndBookmarks",
  async (_options: { silent: boolean } | undefined, { rejectWithValue, getState }) => {
    try {
      if (typeof chrome === "undefined" || !chrome.bookmarks?.getTree) {
        throw new Error("Abre Bookmark ABC desde la extensión de Chrome para ver tus favoritos.");
      }
      const { folders, bookmarks, rootId } = await loadBookmarkSnapshot();
      const { currentFolderId } = (getState() as { bookmarks: BookmarkState }).bookmarks;
      const folderId = folders.some(folder => folder.id === currentFolderId) ? currentFolderId : rootId;
      const breadcrumbs = buildFolderBreadcrumbs(folderId, folders).map(({ id, title }) => ({ id, title }));

      return {
        folders,
        bookmarks,
        rootId,
        folderId,
        breadcrumbs,
      };
    } catch (error) {
      return rejectWithValue(
        error instanceof Error ? error.message : "Unknown error",
      );
    }
  },
);

/** Change the current folder without discarding the complete bookmark collection. */
export const navigateToFolder = createAsyncThunk(
  "bookmarks/navigateToFolder",
  async (folderId: string, { getState, rejectWithValue }) => {
    try {
      const state = getState() as { bookmarks: BookmarkState };
      const { folders } = state.bookmarks;
      const folder = folders.find((item) => item.id === folderId);
      if (!folder) return rejectWithValue("Folder not found");

      const breadcrumbs = buildFolderBreadcrumbs(folderId, folders).map((n) => ({
        id: n.id,
        title: n.title || "Sin nombre",
      }));

      return { folderId, breadcrumbs };
    } catch (error) {
      return rejectWithValue(
        error instanceof Error ? error.message : "Unknown error",
      );
    }
  },
);

export const fetchCategories = createAsyncThunk(
  "bookmarks/fetchCategories",
  async (_, { rejectWithValue }) => {
    try {
      const categories = await loadCategories();
      if (categories.length === 0) {
        const categories = DEFAULT_CATEGORIES.map((category) => ({ ...category }));
        await saveCategories(categories);
        return categories;
      }
      return categories;
    } catch (error) {
      return rejectWithValue(
        error instanceof Error ? error.message : "Unknown error",
      );
    }
  },
);

export const updateBookmark = createAsyncThunk(
  "bookmarks/updateBookmark",
  async (bookmark: Bookmark, { getState, rejectWithValue }) => {
    try {
      const state = getState() as { bookmarks: BookmarkState };
      const currentBookmark = state.bookmarks.bookmarks.find(
        (item) => item.id === bookmark.id,
      );
      if (!currentBookmark || currentBookmark.title !== bookmark.title) {
        await chrome.bookmarks.update(bookmark.id, { title: bookmark.title });
      }
      const storedBookmarks = await loadBookmarks();
      await saveBookmarks(upsertStoredBookmark(storedBookmarks, bookmark));
      return bookmark;
    } catch (error) {
      return rejectWithValue(
        error instanceof Error ? error.message : "Unknown error",
      );
    }
  },
);

// Store the type and the exclusion in a single write. No Chrome bookmarks
// are moved or deleted, even when reclassifying an entire artist.
export const reclassifyArtistSites = createAsyncThunk(
  "bookmarks/reclassifyArtistSites",
  async ({ sites, contentType }: { sites: Pick<Bookmark, "id" | "url">[]; contentType: string },
    { getState, rejectWithValue }) => {
    try {
      if (!contentType.trim() || contentType === "Art") throw new Error("Elige otro tipo de favorito.");
      const targets = new Map(sites.map(site => [site.id, site.url]));
      const { bookmarks } = (getState() as { bookmarks: BookmarkState }).bookmarks;
      const current = bookmarks.filter(item => targets.get(item.id) === item.url);
      if (!current.length || current.length !== targets.size) {
        throw new Error("Las webs cambiaron. Actualiza los favoritos y vuelve a intentarlo.");
      }
      const stored = new Map((await loadBookmarks()).map(item => [item.id, item]));
      for (const { id } of current) {
        stored.set(id, { ...stored.get(id), id, contentType });
      }
      await saveBookmarks([...stored.values()]);
      return { ids: [...targets.keys()], contentType };
    } catch (error) {
      return rejectWithValue(error instanceof Error ? error.message : "No se pudo cambiar el tipo.");
    }
  },
);

export const addCategoryToBookmark = createAsyncThunk(
  "bookmarks/addCategory",
  async (
    { bookmarkId, category }: { bookmarkId: string; category: string },
    { getState, rejectWithValue },
  ) => {
    try {
      const state = getState() as { bookmarks: BookmarkState };
      const bookmark = state.bookmarks.bookmarks.find((item) => item.id === bookmarkId);
      if (!bookmark) return rejectWithValue("Bookmark not found");
      const updated = {
        ...bookmark,
        categories: bookmark.categories.includes(category)
          ? bookmark.categories
          : [...bookmark.categories, category],
      };
      const stored = await loadBookmarks();
      await saveBookmarks(upsertStoredBookmark(stored, updated));
      return updated;
    } catch (error) {
      return rejectWithValue(error instanceof Error ? error.message : "Unknown error");
    }
  },
);

export const removeCategoryFromBookmark = createAsyncThunk(
  "bookmarks/removeCategory",
  async (
    { bookmarkId, category }: { bookmarkId: string; category: string },
    { getState, rejectWithValue },
  ) => {
    try {
      const state = getState() as { bookmarks: BookmarkState };
      const bookmark = state.bookmarks.bookmarks.find((item) => item.id === bookmarkId);
      if (!bookmark) return rejectWithValue("Bookmark not found");
      const updated = {
        ...bookmark,
        categories: bookmark.categories.filter((item) => item !== category),
      };
      const stored = await loadBookmarks();
      await saveBookmarks(upsertStoredBookmark(stored, updated));
      return updated;
    } catch (error) {
      return rejectWithValue(error instanceof Error ? error.message : "Unknown error");
    }
  },
);

export const deleteBookmark = createAsyncThunk(
  "bookmarks/deleteBookmark",
  async (bookmarkId: string, { dispatch, rejectWithValue }) => {
    try {
      await chrome.bookmarks.remove(bookmarkId);
      dispatch(bookmarkRemoved(bookmarkId));
      const stored = await loadBookmarks();
      await saveBookmarks(stored.filter((b) => b.id !== bookmarkId));
    } catch (error) {
      return rejectWithValue(
        error instanceof Error ? error.message : "Unknown error",
      );
    }
  },
);

export const moveToDeadFolder = createAsyncThunk(
  "bookmarks/moveToDeadFolder",
  async (bookmarkId: string, { getState, rejectWithValue }) => {
    try {
      const deadFolder = await getOrCreateDeadFolder();
      await chrome.bookmarks.move(bookmarkId, { parentId: deadFolder.id });
      const updatedTree = await chrome.bookmarks.getTree();
      const folders = getAllFolders(updatedTree);
      const state = getState() as { bookmarks: BookmarkState };
      const bookmark = state.bookmarks.bookmarks.find((item) => item.id === bookmarkId);
      if (!bookmark) return rejectWithValue("Bookmark not found");
      const updatedBookmark = {
        ...bookmark,
        isDead: true,
        folderId: deadFolder.id,
        folderName: deadFolder.title,
      };
      return { bookmark: updatedBookmark, folders };
    } catch (error) {
      return rejectWithValue(
        error instanceof Error ? error.message : "Unknown error",
      );
    }
  },
);

export const moveBookmarksToDeadFolder = createAsyncThunk(
  "bookmarks/moveBookmarksToDeadFolder",
  async (bookmarkIds: string[], { getState, rejectWithValue }) => {
    try {
      const state = getState() as { bookmarks: BookmarkState };
      const bookmarksById = new Map(
        state.bookmarks.bookmarks.map((bookmark) => [bookmark.id, bookmark]),
      );
      const deadFolder = await getOrCreateDeadFolder();
      const movedBookmarks: Bookmark[] = [];
      const failedIds: string[] = [];
      await runWithConcurrency([...new Set(bookmarkIds)], 10, async (id) => {
        const bookmark = bookmarksById.get(id);
        if (!bookmark) {
          failedIds.push(id);
          return;
        }
        try {
          await chrome.bookmarks.move(id, { parentId: deadFolder.id });
          movedBookmarks.push({
            ...bookmark,
            isDead: true,
            folderId: deadFolder.id,
            folderName: deadFolder.title,
          });
        } catch {
          failedIds.push(id);
        }
      });
      // Chrome owns folder membership. Moving changes none of the stored metadata.
      const folders = getAllFolders(await chrome.bookmarks.getTree());
      return { movedBookmarks, failedIds, folders };
    } catch (error) {
      return rejectWithValue(
        error instanceof Error ? error.message : "Unknown error",
      );
    }
  },
);

export const moveBookmarksToFolder = createAsyncThunk(
  "bookmarks/moveBookmarksToFolder",
  async ({ bookmarkIds, folderId }: { bookmarkIds: string[]; folderId: string }, { getState, rejectWithValue }) => {
    try {
      const state = getState() as { bookmarks: BookmarkState };
      const byId = new Map(state.bookmarks.bookmarks.map(bookmark => [bookmark.id, bookmark]));
      const tree = await chrome.bookmarks.getTree();
      const folders = getAllFolders(tree);
      const destination = folders.find(folder => folder.id === folderId);
      if (!destination) throw new Error("No se encontró la carpeta de destino.");
      const movedBookmarks: Bookmark[] = [];
      const failedIds: string[] = [];
      await runWithConcurrency([...new Set(bookmarkIds)], 10, async id => {
        const bookmark = byId.get(id);
        if (!bookmark) { failedIds.push(id); return; }
        try {
          await chrome.bookmarks.move(id, { parentId: folderId });
          movedBookmarks.push({ ...bookmark, folderId, folderName: destination.title,
            isDead: getDeadFolderIds(folders).has(folderId) });
        } catch { failedIds.push(id); }
      });
      return { movedBookmarks, failedIds, folders: getAllFolders(await chrome.bookmarks.getTree()) };
    } catch (error) {
      return rejectWithValue(error instanceof Error ? error.message : "No se pudieron mover los favoritos.");
    }
  },
);

export const moveBookmark = createAsyncThunk(
  "bookmarks/moveBookmark",
  async (
    { bookmarkId, folderId }: { bookmarkId: string; folderId: string },
    { getState, rejectWithValue },
  ) => {
    try {
      await chrome.bookmarks.move(bookmarkId, { parentId: folderId });
      const tree = await chrome.bookmarks.getTree();
      const folders = getAllFolders(tree);
      const state = getState() as { bookmarks: BookmarkState };
      const bookmark = state.bookmarks.bookmarks.find((item) => item.id === bookmarkId);
      const parent = folders.find(folder => folder.id === folderId);
      if (!bookmark || !parent) return rejectWithValue("Bookmark or destination folder not found");
      const updatedBookmark = {
        ...bookmark,
        folderId,
        folderName: parent.title || "",
        isDead: getDeadFolderIds(folders).has(folderId),
      };
      return { bookmark: updatedBookmark, folders };
    } catch (error) {
      return rejectWithValue(error instanceof Error ? error.message : "Unknown error");
    }
  },
);

const bookmarkSlice = createSlice({
  name: "bookmarks",
  initialState,
  reducers: {
    // The Chrome event and a successful in-app deletion may arrive in either order.
    bookmarkRemoved: (state, { payload: id }: PayloadAction<string>) => {
      const index = state.bookmarks.findIndex(item => item.id === id);
      if (index < 0) return;
      const [removed] = state.bookmarks.splice(index, 1);
      for (const folder of buildFolderBreadcrumbs(removed.folderId, state.folders)) {
        folder.bookmarkCount = Math.max(0, folder.bookmarkCount - 1);
      }
    },
    setSearchQuery: (state, action: PayloadAction<string>) => {
      state.searchQuery = action.payload;
      state.currentPage = 1;
    },
    setCurrentPage: (state, action: PayloadAction<number>) => {
      state.currentPage = action.payload;
    },
    setPageSize: (state, action: PayloadAction<number>) => {
      state.pageSize = action.payload;
      state.currentPage = 1;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchTreeAndBookmarks.pending, (state, action) => {
        state.treeRequest = action.meta.requestId;
        if (!action.meta.arg?.silent) state.loading = true;
        state.error = null;
      })
      .addCase(fetchTreeAndBookmarks.fulfilled, (state, action) => {
        if (state.treeRequest !== action.meta.requestId) return;
        delete state.treeRequest;
        state.loading = false;
        state.folders = action.payload.folders;
        state.bookmarks = action.payload.bookmarks;
        state.currentFolderId = action.payload.folderId;
        state.rootFolderId = action.payload.rootId;
        state.breadcrumbs = action.payload.breadcrumbs;
      })
      .addCase(fetchTreeAndBookmarks.rejected, (state, action) => {
        if (state.treeRequest !== action.meta.requestId) return;
        delete state.treeRequest;
        state.loading = false;
        state.error = action.payload as string;
      })
      .addCase(navigateToFolder.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(navigateToFolder.fulfilled, (state, action) => {
        state.loading = false;
        state.currentFolderId = action.payload.folderId;
        state.breadcrumbs = action.payload.breadcrumbs;
        state.currentPage = 1;
        state.searchQuery = "";
      })
      .addCase(navigateToFolder.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload as string;
      })
      .addCase(fetchCategories.fulfilled, (state, action) => {
        state.categories = action.payload;
      })
      .addCase(updateBookmark.fulfilled, (state, action) => {
        replaceBookmarkInState(state, action.payload);
      })
      .addCase(reclassifyArtistSites.fulfilled, (state, { payload }) => {
        const ids = new Set(payload.ids);
        for (const item of state.bookmarks) {
          if (!ids.has(item.id)) continue;
          item.contentType = payload.contentType;
        }
      })
      .addCase(addCategoryToBookmark.fulfilled, (state, action) => {
        replaceBookmarkInState(state, action.payload);
      })
      .addCase(removeCategoryFromBookmark.fulfilled, (state, action) => {
        replaceBookmarkInState(state, action.payload);
      })
      .addCase(moveBookmarksToDeadFolder.fulfilled, (state, action) => {
        state.folders = action.payload.folders;
        const moved = new Map(action.payload.movedBookmarks.map(bm => [bm.id, bm]));
        state.bookmarks = state.bookmarks.map(bm => {
          const destination = moved.get(bm.id);
          if (!destination) return bm;
          return {
            ...bm,
            folderId: destination.folderId,
            folderName: destination.folderName,
            isDead: true,
          };
        });
      })
      .addCase(moveBookmarksToFolder.fulfilled, (state, action) => {
        state.folders = action.payload.folders;
        const moved = new Map(action.payload.movedBookmarks.map(bookmark => [bookmark.id, bookmark]));
        state.bookmarks = state.bookmarks.map(bookmark => moved.get(bookmark.id) ?? bookmark);
      })
      .addCase(moveToDeadFolder.fulfilled, (state, action) => {
        state.folders = action.payload.folders;
        replaceBookmarkInState(state, action.payload.bookmark);
      })
      .addCase(moveBookmark.fulfilled, (state, action) => {
        state.folders = action.payload.folders;
        replaceBookmarkInState(state, action.payload.bookmark);
      });
  },
});

export const {
  bookmarkRemoved,
  setSearchQuery,
  setCurrentPage,
  setPageSize,
} = bookmarkSlice.actions;

export default bookmarkSlice.reducer;
