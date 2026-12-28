import { createSlice, createAsyncThunk, PayloadAction } from "@reduxjs/toolkit";
import { Bookmark, Category, FolderNode } from "../types/bookmark";
import {
  loadBookmarks,
  saveBookmarks,
  loadCategories,
  saveCategories,
} from "../utils/chromeStorage";
import {
  getAllBookmarksRecursive,
  getAllFolders,
  buildBreadcrumbs,
  getNodeById,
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
  currentPage: number;
  pageSize: number;
  rawTree: chrome.bookmarks.BookmarkTreeNode[];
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
  currentPage: 1,
  pageSize: 20,
  rawTree: [],
};

const mergeStoredMetadata = (
  bookmarks: Bookmark[],
  storedBookmarks: Bookmark[],
): Bookmark[] => {
  const storedById = new Map(
    storedBookmarks.map((bookmark) => [bookmark.id, bookmark]),
  );
  return bookmarks.map((bookmark) => {
    const stored = storedById.get(bookmark.id);
    if (!stored) return bookmark;
    return {
      ...bookmark,
      isViewed: stored.isViewed ?? bookmark.isViewed,
      categories: stored.categories ?? bookmark.categories,
      favoriteType: stored.favoriteType ?? bookmark.favoriteType,
      isDead: stored.isDead ?? bookmark.isDead,
    };
  });
};

const removeNodeFromTree = (
  nodes: chrome.bookmarks.BookmarkTreeNode[],
  nodeId: string,
): void => {
  nodes.forEach((node) => {
    if (node.children) {
      node.children = node.children.filter((child) => child.id !== nodeId);
      removeNodeFromTree(node.children, nodeId);
    }
  });
};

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

      // Merge stored metadata
      const merged = mergeStoredMetadata(bookmarks, storedBookmarks);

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
        tree,
        folders,
        bookmarks: merged,
        rootId,
        breadcrumbs,
        storedBookmarks,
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
      const { rawTree } = state.bookmarks;

      const node = getNodeById(rawTree, folderId);
      if (!node) return rejectWithValue("Folder not found");

      const breadcrumbs = buildBreadcrumbs(folderId, rawTree).map((n) => ({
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
        const defaultCategories: Category[] = [
          { id: "1", name: "Trabajo", color: "#1976d2", usageCount: 0 },
          { id: "2", name: "Personal", color: "#388e3c", usageCount: 0 },
          { id: "3", name: "Desarrollo", color: "#f57c00", usageCount: 0 },
          { id: "4", name: "Noticias", color: "#7b1fa2", usageCount: 0 },
          { id: "5", name: "Herramientas", color: "#0097a7", usageCount: 0 },
          { id: "6", name: "Educación", color: "#c62828", usageCount: 0 },
          { id: "7", name: "Entretenimiento", color: "#fbc02d", usageCount: 0 },
        ];
        await saveCategories(defaultCategories);
        return defaultCategories;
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
  async (bookmark: Bookmark, { rejectWithValue }) => {
    try {
      await chrome.bookmarks.update(bookmark.id, { title: bookmark.title });
      const storedBookmarks = await loadBookmarks();
      const idx = storedBookmarks.findIndex((b) => b.id === bookmark.id);
      if (idx >= 0) storedBookmarks[idx] = bookmark;
      else storedBookmarks.push(bookmark);
      await saveBookmarks(storedBookmarks);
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
      const index = stored.findIndex((item) => item.id === bookmarkId);
      if (index >= 0) stored[index] = updated;
      else stored.push(updated);
      await saveBookmarks(stored);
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
      const index = stored.findIndex((item) => item.id === bookmarkId);
      if (index >= 0) stored[index] = updated;
      else stored.push(updated);
      await saveBookmarks(stored);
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
      const stored = await loadBookmarks();
      await saveBookmarks(stored.filter((b) => b.id !== bookmarkId));
      return bookmarkId;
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
      const index = stored.findIndex((item) => item.id === bookmarkId);
      if (index >= 0) stored[index] = updatedBookmark;
      else stored.push(updatedBookmark);
      await saveBookmarks(stored);
      return { bookmark: updatedBookmark, tree: updatedTree };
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
      const index = stored.findIndex((bookmark) => bookmark.id === bookmarkId);
      if (index >= 0) stored[index] = updatedBookmark;
      else stored.push(updatedBookmark);
      await saveBookmarks(stored);
      return { bookmark: updatedBookmark, tree };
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
        state.rawTree = action.payload.tree;
        state.folders = action.payload.folders;
        state.bookmarks = action.payload.bookmarks;
        state.currentFolderId = action.payload.rootId;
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
        const idx = state.bookmarks.findIndex(
          (b) => b.id === action.payload.id,
        );
        if (idx >= 0) state.bookmarks[idx] = action.payload;
      })
      .addCase(addCategoryToBookmark.fulfilled, (state, action) => {
        const idx = state.bookmarks.findIndex(
          (bookmark) => bookmark.id === action.payload.id,
        );
        if (idx >= 0) state.bookmarks[idx] = action.payload;
      })
      .addCase(removeCategoryFromBookmark.fulfilled, (state, action) => {
        const idx = state.bookmarks.findIndex(
          (bookmark) => bookmark.id === action.payload.id,
        );
        if (idx >= 0) state.bookmarks[idx] = action.payload;
      })
      .addCase(deleteBookmark.fulfilled, (state, action) => {
        state.bookmarks = state.bookmarks.filter(
          (b) => b.id !== action.payload,
        );
        removeNodeFromTree(state.rawTree, action.payload);
      })
      .addCase(moveToDeadFolder.fulfilled, (state, action) => {
        state.rawTree = action.payload.tree;
        const index = state.bookmarks.findIndex(
          (bookmark) => bookmark.id === action.payload.bookmark.id,
        );
        if (index >= 0) state.bookmarks[index] = action.payload.bookmark;
      })
      .addCase(moveBookmark.fulfilled, (state, action) => {
        state.rawTree = action.payload.tree;
        const index = state.bookmarks.findIndex(
          (bookmark) => bookmark.id === action.payload.bookmark.id,
        );
        if (index >= 0) state.bookmarks[index] = action.payload.bookmark;
      });
  },
});

export const {
  setSearchQuery,
  setCurrentPage,
  setPageSize,
} = bookmarkSlice.actions;

export default bookmarkSlice.reducer;
