/**
 * Google Sheets integration — uses OAuth2 with a stored refresh token.
 * No service account or JSON key file required.
 *
 * One-time setup:
 *   1. GET /api/v1/integrations/google/auth-url  → visit the URL in your browser
 *   2. Google redirects to /api/v1/integrations/google/callback?code=...
 *   3. The refresh token is saved to the GOOGLE_REFRESH_TOKEN env var (or DB)
 */
import { google, sheets_v4 } from 'googleapis';
import { config } from '../utils/config.js';
import { logger } from '../utils/logger.js';

function getOAuth2Client() {
  const client = new google.auth.OAuth2(
    config.google.clientId,
    config.google.clientSecret,
    config.google.redirectUri
  );

  if (config.google.refreshToken) {
    client.setCredentials({ refresh_token: config.google.refreshToken });
  }

  return client;
}

function getSheetsClient(): sheets_v4.Sheets {
  return google.sheets({ version: 'v4', auth: getOAuth2Client() });
}

const SPREADSHEET_ID = config.google.sheetsSpreadsheetId;
const MEETINGS_SHEET = 'Meetings';
const ACTION_ITEMS_SHEET = 'Action Items';

export interface MeetingRow {
  id: string;
  title: string;
  date: string;
  duration: string;
  language: string;
  participantCount: number;
  actionItemCount: number;
  summary: string;
  status: string;
}

export interface ActionItemRow {
  id: string;
  meetingTitle: string;
  task: string;
  owner: string;
  deadline: string;
  status: string;
}

export async function ensureSheetsExist(): Promise<void> {
  if (!SPREADSHEET_ID) return;
  const sheets = getSheetsClient();

  try {
    const spreadsheet = await sheets.spreadsheets.get({ spreadsheetId: SPREADSHEET_ID });
    const existing = spreadsheet.data.sheets?.map((s) => s.properties?.title) || [];

    const toCreate = [MEETINGS_SHEET, ACTION_ITEMS_SHEET].filter((n) => !existing.includes(n));
    if (toCreate.length > 0) {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: {
          requests: toCreate.map((title) => ({ addSheet: { properties: { title } } })),
        },
      });
    }

    if (!existing.includes(MEETINGS_SHEET)) {
      await sheets.spreadsheets.values.update({
        spreadsheetId: SPREADSHEET_ID,
        range: `${MEETINGS_SHEET}!A1`,
        valueInputOption: 'RAW',
        requestBody: {
          values: [['מזהה', 'כותרת', 'תאריך', 'משך', 'שפה', 'משתתפים', 'משימות', 'סיכום', 'סטטוס']],
        },
      });
    }

    if (!existing.includes(ACTION_ITEMS_SHEET)) {
      await sheets.spreadsheets.values.update({
        spreadsheetId: SPREADSHEET_ID,
        range: `${ACTION_ITEMS_SHEET}!A1`,
        valueInputOption: 'RAW',
        requestBody: {
          values: [['מזהה', 'פגישה', 'משימה', 'אחראי', 'דדליין', 'סטטוס']],
        },
      });
    }

    logger.info('Google Sheets initialized', { spreadsheetId: SPREADSHEET_ID });
  } catch (error) {
    logger.error('Failed to initialize Google Sheets', { error: (error as Error).message });
    throw error;
  }
}

export async function syncMeetingToSheets(meeting: MeetingRow): Promise<void> {
  if (!SPREADSHEET_ID || !config.google.refreshToken) return;
  const sheets = getSheetsClient();

  const row = [
    meeting.id, meeting.title, meeting.date, meeting.duration,
    meeting.language, String(meeting.participantCount),
    String(meeting.actionItemCount), meeting.summary, meeting.status,
  ];

  const existingRow = await findRowById(sheets, MEETINGS_SHEET, meeting.id);
  if (existingRow !== null) {
    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: `${MEETINGS_SHEET}!A${existingRow}`,
      valueInputOption: 'RAW',
      requestBody: { values: [row] },
    });
  } else {
    await sheets.spreadsheets.values.append({
      spreadsheetId: SPREADSHEET_ID,
      range: `${MEETINGS_SHEET}!A:I`,
      valueInputOption: 'RAW',
      insertDataOption: 'INSERT_ROWS',
      requestBody: { values: [row] },
    });
  }
}

export async function syncActionItemsToSheets(items: ActionItemRow[]): Promise<void> {
  if (!SPREADSHEET_ID || !config.google.refreshToken) return;
  const sheets = getSheetsClient();

  for (const item of items) {
    const row = [item.id, item.meetingTitle, item.task, item.owner, item.deadline, item.status];
    const existingRow = await findRowById(sheets, ACTION_ITEMS_SHEET, item.id);
    if (existingRow !== null) {
      await sheets.spreadsheets.values.update({
        spreadsheetId: SPREADSHEET_ID,
        range: `${ACTION_ITEMS_SHEET}!A${existingRow}`,
        valueInputOption: 'RAW',
        requestBody: { values: [row] },
      });
    } else {
      await sheets.spreadsheets.values.append({
        spreadsheetId: SPREADSHEET_ID,
        range: `${ACTION_ITEMS_SHEET}!A:F`,
        valueInputOption: 'RAW',
        insertDataOption: 'INSERT_ROWS',
        requestBody: { values: [row] },
      });
    }
  }
}

export async function testSheetsConnection(): Promise<{ ok: boolean; title?: string }> {
  if (!SPREADSHEET_ID) return { ok: false };
  try {
    const sheets = getSheetsClient();
    const res = await sheets.spreadsheets.get({ spreadsheetId: SPREADSHEET_ID });
    return { ok: true, title: res.data.properties?.title || '' };
  } catch (error) {
    logger.error('Sheets connection test failed', { error: (error as Error).message });
    return { ok: false };
  }
}

async function findRowById(
  sheets: sheets_v4.Sheets,
  sheetName: string,
  id: string
): Promise<number | null> {
  try {
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: `${sheetName}!A:A`,
    });
    const values = res.data.values || [];
    for (let i = 0; i < values.length; i++) {
      if (values[i][0] === id) return i + 1;
    }
  } catch { /* sheet may not exist yet */ }
  return null;
}

/** Generate the OAuth consent URL for first-time authorization */
export function getAuthUrl(): string {
  const client = new google.auth.OAuth2(
    config.google.clientId,
    config.google.clientSecret,
    config.google.redirectUri
  );
  return client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: [
      'https://www.googleapis.com/auth/spreadsheets',
      'https://www.googleapis.com/auth/calendar',
    ],
  });
}

/** Exchange an authorization code for tokens; returns the refresh token to store in .env */
export async function exchangeCodeForTokens(
  code: string
): Promise<{ refreshToken: string; accessToken: string }> {
  const client = new google.auth.OAuth2(
    config.google.clientId,
    config.google.clientSecret,
    config.google.redirectUri
  );
  const { tokens } = await client.getToken(code);
  if (!tokens.refresh_token) throw new Error('No refresh token returned — ensure prompt=consent was set');
  return { refreshToken: tokens.refresh_token, accessToken: tokens.access_token || '' };
}
