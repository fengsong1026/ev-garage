import type { DatabaseSync } from 'node:sqlite';

export interface ICoverageRow {
  domain: string;
  earliest?: string;
  latest?: string;
  recordCount: number;
  missingCount: number;
  listPages: number;
  errorCount: number;
  collectedAt?: string;
  status: string;
}

export const COVERAGE_SCHEMA = `
CREATE TABLE coverage (
  domain TEXT PRIMARY KEY,
  earliest TEXT,
  latest TEXT,
  record_count INTEGER NOT NULL,
  missing_count INTEGER NOT NULL,
  list_pages INTEGER NOT NULL,
  error_count INTEGER NOT NULL,
  collected_at TEXT,
  status TEXT NOT NULL
);
`;

export function ensureCoverageTable(database: DatabaseSync): void {
  database.exec(COVERAGE_SCHEMA);
}

export function writeCoverage(database: DatabaseSync, row: ICoverageRow): void {
  database
    .prepare(
      `INSERT INTO coverage (
        domain, earliest, latest, record_count, missing_count, list_pages, error_count, collected_at, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      row.domain,
      row.earliest ?? null,
      row.latest ?? null,
      row.recordCount,
      row.missingCount,
      row.listPages,
      row.errorCount,
      row.collectedAt ?? null,
      row.status,
    );
}

export function readCoverage(database: DatabaseSync): ICoverageRow[] {
  const rows = database
    .prepare(
      `SELECT domain, earliest, latest, record_count, missing_count, list_pages, error_count, collected_at, status
       FROM coverage ORDER BY domain`,
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    domain: String(row.domain),
    earliest: typeof row.earliest === 'string' ? row.earliest : undefined,
    latest: typeof row.latest === 'string' ? row.latest : undefined,
    recordCount: Number(row.record_count),
    missingCount: Number(row.missing_count),
    listPages: Number(row.list_pages),
    errorCount: Number(row.error_count),
    collectedAt: typeof row.collected_at === 'string' ? row.collected_at : undefined,
    status: String(row.status),
  }));
}
