// SQLite storage (Node's built-in node:sqlite). A small async statement API keeps the jobs
// independent of the driver.
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { SCHEMA } from './schema';

export interface Stmt {
  bind(...values: unknown[]): Stmt;
  all<T>(): Promise<{ results: T[] }>;
  first<T>(): Promise<T | null>;
  run(): Promise<void>;
}

export interface Db {
  prepare(sql: string): Stmt;
  batch(stmts: Stmt[]): Promise<void>; // all or nothing
}

class SqliteStmt implements Stmt {
  constructor(
    private readonly db: DatabaseSync,
    private readonly sql: string,
    private readonly values: SQLInputValue[] = [],
  ) {}
  bind(...values: unknown[]): Stmt {
    return new SqliteStmt(this.db, this.sql, values as SQLInputValue[]);
  }
  async all<T>() {
    return { results: this.db.prepare(this.sql).all(...this.values) as T[] };
  }
  async first<T>() {
    return (this.db.prepare(this.sql).get(...this.values) as T | undefined) ?? null;
  }
  async run() {
    this.db.prepare(this.sql).run(...this.values);
  }
}

export function openDb(path: string): Db {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  return {
    prepare: (sql) => new SqliteStmt(db, sql),
    async batch(stmts) {
      db.exec('BEGIN');
      try {
        for (const s of stmts) await s.run();
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
}

// Multi-row inserts, packed to stay under SQLite's bound-parameter limit.
export async function insertMany(
  db: Db,
  head: string, // e.g. 'INSERT OR IGNORE INTO prices (token_id, ts, price)'
  rows: unknown[][],
  tail = '', // e.g. 'ON CONFLICT(id) DO UPDATE SET ...'
): Promise<number> {
  if (rows.length === 0) return 0;
  const width = rows[0]!.length;
  const per = Math.floor(900 / width);
  const one = `(${Array(width).fill('?').join(',')})`;
  const stmts: Stmt[] = [];
  for (let i = 0; i < rows.length; i += per) {
    const chunk = rows.slice(i, i + per);
    stmts.push(
      db.prepare(`${head} VALUES ${chunk.map(() => one).join(',')} ${tail}`).bind(...chunk.flat()),
    );
  }
  await db.batch(stmts);
  return rows.length;
}
