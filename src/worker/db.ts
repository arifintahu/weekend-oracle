// Multi-row inserts. D1 allows 100 bound parameters per statement and counts each statement
// against the per-invocation query limit, so rows are packed into as few statements as fit.
export async function insertMany(
  db: D1Database,
  head: string, // e.g. 'INSERT OR IGNORE INTO prices (token_id, ts, price)'
  rows: unknown[][],
  tail = '', // e.g. 'ON CONFLICT(id) DO UPDATE SET ...'
): Promise<number> {
  if (rows.length === 0) return 0;
  const width = rows[0]!.length;
  const per = Math.floor(100 / width);
  const one = `(${Array(width).fill('?').join(',')})`;
  const stmts: D1PreparedStatement[] = [];
  for (let i = 0; i < rows.length; i += per) {
    const chunk = rows.slice(i, i + per);
    stmts.push(
      db.prepare(`${head} VALUES ${chunk.map(() => one).join(',')} ${tail}`).bind(...chunk.flat()),
    );
  }
  await db.batch(stmts);
  return rows.length;
}
