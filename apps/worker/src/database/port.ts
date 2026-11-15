/** Application storage contract. SQL dialect and transactional semantics are explicit.
 * A PostgreSQL adapter also needs native repositories/migrations; it cannot translate
 * SQLite authorization triggers or json_each by changing a connection string.
 */
export interface DatabaseResult<T = unknown> {
  success: true;
  results: T[];
  meta: {
    rows_read: number;
    rows_written: number;
    changes: number;
    size_after: number;
    [key: string]: unknown;
  };
}
export interface DatabaseStatement {
  bind(...values: unknown[]): DatabaseStatement;
  first<T = unknown>(column: string): Promise<T | null>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run<T = Record<string, unknown>>(): Promise<DatabaseResult<T>>;
  all<T = Record<string, unknown>>(): Promise<DatabaseResult<T>>;
}
export interface Database {
  prepare(sql: string): DatabaseStatement;
  /** Ordered, atomic batch: authorization checks and writes must share a transaction. */
  batch<T = unknown>(
    statements: DatabaseStatement[],
  ): Promise<DatabaseResult<T>[]>;
}
