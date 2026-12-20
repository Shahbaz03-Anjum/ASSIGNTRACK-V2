import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
try {
  process.loadEnvFile(path.join(serverDir, '..', '.env'));
} catch {
  // .env is optional; real environment variables always win.
}

const env = process.env;
const PLACEHOLDER_SECRET = 'replace-with-a-long-random-secret';

export const isProduction = env.NODE_ENV === 'production';
export const PORT = Number(env.PORT || 5000);
export const FRONTEND_URL = (env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');
export const COLLEGE_DOMAIN = 'aiktc.ac.in';
export const dataDir = env.DATA_DIR ? path.resolve(env.DATA_DIR) : path.join(serverDir, 'data');
export const uploadDir = env.UPLOAD_DIR ? path.resolve(env.UPLOAD_DIR) : path.join(serverDir, 'uploads');
export const mongoUri = (env.MONGODB_URI || '').trim();
export const mongoDbName = env.MONGODB_DB || 'assigntrack';
export const dbFile = path.join(dataDir, 'assigntrack.json');
export const allowDevResetToken = env.ALLOW_DEV_RESET_TOKEN === 'true' && !isProduction;
export const loginMaxAttempts = Number(env.LOGIN_MAX_ATTEMPTS || 8);

fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(uploadDir, { recursive: true });

export const corsOrigins = [
  FRONTEND_URL,
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  ...(env.CORS_ORIGINS || '').split(',').map((item) => item.trim().replace(/\/$/, '')).filter(Boolean),
];

function resolveJwtSecret() {
  const configured = env.JWT_SECRET && env.JWT_SECRET !== PLACEHOLDER_SECRET ? env.JWT_SECRET : '';
  if (isProduction) {
    if (configured.length < 32) throw new Error('JWT_SECRET must be set to a random value of at least 32 characters when NODE_ENV=production.');
    return configured;
  }
  if (configured) return configured;
  // Development: generate a random secret once and keep it beside the data so sessions survive restarts.
  const secretFile = path.join(dataDir, '.jwt-secret');
  try {
    const existing = fs.readFileSync(secretFile, 'utf8').trim();
    if (existing.length >= 32) return existing;
  } catch {
    // fall through and create one
  }
  const generated = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(secretFile, generated, { mode: 0o600 });
  console.warn('[security] JWT_SECRET is not set. A random development secret was generated in server/data/.jwt-secret.');
  return generated;
}

export const JWT_SECRET = resolveJwtSecret();

export const googleConfig = () => ({
  clientId: env.GOOGLE_CLIENT_ID || '',
  clientSecret: env.GOOGLE_CLIENT_SECRET || '',
  redirectUri: env.GOOGLE_REDIRECT_URI || '',
});
export const googleConfigured = () => Boolean(googleConfig().clientId && googleConfig().clientSecret);
