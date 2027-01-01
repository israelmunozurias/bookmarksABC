import React, { useEffect, useMemo, useState } from 'react';
import { ButtonBase, Drawer, IconButton, useMediaQuery } from '@mui/material';
import BookmarksOutlined from '@mui/icons-material/BookmarksOutlined';
import PeopleOutlineRounded from '@mui/icons-material/PeopleOutlineRounded';
import PhotoLibraryOutlined from '@mui/icons-material/PhotoLibraryOutlined';
import TextFieldsRounded from '@mui/icons-material/TextFieldsRounded';
import LinkOffRounded from '@mui/icons-material/LinkOffRounded';
import ChevronRightRounded from '@mui/icons-material/ChevronRightRounded';
import FolderOutlined from '@mui/icons-material/FolderOutlined';
import FolderOpenOutlined from '@mui/icons-material/FolderOpenOutlined';
import CloseRounded from '@mui/icons-material/CloseRounded';
import { useAppSelector } from '../store/hooks';
import type { FolderNode } from '../types/bookmark';
import DriveBackup from './DriveBackup';

export type LibrarySection = 'library' | 'artists' | 'detected' | 'rules' | 'nameRules';

interface SidebarProps {
  open: boolean;
  onClose: () => void;
  section: LibrarySection;
  detectedCount: number;
  allBookmarkCount: number;
  onSection: (section: LibrarySection) => void;
  onNavigate: (id: string) => void;
}

const FolderTree = React.memo(function FolderTree({ onNavigate, allBookmarkCount }: Pick<SidebarProps, 'onNavigate' | 'allBookmarkCount'>) {
  const folders = useAppSelector(state => state.bookmarks.folders);
  const currentId = useAppSelector(state => state.bookmarks.currentFolderId);
  const path = useAppSelector(state => state.bookmarks.breadcrumbs);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    if (path.length < 2) return;
    setExpanded(previous => {
      const next = new Set(previous);
      for (const parent of path.slice(0, -1)) next.add(parent.id);
      return next;
    });
  }, [path]);
  const children = useMemo(() => {
    const index = new Map<string | null, FolderNode[]>();
    for (const folder of folders) {
      const siblings = index.get(folder.parentId) ?? [];
      siblings.push(folder);
      index.set(folder.parentId, siblings);
    }
    return index;
  }, [folders]);
  const root = children.get(null)?.[0];
  const rows = useMemo(() => {
    const rows: { node: FolderNode; depth: number }[] = [];
    const stack = (children.get(root?.id ?? null) ?? []).map(node => ({ node, depth: 0 })).reverse();
    while (stack.length) {
      const row = stack.pop()!;
      rows.push(row);
      if (!expanded.has(row.node.id)) continue;
      const nested = children.get(row.node.id) ?? [];
      for (let i = nested.length - 1; i >= 0; i--) {
        stack.push({ node: nested[i], depth: row.depth + 1 });
      }
    }
    return rows;
  }, [children, expanded, root]);

  function toggle(id: string) {
    setExpanded(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="folder-tree">
      {root && (
        <ButtonBase className="nav-item" onClick={() => onNavigate(root.id)} aria-current={root.id === currentId}>
          <FolderOpenOutlined />Todos los favoritos<span className="nav-count">{allBookmarkCount}</span>
        </ButtonBase>
      )}
      {rows.map(({ node, depth }) => {
        const selected = node.id === currentId;
        const isOpen = expanded.has(node.id);
        return (
          <div className="tree-row" key={node.id} style={{ paddingLeft: Math.min(6, depth) * 12 }}>
            {children.has(node.id) ? (
              <IconButton size="small" aria-expanded={isOpen}
                aria-label={`${isOpen ? 'Contraer' : 'Expandir'} ${node.title}`}
                onClick={() => toggle(node.id)}>
                <ChevronRightRounded sx={{ fontSize: 17, transform: isOpen ? 'rotate(90deg)' : undefined }} />
              </IconButton>
            ) : <span className="tree-spacer" />}
            <ButtonBase className="nav-item" aria-current={selected} title={node.title}
              onClick={() => onNavigate(node.id)}>
              {selected ? <FolderOpenOutlined /> : <FolderOutlined />}
              <span className="ellipsis">{node.title}</span>
              <span className="nav-count">{node.bookmarkCount}</span>
            </ButtonBase>
          </div>
        );
      })}
    </div>
  );
});

function LibrarySidebar(props: SidebarProps) {
  const mobile = useMediaQuery('(max-width: 899px)');
  const { open, onClose, section, detectedCount } = props;
  const content = (
    <aside className="sidebar">
      <div className="brand">
        <svg width="35" height="38" viewBox="0 0 36 38" aria-hidden="true">
          <path fill="#a99ef8" d="M7 5h19a4 4 0 0 1 4 4v25l-12-7-12 7V9z" transform="rotate(11 18 19)" />
          <path fill="var(--accent)" d="M4 3h18a4 4 0 0 1 4 4v27L13 26 0 34V7a4 4 0 0 1 4-4Z" />
          <path fill="white" d="m13 7 1.9 5.1L20 14l-5.1 1.9L13 21l-1.9-5.1L6 14l5.1-1.9Z" />
        </svg>
        <span>Bookmark <strong>ABC</strong></span>
        {mobile && <IconButton aria-label="Cerrar menú" onClick={onClose}><CloseRounded /></IconButton>}
      </div>
      <nav aria-label="Secciones" className="sidebar-nav">
        <ButtonBase className="nav-item" aria-current={section === 'library'} onClick={() => props.onSection('library')}>
          <BookmarksOutlined />Biblioteca
        </ButtonBase>
        <ButtonBase className="nav-item" aria-current={section === 'artists'} onClick={() => props.onSection('artists')}>
          <PeopleOutlineRounded />Artistas
        </ButtonBase>
        <ButtonBase className="nav-item" aria-current={section === 'detected'} onClick={() => props.onSection('detected')}>
          <LinkOffRounded />Enlaces caídos<span className="nav-count">{detectedCount}</span>
        </ButtonBase>
      </nav>
      <h2 className="sidebar-heading">Carpetas</h2>
      <FolderTree onNavigate={props.onNavigate} allBookmarkCount={props.allBookmarkCount} />
      <div className="sidebar-footer">
        <DriveBackup />
        <ButtonBase className="nav-item" aria-current={section === 'rules'} onClick={() => props.onSection('rules')}>
          <PhotoLibraryOutlined />Reglas de miniaturas
        </ButtonBase>
        <ButtonBase className="nav-item" aria-current={section === 'nameRules'} onClick={() => props.onSection('nameRules')}>
          <TextFieldsRounded />Reglas de nombres
        </ButtonBase>
      </div>
    </aside>
  );
  return mobile ? <Drawer open={open} onClose={onClose}>{content}</Drawer> : content;
}

export default React.memo(LibrarySidebar);
