/**
 * Schema migrations. Column types are deliberately simple so the same DDL
 * works on SQLite and PostgreSQL (JSON stored as TEXT, timestamps as numeric epoch ms).
 */
interface Migration {
  id: string;
  statements: string[];
}

const MIGRATIONS: Migration[] = [
  {
    id: '001_init',
    statements: [
      `CREATE TABLE IF NOT EXISTS providers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        kind TEXT NOT NULL,
        base_url TEXT,
        api_key_enc TEXT,
        headers TEXT,
        oauth TEXT,
        models TEXT,
        default_model TEXT,
        priority INTEGER DEFAULT 100,
        enabled INTEGER DEFAULT 1,
        local INTEGER DEFAULT 0,
        price_override TEXT,
        status TEXT,
        created_at INTEGER,
        updated_at INTEGER
      );`,
      `CREATE TABLE IF NOT EXISTS teams (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        mode TEXT DEFAULT 'parallel',
        created_at INTEGER,
        updated_at INTEGER
      );`,
      `CREATE TABLE IF NOT EXISTS agents (
        id TEXT PRIMARY KEY,
        team_id TEXT NOT NULL,
        role TEXT NOT NULL,
        name TEXT NOT NULL,
        provider_id TEXT,
        model TEXT,
        system_prompt TEXT,
        temperature REAL DEFAULT 0.4,
        tools TEXT,
        position INTEGER DEFAULT 0,
        created_at INTEGER
      );`,
      `CREATE TABLE IF NOT EXISTS templates (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        body TEXT NOT NULL,
        tags TEXT,
        created_at INTEGER
      );`,
      `CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        settings TEXT,
        created_at INTEGER
      );`,
      `CREATE TABLE IF NOT EXISTS memory_entries (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        kind TEXT DEFAULT 'note',
        title TEXT,
        content TEXT NOT NULL,
        tags TEXT,
        source TEXT,
        created_at INTEGER
      );`,
      `CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY,
        project_id TEXT,
        team_id TEXT,
        kind TEXT DEFAULT 'team',
        title TEXT,
        prompt TEXT NOT NULL,
        mode TEXT DEFAULT 'parallel',
        status TEXT DEFAULT 'queued',
        options TEXT,
        result TEXT,
        error TEXT,
        usage TEXT,
        cost REAL DEFAULT 0,
        started_at INTEGER,
        finished_at INTEGER,
        created_at INTEGER
      );`,
      `CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL,
        agent_id TEXT,
        agent_name TEXT,
        role TEXT NOT NULL,
        key TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT,
        depends_on TEXT,
        status TEXT DEFAULT 'pending',
        attempts INTEGER DEFAULT 0,
        output TEXT,
        verdict TEXT,
        error TEXT,
        provider_id TEXT,
        provider_name TEXT,
        model TEXT,
        usage TEXT,
        cost REAL DEFAULT 0,
        vote INTEGER DEFAULT 0,
        tool_trace TEXT,
        started_at INTEGER,
        finished_at INTEGER,
        created_at INTEGER
      );`,
      `CREATE TABLE IF NOT EXISTS files (
        id TEXT PRIMARY KEY,
        project_id TEXT,
        run_id TEXT,
        name TEXT NOT NULL,
        mime TEXT,
        size INTEGER DEFAULT 0,
        path TEXT NOT NULL,
        text TEXT,
        created_at INTEGER
      );`,
      `CREATE TABLE IF NOT EXISTS settings (
        id INTEGER PRIMARY KEY,
        data TEXT NOT NULL
      );`,
      `CREATE INDEX IF NOT EXISTS idx_agents_team ON agents(team_id);`,
      `CREATE INDEX IF NOT EXISTS idx_tasks_run ON tasks(run_id);`,
      `CREATE INDEX IF NOT EXISTS idx_runs_project ON runs(project_id);`,
      `CREATE INDEX IF NOT EXISTS idx_memory_project ON memory_entries(project_id);`
    ]
  }
];

export async function migrate(db: import('./types').SqlDb, log?: (m: string) => void): Promise<void> {
  await db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at INTEGER);`);
  const applied = new Set(
    (await db.all<{ id: string }>(`SELECT id FROM schema_migrations`)).map((r) => r.id)
  );
  for (const m of MIGRATIONS) {
    if (applied.has(m.id)) continue;
    for (const stmt of m.statements) {
      await db.exec(stmt);
    }
    await db.run(`INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)`, [m.id, Date.now()]);
    log?.(`applied migration ${m.id}`);
  }
}
