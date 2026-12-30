import { useState, type ReactNode } from 'react';
import BookmarkPagination from '../BookmarkPagination';

interface GridProps<T> {
  title: string;
  items: T[];
  size: number;
  render: (item: T, index: number) => ReactNode;
  children?: ReactNode;
}

export function ArtistGrid<T>({ title, items, size, render, children }: GridProps<T>) {
  const [current, setCurrent] = useState(1);
  const totalPages = Math.ceil(items.length / size);
  const page = Math.min(current, Math.max(1, totalPages));
  const offset = (page - 1) * size;
  const pagination = { page, totalPages, pageSize: size, totalItems: items.length, onPageChange: setCurrent };
  return (
    <section>
      <div className="results-heading">
        <h2>{title} <span>{items.length}</span></h2>
        <BookmarkPagination {...pagination} placement="top" />
      </div>
      {items.length ? (
        <div className="bookmark-grid">{items.slice(offset, offset + size).map((item, i) => render(item, offset + i))}</div>
      ) : children}
      <BookmarkPagination {...pagination} placement="bottom" />
    </section>
  );
}
