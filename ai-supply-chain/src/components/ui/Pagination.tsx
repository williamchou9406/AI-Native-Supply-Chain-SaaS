interface PaginationProps {
  page: number
  pageSize: number
  total: number
  onPageChange: (page: number) => void
  pageSizeOptions?: number[]
  onPageSizeChange?: (size: number) => void
  unit?: string
}

/** 统一分页：首末页/上下页（《 < > 》）与每页数量配置，供各内容页复用。 */
export function Pagination({ page, pageSize, total, onPageChange, pageSizeOptions = [10, 20, 50], onPageSizeChange, unit = '条' }: PaginationProps) {
  const totalPages = Math.max(1, Math.ceil(total / Math.max(1, pageSize)))
  const current = Math.min(Math.max(1, page), totalPages)
  const start = total === 0 ? 0 : (current - 1) * pageSize + 1
  const end = Math.min(total, current * pageSize)

  return (
    <nav className="ui-pagination" aria-label="分页">
      <span className="ui-pagination-info">共 {total} {unit} · 第 {start}–{end} {unit}</span>
      {onPageSizeChange && (
        <label className="ui-pagination-size">
          每页
          <select value={pageSize} onChange={(event) => { onPageSizeChange(Number(event.target.value)); onPageChange(1) }} aria-label="每页展示数量">
            {pageSizeOptions.map((size) => <option key={size} value={size}>{size}</option>)}
          </select>
          {unit}
        </label>
      )}
      <div className="ui-pagination-pages">
        <button type="button" className="ui-page-btn" title="首页" aria-label="首页" disabled={current <= 1} onClick={() => onPageChange(1)}>《</button>
        <button type="button" className="ui-page-btn" title="上一页" aria-label="上一页" disabled={current <= 1} onClick={() => onPageChange(current - 1)}>&lt;</button>
        <span className="ui-page-now" aria-live="polite">{current} / {totalPages}</span>
        <button type="button" className="ui-page-btn" title="下一页" aria-label="下一页" disabled={current >= totalPages} onClick={() => onPageChange(current + 1)}>&gt;</button>
        <button type="button" className="ui-page-btn" title="末页" aria-label="末页" disabled={current >= totalPages} onClick={() => onPageChange(totalPages)}>》</button>
      </div>
    </nav>
  )
}
