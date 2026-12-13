import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Pool } from 'pg';

@Injectable()
export class DatabaseService extends Pool implements OnModuleDestroy, OnModuleInit {
  constructor() {
    super({
      connectionString: getPostgresUrl(),
    });
  }

  async onModuleInit() {
    // Upgrade existing development databases before document jobs resume.
    await this.query('ALTER TABLE documents ADD COLUMN IF NOT EXISTS size_bytes integer');
    await this.query('ALTER TABLE conversations ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES users(id) ON DELETE SET NULL');
    await this.query('ALTER TABLE conversations ADD COLUMN IF NOT EXISTS document_ids uuid[]');
    await this.query('ALTER TABLE documents ADD COLUMN IF NOT EXISTS failure_reason text');
    await this.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS username text');
    await this.query('CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_key ON users (lower(username))');
  }

  async onModuleDestroy() {
    await this.end();
  }
}

function getPostgresUrl() {
  if (process.env.POSTGRES_URL) {
    return process.env.POSTGRES_URL;
  }

  const host = process.env.DB_HOST ?? 'localhost';
  const port = process.env.DB_PORT ?? '5432';
  const user = process.env.DB_USER ?? 'atlas';
  const password = process.env.DB_PASSWORD ?? 'atlas';
  const database = process.env.DB_NAME ?? 'atlas';

  return `postgres://${user}:${password}@${host}:${port}/${database}`;
}
