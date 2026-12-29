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
  getAllBookmarksRecursive,
  getAllFolders,
  buildFolderBreadcrumbs,
  getNodeById,
  getFolderAndDescendantIds,
} from "../utils/bookmarkUtils";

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

const mergeStoredMetadata = (
  bookmarks: Bookmark[],
  storedBookmarks: BookmarkMetadata[],
  deadFolderIds: Set<string>,
): Bookmark[] => {
  const storedById = new Map(
    storedBookmarks.map((bookmark) => [bookmark.id, bookmark]),
  );
  for (const bookmark of bookmarks) {
    const stored = storedById.get(bookmark.id);
    if (stored) {
      bookmark.isViewed = stored.isViewed ?? bookmark.isViewed;
      bookmark.categories = stored.categories ?? bookmark.categories;
      bookmark.favoriteType = stored.favoriteType ?? bookmark.favoriteType;
      bookmark.contentType = stored.contentType ?? bookmark.contentType;
      bookmark.rating = stored.rating ?? bookmark.rating;
    }
    bookmark.isDead = deadFolderIds.has(bookmark.folderId);
  }
  return bookmarks;
};

const getDeadFolderIds = (
  tree: chrome.bookmarks.BookmarkTreeNode[],
  folders: FolderNode[],
): Set<string> => {
  const otherBookmarks = tree[0]?.children?.find(
    (node) =>
      node.id === "2" ||
      ["other bookmarks", "otros favoritos", "otros marcadores"].includes(
        (node.title || "").toLocaleLowerCase(),
      ),
  );
  const deadFolder = otherBookmarks?.children?.find(
    (node) => !node.url && node.title.trim().toLocaleLowerCase() === "caídos",
  );
  return deadFolder
    ? getFolderAndDescendantIds(folders, deadFolder.id)
    : new Set();
};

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
  async (_, { rejectWithValue }) => {
    try {
      const tree = await chrome.bookmarks.getTree();
      const folders = getAllFolders(tree);
      const storedBookmarks = await loadBookmarks();

      // Find the bookmarks bar node (first child of root)
      const bookmarksBar = tree[0]?.children?.[0];
      const rootId = bookmarksBar?.id || "";

      const bookmarks = getAllBookmarksRecursive(tree);
      const deadFolderIds = getDeadFolderIds(tree, folders);

      // Merge stored metadata
      const merged = mergeStoredMetadata(bookmarks, storedBookmarks, deadFolderIds);

      // Build initial breadcrumbs
      const breadcrumbs = bookmarksBar
        ? [
            {
              id: bookmarksBar.id,
              title: bookmarksBar.title || "Barra de favoritos",
            },
          ]
        : [];

      return {
        folders,
        bookmarks: merged,
        rootId,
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
  async (bookmarkId: string, { rejectWithValue }) => {
    try {
      await chrome.bookmarks.remove(bookmarkId);
      const folders = getAllFolders(await chrome.bookmarks.getTree());
      const stored = await loadBookmarks();
      await saveBookmarks(stored.filter((b) => b.id !== bookmarkId));
      return { bookmarkId, folders };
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
      const tree = await chrome.bookmarks.getTree();
      const otherBookmarks = tree[0]?.children?.find(
        (node) =>
          node.id === "2" ||
          ["other bookmarks", "otros favoritos", "otros marcadores"].includes(
            (node.title || "").toLocaleLowerCase(),
          ),
      );
      if (!otherBookmarks) {
        return rejectWithValue("No se encontró la carpeta Otros favoritos");
      }

      let deadFolder = otherBookmarks.children?.find(
        (c) => c.title === "Caídos" && !c.url,
      );
      if (!deadFolder) {
        deadFolder = await chrome.bookmarks.create({
          parentId: otherBookmarks.id,
          title: "Caídos",
        });
      }
      await chrome.bookmarks.move(bookmarkId, { parentId: deadFolder.id });
      const updatedTree = await chrome.bookmarks.getTree();
      const folders = getAllFolders(updatedTree);
      const stored = await loadBookmarks();
      const state = getState() as { bookmarks: BookmarkState };
      const bookmark = state.bookmarks.bookmarks.find((item) => item.id === bookmarkId);
      if (!bookmark) return rejectWithValue("Bookmark not found");
      const updatedBookmark = {
        ...bookmark,
        isDead: true,
        folderId: deadFolder.id,
        folderName: "Caídos",
      };
      await saveBookmarks(upsertStoredBookmark(stored, updatedBookmark));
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
      const uniqueIds = [...new Set(bookmarkIds)];
      const missingIds = uniqueIds.filter((bookmarkId) => !bookmarksById.has(bookmarkId));
      const tree = await chrome.bookmarks.getTree();
      const otherBookmarks = tree[0]?.children?.find(
        (node) =>
          node.id === "2" ||
          ["other bookmarks", "otros favoritos", "otros marcadores"].includes(
            (node.title || "").toLocaleLowerCase(),
          ),
      );
      if (!otherBookmarks) {
        return rejectWithValue("No se encontró la carpeta Otros favoritos");
      }

      let deadFolder = otherBookmarks.children?.find(
        (node) => node.title === "Caídos" && !node.url,
      );
      if (!deadFolder) {
        deadFolder = await chrome.bookmarks.create({
          parentId: otherBookmarks.id,
          title: "Caídos",
        });
      }

      const movementResults: { bookmarkId: string; moved: boolean }[] = [];
      const movableIds = uniqueIds.filter((bookmarkId) => bookmarksById.has(bookmarkId));
      for (let index = 0; index < movableIds.length; index += 10) {
        const batch = movableIds.slice(index, index + 10);
        const batchResults = await Promise.all(
          batch.map(async (bookmarkId) => {
            try {
              await chrome.bookmarks.move(bookmarkId, { parentId: deadFolder.id });
              return { bookmarkId, moved: true };
            } catch {
              return { bookmarkId, moved: false };
            }
          }),
        );
        movementResults.push(...batchResults);
      }

      const movedBookmarks: Bookmark[] = [];
      for (const result of movementResults) {
        if (!result.moved) continue;
        const bookmark = bookmarksById.get(result.bookmarkId);
        if (!bookmark) continue;
        movedBookmarks.push({
          ...bookmark,
          isDead: true,
          folderId: deadFolder.id,
          folderName: "Caídos",
        });
      }
      const failedIds = [
        ...missingIds,
        ...movementResults
          .filter((result) => !result.moved)
          .map((result) => result.bookmarkId),
      ];
      const folders = getAllFolders(await chrome.bookmarks.getTree());
      const storedBookmarks = await loadBookmarks();
      let updatedStoredBookmarks = storedBookmarks;
      for (const bookmark of movedBookmarks) {
        updatedStoredBookmarks = upsertStoredBookmark(updatedStoredBookmarks, bookmark);
      }
      await saveBookmarks(updatedStoredBookmarks);
      return { movedBookmarks, failedIds, folders };
    } catch (error) {
      return rejectWithValue(
        error instanceof Error ? error.message : "Unknown error",
      );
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
      const parent = getNodeById(tree, folderId);
      if (!bookmark || !parent) return rejectWithValue("Bookmark or destination folder not found");
      const updatedBookmark = {
        ...bookmark,
        folderId,
        folderName: parent.title || "",
        isDead: false,
      };
      const stored = await loadBookmarks();
      await saveBookmarks(upsertStoredBookmark(stored, updatedBookmark));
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
      .addCase(fetchTreeAndBookmarks.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchTreeAndBookmarks.fulfilled, (state, action) => {
        state.loading = false;
        state.folders = action.payload.folders;
        state.bookmarks = action.payload.bookmarks;
        state.currentFolderId = action.payload.rootId;
        state.rootFolderId = action.payload.rootId;
        state.breadcrumbs = action.payload.breadcrumbs;
      })
      .addCase(fetchTreeAndBookmarks.rejected, (state, action) => {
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
      .addCase(addCategoryToBookmark.fulfilled, (state, action) => {
        replaceBookmarkInState(state, action.payload);
      })
      .addCase(removeCategoryFromBookmark.fulfilled, (state, action) => {
        replaceBookmarkInState(state, action.payload);
      })
      .addCase(deleteBookmark.fulfilled, (state, action) => {
        state.bookmarks = state.bookmarks.filter(
          (b) => b.id !== action.payload.bookmarkId,
        );
        state.folders = action.payload.folders;
      })
      .addCase(moveBookmarksToDeadFolder.fulfilled, (state, action) => {
        state.folders = action.payload.folders;
        for (const bookmark of action.payload.movedBookmarks) {
          replaceBookmarkInState(state, bookmark);
        }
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
  setSearchQuery,
  setCurrentPage,
  setPageSize,
} = bookmarkSlice.actions;

export default bookmarkSlice.reducer;
