import { createSlice, createAsyncThunk, PayloadAction } from "@reduxjs/toolkit";
import { Bookmark, Category, FolderNode } from "../types/bookmark";
import {
  loadBookmarks,
  saveBookmarks,
  loadCategories,
  saveCategories,
} from "../utils/chromeStorage";
import {
  getBookmarksFromFolder,
  getAllBookmarksRecursive,
  getAllFolders,
  getNodeById,
  buildBreadcrumbs,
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

/** Fetch the entire bookmark tree and store it, then load bookmarks of a specific folder */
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

      // Get ALL bookmarks recursively from the entire tree
      let bookmarks: Bookmark[] = [];
      if (bookmarksBar) {
        bookmarks = getAllBookmarksRecursive([bookmarksBar]);
      }

      // Merge stored metadata
      const merged = bookmarks.map((bm) => {
        const stored = storedBookmarks.find((s) => s.id === bm.id);
        if (stored) {
          return {
            ...bm,
            isViewed: stored.isViewed,
            categories: stored.categories,
            favoriteType: stored.favoriteType,
            isDead: stored.isDead,
          };
        }
        return bm;
      });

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

/** Navigate into a folder - load only its bookmarks */
export const navigateToFolder = createAsyncThunk(
  "bookmarks/navigateToFolder",
  async (folderId: string, { getState, rejectWithValue }) => {
    try {
      const state = getState() as { bookmarks: BookmarkState };
      const { rawTree } = state.bookmarks;
      const storedBookmarks = await loadBookmarks();

      const node = getNodeById(rawTree, folderId);
      if (!node) return rejectWithValue("Folder not found");

      const bookmarks = getBookmarksFromFolder(node);
      const merged = bookmarks.map((bm) => {
        const stored = storedBookmarks.find((s) => s.id === bm.id);
        if (stored) {
          return {
            ...bm,
            isViewed: stored.isViewed,
            categories: stored.categories,
            favoriteType: stored.favoriteType,
            isDead: stored.isDead,
          };
        }
        return bm;
      });

      const breadcrumbs = buildBreadcrumbs(folderId, rawTree).map((n) => ({
        id: n.id,
        title: n.title || "Sin nombre",
      }));

      return { bookmarks: merged, folderId, breadcrumbs };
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
  async (bookmarkId: string, { rejectWithValue }) => {
    try {
      const tree = await chrome.bookmarks.getTree();
      const bar = tree[0].children?.[0];
      let deadFolder = bar?.children?.find(
        (c) => c.title === "Caídos" && !c.url,
      );
      if (!deadFolder) {
        deadFolder = await chrome.bookmarks.create({
          parentId: bar?.id,
          title: "Caídos",
        });
      }
      await chrome.bookmarks.move(bookmarkId, { parentId: deadFolder.id });
      const stored = await loadBookmarks();
      const bm = stored.find((b) => b.id === bookmarkId);
      if (bm) {
        bm.isDead = true;
        bm.folderName = "Caídos";
        await saveBookmarks(stored);
      }
      return bookmarkId;
    } catch (error) {
      return rejectWithValue(
        error instanceof Error ? error.message : "Unknown error",
      );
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
    toggleViewed: (state, action: PayloadAction<string>) => {
      const bm = state.bookmarks.find((b) => b.id === action.payload);
      if (bm) bm.isViewed = !bm.isViewed;
    },
    addCategoryToBookmark: (
      state,
      action: PayloadAction<{ bookmarkId: string; category: string }>,
    ) => {
      const bm = state.bookmarks.find(
        (b) => b.id === action.payload.bookmarkId,
      );
      if (bm && !bm.categories.includes(action.payload.category)) {
        bm.categories.push(action.payload.category);
      }
    },
    removeCategoryFromBookmark: (
      state,
      action: PayloadAction<{ bookmarkId: string; category: string }>,
    ) => {
      const bm = state.bookmarks.find(
        (b) => b.id === action.payload.bookmarkId,
      );
      if (bm) {
        bm.categories = bm.categories.filter(
          (c) => c !== action.payload.category,
        );
      }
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
        state.bookmarks = action.payload.bookmarks;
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
      .addCase(deleteBookmark.fulfilled, (state, action) => {
        state.bookmarks = state.bookmarks.filter(
          (b) => b.id !== action.payload,
        );
        const removeFromTree = (nodes: chrome.bookmarks.BookmarkTreeNode[]) => {
          for (const node of nodes) {
            if (node.children) {
              node.children = node.children.filter(
                (c) => c.id !== action.payload,
              );
              removeFromTree(node.children);
            }
          }
        };
        removeFromTree(state.rawTree);
      })
      .addCase(moveToDeadFolder.fulfilled, (state, action) => {
        state.bookmarks = state.bookmarks.filter(
          (b) => b.id !== action.payload,
        );
        const removeFromTree = (nodes: chrome.bookmarks.BookmarkTreeNode[]) => {
          for (const node of nodes) {
            if (node.children) {
              node.children = node.children.filter(
                (c) => c.id !== action.payload,
              );
              removeFromTree(node.children);
            }
          }
        };
        removeFromTree(state.rawTree);
      });
  },
});

export const {
  setSearchQuery,
  setCurrentPage,
  setPageSize,
  toggleViewed,
  addCategoryToBookmark,
  removeCategoryFromBookmark,
} = bookmarkSlice.actions;

export default bookmarkSlice.reducer;
