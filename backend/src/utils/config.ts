import dotenv from 'dotenv';
dotenv.config();

export const config = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '3001', 10),
  frontendUrl: process.env.FRONTEND_URL || 'https://meet.amitomato.com',

  database: {
    url: process.env.DATABASE_URL || 'postgresql://user:pass@localhost:5432/meetings_db',
  },

  redis: {
    url: process.env.REDIS_URL || 'redis://localhost:6379',
  },

  storage: {
    type: (process.env.STORAGE_TYPE || 'local') as 'local' | 's3',
    path: process.env.STORAGE_PATH || './data/audio',
    s3: {
      endpoint: process.env.S3_ENDPOINT || '',
      bucket: process.env.S3_BUCKET || '',
      accessKey: process.env.S3_ACCESS_KEY || '',
      secretKey: process.env.S3_SECRET_KEY || '',
    },
  },

  google: {
    apiKey: process.env.GOOGLE_API_KEY || '',              // Gemini + Speech-to-Text
    clientId: process.env.GOOGLE_CLIENT_ID || '',          // OAuth2 — Calendar + Sheets
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    redirectUri: process.env.GOOGLE_REDIRECT_URI || '',
    refreshToken: process.env.GOOGLE_REFRESH_TOKEN || '',  // obtained via /integrations/google/auth-url
    sheetsSpreadsheetId: process.env.GOOGLE_SHEETS_SPREADSHEET_ID || '',
  },

  anthropic: {
    apiKey: process.env.ANTHROPIC_API_KEY || '',
  },

  jwt: {
    secret: process.env.JWT_SECRET || 'dev-secret-change-me',
    expiresIn: process.env.JWT_EXPIRES_IN || '15m',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  },

  n8n: {
    baseUrl: process.env.N8N_BASE_URL || '',
    apiKey: process.env.N8N_API_KEY || '',
  },

  encryptionKey: process.env.ENCRYPTION_KEY || '',
} as const;
