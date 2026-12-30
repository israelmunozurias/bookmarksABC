import React from 'react';
import { ButtonBase } from '@mui/material';
import ChevronRightRounded from '@mui/icons-material/ChevronRightRounded';
import type { FolderNode } from '../types/bookmark';

interface FolderCardProps {
  folder: FolderNode;
  onNavigate: (id: string) => void;
}

function FolderCard({ folder, onNavigate }: FolderCardProps) {
  return (
    <ButtonBase className="folder-card" onClick={() => onNavigate(folder.id)} title={folder.title}>
      <svg viewBox="0 0 40 34" width="37" height="34" aria-hidden="true">
        <path fill="#e69c25" d="M1 6a4 4 0 0 1 4-4h9l5 5h16a4 4 0 0 1 4 4v15a5 5 0 0 1-5 5H6a5 5 0 0 1-5-5Z"/>
        <rect x="5" y="9" width="30" height="16" rx="2" fill="#fff4cc"/>
        <path fill="#ffca57" d="M1 14a3 3 0 0 1 3-3h32a3 3 0 0 1 3 3v13a5 5 0 0 1-5 5H6a5 5 0 0 1-5-5Z"/>
        <path fill="#fdb642" d="M1 23c12 4 27 3 38-3v7a5 5 0 0 1-5 5H6a5 5 0 0 1-5-5Z"/>
      </svg>
      <span className="folder-info">
        <strong className="ellipsis">{folder.title}</strong>
        <small>{folder.bookmarkCount} {folder.bookmarkCount === 1 ? 'favorito' : 'favoritos'}</small>
      </span>
      <ChevronRightRounded />
    </ButtonBase>
  );
}

export default React.memo(FolderCard);
