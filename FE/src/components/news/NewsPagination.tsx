const PAGE_SIZE = 20;

export function NewsPagination({ label, page, total, onPageChange }: {
  label: string;
  page: number;
  total: number;
  onPageChange: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (pages === 1 && page === 1) return null;
  return (
    <nav aria-label={label} className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 pt-3">
      <button type="button" className="mm-secondary" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>Previous</button>
      <span className="text-xs text-stone-600">Page {page} of {pages}</span>
      <button type="button" className="mm-secondary" disabled={page >= pages} onClick={() => onPageChange(page + 1)}>Next</button>
    </nav>
  );
}
