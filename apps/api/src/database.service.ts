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
    await this.query('ALTER TABLE documents ADD COLUMN IF NOT EXISTS failure_reason text');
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
