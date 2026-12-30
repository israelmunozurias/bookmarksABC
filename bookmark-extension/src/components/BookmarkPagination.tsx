import React from 'react';
import { Box, Pagination, Typography } from '@mui/material';

interface BookmarkPaginationProps {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  placement: 'top' | 'bottom';
}

const BookmarkPagination: React.FC<BookmarkPaginationProps> = ({
  page,
  pageSize,
  totalItems,
  totalPages,
  onPageChange,
  placement,
}) => {
  if (totalPages <= 1) return null;

  const firstItem = (page - 1) * pageSize + 1;
  const lastItem = Math.min(page * pageSize, totalItems);

  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 1.5,
        mt: placement === 'top' ? 0 : 3,
        minWidth: 0,
      }}
    >
      <Typography variant="body2" color="text.secondary" sx={{ display: { xs: 'none', sm: 'block' } }}>
        {firstItem}–{lastItem} de {totalItems}
      </Typography>
      <Pagination
        count={totalPages}
        page={page}
        onChange={(_, nextPage) => onPageChange(nextPage)}
        color="primary"
        size="small"
        shape="rounded"
        siblingCount={1}
        boundaryCount={1}
        aria-label="Paginación de favoritos"
        getItemAriaLabel={(type, item) => {
          switch (type) {
            case 'page':
              return `Ir a la página ${item}`;
            case 'first':
              return 'Ir a la primera página';
            case 'last':
              return 'Ir a la última página';
            case 'next':
              return 'Ir a la página siguiente';
            case 'previous':
              return 'Ir a la página anterior';
            case 'start-ellipsis':
              return 'Páginas anteriores';
            case 'end-ellipsis':
              return 'Páginas siguientes';
          }
        }}
      />
    </Box>
  );
};

export default BookmarkPagination;
