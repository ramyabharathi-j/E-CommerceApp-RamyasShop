/**
 * Page indexes to show, with -1 for an ellipsis: first, last, and the neighbours of the current page.
 * Example: page 5 of 10 -> [0, -1, 4, 5, 6, -1, 9].
 */
export function pageItems(page: number, totalPages: number): number[] {
  const set = new Set([0, totalPages - 1, page - 1, page, page + 1].filter((p) => p >= 0 && p < totalPages));
  const sorted = [...set].sort((a, b) => a - b);
  const out: number[] = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1]! > 1) out.push(-1);
    out.push(p);
  });
  return out;
}
