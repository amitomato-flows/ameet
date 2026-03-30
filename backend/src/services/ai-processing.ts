import Anthropic from '@anthropic-ai/sdk';
import { config } from '../utils/config.js';
import { logger } from '../utils/logger.js';

const anthropic = new Anthropic({ apiKey: config.anthropic.apiKey });
const MODEL = 'claude-sonnet-4-20250514';

interface MeetingSummaryResult {
  executiveSummary: string;
  decisions: string[];
  openQuestions: string[];
  sentiment: string;
}

interface ActionItemResult {
  owner: string;
  task: string;
  deadlineMentioned: string | null;
  confidence: number;
  originalQuote: string;
}

interface TopicSegment {
  title: string;
  startTime: number;
  endTime: number;
  briefSummary: string;
}

interface FollowUpSuggestion {
  type: 'calendar_event' | 'whatsapp_message' | 'invoice_trigger';
  title: string;
  description: string;
  participants?: string[];
  suggestedDate?: string;
  phone?: string;
  message?: string;
  clientName?: string;
  relevantQuote?: string;
}

async function callClaude(systemPrompt: string, userContent: string): Promise<string> {
  try {
    const response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 4096,
      system: systemPrompt,
      messages: [{ role: 'user', content: userContent }],
    });

    const textBlock = response.content.find((block) => block.type === 'text');
    return textBlock ? textBlock.text : '';
  } catch (error) {
    logger.error('Claude API error', { error: (error as Error).message });
    throw error;
  }
}

function parseJSON<T>(text: string): T {
  // Extract JSON from markdown code blocks if present
  const jsonMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const jsonStr = jsonMatch ? jsonMatch[1].trim() : text.trim();
  return JSON.parse(jsonStr) as T;
}

export async function generateSummary(
  transcript: string,
  language: string
): Promise<MeetingSummaryResult> {
  const langInstruction = language === 'he'
    ? 'ענה בעברית. השתמש בסימני פיסוק של עברית מימין לשמאל. השתמש בגרשיים עבריות (״ ו-׳).'
    : 'Respond in the same language as the meeting transcript.';

  const result = await callClaude(
    `You are an AI meeting assistant. ${langInstruction}
Analyze the meeting transcript and produce a structured summary.
Return ONLY valid JSON with no additional text.`,
    `Analyze this meeting transcript and return JSON:
{
  "executiveSummary": "3-5 sentence executive summary",
  "decisions": ["decision 1", "decision 2"],
  "openQuestions": ["question 1", "question 2"],
  "sentiment": "brief tone/sentiment description"
}

Transcript:
${transcript}`
  );

  return parseJSON<MeetingSummaryResult>(result);
}

export async function extractActionItems(
  transcript: string,
  language: string
): Promise<ActionItemResult[]> {
  const langInstruction = language === 'he'
    ? 'ענה בעברית. השתמש בסימני פיסוק של עברית מימין לשמאל.'
    : 'Respond in the same language as the meeting transcript.';

  const result = await callClaude(
    `You are an AI meeting assistant that extracts action items. ${langInstruction}
Extract every commitment, task, or follow-up mentioned in the meeting.
If no deadline is stated, use null — never invent one.
Return ONLY valid JSON array with no additional text.`,
    `Extract action items from this transcript. Return JSON array:
[{
  "owner": "person name",
  "task": "task description",
  "deadlineMentioned": "date string or null",
  "confidence": 0.0-1.0,
  "originalQuote": "exact quote from transcript"
}]

Transcript:
${transcript}`
  );

  return parseJSON<ActionItemResult[]>(result);
}

export async function segmentTopics(
  transcript: string,
  segments: Array<{ start: number; end: number; text: string }>,
  language: string
): Promise<TopicSegment[]> {
  const langInstruction = language === 'he'
    ? 'ענה בעברית.'
    : 'Respond in the same language as the meeting transcript.';

  const segmentedTranscript = segments
    .map((s) => `[${formatTime(s.start)}] ${s.text}`)
    .join('\n');

  const result = await callClaude(
    `You are an AI meeting assistant that identifies topics. ${langInstruction}
Identify 3-8 major topic blocks in the meeting.
Return ONLY valid JSON array with no additional text.`,
    `Identify topics in this timestamped transcript. Return JSON array:
[{
  "title": "topic title",
  "startTime": seconds_float,
  "endTime": seconds_float,
  "briefSummary": "1-2 sentence summary"
}]

Transcript:
${segmentedTranscript}`
  );

  return parseJSON<TopicSegment[]>(result);
}

export async function generateFollowUps(
  transcript: string,
  summary: string,
  actionItems: ActionItemResult[],
  language: string,
  billingKeywords: string[] = ['חשבונית', 'תשלום', 'עלות', 'מחיר', 'הצעת מחיר']
): Promise<FollowUpSuggestion[]> {
  const langInstruction = language === 'he'
    ? 'ענה בעברית.'
    : 'Respond in the same language as the meeting transcript.';

  const result = await callClaude(
    `You are an AI meeting assistant that suggests follow-up actions. ${langInstruction}
Based on the meeting summary and action items, suggest:
1. Calendar events to create (for follow-up meetings, deadlines)
2. WhatsApp messages to send to participants (short summary)
3. Invoice triggers if billing keywords are detected: ${billingKeywords.join(', ')}
Return ONLY valid JSON array with no additional text.`,
    `Meeting summary: ${summary}

Action items: ${JSON.stringify(actionItems)}

Suggest follow-ups as JSON array:
[{
  "type": "calendar_event" | "whatsapp_message" | "invoice_trigger",
  "title": "suggestion title",
  "description": "details",
  "participants": ["name"],
  "suggestedDate": "ISO date or null",
  "phone": "phone or null",
  "message": "whatsapp message text or null",
  "clientName": "client name or null",
  "relevantQuote": "quote or null"
}]

Full transcript for context:
${transcript.substring(0, 3000)}`
  );

  return parseJSON<FollowUpSuggestion[]>(result);
}

function formatTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export type { MeetingSummaryResult, ActionItemResult, TopicSegment, FollowUpSuggestion };
