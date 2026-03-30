import fs from 'fs/promises';
import path from 'path';
import { config } from '../utils/config.js';
import { logger } from '../utils/logger.js';

// Google Cloud Speech-to-Text V1 REST API — authenticated with API key only.
// No service account or SDK required.
const SPEECH_API_BASE = 'https://speech.googleapis.com/v1';

export interface TranscriptSegment {
  speaker: string;
  start: number;
  end: number;
  text: string;
  confidence: number;
}

export interface TranscriptionResult {
  rawText: string;
  segments: TranscriptSegment[];
  language: string;
  modelUsed: string;
  durationSeconds: number;
}

export async function transcribeAudio(
  audioPath: string,
  language: string = 'he'
): Promise<TranscriptionResult> {
  const stats = await fs.stat(audioPath);
  logger.info('Starting transcription', { audioPath, language, sizeBytes: stats.size });

  const audioBytes = await fs.readFile(audioPath);
  const audioBase64 = audioBytes.toString('base64');
  const encoding = getEncoding(audioPath);
  const languageCode = language === 'he' ? 'he-IL' : 'en-US';

  // Files ≤ 60s → synchronous; longer → long-running async
  if (stats.size <= 10 * 1024 * 1024) {
    return await transcribeSync(audioBase64, encoding, languageCode, language);
  }
  return await transcribeAsync(audioBase64, encoding, languageCode, language);
}

async function transcribeSync(
  audioBase64: string,
  encoding: string,
  languageCode: string,
  language: string
): Promise<TranscriptionResult> {
  const apiKey = config.google.apiKey;
  if (!apiKey) throw new Error('GOOGLE_API_KEY is required for transcription');

  const body = {
    config: {
      encoding,
      languageCode,
      alternativeLanguageCodes: languageCode === 'he-IL' ? ['en-US'] : ['he-IL'],
      enableAutomaticPunctuation: true,
      enableWordTimeOffsets: true,
      enableWordConfidence: true,
      enableSpeakerDiarization: true,
      diarizationSpeakerCount: 4,
      model: 'latest_long',
      useEnhanced: true,
    },
    audio: { content: audioBase64 },
  };

  const response = await fetch(`${SPEECH_API_BASE}/speech:recognize?key=${apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`Speech-to-Text API error: ${response.status} ${err}`);
  }

  const data = (await response.json()) as SpeechRecognizeResponse;
  return buildResult(data.results || [], language);
}

async function transcribeAsync(
  audioBase64: string,
  encoding: string,
  languageCode: string,
  language: string
): Promise<TranscriptionResult> {
  const apiKey = config.google.apiKey;
  if (!apiKey) throw new Error('GOOGLE_API_KEY is required for transcription');

  // Start long-running operation
  const body = {
    config: {
      encoding,
      languageCode,
      alternativeLanguageCodes: languageCode === 'he-IL' ? ['en-US'] : ['he-IL'],
      enableAutomaticPunctuation: true,
      enableWordTimeOffsets: true,
      enableWordConfidence: true,
      enableSpeakerDiarization: true,
      diarizationSpeakerCount: 4,
      model: 'latest_long',
      useEnhanced: true,
    },
    audio: { content: audioBase64 },
  };

  const startResponse = await fetch(
    `${SPEECH_API_BASE}/speech:longrunningrecognize?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }
  );

  if (!startResponse.ok) {
    const err = await startResponse.text();
    throw new Error(`Speech-to-Text long-running start error: ${startResponse.status} ${err}`);
  }

  const operation = (await startResponse.json()) as { name: string };
  logger.info('Long-running transcription started', { operationName: operation.name });

  // Poll until done
  return await pollOperation(operation.name, apiKey, language);
}

async function pollOperation(
  operationName: string,
  apiKey: string,
  language: string,
  maxWaitMs = 10 * 60 * 1000 // 10 minutes
): Promise<TranscriptionResult> {
  const startTime = Date.now();
  const pollInterval = 5000; // 5 seconds

  while (Date.now() - startTime < maxWaitMs) {
    await sleep(pollInterval);

    const response = await fetch(
      `https://speech.googleapis.com/v1/operations/${encodeURIComponent(operationName)}?key=${apiKey}`
    );

    if (!response.ok) {
      const err = await response.text();
      throw new Error(`Speech-to-Text poll error: ${response.status} ${err}`);
    }

    const op = (await response.json()) as LongRunningOperation;

    if (op.error) {
      throw new Error(`Speech-to-Text operation failed: ${op.error.message}`);
    }

    if (op.done && op.response) {
      logger.info('Long-running transcription complete');
      return buildResult(op.response.results || [], language);
    }

    const progress = op.metadata?.progressPercent ?? 0;
    logger.info('Transcription in progress', { progress: `${progress}%` });
  }

  throw new Error('Transcription timed out after 10 minutes');
}

function buildResult(
  results: SpeechResult[],
  language: string
): TranscriptionResult {
  const segments: TranscriptSegment[] = [];
  let rawText = '';
  let maxEndTime = 0;

  for (const result of results) {
    const alternative = result.alternatives?.[0];
    if (!alternative) continue;

    rawText += (alternative.transcript || '') + ' ';
    const words = alternative.words || [];

    if (words.length === 0) {
      segments.push({
        speaker: 'דובר 1',
        start: 0,
        end: 0,
        text: (alternative.transcript || '').trim(),
        confidence: alternative.confidence ?? 0.9,
      });
      continue;
    }

    // Group consecutive words by speaker tag
    let currentSpeaker = words[0].speakerTag ?? 1;
    let segmentWords: string[] = [];
    let segmentStart = timeToSeconds(words[0].startTime);
    let segmentConfidences: number[] = [];

    for (const word of words) {
      const speaker = word.speakerTag ?? 1;
      const wordEnd = timeToSeconds(word.endTime);
      if (wordEnd > maxEndTime) maxEndTime = wordEnd;

      if (speaker !== currentSpeaker && segmentWords.length > 0) {
        segments.push({
          speaker: `דובר ${currentSpeaker}`,
          start: segmentStart,
          end: timeToSeconds(word.startTime),
          text: segmentWords.join(' ').trim(),
          confidence: avg(segmentConfidences),
        });
        segmentWords = [];
        segmentStart = timeToSeconds(word.startTime);
        segmentConfidences = [];
        currentSpeaker = speaker;
      }

      segmentWords.push(word.word || '');
      segmentConfidences.push(word.confidence ?? 0.9);
    }

    if (segmentWords.length > 0) {
      const lastWord = words[words.length - 1];
      segments.push({
        speaker: `דובר ${currentSpeaker}`,
        start: segmentStart,
        end: timeToSeconds(lastWord.endTime),
        text: segmentWords.join(' ').trim(),
        confidence: avg(segmentConfidences),
      });
    }
  }

  return {
    rawText: rawText.trim(),
    segments,
    language,
    modelUsed: 'google-speech-v1-latest_long',
    durationSeconds: Math.round(maxEndTime),
  };
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function timeToSeconds(t?: { seconds?: string | number; nanos?: number } | null): number {
  if (!t) return 0;
  return parseFloat(String(t.seconds || 0)) + (t.nanos || 0) / 1e9;
}

function avg(nums: number[]): number {
  if (nums.length === 0) return 0.9;
  return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getEncoding(filepath: string): string {
  const ext = path.extname(filepath).toLowerCase();
  const map: Record<string, string> = {
    '.wav': 'LINEAR16',
    '.mp3': 'MP3',
    '.webm': 'WEBM_OPUS',
    '.m4a': 'MP3',
    '.mp4': 'MP3',
    '.flac': 'FLAC',
    '.ogg': 'OGG_OPUS',
  };
  return map[ext] || 'ENCODING_UNSPECIFIED';
}

// ─── REST API response types ──────────────────────────────────────────────────

interface WordInfo {
  startTime?: { seconds?: string | number; nanos?: number };
  endTime?: { seconds?: string | number; nanos?: number };
  word?: string;
  confidence?: number;
  speakerTag?: number;
}

interface SpeechAlternative {
  transcript?: string;
  confidence?: number;
  words?: WordInfo[];
}

interface SpeechResult {
  alternatives?: SpeechAlternative[];
}

interface SpeechRecognizeResponse {
  results?: SpeechResult[];
}

interface LongRunningOperation {
  name: string;
  done?: boolean;
  error?: { message: string };
  metadata?: { progressPercent?: number };
  response?: { results?: SpeechResult[] };
}
