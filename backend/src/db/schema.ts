import {
  pgTable,
  uuid,
  text,
  timestamp,
  jsonb,
  integer,
  boolean,
  real,
  date,
  index,
  char,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

// Custom pgvector type
const vector = (name: string, dimensions: number) =>
  text(name).$type<string>(); // Stored as text, cast to vector in queries

// ─── Meetings ───────────────────────────────────────────────────────────────

export const meetings = pgTable('meetings', {
  id: uuid('id').primaryKey().defaultRandom(),
  title: text('title').notNull(),
  description: text('description'),
  language: char('language', { length: 2 }).default('he'),
  status: text('status').default('pending'), // pending | processing | completed | failed
  audioPath: text('audio_path'),
  durationSeconds: integer('duration_seconds'),
  participants: jsonb('participants').default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
  metadata: jsonb('metadata').default({}),
});

// ─── Transcripts ────────────────────────────────────────────────────────────

export const transcripts = pgTable('transcripts', {
  id: uuid('id').primaryKey().defaultRandom(),
  meetingId: uuid('meeting_id')
    .references(() => meetings.id, { onDelete: 'cascade' })
    .notNull(),
  rawText: text('raw_text'),
  segments: jsonb('segments'), // array of speaker segments
  language: char('language', { length: 2 }),
  modelUsed: text('model_used'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
});

// ─── AI Summaries ───────────────────────────────────────────────────────────

export const summaries = pgTable('summaries', {
  id: uuid('id').primaryKey().defaultRandom(),
  meetingId: uuid('meeting_id')
    .references(() => meetings.id, { onDelete: 'cascade' })
    .notNull(),
  executiveSummary: text('executive_summary'),
  decisions: jsonb('decisions').default([]),
  openQuestions: jsonb('open_questions').default([]),
  topics: jsonb('topics').default([]),
  followUpSuggestions: jsonb('follow_up_suggestions').default([]),
  modelUsed: text('model_used'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
});

// ─── Action Items ───────────────────────────────────────────────────────────

export const actionItems = pgTable('action_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  meetingId: uuid('meeting_id')
    .references(() => meetings.id, { onDelete: 'cascade' })
    .notNull(),
  owner: text('owner'),
  task: text('task').notNull(),
  deadline: date('deadline'),
  status: text('status').default('pending'), // pending | in_progress | done | cancelled
  confidence: real('confidence'),
  originalQuote: text('original_quote'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
});

// ─── Transcript Chunks (pgvector) ───────────────────────────────────────────

export const transcriptChunks = pgTable(
  'transcript_chunks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    meetingId: uuid('meeting_id')
      .references(() => meetings.id, { onDelete: 'cascade' })
      .notNull(),
    chunkText: text('chunk_text'),
    startTime: real('start_time'),
    endTime: real('end_time'),
    embedding: vector('embedding', 768),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  },
  (table) => ({
    embeddingIdx: index('transcript_chunks_embedding_idx').using(
      'ivfflat',
      sql`${table.embedding}::vector(768) vector_cosine_ops`
    ),
  })
);

// ─── Webhook Registrations ──────────────────────────────────────────────────

export const webhookRegistrations = pgTable('webhook_registrations', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name'),
  url: text('url').notNull(),
  events: text('events').array().default([]),
  secret: text('secret'),
  active: boolean('active').default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
});

// ─── Webhook Deliveries ─────────────────────────────────────────────────────

export const webhookDeliveries = pgTable('webhook_deliveries', {
  id: uuid('id').primaryKey().defaultRandom(),
  webhookId: uuid('webhook_id').references(() => webhookRegistrations.id),
  eventType: text('event_type'),
  payload: jsonb('payload'),
  responseStatus: integer('response_status'),
  deliveredAt: timestamp('delivered_at', { withTimezone: true }),
  error: text('error'),
});

// ─── Integrations ───────────────────────────────────────────────────────────

export const integrations = pgTable('integrations', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').unique().notNull(), // 'google_calendar' | 'google_sheets' | 'whatsapp' | 'n8n' | 'greeninvoice'
  enabled: boolean('enabled').default(false),
  config: jsonb('config').default({}), // encrypted at rest
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
});

// ─── Users (for auth) ───────────────────────────────────────────────────────

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').unique().notNull(),
  passwordHash: text('password_hash').notNull(),
  name: text('name'),
  timezone: text('timezone').default('Asia/Jerusalem'),
  language: char('language', { length: 2 }).default('he'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
});

// ─── API Keys ───────────────────────────────────────────────────────────────

export const apiKeys = pgTable('api_keys', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name'),
  keyHash: text('key_hash').notNull(),
  prefix: text('prefix').notNull(), // first 8 chars for identification
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
});

// ─── Type exports ───────────────────────────────────────────────────────────

export type Meeting = typeof meetings.$inferSelect;
export type NewMeeting = typeof meetings.$inferInsert;
export type Transcript = typeof transcripts.$inferSelect;
export type Summary = typeof summaries.$inferSelect;
export type ActionItem = typeof actionItems.$inferSelect;
export type NewActionItem = typeof actionItems.$inferInsert;
export type TranscriptChunk = typeof transcriptChunks.$inferSelect;
export type WebhookRegistration = typeof webhookRegistrations.$inferSelect;
export type WebhookDelivery = typeof webhookDeliveries.$inferSelect;
export type Integration = typeof integrations.$inferSelect;
export type User = typeof users.$inferSelect;
export type ApiKey = typeof apiKeys.$inferSelect;
