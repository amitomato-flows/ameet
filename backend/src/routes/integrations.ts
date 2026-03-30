import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { db } from '../db/index.js';
import { integrations } from '../db/schema.js';
import { eq } from 'drizzle-orm';
import { authMiddleware } from '../middleware/auth.js';
import { encrypt, decrypt } from '../utils/encryption.js';
import { config } from '../utils/config.js';
import { logger } from '../utils/logger.js';
import {
  testSheetsConnection,
  ensureSheetsExist,
  getAuthUrl,
  exchangeCodeForTokens,
} from '../integrations/google-sheets.js';

const configureSchema = z.object({
  config: z.record(z.unknown()),
  enabled: z.boolean().default(true),
});

export async function integrationsRoutes(app: FastifyInstance): Promise<void> {
  // Google OAuth callback must be public — Google redirects here with no JWT
  app.get(
    '/google/callback',
    async (request: FastifyRequest<{ Querystring: { code?: string; error?: string } }>, reply: FastifyReply) => {
      const { code, error } = request.query;
      if (error || !code) {
        return reply.status(400).send({ data: null, error: error || 'לא התקבל קוד הרשאה', meta: null });
      }
      try {
        const tokens = await exchangeCodeForTokens(code);
        return reply.type('text/html').send(`
          <html dir="rtl" lang="he">
          <body style="font-family:sans-serif;max-width:600px;margin:40px auto;direction:rtl">
            <h2>✅ Google מחובר בהצלחה</h2>
            <p>העתק את ה-Refresh Token הבא והוסף אותו להגדרות הסביבה (Environment Variables) ב-Coolify:</p>
            <pre style="background:#f0f0f0;padding:16px;border-radius:8px;word-break:break-all;direction:ltr">${tokens.refreshToken}</pre>
            <p><strong>שם המשתנה:</strong> <code>GOOGLE_REFRESH_TOKEN</code></p>
            <hr/>
            <p style="color:#888;font-size:0.85em">לאחר הוספת הטוקן, הפעל מחדש את השירות ב-Coolify.</p>
          </body></html>
        `);
      } catch (err) {
        logger.error('OAuth token exchange failed', { error: (err as Error).message });
        return reply.status(500).send({ data: null, error: (err as Error).message, meta: null });
      }
    }
  );

  // All other integration routes require authentication
  app.addHook('preHandler', authMiddleware);

  // List integrations
  app.get('/', async () => {
    const items = await db.select().from(integrations);

    // Mask sensitive config values
    const masked = items.map((item) => ({
      ...item,
      config: maskConfig(item.config as Record<string, unknown>),
    }));

    return { data: masked, error: null, meta: null };
  });

  // Configure integration
  app.post('/:name/configure', async (request: FastifyRequest<{ Params: { name: string } }>, reply: FastifyReply) => {
    const { name } = request.params;
    const body = configureSchema.parse(request.body);

    // Encrypt sensitive config
    const encryptedConfig = config.encryptionKey
      ? { encrypted: encrypt(JSON.stringify(body.config)) }
      : body.config;

    const existing = await db.select().from(integrations).where(eq(integrations.name, name));

    if (existing.length > 0) {
      const [updated] = await db
        .update(integrations)
        .set({ config: encryptedConfig, enabled: body.enabled })
        .where(eq(integrations.name, name))
        .returning();
      return { data: { ...updated, config: maskConfig(body.config) }, error: null, meta: null };
    }

    const [created] = await db
      .insert(integrations)
      .values({ name, config: encryptedConfig, enabled: body.enabled })
      .returning();

    return reply.status(201).send({
      data: { ...created, config: maskConfig(body.config) },
      error: null,
      meta: null,
    });
  });

  // Test integration
  app.post('/:name/test', async (request: FastifyRequest<{ Params: { name: string } }>, reply: FastifyReply) => {
    const { name } = request.params;

    const [integration] = await db.select().from(integrations).where(eq(integrations.name, name));
    if (!integration || !integration.enabled) {
      return reply.status(400).send({ data: null, error: 'אינטגרציה לא מוגדרת או לא פעילה', meta: null });
    }

    try {
      const integrationConfig = getDecryptedConfig(integration.config as Record<string, unknown>);

      switch (name) {
        case 'n8n': {
          const url = (integrationConfig as { base_url?: string }).base_url || config.n8n.baseUrl;
          const response = await fetch(`${url}/api/v1/workflows`, {
            headers: { 'X-N8N-API-KEY': (integrationConfig as { api_key?: string }).api_key || config.n8n.apiKey },
            signal: AbortSignal.timeout(5000),
          });
          return { data: { status: response.status, ok: response.ok }, error: null, meta: null };
        }
        case 'google_sheets': {
          const result = await testSheetsConnection();
          return { data: { ok: result.ok, title: result.title }, error: null, meta: null };
        }
        default:
          return { data: { message: 'בדיקת חיבור לא נתמכת עבור אינטגרציה זו' }, error: null, meta: null };
      }
    } catch (err) {
      return reply.status(500).send({ data: null, error: (err as Error).message, meta: null });
    }
  });

  // Disable integration
  app.delete('/:name/disable', async (request: FastifyRequest<{ Params: { name: string } }>, reply: FastifyReply) => {
    const { name } = request.params;
    await db
      .update(integrations)
      .set({ enabled: false })
      .where(eq(integrations.name, name));
    return { data: null, error: null, meta: { message: 'אינטגרציה בוטלה' } };
  });

  // N8N trigger
  app.post('/n8n/trigger', async (request: FastifyRequest, reply: FastifyReply) => {
    const { workflowId, data: payload } = request.body as { workflowId: string; data?: Record<string, unknown> };

    const n8nUrl = config.n8n.baseUrl;
    if (!n8nUrl) {
      return reply.status(400).send({ data: null, error: 'N8N לא מוגדר', meta: null });
    }

    try {
      const response = await fetch(`${n8nUrl}/api/v1/workflows/${workflowId}/activate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-N8N-API-KEY': config.n8n.apiKey,
        },
        body: JSON.stringify({
          source: 'ameet',
          version: '1',
          data: payload,
        }),
      });

      return { data: { status: response.status }, error: null, meta: null };
    } catch (err) {
      return reply.status(500).send({ data: null, error: (err as Error).message, meta: null });
    }
  });

  // Google Calendar events
  app.post('/google_calendar/events', async (request: FastifyRequest, reply: FastifyReply) => {
    const eventData = request.body as { title: string; date: string; participants: string[]; description: string };

    // This would use the Google Calendar API with stored OAuth tokens
    // For now, return a stub indicating the integration point
    logger.info('Google Calendar event creation requested', { eventData });

    return {
      data: { message: 'אירוע ייווצר דרך Google Calendar API', event: eventData },
      error: null,
      meta: { note: 'נדרש אישור OAuth של Google Calendar' },
    };
  });

  // Google Sheets — initialize sheets structure
  app.post('/google_sheets/setup', async (_request: FastifyRequest, reply: FastifyReply) => {
    try {
      await ensureSheetsExist();
      return { data: { message: 'Google Sheets מוכן — גיליונות נוצרו' }, error: null, meta: null };
    } catch (err) {
      return reply.status(500).send({ data: null, error: (err as Error).message, meta: null });
    }
  });

  // Google Sheets — test connection
  app.post('/google_sheets/test', async (_request: FastifyRequest, reply: FastifyReply) => {
    const result = await testSheetsConnection();
    if (result.ok) {
      return { data: { ok: true, spreadsheetTitle: result.title }, error: null, meta: null };
    }
    return reply.status(400).send({ data: null, error: 'לא ניתן להתחבר ל-Google Sheets', meta: null });
  });

  // Step 1 (authenticated): Get the Google consent URL — open in browser once
  app.get('/google/auth-url', async () => {
    const url = getAuthUrl();
    return { data: { url }, error: null, meta: { note: 'פתח URL זה בדפדפן לאישור הרשאות Google' } };
  });
}

function maskConfig(conf: Record<string, unknown>): Record<string, unknown> {
  const masked: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(conf)) {
    if (key === 'encrypted') {
      masked[key] = '••••••••';
    } else if (typeof value === 'string' && (key.includes('key') || key.includes('secret') || key.includes('token') || key.includes('password'))) {
      masked[key] = value.substring(0, 4) + '••••••••';
    } else {
      masked[key] = value;
    }
  }
  return masked;
}

function getDecryptedConfig(conf: Record<string, unknown>): Record<string, unknown> {
  if (conf.encrypted && typeof conf.encrypted === 'string') {
    try {
      return JSON.parse(decrypt(conf.encrypted as string)) as Record<string, unknown>;
    } catch {
      return conf;
    }
  }
  return conf;
}
