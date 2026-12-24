export function paginate<T>(rows: T[], options: { page: number; limit: number }) {
  const { page, limit } = options;
  const start = (page - 1) * limit;
  return {
    items: rows.slice(start, start + limit),
    pagination: { page, limit, total: rows.length, totalPages: Math.ceil(rows.length / limit) },
  };
}
