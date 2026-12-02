import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { openDb, type Db } from '../core/db';

// Local runs read .env; on the VPS systemd passes the variables in.
if (existsSync('.env')) process.loadEnvFile('.env');

export function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

export function db(): Db {
  const path = process.env.DB_PATH ?? 'data/weekend-oracle.db';
  mkdirSync(dirname(path), { recursive: true });
  return openDb(path);
}
