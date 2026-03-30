import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.js';
import { logger } from '../utils/logger.js';

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

pool.on('error', (err) => {
  logger.error('Unexpected database pool error', { error: err.message });
});

export const db = drizzle(pool, { schema });
export { pool };

export async function initDatabase(): Promise<void> {
  const client = await pool.connect();
  try {
    // Enable pgvector extension
    await client.query('CREATE EXTENSION IF NOT EXISTS vector');
    await client.query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"');

    // Create tables via raw SQL for pgvector support
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        name TEXT,
        timezone TEXT DEFAULT 'Asia/Jerusalem',
        language CHAR(2) DEFAULT 'he',
        created_at TIMESTAMPTZ DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS meetings (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        title TEXT NOT NULL,
        description TEXT,
        language CHAR(2) DEFAULT 'he',
        status TEXT DEFAULT 'pending',
        audio_path TEXT,
        duration_seconds INTEGER,
        participants JSONB DEFAULT '[]',
        created_at TIMESTAMPTZ DEFAULT now(),
        updated_at TIMESTAMPTZ DEFAULT now(),
        metadata JSONB DEFAULT '{}'
      );

      CREATE TABLE IF NOT EXISTS transcripts (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        meeting_id UUID REFERENCES meetings(id) ON DELETE CASCADE,
        raw_text TEXT,
        segments JSONB,
        language CHAR(2),
        model_used TEXT,
        created_at TIMESTAMPTZ DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS summaries (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        meeting_id UUID REFERENCES meetings(id) ON DELETE CASCADE,
        executive_summary TEXT,
        decisions JSONB DEFAULT '[]',
        open_questions JSONB DEFAULT '[]',
        topics JSONB DEFAULT '[]',
        follow_up_suggestions JSONB DEFAULT '[]',
        model_used TEXT,
        created_at TIMESTAMPTZ DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS action_items (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        meeting_id UUID REFERENCES meetings(id) ON DELETE CASCADE,
        owner TEXT,
        task TEXT NOT NULL,
        deadline DATE,
        status TEXT DEFAULT 'pending',
        confidence FLOAT,
        original_quote TEXT,
        created_at TIMESTAMPTZ DEFAULT now(),
        updated_at TIMESTAMPTZ DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS transcript_chunks (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        meeting_id UUID REFERENCES meetings(id) ON DELETE CASCADE,
        chunk_text TEXT,
        start_time FLOAT,
        end_time FLOAT,
        embedding vector(768),
        created_at TIMESTAMPTZ DEFAULT now()
      );

      CREATE INDEX IF NOT EXISTS transcript_chunks_embedding_idx
        ON transcript_chunks USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);

      CREATE TABLE IF NOT EXISTS webhook_registrations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name TEXT,
        url TEXT NOT NULL,
        events TEXT[] DEFAULT '{}',
        secret TEXT,
        active BOOLEAN DEFAULT true,
        created_at TIMESTAMPTZ DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS webhook_deliveries (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        webhook_id UUID REFERENCES webhook_registrations(id),
        event_type TEXT,
        payload JSONB,
        response_status INTEGER,
        delivered_at TIMESTAMPTZ,
        error TEXT
      );

      CREATE TABLE IF NOT EXISTS integrations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name TEXT UNIQUE NOT NULL,
        enabled BOOLEAN DEFAULT false,
        config JSONB DEFAULT '{}',
        created_at TIMESTAMPTZ DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS api_keys (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID REFERENCES users(id) ON DELETE CASCADE,
        name TEXT,
        key_hash TEXT NOT NULL,
        prefix TEXT NOT NULL,
        last_used_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT now()
      );
    `);

    logger.info('Database initialized successfully');
  } finally {
    client.release();
  }
}
