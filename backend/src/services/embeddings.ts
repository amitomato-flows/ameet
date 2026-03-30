import { config } from '../utils/config.js';
import { db, pool } from '../db/index.js';
import { logger } from '../utils/logger.js';

const GEMINI_EMBEDDING_MODEL = 'text-embedding-004';
const EMBEDDING_DIMENSIONS = 768;
const CHUNK_SIZE = 500; // tokens (approx chars / 4)
const CHUNK_OVERLAP = 100;

interface TextChunk {
  text: string;
  startTime: number;
  endTime: number;
}

export function chunkTranscript(
  segments: Array<{ start: number; end: number; text: string }>
): TextChunk[] {
  const chunks: TextChunk[] = [];
  let currentChunk = '';
  let chunkStartTime = 0;
  let chunkEndTime = 0;
  let tokenCount = 0;

  for (const segment of segments) {
    const segmentTokens = Math.ceil(segment.text.length / 4);

    if (tokenCount + segmentTokens > CHUNK_SIZE && currentChunk) {
      chunks.push({
        text: currentChunk.trim(),
        startTime: chunkStartTime,
        endTime: chunkEndTime,
      });

      // Overlap: keep last portion
      const words = currentChunk.split(' ');
      const overlapWords = words.slice(-Math.ceil(CHUNK_OVERLAP / 2));
      currentChunk = overlapWords.join(' ') + ' ';
      tokenCount = Math.ceil(currentChunk.length / 4);
      chunkStartTime = segment.start;
    }

    if (!currentChunk) {
      chunkStartTime = segment.start;
    }

    currentChunk += segment.text + ' ';
    chunkEndTime = segment.end;
    tokenCount += segmentTokens;
  }

  if (currentChunk.trim()) {
    chunks.push({
      text: currentChunk.trim(),
      startTime: chunkStartTime,
      endTime: chunkEndTime,
    });
  }

  return chunks;
}

export async function generateEmbedding(text: string): Promise<number[]> {
  // Use Gemini API for embeddings via REST (no dedicated SDK needed)
  const apiKey = config.google.apiKey;
  if (!apiKey) throw new Error('GOOGLE_API_KEY is required for embeddings');

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_EMBEDDING_MODEL}:embedContent?key=${apiKey}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: `models/${GEMINI_EMBEDDING_MODEL}`,
      content: { parts: [{ text }] },
      taskType: 'RETRIEVAL_DOCUMENT',
    }),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`Gemini embedding API error: ${response.status} ${err}`);
  }

  const data = (await response.json()) as { embedding: { values: number[] } };
  return data.embedding.values;
}

async function generateQueryEmbedding(text: string): Promise<number[]> {
  const apiKey = config.google.apiKey;
  if (!apiKey) throw new Error('GOOGLE_API_KEY is required for embeddings');

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_EMBEDDING_MODEL}:embedContent?key=${apiKey}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: `models/${GEMINI_EMBEDDING_MODEL}`,
      content: { parts: [{ text }] },
      taskType: 'RETRIEVAL_QUERY',
    }),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`Gemini embedding API error: ${response.status} ${err}`);
  }

  const data = (await response.json()) as { embedding: { values: number[] } };
  return data.embedding.values;
}

export async function indexTranscript(
  meetingId: string,
  segments: Array<{ start: number; end: number; text: string }>
): Promise<void> {
  const chunks = chunkTranscript(segments);
  logger.info('Indexing transcript chunks', { meetingId, chunkCount: chunks.length });

  for (const chunk of chunks) {
    const embedding = await generateEmbedding(chunk.text);
    const client = await pool.connect();
    try {
      await client.query(
        `INSERT INTO transcript_chunks (meeting_id, chunk_text, start_time, end_time, embedding)
         VALUES ($1, $2, $3, $4, $5::vector)`,
        [meetingId, chunk.text, chunk.startTime, chunk.endTime, `[${embedding.join(',')}]`]
      );
    } finally {
      client.release();
    }
  }

  logger.info('Transcript indexed', { meetingId, chunkCount: chunks.length });
}

export interface SearchResult {
  meetingId: string;
  chunkText: string;
  startTime: number;
  endTime: number;
  similarity: number;
}

export async function semanticSearch(
  query: string,
  options: { meetingId?: string; limit?: number; threshold?: number } = {}
): Promise<SearchResult[]> {
  const { meetingId, limit = 10, threshold = 0.75 } = options;
  const queryEmbedding = await generateQueryEmbedding(query);

  const client = await pool.connect();
  try {
    let queryStr = `
      SELECT
        meeting_id,
        chunk_text,
        start_time,
        end_time,
        1 - (embedding <=> $1::vector) as similarity
      FROM transcript_chunks
      WHERE 1 - (embedding <=> $1::vector) >= $2
    `;
    const params: (string | number)[] = [`[${queryEmbedding.join(',')}]`, threshold];

    if (meetingId) {
      queryStr += ` AND meeting_id = $3`;
      params.push(meetingId);
    }

    queryStr += ` ORDER BY similarity DESC LIMIT $${params.length + 1}`;
    params.push(limit);

    const result = await client.query(queryStr, params);

    return result.rows.map((row) => ({
      meetingId: row.meeting_id,
      chunkText: row.chunk_text,
      startTime: row.start_time,
      endTime: row.end_time,
      similarity: parseFloat(row.similarity),
    }));
  } finally {
    client.release();
  }
}
