import path from "node:path";
import { Pool } from "pg";
import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import * as schema from "./schema";

export type AppDatabase = NodePgDatabase<typeof schema> | PgliteDatabase<typeof schema>;

type PgliteClient = {
  exec: (sql: string) => Promise<unknown>;
  close: () => Promise<void>;
};

type DbState = {
  db?: AppDatabase;
  pglite?: PgliteClient;
  pool?: Pool;
  initialized: boolean;
  initPromise?: Promise<void>;
};

declare global {
  var __grantReviewDbState: DbState | undefined;
}

function getSslConfig(databaseUrl: string): { rejectUnauthorized: false } | undefined {
  try {
    const parsed = new URL(databaseUrl);
    const host = parsed.hostname;
    const sslMode = parsed.searchParams.get("sslmode");
    if (sslMode === "disable") return undefined;
    if (sslMode === "require" || sslMode === "verify-full" || sslMode === "verify-ca") {
      return { rejectUnauthorized: false };
    }
    // Localhost and Render internal hostnames (e.g. dpg-xxxx-a without dots) do not use TLS.
    if (host === "localhost" || host === "127.0.0.1" || !host.includes(".")) {
      return undefined;
    }
    return { rejectUnauthorized: false };
  } catch {
    return undefined;
  }
}

function getState(): DbState {
  if (!globalThis.__grantReviewDbState) {
    globalThis.__grantReviewDbState = { initialized: false };
  }
  return globalThis.__grantReviewDbState;
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role VARCHAR(32) NOT NULL CHECK (role IN ('PROGRAM_OFFICER', 'REVIEWER')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS funding_rounds (
  id SERIAL PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS applications (
  id SERIAL PRIMARY KEY,
  organization_name VARCHAR(200) NOT NULL,
  contact_email VARCHAR(255) NOT NULL,
  funding_round_id INTEGER NOT NULL REFERENCES funding_rounds(id),
  amount_requested NUMERIC(12, 2) NOT NULL CHECK (amount_requested > 0),
  submission_date DATE NOT NULL,
  owner_id INTEGER NOT NULL REFERENCES users(id),
  status VARCHAR(32) NOT NULL DEFAULT 'SUBMITTED' CHECK (status IN ('SUBMITTED', 'ASSIGNED', 'UNDER_REVIEW', 'DECIDED')),
  decision_outcome VARCHAR(32) CHECK (decision_outcome IS NULL OR decision_outcome IN ('FUNDED', 'DECLINED')),
  decision_notes TEXT,
  decided_at TIMESTAMPTZ,
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS applications_round_idx ON applications(funding_round_id);
CREATE INDEX IF NOT EXISTS applications_status_idx ON applications(status);
CREATE INDEX IF NOT EXISTS applications_owner_idx ON applications(owner_id);
CREATE INDEX IF NOT EXISTS applications_archived_idx ON applications(archived_at);

CREATE TABLE IF NOT EXISTS assignments (
  id SERIAL PRIMARY KEY,
  application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  reviewer_id INTEGER NOT NULL REFERENCES users(id),
  assigned_by_id INTEGER NOT NULL REFERENCES users(id),
  due_date TIMESTAMPTZ NOT NULL,
  dismissed_at TIMESTAMPTZ,
  dismissed_for_due_date TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (application_id, reviewer_id)
);

CREATE INDEX IF NOT EXISTS assignments_reviewer_idx ON assignments(reviewer_id);
CREATE INDEX IF NOT EXISTS assignments_due_date_idx ON assignments(due_date);

CREATE TABLE IF NOT EXISTS reviews (
  id SERIAL PRIMARY KEY,
  application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  reviewer_id INTEGER NOT NULL REFERENCES users(id),
  impact_score INTEGER NOT NULL CHECK (impact_score BETWEEN 1 AND 5),
  feasibility_score INTEGER NOT NULL CHECK (feasibility_score BETWEEN 1 AND 5),
  budget_justification_score INTEGER NOT NULL CHECK (budget_justification_score BETWEEN 1 AND 5),
  comments TEXT NOT NULL DEFAULT '',
  status VARCHAR(24) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'COMPLETED')),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (application_id, reviewer_id)
);

CREATE INDEX IF NOT EXISTS reviews_app_status_idx ON reviews(application_id, status);

CREATE TABLE IF NOT EXISTS conflicts_of_interest (
  id SERIAL PRIMARY KEY,
  application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  reviewer_id INTEGER NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL CHECK (length(trim(reason)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (application_id, reviewer_id)
);

CREATE TABLE IF NOT EXISTS timeline_events (
  id SERIAL PRIMARY KEY,
  application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  actor_id INTEGER NOT NULL REFERENCES users(id),
  event_type VARCHAR(48) NOT NULL,
  old_status VARCHAR(32),
  new_status VARCHAR(32),
  target_user_id INTEGER REFERENCES users(id),
  comment TEXT,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS timeline_app_created_idx ON timeline_events(application_id, created_at);

CREATE OR REPLACE FUNCTION prevent_timeline_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'timeline_events is append-only and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'timeline_events_immutable') THEN
    CREATE TRIGGER timeline_events_immutable
    BEFORE UPDATE OR DELETE ON timeline_events
    FOR EACH ROW EXECUTE FUNCTION prevent_timeline_mutation();
  END IF;
END $$;

CREATE OR REPLACE FUNCTION prevent_completed_review_mutation()
RETURNS trigger AS $$
BEGIN
  IF OLD.status = 'COMPLETED' THEN
    RAISE EXCEPTION 'completed reviews cannot be modified or deleted';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'reviews_completed_immutable') THEN
    CREATE TRIGGER reviews_completed_immutable
    BEFORE UPDATE OR DELETE ON reviews
    FOR EACH ROW EXECUTE FUNCTION prevent_completed_review_mutation();
  END IF;
END $$;
`;

export async function ensureSchema(): Promise<AppDatabase> {
  const state = getState();
  if (state.initialized && state.db) {
    return state.db;
  }
  if (!state.initPromise) {
    state.initPromise = (async () => {
      const databaseUrl = process.env.DATABASE_URL?.trim();
      if (databaseUrl) {
        const pool = new Pool({
          connectionString: databaseUrl,
          max: 10,
          ssl: getSslConfig(databaseUrl),
        });
        state.pool = pool;
        state.db = drizzlePg(pool, { schema });
        await pool.query(SCHEMA_SQL);
      } else {
        const [{ PGlite }, { drizzle: drizzlePglite }] = await Promise.all([
          import("@electric-sql/pglite"),
          import("drizzle-orm/pglite"),
        ]);
        const dataDir =
          process.env.PGLITE_DATA_DIR?.trim() || path.join(process.cwd(), ".pglite");
        const pglite = dataDir === "memory://" ? new PGlite() : new PGlite(dataDir);
        state.pglite = pglite;
        state.db = drizzlePglite(pglite, { schema });
        await pglite.exec(SCHEMA_SQL);
      }
      state.initialized = true;
    })().catch((err) => {
      state.initPromise = undefined;
      throw err;
    });
  }
  await state.initPromise;
  return state.db!;
}

export async function getDb(): Promise<AppDatabase> {
  return ensureSchema();
}

export async function closeDb(): Promise<void> {
  const state = globalThis.__grantReviewDbState;
  if (!state) return;
  if (state.pglite) {
    await state.pglite.close();
  }
  if (state.pool) {
    await state.pool.end();
  }
  globalThis.__grantReviewDbState = undefined;
}
