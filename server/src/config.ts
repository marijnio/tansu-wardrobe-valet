import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Works identically from server/src/ and server/dist/
export const REPO_ROOT = path.resolve(__dirname, '..', '..');

const envPath = path.join(REPO_ROOT, '.env');
if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile(envPath);
  } catch (err) {
    console.warn('[tansu] Failed to load .env file:', err);
  }
}

export type AuthMode = 'none' | 'password';
export type LlmProvider =
  | 'openai'
  | 'gemini'
  | 'anthropic'
  | 'ollama'
  | 'openai-compatible';

function parseAuthMode(raw: string | undefined): AuthMode {
  return raw === 'password' ? 'password' : 'none';
}

function parseLlmProvider(raw: string | undefined): LlmProvider {
  const val = (raw ?? 'openai').trim().toLowerCase();
  if (
    val === 'openai' ||
    val === 'gemini' ||
    val === 'anthropic' ||
    val === 'ollama' ||
    val === 'openai-compatible'
  ) {
    return val;
  }
  return 'openai';
}

function parseClampedInt(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function parseCommaSeparatedList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

const dataDir = path.resolve(
  process.env.DATA_DIR || path.join(REPO_ROOT, 'data')
);

export const config = {
  port: Number(process.env.PORT || 3001),
  dataDir,
  uploadsDir: path.join(dataDir, 'uploads'),
  customValetsDir: path.join(dataDir, 'valets'),
  dbPath: path.join(dataDir, 'tansu.db'),
  trustProxy: process.env.TRUST_PROXY !== 'false',
  imageMaxEdge: parseClampedInt(process.env.IMAGE_MAX_EDGE, 2048, 1024, 4096),
  imageQuality: parseClampedInt(process.env.IMAGE_QUALITY, 88, 60, 95),
  authMode: parseAuthMode(process.env.AUTH_MODE),
  appPassword: process.env.APP_PASSWORD || '',
  sessionSecret: process.env.SESSION_SECRET || '',
  llmProvider: parseLlmProvider(process.env.LLM_PROVIDER),
  llmApiKey: (process.env.LLM_API_KEY || '').trim(),
  llmModel: (process.env.LLM_MODEL || '').trim(),
  llmModels: parseCommaSeparatedList(process.env.LLM_MODELS),
  llmBaseUrl: (process.env.LLM_BASE_URL || '').trim(),
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  geminiBaseUrl: (process.env.GEMINI_BASE_URL || '').trim(),
  valetsConfigPath: path.resolve(
    process.env.VALETS_CONFIG_PATH || path.join(REPO_ROOT, 'config', 'valets.json')
  ),
  clientDistDir: path.join(REPO_ROOT, 'client', 'dist'),
  clientPublicAssetsDir: path.join(REPO_ROOT, 'client', 'public', 'assets'),
};

export function ensureDataDirectories(): void {
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.mkdirSync(config.uploadsDir, { recursive: true });
  fs.mkdirSync(config.customValetsDir, { recursive: true });
}
