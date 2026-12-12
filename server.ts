import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  computeCrossSubjectCandidates,
  runHybridConflictResolver,
} from './src/utils/conflictResolver.ts';
import type { SolverModuleInput } from './src/utils/conflictResolver.ts';
import type { AiProposedConflictEdge, ConflictRelation, Difficulty, OverlapSolverConfig } from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const GEMINI_MODEL = process.env.GEMINI_MODEL?.trim() || 'gemini-4-hydrogen';
const GEMINI_EMBEDDING_MODEL = 'gemini-embedding-2';

const ALLOWED_UPLOAD_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

const LANGUAGE_INSTRUCTIONS: Record<string, string> = {
  english: 'Write clearly in natural, concise Indian-university English.',
  hinglish:
    'Write explanations, intuition, takeaways, analogy, exam traps, cram sheet bullets, and quiz explanations in warm, crisp Hinglish (conversational Hindi written in Roman Latin script, as Indian engineering students actually study with friends). Keep ALL technical terms, algorithm names, variable names, code identifiers, and mathematical formulas strictly in English.',
  hindi:
    'Write explanations, intuition, takeaways, analogy, exam traps, cram sheet bullets, and quiz explanations in clean, simple Hindi (Devanagari script). Keep ALL technical terms, algorithm names, variable names, code identifiers, and mathematical formulas strictly in English (e.g., "Binary Search Tree", "O(log n)", "Eigenvalue", "TLB hit ratio").',
  kannada:
    'Write explanations, intuition, takeaways, analogy, exam traps, cram sheet bullets, and quiz explanations in clean, simple Kannada script suitable for Karnataka/VTU engineering students. Keep ALL technical terms, algorithm names, variable names, code identifiers, and mathematical formulas strictly in English (e.g., "Binary Search Tree", "O(log n)", "Eigenvalue", "TLB hit ratio").',
};

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getStatusCode(err: unknown): number {
  if (typeof err === 'object' && err !== null) {
    const maybe = err as {
      status?: unknown;
      code?: unknown;
      error?: { code?: unknown; status?: unknown };
    };
    if (typeof maybe.status === 'number') return maybe.status;
    if (typeof maybe.code === 'number') return maybe.code;
    if (typeof maybe.error?.code === 'number') return maybe.error.code;
    if (typeof maybe.error?.status === 'number') return maybe.error.status;
  }
  const msg = getErrorMessage(err);
  if (/\b429\b|RESOURCE_EXHAUSTED/i.test(msg)) return 429;
  if (/\b503\b|UNAVAILABLE/i.test(msg)) return 503;
  if (/\b504\b|DEADLINE_EXCEEDED/i.test(msg)) return 504;
  if (/\b403\b|PERMISSION_DENIED/i.test(msg)) return 403;
  if (/\b404\b|NOT_FOUND/i.test(msg)) return 404;
  return 500;
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  return 'Unexpected error contacting AI service.';
}

function parseGeminiJson<T>(raw: string | undefined, fallback?: T): T {
  const initial = (raw ?? '').trim();
  if (!initial) {
    if (fallback !== undefined) return fallback;
    throw new SyntaxError('Empty JSON response');
  }
  const unfenced = initial
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(unfenced) as T;
  } catch {
    const firstObj = unfenced.indexOf('{');
    const firstArr = unfenced.indexOf('[');
    const useArray = firstArr !== -1 && (firstObj === -1 || firstArr < firstObj);
    const start = useArray ? firstArr : firstObj;
    const end = useArray ? unfenced.lastIndexOf(']') : unfenced.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(unfenced.slice(start, end + 1)) as T;
    }
    if (fallback !== undefined) return fallback;
    throw new SyntaxError('Malformed JSON response');
  }
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const status = getStatusCode(err);
      const retryable = status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
      if (!retryable || attempt === maxAttempts) {
        throw err;
      }
      const delayMs = Math.round(800 * Math.pow(2.2, attempt - 1) + Math.random() * 250);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

function handleGeminiError(res: Response, err: unknown) {
  const status = getStatusCode(err);
  const raw = getErrorMessage(err);

  if (status === 400 && /API_KEY_INVALID|API key not valid/i.test(raw)) {
    return res.status(400).json({
      code: 'INVALID_KEY',
      error: 'The configured Gemini API key was rejected. Check Settings > Secrets.',
    });
  }
  if (status === 403 || /PERMISSION_DENIED/i.test(raw)) {
    return res.status(403).json({
      code: 'INVALID_KEY',
      error: 'Permission denied by Gemini API. Check your key in Settings > Secrets.',
    });
  }
  if (status === 429 || /RESOURCE_EXHAUSTED/i.test(raw)) {
    return res.status(429).json({
      code: 'RATE_LIMIT',
      error: 'Gemini API rate limit reached. Wait a moment and retry, or use the offline option.',
    });
  }
  if (status === 404 || /NOT_FOUND/i.test(raw)) {
    return res.status(502).json({
      code: 'MODEL_ERROR',
      error: 'The configured AI model could not be reached right now. Retry or use the offline option.',
    });
  }

  return res.status(502).json({
    code: 'UPSTREAM_ERROR',
    error: 'Could not reach Gemini right now. Please try again or use the offline option.',
  });
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function roundHalf(n: number): number {
  return Math.max(0.5, Math.round(n * 2) / 2);
}

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '12mb' }));

// ============================================================================
// OTP Authentication (Phone + OTP, Email + OTP, and Instant Guest Demo)
// ============================================================================
const rawSessionSecret = process.env.SESSION_SECRET?.trim();
const AUTH_HMAC_KEY: Buffer =
  rawSessionSecret && rawSessionSecret.length >= 16
    ? Buffer.from(rawSessionSecret, 'utf8')
    : crypto.randomBytes(32);

const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_COOLDOWN_MS = 30 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_IP_WINDOW_MS = 10 * 60 * 1000;
const OTP_IP_MAX_REQUESTS = 20;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const AUTH_MAP_MAX_ENTRIES = 2000;

interface OtpChallengeRecord {
  channel: 'phone' | 'email';
  method: 'phone_otp' | 'email_otp';
  mode: 'live' | 'sandbox';
  maskedIdentifier: string;
  countryCode?: string;
  otpDigest: Buffer;
  attempts: number;
  createdAt: number;
  expiresAt: number;
}

interface ActiveSessionRecord {
  method: 'phone_otp' | 'email_otp' | 'guest';
  mode: 'live' | 'sandbox' | 'guest';
  maskedIdentifier: string;
  countryCode?: string;
  loggedInAt: string;
  expiresAt: number;
}

const otpChallenges = new Map<string, OtpChallengeRecord>();
const otpCooldowns = new Map<string, number>();
const otpIpWindows = new Map<string, { count: number; resetAt: number }>();
const activeSessions = new Map<string, ActiveSessionRecord>();

function hmacDigest(value: string): Buffer {
  return crypto.createHmac('sha256', AUTH_HMAC_KEY).update(value).digest();
}

function hmacHex(value: string): string {
  return hmacDigest(value).toString('hex');
}

function trimMapCapacity<K, V>(map: Map<K, V>, maxSize = AUTH_MAP_MAX_ENTRIES): void {
  while (map.size > maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

function pruneAuthStores(now: number): void {
  for (const [key, record] of otpChallenges) {
    if (record.expiresAt <= now) otpChallenges.delete(key);
  }
  for (const [key, readyAt] of otpCooldowns) {
    if (readyAt <= now) otpCooldowns.delete(key);
  }
  for (const [key, win] of otpIpWindows) {
    if (win.resetAt <= now) otpIpWindows.delete(key);
  }
  for (const [key, sess] of activeSessions) {
    if (sess.expiresAt <= now) activeSessions.delete(key);
  }
  trimMapCapacity(otpChallenges);
  trimMapCapacity(otpCooldowns);
  trimMapCapacity(otpIpWindows);
  trimMapCapacity(activeSessions);
}

function isPrivateOrDisallowedHost(rawHostname: string): boolean {
  const host = rawHostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || !host.includes('.') && !host.includes(':')) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }

  // IPv4 literal checks (including loopback, RFC1918, link-local/metadata, CGNAT, 0.0.0.0)
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const [a, b, c, d] = ipv4Match.slice(1).map((part) => Number(part));
    if ([a, b, c, d].some((octet) => octet > 255)) return true;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }

  // Reject single-integer or hex-encoded numeric hostnames
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) return true;

  // IPv6 literal checks
  if (host.includes(':')) {
    if (
      host === '::' ||
      host === '::1' ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      /^fe[89ab]/i.test(host) ||
      host.startsWith('::ffff:')
    ) {
      return true;
    }
  }

  return false;
}

function isSafeHttpsWebhook(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (isPrivateOrDisallowedHost(parsed.hostname)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function maskPhoneIdentifier(countryCode: string, digits: string): string {
  if (countryCode === '+91' && digits.length === 10) {
    return `${countryCode} ••••• •${digits.slice(-4)}`;
  }
  const visible = digits.length <= 5 ? 2 : 4;
  const maskedCount = Math.max(2, digits.length - visible);
  return `${countryCode} ${'•'.repeat(maskedCount)}${digits.slice(-visible)}`;
}

function maskEmailIdentifier(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '•••@•••';
  if (local.length <= 2) {
    return `${local[0] ?? '•'}•@${domain}`;
  }
  const dotCount = Math.min(6, Math.max(2, local.length - 3));
  return `${local.slice(0, 2)}${'•'.repeat(dotCount)}${local.slice(-1)}@${domain}`;
}

function validateAndNormalizePhone(
  rawCountryCode: unknown,
  rawPhone: unknown,
):
  | { valid: true; canonical: string; destination: string; countryCode: string; masked: string }
  | { valid: false; error: string } {
  const countryCode = typeof rawCountryCode === 'string' ? rawCountryCode.trim() : '';
  const phoneInput = typeof rawPhone === 'string' ? rawPhone.trim() : '';
  if (!/^\+[1-9]\d{0,3}$/.test(countryCode)) {
    return { valid: false, error: 'Select a valid country dial code (for example, +91).' };
  }
  const digits = phoneInput.replace(/[\s\-().]/g, '');
  if (!digits || !/^\d+$/.test(digits)) {
    return { valid: false, error: 'Enter a valid mobile number containing digits only.' };
  }
  if (countryCode === '+91') {
    if (!/^[6-9]\d{9}$/.test(digits)) {
      return { valid: false, error: 'Enter a valid 10-digit Indian mobile number starting with 6–9.' };
    }
  } else {
    const totalLength = countryCode.length - 1 + digits.length;
    if (digits.length < 4 || totalLength < 7 || totalLength > 15) {
      return { valid: false, error: 'Enter a valid international mobile number (7–15 total digits).' };
    }
  }
  return {
    valid: true,
    canonical: `phone:${countryCode}:${digits}`,
    destination: `${countryCode}${digits}`,
    countryCode,
    masked: maskPhoneIdentifier(countryCode, digits),
  };
}

const SERVER_EMAIL_REGEX =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

function validateAndNormalizeEmail(
  rawEmail: unknown,
):
  | { valid: true; canonical: string; destination: string; masked: string }
  | { valid: false; error: string } {
  const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
  if (!email || email.length > 254 || email.includes('..') || !SERVER_EMAIL_REGEX.test(email)) {
    return { valid: false, error: 'Enter a valid email address (for example, student@college.edu.in).' };
  }
  const [localPart] = email.split('@');
  if (!localPart || localPart.startsWith('.') || localPart.endsWith('.')) {
    return { valid: false, error: 'Enter a valid email address.' };
  }
  return {
    valid: true,
    canonical: `email:${email}`,
    destination: email,
    masked: maskEmailIdentifier(email),
  };
}

function readBearerToken(req: Request): string | null {
  const header = req.header('authorization');
  if (!header) return null;
  const match = /^Bearer\s+([A-Za-z0-9_-]{20,200})$/.exec(header.trim());
  return match ? match[1] : null;
}

function issueAuthSession(payload: Omit<ActiveSessionRecord, 'loggedInAt' | 'expiresAt'>): {
  token: string;
  profile: Omit<ActiveSessionRecord, 'expiresAt'>;
} {
  const now = Date.now();
  pruneAuthStores(now);
  const token = crypto.randomBytes(32).toString('base64url');
  const loggedInAt = new Date(now).toISOString();
  const record: ActiveSessionRecord = {
    ...payload,
    loggedInAt,
    expiresAt: now + SESSION_TTL_MS,
  };
  activeSessions.set(hmacHex(`session:${token}`), record);
  const profile: Omit<ActiveSessionRecord, 'expiresAt'> = {
    method: record.method,
    mode: record.mode,
    maskedIdentifier: record.maskedIdentifier,
    loggedInAt: record.loggedInAt,
    ...(record.countryCode ? { countryCode: record.countryCode } : {}),
  };
  return { token, profile };
}

function checkIpOtpRateLimit(req: Request, now: number): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  const ipKey = hmacHex(`ip:${req.ip || 'unknown'}`);
  const existing = otpIpWindows.get(ipKey);
  if (!existing || existing.resetAt <= now) {
    otpIpWindows.set(ipKey, { count: 1, resetAt: now + OTP_IP_WINDOW_MS });
    return { allowed: true };
  }
  if (existing.count >= OTP_IP_MAX_REQUESTS) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }
  existing.count += 1;
  return { allowed: true };
}

async function dispatchOtpViaWebhook(
  channel: 'phone' | 'email',
  destination: string,
  otp: string,
): Promise<{ status: 'unconfigured' | 'sent' | 'rate_limited' | 'failed' }> {
  const rawUrl =
    channel === 'phone'
      ? process.env.OTP_SMS_WEBHOOK_URL?.trim()
      : process.env.OTP_EMAIL_WEBHOOK_URL?.trim();

  if (!rawUrl) {
    return { status: 'unconfigured' };
  }

  const safeUrl = isSafeHttpsWebhook(rawUrl);
  if (!safeUrl) {
    return { status: 'failed' };
  }

  const gatewayToken = process.env.OTP_GATEWAY_BEARER_TOKEN?.trim();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (gatewayToken) {
    headers.Authorization = `Bearer ${gatewayToken}`;
  }

  try {
    const response = await fetch(safeUrl.toString(), {
      method: 'POST',
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        channel,
        to: destination,
        otp,
        expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
        app: 'SyllabusSprint AI',
      }),
    });
    if (response.ok) return { status: 'sent' };
    if (response.status === 429) return { status: 'rate_limited' };
    return { status: 'failed' };
  } catch {
    return { status: 'failed' };
  }
}

app.post('/api/auth/request-otp', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const now = Date.now();
  pruneAuthStores(now);

  const body = (req.body ?? {}) as Record<string, unknown>;
  const channel = body.channel;
  if (channel !== 'phone' && channel !== 'email') {
    return res.status(400).json({
      code: 'VALIDATION_ERROR',
      error: 'Choose either phone or email verification.',
    });
  }

  let canonical = '';
  let destination = '';
  let masked = '';
  let countryCode: string | undefined;

  if (channel === 'phone') {
    const check = validateAndNormalizePhone(body.countryCode, body.phone);
    if (!check.valid) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: check.error });
    }
    canonical = check.canonical;
    destination = check.destination;
    masked = check.masked;
    countryCode = check.countryCode;
  } else {
    const check = validateAndNormalizeEmail(body.email);
    if (!check.valid) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: check.error });
    }
    canonical = check.canonical;
    destination = check.destination;
    masked = check.masked;
  }

  const cooldownKey = hmacHex(`cooldown:${canonical}`);
  const readyAt = otpCooldowns.get(cooldownKey);
  if (readyAt && readyAt > now) {
    const retryAfterSeconds = Math.max(1, Math.ceil((readyAt - now) / 1000));
    return res.status(429).json({
      code: 'COOLDOWN',
      retryAfterSeconds,
      error: `Please wait ${retryAfterSeconds}s before requesting another OTP.`,
    });
  }

  const ipCheck = checkIpOtpRateLimit(req, now);
  if (!ipCheck.allowed) {
    return res.status(429).json({
      code: 'RATE_LIMITED',
      retryAfterSeconds: ipCheck.retryAfterSeconds,
      error: 'Too many OTP requests from this network. Wait a moment or continue as Guest Demo.',
    });
  }

  const challengeId = crypto.randomBytes(16).toString('hex');
  const otp = String(crypto.randomInt(100000, 1000000));
  const delivery = await dispatchOtpViaWebhook(channel, destination, otp);
  const isProd = process.env.NODE_ENV === 'production';

  let mode: 'live' | 'sandbox' = 'sandbox';
  let notice: string | undefined;

  if (delivery.status === 'sent') {
    mode = 'live';
    notice =
      channel === 'phone'
        ? `We sent a 6-digit SMS verification code to ${masked}.`
        : `We sent a 6-digit verification code to ${masked}.`;
  } else if (delivery.status === 'unconfigured') {
    mode = 'sandbox';
    notice =
      channel === 'phone'
        ? 'Sandbox preview active — no SMS gateway is linked yet, so your generated test OTP is displayed below.'
        : 'Sandbox preview active — no email gateway is linked yet, so your generated test OTP is displayed below.';
  } else if (!isProd) {
    mode = 'sandbox';
    notice =
      delivery.status === 'rate_limited'
        ? 'Live OTP delivery is temporarily rate-limited in preview. Use the sandbox test OTP below or continue as Guest Demo.'
        : 'Live OTP gateway could not be reached in preview. Use the sandbox test OTP below or continue as Guest Demo.';
  } else {
    const status = delivery.status === 'rate_limited' ? 429 : 502;
    return res.status(status).json({
      code: delivery.status === 'rate_limited' ? 'GATEWAY_RATE_LIMITED' : 'GATEWAY_UNAVAILABLE',
      error:
        delivery.status === 'rate_limited'
          ? 'OTP delivery is temporarily rate-limited. Please retry shortly or continue as Guest Demo.'
          : 'Could not deliver the verification code right now. Retry shortly or continue as Guest Demo.',
    });
  }

  otpChallenges.set(challengeId, {
    channel,
    method: channel === 'phone' ? 'phone_otp' : 'email_otp',
    mode,
    maskedIdentifier: masked,
    countryCode,
    otpDigest: hmacDigest(`${challengeId}:${otp}`),
    attempts: 0,
    createdAt: now,
    expiresAt: now + OTP_TTL_MS,
  });
  otpCooldowns.set(cooldownKey, now + OTP_COOLDOWN_MS);

  return res.json({
    challengeId,
    channel,
    maskedIdentifier: masked,
    mode,
    expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
    resendAfterSeconds: Math.floor(OTP_COOLDOWN_MS / 1000),
    ...(mode === 'sandbox' ? { sandboxOtp: otp } : {}),
    notice,
  });
});

app.post('/api/auth/verify-otp', (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const now = Date.now();
  pruneAuthStores(now);

  const body = (req.body ?? {}) as Record<string, unknown>;
  const challengeId = typeof body.challengeId === 'string' ? body.challengeId.trim().toLowerCase() : '';
  const otp = typeof body.otp === 'string' ? body.otp.replace(/\s+/g, '') : '';

  if (!/^[a-f0-9]{32}$/.test(challengeId)) {
    return res.status(400).json({
      code: 'INVALID_CHALLENGE',
      error: 'Your verification session is invalid or expired. Request a fresh OTP.',
    });
  }

  if (!/^\d{6}$/.test(otp)) {
    return res.status(400).json({
      code: 'VALIDATION_ERROR',
      error: 'Enter the full 6-digit verification code.',
    });
  }

  const record = otpChallenges.get(challengeId);
  if (!record || record.expiresAt <= now) {
    otpChallenges.delete(challengeId);
    return res.status(400).json({
      code: 'OTP_EXPIRED',
      error: 'This verification code has expired or was already used. Request a new OTP.',
    });
  }

  const candidateDigest = hmacDigest(`${challengeId}:${otp}`);
  const matched =
    candidateDigest.length === record.otpDigest.length &&
    crypto.timingSafeEqual(candidateDigest, record.otpDigest);

  if (!matched) {
    record.attempts += 1;
    const attemptsRemaining = Math.max(0, OTP_MAX_ATTEMPTS - record.attempts);
    if (attemptsRemaining === 0) {
      otpChallenges.delete(challengeId);
      return res.status(429).json({
        code: 'TOO_MANY_ATTEMPTS',
        attemptsRemaining: 0,
        error: 'Too many incorrect attempts. Please request a fresh verification code.',
      });
    }
    return res.status(401).json({
      code: 'INVALID_OTP',
      attemptsRemaining,
      error: `Incorrect code. ${attemptsRemaining} ${attemptsRemaining === 1 ? 'attempt' : 'attempts'} remaining.`,
    });
  }

  otpChallenges.delete(challengeId);
  const session = issueAuthSession({
    method: record.method,
    mode: record.mode,
    maskedIdentifier: record.maskedIdentifier,
    countryCode: record.countryCode,
  });

  return res.json(session);
});

app.post('/api/auth/guest', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const session = issueAuthSession({
    method: 'guest',
    mode: 'guest',
    maskedIdentifier: 'Guest Demo',
  });
  return res.json(session);
});

app.get('/api/auth/session', (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const now = Date.now();
  pruneAuthStores(now);

  const token = readBearerToken(req);
  if (!token) {
    return res.status(401).json({ authenticated: false, error: 'No active session token.' });
  }
  const key = hmacHex(`session:${token}`);
  const record = activeSessions.get(key);
  if (!record || record.expiresAt <= now) {
    activeSessions.delete(key);
    return res.status(401).json({ authenticated: false, error: 'Session expired.' });
  }

  return res.json({
    authenticated: true,
    profile: {
      method: record.method,
      mode: record.mode,
      maskedIdentifier: record.maskedIdentifier,
      loggedInAt: record.loggedInAt,
      ...(record.countryCode ? { countryCode: record.countryCode } : {}),
    },
  });
});

app.post('/api/auth/logout', (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const token = readBearerToken(req);
  if (token) {
    activeSessions.delete(hmacHex(`session:${token}`));
  }
  return res.json({ ok: true });
});

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    aiConfigured: getGeminiClient() !== null,
  });
});

app.post('/api/extract-syllabus', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      code: 'NO_API_KEY',
      error: 'Gemini API is not configured in this environment. Paste your syllabus text manually instead.',
    });
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
  const dataBase64 = typeof body.dataBase64 === 'string' ? body.dataBase64.trim() : '';

  if (!ALLOWED_UPLOAD_MIMES.has(mimeType)) {
    return res.status(400).json({
      code: 'VALIDATION_ERROR',
      error: 'Upload a PNG, JPG, WebP image, or PDF syllabus file.',
    });
  }

  // Approximate decoded bytes (~3/4 of base64 chars), cap at 8 MB
  const approxBytes = Math.floor((dataBase64.length * 3) / 4);
  if (dataBase64.length < 32 || approxBytes > 8 * 1024 * 1024) {
    return res.status(400).json({
      code: 'VALIDATION_ERROR',
      error: 'File must be valid and under 8 MB.',
    });
  }

  try {
    const response = await withRetry(() =>
      ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: {
          parts: [
            { inlineData: { mimeType, data: dataBase64 } },
            {
              text: [
                'Extract the course syllabus, units/modules, chapter topics, or lab experiments from this image or PDF.',
                'Format extractedText cleanly with headings like "Unit 1: <name>" followed by crisp "- <topic>" bullet lines so a student can quickly review and edit any OCR typos.',
                'Exclude university boilerplate, administrative headers, page numbers, and grading rubrics unless they name actual syllabus topics.',
              ].join('\n'),
            },
          ],
        },
        config: {
          systemInstruction:
            'You transcribe printed and handwritten university syllabi accurately into clean, editable plain-text unit and topic bullets. Return valid JSON matching the schema.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              courseTitle: { type: Type.STRING },
              courseCode: { type: Type.STRING },
              extractedText: { type: Type.STRING },
              itemCount: { type: Type.INTEGER },
            },
            required: ['courseTitle', 'courseCode', 'extractedText', 'itemCount'],
          },
        },
      }),
    );

    const parsed = parseGeminiJson<Record<string, unknown>>(response.text, {});
    const extractedText = typeof parsed.extractedText === 'string' ? parsed.extractedText.trim() : '';
    if (!extractedText) {
      return res.status(422).json({
        code: 'EMPTY_RESPONSE',
        error: 'Could not read syllabus topics from that file. Try a sharper photo or paste the text directly.',
      });
    }

    return res.json({
      courseTitle: typeof parsed.courseTitle === 'string' ? parsed.courseTitle.trim().slice(0, 120) : '',
      courseCode: typeof parsed.courseCode === 'string' ? parsed.courseCode.trim().toUpperCase().slice(0, 20) : '',
      extractedText: extractedText.slice(0, 19500),
      itemCount:
        typeof parsed.itemCount === 'number' && Number.isFinite(parsed.itemCount)
          ? Math.max(1, Math.round(parsed.itemCount))
          : extractedText.split('\n').filter((l) => l.trim().startsWith('-')).length,
    });
  } catch (err) {
    return handleGeminiError(res, err);
  }
});

app.post('/api/decompose', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      code: 'NO_API_KEY',
      error: 'Gemini API is not configured in this environment. You can still build a study plan using the offline parser.',
    });
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const rawSyllabus = typeof body.rawSyllabus === 'string' ? body.rawSyllabus.trim() : '';
  const courseTitle = typeof body.courseTitle === 'string' ? body.courseTitle.trim().slice(0, 120) : '';
  const courseCode = typeof body.courseCode === 'string' ? body.courseCode.trim().slice(0, 24) : '';
  const examDate = typeof body.examDate === 'string' ? body.examDate.trim().slice(0, 20) : '';
  const dailyHours = typeof body.dailyHours === 'number' && Number.isFinite(body.dailyHours)
    ? clamp(body.dailyHours, 0.5, 16)
    : 3;
  const daysRemaining = typeof body.daysRemaining === 'number' && Number.isFinite(body.daysRemaining)
    ? clamp(Math.round(body.daysRemaining), 1, 180)
    : 12;
  const focusMode = body.focusMode === 'exam' || body.focusMode === 'backlog' ? body.focusMode : 'balanced';

  if (rawSyllabus.length < 15) {
    return res.status(400).json({
      code: 'VALIDATION_ERROR',
      error: 'Please paste at least a short list of units or topics (15+ characters).',
    });
  }
  if (rawSyllabus.length > 20000) {
    return res.status(400).json({
      code: 'VALIDATION_ERROR',
      error: 'Syllabus text is too long. Please keep it under 20,000 characters.',
    });
  }

  const focusGuidance =
    focusMode === 'exam'
      ? 'Prioritize high-weightage exam derivations, canonical numerical problems, and frequently tested university/GATE concepts.'
      : focusMode === 'backlog'
        ? 'Optimize for high-yield scoring modules first so a student short on time clears pass and distinction thresholds quickly.'
        : 'Balance foundational prerequisite order with strong conceptual mastery and exam applicability.';

  const prompt = [
    'Decompose the following Indian university / engineering syllabus into 6 to 12 crisp, focused micro-modules.',
    courseTitle ? `Course title provided: ${courseTitle}` : 'Infer a clean, concise course title from the syllabus.',
    courseCode ? `Course code provided: ${courseCode}` : 'Infer a realistic short course code (e.g., CS301, MA201, EC204) if present or appropriate.',
    examDate ? `Exam/deadline date: ${examDate} (${daysRemaining} days left, ${dailyHours} hrs/day available; ~${(daysRemaining * dailyHours).toFixed(1)} total hrs).` : '',
    `Study strategy: ${focusGuidance}`,
    '',
    'Requirements for each micro-module:',
    '- title: crisp 3-7 word topic title (no unit prefixes inside the title).',
    '- unit: short unit label like "Unit 1", "Unit 2", "Module 3", or "Lab Prep".',
    '- summary: 1 crisp sentence explaining exact subtopics & what the student should be able to solve.',
    '- estimatedHours: realistic study time in 0.5-hour increments between 0.5 and 4.0.',
    '- difficulty: strictly one of "Easy", "Medium", or "Hard".',
    '- priority: integer 40 to 99 reflecting exam weightage, prerequisite leverage, and scoring value.',
    '- sessionType: strictly one of "Concept", "Problem Solving", or "Lab & Proof".',
    '- keyTerms: 3 to 5 specific technical keywords or theorems from this micro-module.',
    '',
    'Raw syllabus:',
    rawSyllabus,
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const response = await withRetry(() =>
      ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: prompt,
        config: {
          systemInstruction:
            'You are an experienced Indian engineering academic mentor helping B.Tech and university students convert dense syllabi into realistic, calm, high-yield study plans. Return strictly valid JSON matching the requested schema.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              courseTitle: { type: Type.STRING },
              courseCode: { type: Type.STRING },
              modules: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    unit: { type: Type.STRING },
                    summary: { type: Type.STRING },
                    estimatedHours: { type: Type.NUMBER },
                    difficulty: { type: Type.STRING },
                    priority: { type: Type.INTEGER },
                    sessionType: { type: Type.STRING },
                    keyTerms: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                  },
                  required: [
                    'title',
                    'unit',
                    'summary',
                    'estimatedHours',
                    'difficulty',
                    'priority',
                    'sessionType',
                    'keyTerms',
                  ],
                },
              },
            },
            required: ['courseTitle', 'courseCode', 'modules'],
          },
        },
      }),
    );

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      return res.status(502).json({
        code: 'EMPTY_RESPONSE',
        error: 'Gemini returned an empty response. Please retry.',
      });
    }

    const parsed = parseGeminiJson(rawText) as {
      courseTitle?: string;
      courseCode?: string;
      modules?: Array<Record<string, unknown>>;
    };

    const rawModules = Array.isArray(parsed.modules) ? parsed.modules : [];
    if (rawModules.length === 0) {
      return res.status(502).json({
        code: 'EMPTY_RESPONSE',
        error: 'No topics could be extracted from that syllabus. Try adding clearer topic lines.',
      });
    }

    const modules = rawModules.slice(0, 14).map((m, idx) => {
      const diffRaw = typeof m.difficulty === 'string' ? m.difficulty : 'Medium';
      const difficulty =
        diffRaw === 'Easy' || diffRaw === 'Medium' || diffRaw === 'Hard'
          ? diffRaw
          : /hard|advanced|complex/i.test(diffRaw)
            ? 'Hard'
            : /easy|basic|intro/i.test(diffRaw)
              ? 'Easy'
              : 'Medium';

      const sessRaw = typeof m.sessionType === 'string' ? m.sessionType : 'Concept';
      const sessionType =
        sessRaw === 'Concept' || sessRaw === 'Problem Solving' || sessRaw === 'Lab & Proof'
          ? sessRaw
          : /problem|num|solve/i.test(sessRaw)
            ? 'Problem Solving'
            : /lab|proof|code/i.test(sessRaw)
              ? 'Lab & Proof'
              : 'Concept';

      const terms = Array.isArray(m.keyTerms)
        ? m.keyTerms
            .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
            .map((t) => t.trim().slice(0, 48))
            .slice(0, 5)
        : [];

      return {
        title: typeof m.title === 'string' && m.title.trim() ? m.title.trim().slice(0, 96) : `Topic ${idx + 1}`,
        unit: typeof m.unit === 'string' && m.unit.trim() ? m.unit.trim().slice(0, 28) : `Unit ${Math.floor(idx / 2) + 1}`,
        summary:
          typeof m.summary === 'string' && m.summary.trim()
            ? m.summary.trim().slice(0, 260)
            : 'Core concepts, derivations, and exam-oriented practice problems.',
        estimatedHours:
          typeof m.estimatedHours === 'number' && Number.isFinite(m.estimatedHours)
            ? roundHalf(clamp(m.estimatedHours, 0.5, 4.5))
            : 2,
        difficulty,
        priority:
          typeof m.priority === 'number' && Number.isFinite(m.priority)
            ? Math.round(clamp(m.priority, 40, 99))
            : 75,
        sessionType,
        keyTerms: terms,
      };
    });

    return res.json({
      courseTitle: courseTitle || parsed.courseTitle?.trim() || 'Custom Study Sprint',
      courseCode: (courseCode || parsed.courseCode?.trim() || 'COURSE').toUpperCase().slice(0, 16),
      model: GEMINI_MODEL,
      modules,
    });
  } catch (err) {
    return handleGeminiError(res, err);
  }
});

app.post('/api/study-guide', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      code: 'NO_API_KEY',
      error: 'Gemini API is not configured in this environment. You can load the offline study template instead.',
    });
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const courseTitle = typeof body.courseTitle === 'string' ? body.courseTitle.trim().slice(0, 120) : 'Engineering Course';
  const moduleTitle = typeof body.moduleTitle === 'string' ? body.moduleTitle.trim().slice(0, 120) : '';
  const unit = typeof body.unit === 'string' ? body.unit.trim().slice(0, 40) : 'Unit 1';
  const summary = typeof body.summary === 'string' ? body.summary.trim().slice(0, 320) : '';
  const difficulty = typeof body.difficulty === 'string' ? body.difficulty.trim().slice(0, 20) : 'Medium';
  const langRaw = typeof body.language === 'string' ? body.language.toLowerCase() : 'english';
  const language = langRaw in LANGUAGE_INSTRUCTIONS ? langRaw : 'english';
  const keyTerms = Array.isArray(body.keyTerms)
    ? body.keyTerms
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .slice(0, 6)
    : [];
  const variationNote =
    body.regenerate === true
      ? 'Generate fresh quiz questions and a fresh analogy distinct from standard textbook boilerplate.'
      : '';

  if (!moduleTitle) {
    return res.status(400).json({
      code: 'VALIDATION_ERROR',
      error: 'Module title is required to generate a study guide.',
    });
  }

  const prompt = [
    'Create a crisp, high-clarity study guide and 5-question active-recall quiz for an Indian university / engineering student.',
    `Language instruction: ${LANGUAGE_INSTRUCTIONS[language]}`,
    `Course: ${courseTitle}`,
    `Unit: ${unit}`,
    `Topic: ${moduleTitle}`,
    `Difficulty: ${difficulty}`,
    summary ? `Scope: ${summary}` : '',
    keyTerms.length > 0 ? `Key terms to cover: ${keyTerms.join(', ')}` : '',
    variationNote,
    '',
    'Output guidelines:',
    '- Keep prose scannable and crisp (no giant wall-of-text paragraphs).',
    '- Use plain Unicode math notation (e.g., O(n log n), λ, Σ, ∫, →, ≤, ≥, ×, ², ⁻¹) rather than raw LaTeX backslashes.',
    '- Keep formula expressions strictly in standard English math/code notation.',
    '- intuition: 2 to 3 crisp sentences building true mental model clarity.',
    '- keyTakeaways: exactly 4 concise actionable bullet points.',
    '- analogy: title (short phrase) + body (2-3 sentences using a vivid everyday or Indian student-life analogy).',
    '- formulas: 3 to 5 key formulas, laws, recurrences, pseudocode rules, or complexity bounds with expression, label, and note.',
    '- examTraps: exactly 3 specific mistakes students lose marks on in mid-sem/end-sem/GATE exams.',
    '- cramSheet: keep total cramSheet ultra-tight (roughly under 120 words of prose) so it can be scanned in 60 seconds right before entering the exam hall:',
    '  - oneLiner: single punchy sentence summarizing the whole topic.',
    '  - rapidBullets: exactly 5 ultra-short revision lines.',
    '  - cheatsheetLines: 3 to 4 compact formula/rule recall lines (formulas in English).',
    '  - examSkeleton: 4 ordered short steps showing how to write a full-marks 5/10-mark answer.',
    '- quiz: EXACTLY 5 questions total testing understanding (difficulty mix: 2 easy, 2 medium, 1 hard; keep exam question prompts & MCQ options clear and authentic for English-medium university exams, with explanations written in the selected language explaining why the right answer works and why distractors fail):',
    '  - Questions 1, 2, 3: type "mcq", with exactly 4 concise options, correctIndex (0-3), and a crisp explanation.',
    '  - Questions 4, 5: type "short", conceptual check with empty options array [], correctIndex 0, expectedPoints (3 short English keywords/phrases), modelAnswer (2-3 crisp sentences), and explanation.',
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const response = await withRetry(() =>
      ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: prompt,
        config: {
          systemInstruction:
            'You are a top Indian engineering professor and teaching assistant known for crystal-clear analogies, multilingual fluency (English, Hinglish, Hindi, Kannada), accurate formulas, and exam-accurate active recall checks. Return strictly valid JSON matching the schema.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              intuition: { type: Type.STRING },
              keyTakeaways: { type: Type.ARRAY, items: { type: Type.STRING } },
              analogy: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  body: { type: Type.STRING },
                },
                required: ['title', 'body'],
              },
              formulas: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    expression: { type: Type.STRING },
                    label: { type: Type.STRING },
                    note: { type: Type.STRING },
                  },
                  required: ['expression', 'label', 'note'],
                },
              },
              examTraps: { type: Type.ARRAY, items: { type: Type.STRING } },
              cramSheet: {
                type: Type.OBJECT,
                properties: {
                  oneLiner: { type: Type.STRING },
                  rapidBullets: { type: Type.ARRAY, items: { type: Type.STRING } },
                  cheatsheetLines: { type: Type.ARRAY, items: { type: Type.STRING } },
                  examSkeleton: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['oneLiner', 'rapidBullets', 'cheatsheetLines', 'examSkeleton'],
              },
              quiz: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    type: { type: Type.STRING },
                    prompt: { type: Type.STRING },
                    options: { type: Type.ARRAY, items: { type: Type.STRING } },
                    correctIndex: { type: Type.INTEGER },
                    modelAnswer: { type: Type.STRING },
                    expectedPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
                    explanation: { type: Type.STRING },
                  },
                  required: ['type', 'prompt', 'options', 'correctIndex', 'modelAnswer', 'expectedPoints', 'explanation'],
                },
              },
            },
            required: ['intuition', 'keyTakeaways', 'analogy', 'formulas', 'examTraps', 'cramSheet', 'quiz'],
          },
        },
      }),
    );

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      return res.status(502).json({
        code: 'EMPTY_RESPONSE',
        error: 'Gemini returned an empty study guide. Please retry.',
      });
    }

    const parsed = parseGeminiJson<Record<string, unknown>>(rawText);
    const rawQuiz = Array.isArray(parsed.quiz) ? (parsed.quiz as Array<Record<string, unknown>>) : [];

    const quiz = rawQuiz.slice(0, 5).map((q, idx) => {
      const options = Array.isArray(q.options)
        ? q.options.filter((o): o is string => typeof o === 'string' && o.trim().length > 0).slice(0, 4)
        : [];
      const isShort = q.type === 'short' || options.length < 2;
      const correctIndex =
        typeof q.correctIndex === 'number' && Number.isFinite(q.correctIndex)
          ? clamp(Math.round(q.correctIndex), 0, Math.max(0, options.length - 1))
          : 0;
      const expectedPoints = Array.isArray(q.expectedPoints)
        ? q.expectedPoints.filter((p): p is string => typeof p === 'string' && p.trim().length > 0).slice(0, 5)
        : [];

      return {
        id: `q-${idx + 1}`,
        type: isShort ? 'short' : 'mcq',
        prompt: typeof q.prompt === 'string' ? q.prompt.trim() : `Conceptual check ${idx + 1}`,
        options: isShort ? [] : options,
        correctIndex: isShort ? 0 : correctIndex,
        modelAnswer: typeof q.modelAnswer === 'string' ? q.modelAnswer.trim() : '',
        expectedPoints,
        explanation: typeof q.explanation === 'string' ? q.explanation.trim() : '',
      };
    });

    const analogyRaw = (parsed.analogy ?? {}) as Record<string, unknown>;
    const cramRaw = (parsed.cramSheet ?? {}) as Record<string, unknown>;
    const formulasRaw = Array.isArray(parsed.formulas) ? (parsed.formulas as Array<Record<string, unknown>>) : [];

    return res.json({
      source: 'gemini',
      model: GEMINI_MODEL,
      language,
      generatedAt: new Date().toISOString(),
      intuition: typeof parsed.intuition === 'string' ? parsed.intuition.trim() : '',
      keyTakeaways: Array.isArray(parsed.keyTakeaways)
        ? parsed.keyTakeaways.filter((x): x is string => typeof x === 'string').slice(0, 6)
        : [],
      analogy: {
        title: typeof analogyRaw.title === 'string' ? analogyRaw.title.trim() : 'Everyday analogy',
        body: typeof analogyRaw.body === 'string' ? analogyRaw.body.trim() : '',
      },
      formulas: formulasRaw.slice(0, 6).map((f) => ({
        expression: typeof f.expression === 'string' ? f.expression.trim() : '',
        label: typeof f.label === 'string' ? f.label.trim() : '',
        note: typeof f.note === 'string' ? f.note.trim() : '',
      })),
      examTraps: Array.isArray(parsed.examTraps)
        ? parsed.examTraps.filter((x): x is string => typeof x === 'string').slice(0, 5)
        : [],
      cramSheet: {
        oneLiner: typeof cramRaw.oneLiner === 'string' ? cramRaw.oneLiner.trim() : '',
        rapidBullets: Array.isArray(cramRaw.rapidBullets)
          ? cramRaw.rapidBullets.filter((x): x is string => typeof x === 'string').slice(0, 6)
          : [],
        cheatsheetLines: Array.isArray(cramRaw.cheatsheetLines)
          ? cramRaw.cheatsheetLines.filter((x): x is string => typeof x === 'string').slice(0, 5)
          : [],
        examSkeleton: Array.isArray(cramRaw.examSkeleton)
          ? cramRaw.examSkeleton.filter((x): x is string => typeof x === 'string').slice(0, 5)
          : [],
      },
      quiz,
    });
  } catch (err) {
    return handleGeminiError(res, err);
  }
});

app.post('/api/analyze-pyq', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      code: 'NO_API_KEY',
      error: 'Gemini API is not configured. You can run the local keyword matcher below instead.',
    });
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const courseTitle = typeof body.courseTitle === 'string' ? body.courseTitle.trim().slice(0, 120) : 'Course';
  const rawPapers = typeof body.rawPapers === 'string' ? body.rawPapers.trim() : '';
  const modulesRaw = Array.isArray(body.modules) ? (body.modules as Array<Record<string, unknown>>) : [];

  if (rawPapers.length < 20) {
    return res.status(400).json({
      code: 'VALIDATION_ERROR',
      error: 'Paste at least a few previous-year exam questions (20+ characters).',
    });
  }
  if (rawPapers.length > 25000 || modulesRaw.length === 0) {
    return res.status(400).json({
      code: 'VALIDATION_ERROR',
      error: 'Provide an active course with modules and paper text under 25,000 characters.',
    });
  }

  const moduleList = modulesRaw.slice(0, 20).map((m) => ({
    id: String(m.id ?? ''),
    title: String(m.title ?? '').slice(0, 100),
    unit: String(m.unit ?? '').slice(0, 30),
    priority: clamp(Number(m.priority) || 75, 40, 99),
    keyTerms: Array.isArray(m.keyTerms) ? m.keyTerms.map(String).slice(0, 5) : [],
  }));
  const moduleById = new Map(moduleList.map((m) => [m.id, m]));

  const prompt = [
    `Analyze the following previous years' university exam questions for "${courseTitle}".`,
    'Match each distinct question/sub-question to the single best matching syllabus moduleId from the list below (use empty string "" only if genuinely outside the syllabus).',
    'Extract the exam paper/year label (e.g., "Dec 2024", "May 2023", or "Paper 1") and numeric marks (infer a realistic marks value like 5 or 8 only if omitted, preferring the exact marks written).',
    '',
    'Syllabus modules:',
    ...moduleList.map(
      (m) => `- id="${m.id}" | ${m.unit}: ${m.title} (current priority ${m.priority}) [terms: ${m.keyTerms.join(', ')}]`,
    ),
    '',
    'Previous-year question paper text:',
    rawPapers,
    '',
    'Also produce a concise 1-sentence paperSummary capturing the dominant exam trend, and for each matched module write a short 1-sentence reason summarizing what examiners repeatedly ask (e.g., "Asked 3× (24 marks) — heavy focus on LR/RL deletion traces and height bounds.").',
  ].join('\n');

  try {
    const response = await withRetry(() =>
      ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: prompt,
        config: {
          systemInstruction:
            'You analyze Indian engineering university question papers accurately, mapping every question to its exact syllabus module with zero invented questions. Return strictly valid JSON matching the schema.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              paperSummary: { type: Type.STRING },
              matches: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    questionSnippet: { type: Type.STRING },
                    paperLabel: { type: Type.STRING },
                    marks: { type: Type.INTEGER },
                    moduleId: { type: Type.STRING },
                  },
                  required: ['questionSnippet', 'paperLabel', 'marks', 'moduleId'],
                },
              },
              moduleNotes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    moduleId: { type: Type.STRING },
                    focusNote: { type: Type.STRING },
                  },
                  required: ['moduleId', 'focusNote'],
                },
              },
            },
            required: ['paperSummary', 'matches', 'moduleNotes'],
          },
        },
      }),
    );

    const parsed = parseGeminiJson<Record<string, unknown>>(response.text, {});
    const rawMatches = Array.isArray(parsed.matches) ? (parsed.matches as Array<Record<string, unknown>>) : [];
    const rawNotes = Array.isArray(parsed.moduleNotes) ? (parsed.moduleNotes as Array<Record<string, unknown>>) : [];
    const noteMap = new Map(
      rawNotes
        .filter((n) => typeof n.moduleId === 'string' && typeof n.focusNote === 'string')
        .map((n) => [String(n.moduleId), String(n.focusNote).trim().slice(0, 180)]),
    );

    const counts = new Map<string, { freq: number; marks: number }>();
    const matches = rawMatches.slice(0, 40).map((m) => {
      const id = typeof m.moduleId === 'string' && moduleById.has(m.moduleId) ? m.moduleId : null;
      const marks = clamp(Math.round(Number(m.marks) || 5), 1, 30);
      if (id) {
        const curr = counts.get(id) ?? { freq: 0, marks: 0 };
        curr.freq += 1;
        curr.marks += marks;
        counts.set(id, curr);
      }
      return {
        questionSnippet: String(m.questionSnippet ?? '').trim().slice(0, 180),
        paperLabel: String(m.paperLabel ?? 'Past paper').trim().slice(0, 32),
        marks,
        moduleId: id,
        moduleTitle: id ? moduleById.get(id)!.title : 'Unmatched / General',
      };
    });

    const totalMarksAnalyzed = matches.reduce((sum, m) => sum + (m.moduleId ? m.marks : 0), 0);
    const totalQuestionsMatched = matches.filter((m) => m.moduleId !== null).length;

    const recommendations = moduleList
      .map((mod) => {
        const hit = counts.get(mod.id) ?? { freq: 0, marks: 0 };
        const share = totalMarksAnalyzed > 0 ? hit.marks / totalMarksAnalyzed : 0;
        let suggested = mod.priority;
        if (hit.freq > 0) {
          const boost = Math.round(hit.freq * 3.2 + share * 28);
          suggested = clamp(Math.max(mod.priority, 68) + boost, 60, 99);
        } else {
          suggested = clamp(mod.priority - 4, 45, 95);
        }
        const customNote = noteMap.get(mod.id);
        const reason =
          hit.freq > 0
            ? customNote || `Asked ${hit.freq}× (${hit.marks} marks, ${Math.round(share * 100)}% of matched paper weight).`
            : 'Did not appear in the pasted papers; trimmed slightly so repeated topics move ahead.';

        return {
          moduleId: mod.id,
          moduleTitle: mod.title,
          unit: mod.unit,
          previousPriority: mod.priority,
          suggestedPriority: suggested,
          frequency: hit.freq,
          totalMarks: hit.marks,
          reason,
        };
      })
      .sort((a, b) => b.totalMarks - a.totalMarks || b.frequency - a.frequency || b.suggestedPriority - a.suggestedPriority);

    return res.json({
      source: 'gemini',
      paperSummary:
        typeof parsed.paperSummary === 'string' && parsed.paperSummary.trim()
          ? parsed.paperSummary.trim()
          : `Matched ${totalQuestionsMatched} questions totaling ${totalMarksAnalyzed} marks across ${counts.size} syllabus topics.`,
      totalQuestionsMatched,
      totalMarksAnalyzed,
      matches,
      recommendations,
    });
  } catch (err) {
    return handleGeminiError(res, err);
  }
});

app.post('/api/rephrase-mistake', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      code: 'NO_API_KEY',
      error: 'Gemini API is not configured. You can review the original question below instead.',
    });
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const courseTitle = typeof body.courseTitle === 'string' ? body.courseTitle.trim().slice(0, 120) : 'Engineering';
  const moduleTitle = typeof body.moduleTitle === 'string' ? body.moduleTitle.trim().slice(0, 120) : '';
  const originalPrompt = typeof body.originalPrompt === 'string' ? body.originalPrompt.trim().slice(0, 500) : '';
  const correctSummary = typeof body.correctSummary === 'string' ? body.correctSummary.trim().slice(0, 500) : '';
  const explanation = typeof body.explanation === 'string' ? body.explanation.trim().slice(0, 500) : '';
  const intervalDays = Number(body.intervalDays) || 1;

  if (!originalPrompt) {
    return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Original prompt is required.' });
  }

  const prompt = [
    `A student missed this question earlier during spaced revision (Day ${intervalDays} review) for ${courseTitle} — ${moduleTitle}.`,
    `Original question: ${originalPrompt}`,
    `Expected concept / answer: ${correctSummary}`,
    explanation ? `Explanation: ${explanation}` : '',
    '',
    'Write ONE brand-new, freshly worded 4-option MCQ (different numbers, example, or framing so they cannot rely on verbatim memorization) testing the exact same underlying concept.',
    'Use crisp Unicode math notation (no raw LaTeX backslashes). Keep options balanced in length with plausible distractors.',
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const response = await withRetry(() =>
      ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: prompt,
        config: {
          systemInstruction:
            'You design fresh spaced-repetition transfer questions for Indian engineering students so they build genuine mastery rather than memorizing option order. Return strictly valid JSON matching the schema.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              prompt: { type: Type.STRING },
              options: { type: Type.ARRAY, items: { type: Type.STRING } },
              correctIndex: { type: Type.INTEGER },
              explanation: { type: Type.STRING },
              conceptTag: { type: Type.STRING },
            },
            required: ['prompt', 'options', 'correctIndex', 'explanation', 'conceptTag'],
          },
        },
      }),
    );

    const parsed = parseGeminiJson<Record<string, unknown>>(response.text, {});
    const options = Array.isArray(parsed.options)
      ? parsed.options.filter((o): o is string => typeof o === 'string' && o.trim().length > 0).slice(0, 4)
      : [];

    if (options.length < 2 || typeof parsed.prompt !== 'string') {
      return res.status(502).json({
        code: 'EMPTY_RESPONSE',
        error: 'Could not form a valid fresh question. Retry or review the original card.',
      });
    }

    return res.json({
      source: 'gemini',
      prompt: parsed.prompt.trim(),
      options,
      correctIndex: clamp(Math.round(Number(parsed.correctIndex) || 0), 0, options.length - 1),
      explanation: typeof parsed.explanation === 'string' ? parsed.explanation.trim() : explanation,
      conceptTag: typeof parsed.conceptTag === 'string' ? parsed.conceptTag.trim().slice(0, 48) : moduleTitle,
    });
  } catch (err) {
    return handleGeminiError(res, err);
  }
});

app.post('/api/viva-turn', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      code: 'NO_API_KEY',
      error: 'Gemini API is not configured. You can use the built-in practice viva script below instead.',
    });
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const courseTitle = typeof body.courseTitle === 'string' ? body.courseTitle.trim().slice(0, 120) : 'Engineering Lab';
  const topicTitle = typeof body.topicTitle === 'string' ? body.topicTitle.trim().slice(0, 140) : '';
  const codeOrContext = typeof body.codeOrContext === 'string' ? body.codeOrContext.trim().slice(0, 4000) : '';
  const persona =
    body.persona === 'friendly' || body.persona === 'strict' || body.persona === 'interview'
      ? body.persona
      : 'standard';
  const maxQuestions = clamp(Math.round(Number(body.maxQuestions) || 4), 2, 6);
  const questionNumber = clamp(Math.round(Number(body.questionNumber) || 1), 1, maxQuestions + 1);
  const finish = body.finish === true || questionNumber > maxQuestions;
  const historyRaw = Array.isArray(body.history) ? (body.history as Array<Record<string, unknown>>) : [];
  const history = historyRaw
    .filter((h) => (h.role === 'examiner' || h.role === 'student') && typeof h.text === 'string')
    .slice(-14)
    .map((h) => ({
      role: h.role as 'examiner' | 'student',
      text: String(h.text).trim().slice(0, 1200),
    }));

  if (!topicTitle) {
    return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Topic or lab experiment title is required.' });
  }

  const personaGuide =
    persona === 'friendly'
      ? 'Warm, encouraging internal faculty examiner who probes gently and builds confidence.'
      : persona === 'strict'
        ? 'Crisp, rigorous GATE-style external examiner who catches loose wording, missing preconditions, and exact complexity bounds.'
        : persona === 'interview'
          ? 'Sharp senior software engineer conducting a technical placement/internship hot-seat interview — probes scale, edge cases like input size 0, memory limits, and why a simpler approach would fail.'
          : 'Realistic Indian university external lab/viva examiner — polite, direct, focused on genuine "why" reasoning and edge cases.';

  const transcript = history
    .map((h) => `${h.role === 'examiner' ? 'Examiner' : 'Student'}: ${h.text}`)
    .join('\n');

  const hasStudentReply = history.length > 0 && history[history.length - 1].role === 'student';

  try {
    if (finish) {
      const evalPrompt = [
        `The ${maxQuestions}-question oral viva has concluded.`,
        `Course: ${courseTitle}`,
        `Topic / Lab Experiment: ${topicTitle}`,
        codeOrContext ? `Student lab snippet / context:\n${codeOrContext}` : '',
        '',
        'Full viva transcript:',
        transcript,
        '',
        'Evaluate the final student reply briefly (previousFeedback), and then produce a fair, grounded Viva Readiness Scorecard out of 10 with:',
        '- overallScore (0 to 10)',
        '- summary (2 crisp sentences)',
        '- rubric: exactly 3 items — "Core intuition", "Edge cases & bounds", and "Trade-off reasoning" — each scored 0 to 10 with a concise 1-sentence note.',
        '- improvements: EXACTLY 3 concrete, actionable things the student should say or revise before their real viva.',
        '- idealTakeaway: 1 crisp golden sentence capturing the sharpest insight from this viva.',
      ]
        .filter(Boolean)
        .join('\n');

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: evalPrompt,
          config: {
            systemInstruction: `${personaGuide} Return strictly valid JSON matching the schema. Grade honestly based strictly on what the student actually answered.`,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                previousFeedback: {
                  type: Type.OBJECT,
                  properties: {
                    verdict: { type: Type.STRING },
                    briefNote: { type: Type.STRING },
                    whatToMention: { type: Type.STRING },
                  },
                  required: ['verdict', 'briefNote', 'whatToMention'],
                },
                overallScore: { type: Type.INTEGER },
                summary: { type: Type.STRING },
                rubric: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      criterion: { type: Type.STRING },
                      score: { type: Type.INTEGER },
                      note: { type: Type.STRING },
                    },
                    required: ['criterion', 'score', 'note'],
                  },
                },
                improvements: { type: Type.ARRAY, items: { type: Type.STRING } },
                idealTakeaway: { type: Type.STRING },
              },
              required: ['previousFeedback', 'overallScore', 'summary', 'rubric', 'improvements', 'idealTakeaway'],
            },
          },
        }),
      );

      const parsed = parseGeminiJson<Record<string, unknown>>(response.text, {});
      const fb = (parsed.previousFeedback ?? {}) as Record<string, unknown>;
      const verdict = fb.verdict === 'Strong' || fb.verdict === 'Weak' ? fb.verdict : 'Partial';
      const rubricRaw = Array.isArray(parsed.rubric) ? (parsed.rubric as Array<Record<string, unknown>>) : [];

      return res.json({
        done: true,
        previousFeedback: {
          verdict,
          briefNote: String(fb.briefNote ?? '').trim(),
          whatToMention: String(fb.whatToMention ?? '').trim(),
        },
        report: {
          overallScore: clamp(Math.round(Number(parsed.overallScore) || 6), 0, 10),
          maxScore: 10,
          summary: String(parsed.summary ?? '').trim(),
          rubric: rubricRaw.slice(0, 4).map((r) => ({
            criterion: String(r.criterion ?? 'Understanding').trim(),
            score: clamp(Math.round(Number(r.score) || 6), 0, 10),
            maxScore: 10,
            note: String(r.note ?? '').trim(),
          })),
          improvements: Array.isArray(parsed.improvements)
            ? parsed.improvements.filter((x): x is string => typeof x === 'string').slice(0, 3)
            : [],
          idealTakeaway: String(parsed.idealTakeaway ?? '').trim(),
        },
      });
    }

    const angleSequence = ['Design choice & intuition', 'Edge-case probe', 'What-if twist', 'Complexity & trade-off'];
    const suggestedAngle = angleSequence[(questionNumber - 1) % angleSequence.length];

    const turnPrompt = [
      `Conduct question ${questionNumber} of ${maxQuestions} in an oral viva.`,
      `Course: ${courseTitle}`,
      `Topic / Lab Experiment: ${topicTitle}`,
      codeOrContext ? `Student lab code / notes:\n${codeOrContext}` : '',
      transcript ? `\nTranscript so far:\n${transcript}` : '',
      '',
      hasStudentReply
        ? 'First grade the student’s latest answer honestly (verdict: "Strong", "Partial", or "Weak", briefNote in 1 sentence, whatToMention in 1 crisp sentence). If their answer was Weak or skipped a key detail, ask a targeted follow-up probing that gap; otherwise ask the next viva question.'
        : 'Set previousFeedback fields to verdict "Partial" and empty strings since no student answer has been given yet.',
      `Target angle: ${suggestedAngle}.`,
      'Ask strictly ONE concise, spoken-style viva question (1–2 sentences max) — never dump answers or multiple sub-questions.',
    ]
      .filter(Boolean)
      .join('\n');

    const response = await withRetry(() =>
      ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: turnPrompt,
        config: {
          systemInstruction: `${personaGuide} Return strictly valid JSON matching the schema.`,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              previousFeedback: {
                type: Type.OBJECT,
                properties: {
                  verdict: { type: Type.STRING },
                  briefNote: { type: Type.STRING },
                  whatToMention: { type: Type.STRING },
                },
                required: ['verdict', 'briefNote', 'whatToMention'],
              },
              nextAngle: { type: Type.STRING },
              nextQuestion: { type: Type.STRING },
            },
            required: ['previousFeedback', 'nextAngle', 'nextQuestion'],
          },
        },
      }),
    );

    const parsed = parseGeminiJson<Record<string, unknown>>(response.text, {});
    const fb = (parsed.previousFeedback ?? {}) as Record<string, unknown>;
    const verdict = fb.verdict === 'Strong' || fb.verdict === 'Weak' ? fb.verdict : 'Partial';

    return res.json({
      done: false,
      previousFeedback: hasStudentReply
        ? {
            verdict,
            briefNote: String(fb.briefNote ?? '').trim(),
            whatToMention: String(fb.whatToMention ?? '').trim(),
          }
        : undefined,
      nextAngle: String(parsed.nextAngle ?? suggestedAngle).trim().slice(0, 48),
      nextQuestion: String(parsed.nextQuestion ?? '').trim(),
    });
  } catch (err) {
    return handleGeminiError(res, err);
  }
});

app.post('/api/prove-questions', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      code: 'NO_API_KEY',
      error: 'Gemini API is not configured in this environment. You can run the built-in offline sample questions instead.',
    });
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const courseTitle = typeof body.courseTitle === 'string' ? body.courseTitle.trim().slice(0, 120) : 'Engineering Course';
  const moduleTitle = typeof body.moduleTitle === 'string' ? body.moduleTitle.trim().slice(0, 140) : '';
  const unit = typeof body.unit === 'string' ? body.unit.trim().slice(0, 40) : 'Unit 1';
  const summary = typeof body.summary === 'string' ? body.summary.trim().slice(0, 320) : '';
  const difficulty = typeof body.difficulty === 'string' ? body.difficulty.trim().slice(0, 20) : 'Medium';
  const claimedConfidence =
    typeof body.claimedConfidence === 'number' && Number.isFinite(body.claimedConfidence)
      ? clamp(Math.round(body.claimedConfidence), 0, 100)
      : 50;
  const keyTerms = Array.isArray(body.keyTerms)
    ? body.keyTerms
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t) => t.trim().slice(0, 48))
        .slice(0, 6)
    : [];
  const existingPrompts = Array.isArray(body.existingPrompts)
    ? body.existingPrompts
        .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
        .map((p) => p.trim().slice(0, 220))
        .slice(0, 8)
    : [];

  if (!moduleTitle) {
    return res.status(400).json({
      code: 'VALIDATION_ERROR',
      error: 'Topic title is required to generate unseen application questions.',
    });
  }

  const prompt = [
    'Design EXACTLY 3 brand-new, UNSEEN application questions that expose the illusion of competence ("things a student only thinks they know").',
    `Course: ${courseTitle}`,
    `Unit: ${unit}`,
    `Topic: ${moduleTitle}`,
    `Difficulty: ${difficulty}`,
    `Student’s self-rated confidence (for calibrating edge-case sharpness only; keep grading fair): ${claimedConfidence}/100.`,
    summary ? `Scope: ${summary}` : '',
    keyTerms.length > 0 ? `Key terms: ${keyTerms.join(', ')}` : '',
    existingPrompts.length > 0
      ? `\nDO NOT repeat, paraphrase, or reuse the same numbers/examples as these previously seen questions:\n${existingPrompts.map((p, i) => `${i + 1}. ${p}`).join('\n')}`
      : '',
    '',
    'Strict question design rules:',
    '- NEVER ask bare textbook definition recall ("Define X", "What is the time complexity of Y?").',
    '- Every question MUST place the student inside a short, crisp concrete scenario (a mini code/algorithm trace, a broken shortcut claimed by a classmate, a subtle parameter tweak, or a counterexample trap).',
    '- Verify every single numerical calculation or trace step carefully before finalizing correctIndex and explanation.',
    '- Use plain Unicode math notation (e.g., O(log n), λ, Σ, →, ≤, ≥, ×, ², ⁻¹) rather than raw LaTeX backslashes.',
    '- skillTested: concise 2–4 word tag (e.g., "Edge-case trace", "Broken shortcut", "Counterexample check").',
    '- scenario: 1–3 crisp sentences setting up the concrete situation, data, or bug.',
    '- prompt: 1 direct, unambiguous question about the scenario.',
    '- Questions 1 and 2: type "mcq", exactly 4 plausible, similar-length options, correctIndex (0–3), empty modelAnswer "", empty expectedPoints [], and a crisp explanation covering why the right option holds and why the tempting trap fails.',
    '- Question 3: type "short", open-ended transfer/debugging check requiring 2–3 sentences, empty options [], correctIndex 0, modelAnswer (2–3 precise sentences), expectedPoints (3–4 short keywords/phrases to look for in the student’s explanation), and explanation (1–2 sentences naming the common misconception caught by this question).',
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const response = await withRetry(() =>
      ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: prompt,
        config: {
          systemInstruction:
            'You are a rigorous, fair Indian engineering instructor testing transfer and debugging mastery for B.Tech and GATE-level students. Return strictly valid JSON matching the requested schema with verified math and zero ambiguous answer keys.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    type: { type: Type.STRING },
                    skillTested: { type: Type.STRING },
                    scenario: { type: Type.STRING },
                    prompt: { type: Type.STRING },
                    options: { type: Type.ARRAY, items: { type: Type.STRING } },
                    correctIndex: { type: Type.INTEGER },
                    modelAnswer: { type: Type.STRING },
                    expectedPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
                    explanation: { type: Type.STRING },
                  },
                  required: [
                    'type',
                    'skillTested',
                    'scenario',
                    'prompt',
                    'options',
                    'correctIndex',
                    'modelAnswer',
                    'expectedPoints',
                    'explanation',
                  ],
                },
              },
            },
            required: ['questions'],
          },
        },
      }),
    );

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      return res.status(502).json({
        code: 'EMPTY_RESPONSE',
        error: 'Gemini returned an empty response. Please retry or use the offline sample questions.',
      });
    }

    const parsed = parseGeminiJson<{ questions?: Array<Record<string, unknown>> }>(rawText);
    const rawQuestions = Array.isArray(parsed.questions) ? parsed.questions : [];
    if (rawQuestions.length < 3) {
      return res.status(502).json({
        code: 'EMPTY_RESPONSE',
        error: 'Could not generate all 3 unseen application questions. Please retry.',
      });
    }

    const questions = rawQuestions.slice(0, 3).map((q, idx) => {
      const options = Array.isArray(q.options)
        ? q.options.filter((o): o is string => typeof o === 'string' && o.trim().length > 0).slice(0, 4)
        : [];
      const isShort = q.type === 'short' || options.length < 2;
      const correctIndex =
        typeof q.correctIndex === 'number' && Number.isFinite(q.correctIndex)
          ? clamp(Math.round(q.correctIndex), 0, Math.max(0, options.length - 1))
          : 0;
      const expectedPoints = Array.isArray(q.expectedPoints)
        ? q.expectedPoints
            .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
            .map((p) => p.trim().slice(0, 48))
            .slice(0, 5)
        : [];

      return {
        id: `prove-${Date.now().toString(36)}-${idx + 1}`,
        type: isShort ? 'short' : 'mcq',
        skillTested:
          typeof q.skillTested === 'string' && q.skillTested.trim()
            ? q.skillTested.trim().slice(0, 48)
            : idx === 2
              ? 'Transfer explanation'
              : 'Applied scenario',
        scenario: typeof q.scenario === 'string' ? q.scenario.trim().slice(0, 600) : '',
        prompt: typeof q.prompt === 'string' ? q.prompt.trim().slice(0, 420) : `Application check ${idx + 1}`,
        options: isShort ? [] : options,
        correctIndex: isShort ? 0 : correctIndex,
        modelAnswer: typeof q.modelAnswer === 'string' ? q.modelAnswer.trim().slice(0, 700) : '',
        expectedPoints,
        explanation: typeof q.explanation === 'string' ? q.explanation.trim().slice(0, 650) : '',
      };
    });

    return res.json({
      source: 'gemini',
      questions,
    });
  } catch (err) {
    return handleGeminiError(res, err);
  }
});

app.post('/api/teach-junior', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      code: 'NO_API_KEY',
      error: 'Gemini API is not configured. Use the built-in offline junior simulation below instead.',
    });
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const courseTitle = typeof body.courseTitle === 'string' ? body.courseTitle.trim().slice(0, 120) : 'Engineering';
  const moduleTitle = typeof body.moduleTitle === 'string' ? body.moduleTitle.trim().slice(0, 140) : '';
  const summary = typeof body.summary === 'string' ? body.summary.trim().slice(0, 320) : '';
  const turn = clamp(Math.round(Number(body.turn) || 1), 1, 4);
  const finish = body.finish === true || turn >= 4;
  const plantedMisconception =
    typeof body.plantedMisconception === 'string' ? body.plantedMisconception.trim().slice(0, 300) : '';
  const historyRaw = Array.isArray(body.history) ? (body.history as Array<Record<string, unknown>>) : [];
  const history = historyRaw
    .filter((h) => (h.role === 'junior' || h.role === 'student') && typeof h.text === 'string')
    .slice(-10)
    .map((h) => ({
      role: h.role as 'junior' | 'student',
      text: String(h.text).trim().slice(0, 1200),
    }));

  if (!moduleTitle) {
    return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Topic title is required.' });
  }

  const transcript = history
    .map((h) => `${h.role === 'junior' ? 'Confused Junior' : 'Senior (Student)'}: ${h.text}`)
    .join('\n');

  try {
    if (finish) {
      const prompt = [
        `Evaluate how clearly an engineering student taught "${moduleTitle}" (${courseTitle}) to a confused junior.`,
        plantedMisconception ? `The deliberate misconception planted by the junior was: "${plantedMisconception}".` : '',
        '',
        'Conversation transcript:',
        transcript,
        '',
        'Score honestly based ONLY on what the student actually wrote:',
        '- clarityScore: integer 0–100 (reward plain-language intuition, accurate mechanism, and crisp example; penalize vague bluffing or agreeing with the wrong statement).',
        '- caughtMisconception: true ONLY if the student clearly identified and corrected the junior’s misconception (false if they agreed with it or dodged it).',
        '- misconceptionSummary: 1 crisp sentence stating the exact misconception and the true rule.',
        '- feedback: 2 direct, encouraging sentences on what worked and where their explanation wobbled.',
        '- nextTip: 1 concrete line to lock in before their retest.',
      ]
        .filter(Boolean)
        .join('\n');

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: prompt,
          config: {
            systemInstruction:
              'You grade Feynman-technique teach-back dialogues strictly and supportively. Return valid JSON matching the schema.',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                clarityScore: { type: Type.INTEGER },
                caughtMisconception: { type: Type.BOOLEAN },
                misconceptionSummary: { type: Type.STRING },
                feedback: { type: Type.STRING },
                nextTip: { type: Type.STRING },
              },
              required: ['clarityScore', 'caughtMisconception', 'misconceptionSummary', 'feedback', 'nextTip'],
            },
          },
        }),
      );

      const parsed = parseGeminiJson<Record<string, unknown>>(response.text, {});
      return res.json({
        done: true,
        report: {
          clarityScore: clamp(Math.round(Number(parsed.clarityScore) || 60), 0, 100),
          caughtMisconception: parsed.caughtMisconception === true,
          misconceptionSummary: String(parsed.misconceptionSummary ?? plantedMisconception).trim(),
          feedback: String(parsed.feedback ?? '').trim(),
          nextTip: String(parsed.nextTip ?? '').trim(),
          completedAt: new Date().toISOString(),
          source: 'gemini',
        },
      });
    }

    const turnInstruction =
      turn === 1
        ? 'Turn 1 (Opening doubt): Ask ONE friendly, slightly confused 1–2 sentence question asking the student to explain the core idea of this topic in plain words like a helpful senior.'
        : turn === 2
          ? 'Turn 2 (Follow-up WITH planted misconception): React naturally in 1 short sentence to what the senior just explained, THEN casually state ONE realistic, plausible, technically WRONG misconception about this topic and ask "Wait, so that means [wrong shortcut], right?" Never warn them it is a misconception! Also record that exact misconception privately in the misconceptionField.'
          : 'Turn 3 (Edge-case pushback): React naturally to whether they corrected your assumption, and ask ONE quick concrete "what happens if..." follow-up question to make sure it really clicks.';

    const prompt = [
      `Roleplay a curious, confused Indian engineering junior asking a senior for help with "${moduleTitle}" (${courseTitle}).`,
      summary ? `Topic scope: ${summary}` : '',
      transcript ? `\nDialogue so far:\n${transcript}` : '',
      '',
      turnInstruction,
      'Keep your message to 2–3 crisp, conversational sentences using plain Unicode math (no raw LaTeX backslashes).',
    ]
      .filter(Boolean)
      .join('\n');

    const response = await withRetry(() =>
      ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: prompt,
        config: {
          systemInstruction:
            'You play an authentic, earnest second-year engineering junior learning from a senior. Never lecture or give away the full correct explanation yourself. Return strictly valid JSON matching the schema.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              juniorMessage: { type: Type.STRING },
              misconceptionField: { type: Type.STRING },
            },
            required: ['juniorMessage', 'misconceptionField'],
          },
        },
      }),
    );

    const parsed = parseGeminiJson<Record<string, unknown>>(response.text, {});
    return res.json({
      done: false,
      containsMisconception: turn === 2,
      plantedMisconception:
        turn === 2 ? String(parsed.misconceptionField ?? '').trim().slice(0, 300) : plantedMisconception,
      juniorMessage: String(parsed.juniorMessage ?? '').trim(),
    });
  } catch (err) {
    return handleGeminiError(res, err);
  }
});

app.post('/api/mock-exam', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      code: 'NO_API_KEY',
      error: 'Gemini API is not configured. You can launch the offline 10-question sample mock below instead.',
    });
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const mode = body.mode === 'plan' ? 'plan' : 'generate';
  const courseTitle = typeof body.courseTitle === 'string' ? body.courseTitle.trim().slice(0, 120) : 'Course';

  try {
    if (mode === 'plan') {
      const results = Array.isArray(body.results) ? body.results.slice(0, 15) : [];
      const hoursBudget = clamp(Number(body.hoursBudget) || 12, 2, 32);
      const prompt = [
        `A student just finished a 10-question mock exam in "${courseTitle}".`,
        `Available study hours across the next 48 hours: ${hoursBudget} hrs.`,
        `Module performance JSON:\n${JSON.stringify(results)}`,
        '',
        'Produce a crisp, practical "Last 48 Hours Focus Plan" allocating exact modules, windows (e.g., "Day 1 · Morning", "Day 1 · Evening", "Day 2 · Morning", "Day 2 · Final Recap"), realistic hours summing near the budget, concrete focus task, and priority ("High", "Medium", or "Quick check").',
      ].join('\n');

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: prompt,
          config: {
            systemInstruction:
              'You are a pragmatic Indian university exam strategist. Return strictly valid JSON matching the schema.',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                summary: { type: Type.STRING },
                slots: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      window: { type: Type.STRING },
                      moduleTitle: { type: Type.STRING },
                      hours: { type: Type.NUMBER },
                      focus: { type: Type.STRING },
                      priority: { type: Type.STRING },
                    },
                    required: ['window', 'moduleTitle', 'hours', 'focus', 'priority'],
                  },
                },
                examDayTip: { type: Type.STRING },
              },
              required: ['summary', 'slots', 'examDayTip'],
            },
          },
        }),
      );

      const parsed = parseGeminiJson<Record<string, unknown>>(response.text, {});
      const rawSlots = Array.isArray(parsed.slots) ? (parsed.slots as Array<Record<string, unknown>>) : [];
      return res.json({
        summary: String(parsed.summary ?? '').trim(),
        slots: rawSlots.slice(0, 8).map((s) => ({
          window: String(s.window ?? 'Study block').trim(),
          moduleTitle: String(s.moduleTitle ?? '').trim(),
          hours: roundHalf(clamp(Number(s.hours) || 1, 0.5, 5)),
          focus: String(s.focus ?? '').trim(),
          priority: s.priority === 'High' || s.priority === 'Quick check' ? s.priority : 'Medium',
        })),
        examDayTip: String(parsed.examDayTip ?? '').trim(),
      });
    }

    const modulesRaw = Array.isArray(body.modules) ? (body.modules as Array<Record<string, unknown>>) : [];
    if (modulesRaw.length === 0) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'At least one syllabus module is required.' });
    }
    const mods = modulesRaw.slice(0, 14).map((m) => ({
      id: String(m.id ?? ''),
      title: String(m.title ?? '').slice(0, 96),
      priority: clamp(Number(m.priority) || 75, 40, 99),
      mastery: m.masteryScore === null || m.masteryScore === undefined ? 'untested' : `${m.masteryScore}%`,
      difficulty: String(m.difficulty ?? 'Medium'),
    }));
    const modById = new Map(mods.map((m) => [m.id, m]));

    const prompt = [
      `Generate a balanced 10-question mock exam for "${courseTitle}".`,
      'Weight more questions toward higher priority and lower/untested mastery modules.',
      'Modules:',
      ...mods.map((m) => `- id="${m.id}" | ${m.title} | priority ${m.priority} | mastery ${m.mastery} | ${m.difficulty}`),
      '',
      'Mix requirements:',
      '- EXACTLY 10 questions: 7 type "mcq" (4 concise options each, correctIndex 0–3) and 3 type "short" (numerical or conceptual application with options: [], modelAnswer, expectedPoints).',
      '- Difficulty spread: 3 "Easy", 4 "Medium", 3 "Hard".',
      '- Use exact moduleId from the list above and plain Unicode math notation (no raw LaTeX backslashes).',
    ].join('\n');

    const response = await withRetry(() =>
      ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: prompt,
        config: {
          systemInstruction:
            'You author realistic, balanced Indian university engineering mock exams with verified numerical answer keys. Return strictly valid JSON matching the schema.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    moduleId: { type: Type.STRING },
                    difficulty: { type: Type.STRING },
                    type: { type: Type.STRING },
                    prompt: { type: Type.STRING },
                    options: { type: Type.ARRAY, items: { type: Type.STRING } },
                    correctIndex: { type: Type.INTEGER },
                    modelAnswer: { type: Type.STRING },
                    expectedPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
                    explanation: { type: Type.STRING },
                  },
                  required: [
                    'moduleId',
                    'difficulty',
                    'type',
                    'prompt',
                    'options',
                    'correctIndex',
                    'modelAnswer',
                    'expectedPoints',
                    'explanation',
                  ],
                },
              },
            },
            required: ['questions'],
          },
        },
      }),
    );

    const parsed = parseGeminiJson<{ questions?: Array<Record<string, unknown>> }>(response.text, {});
    const raw = Array.isArray(parsed.questions) ? parsed.questions : [];
    const questions = raw.slice(0, 10).map((q, idx) => {
      const fallbackMod = mods[idx % mods.length];
      const matched = typeof q.moduleId === 'string' ? modById.get(q.moduleId) ?? fallbackMod : fallbackMod;
      const options = Array.isArray(q.options)
        ? q.options.filter((o): o is string => typeof o === 'string' && o.trim().length > 0).slice(0, 4)
        : [];
      const isShort = q.type === 'short' || options.length < 2;
      const difficulty = q.difficulty === 'Easy' || q.difficulty === 'Hard' ? q.difficulty : 'Medium';
      return {
        id: `mock-q-${idx + 1}`,
        moduleId: matched.id,
        moduleTitle: matched.title,
        difficulty,
        type: isShort ? 'short' : 'mcq',
        prompt: String(q.prompt ?? '').trim(),
        options: isShort ? [] : options,
        correctIndex: isShort ? 0 : clamp(Math.round(Number(q.correctIndex) || 0), 0, options.length - 1),
        modelAnswer: String(q.modelAnswer ?? '').trim(),
        expectedPoints: Array.isArray(q.expectedPoints)
          ? q.expectedPoints.filter((p): p is string => typeof p === 'string').slice(0, 4)
          : [],
        explanation: String(q.explanation ?? '').trim(),
      };
    });

    if (questions.length === 0) {
      return res.status(502).json({ code: 'EMPTY_RESPONSE', error: 'Mock exam returned empty. Please retry.' });
    }

    return res.json({ source: 'gemini', questions });
  } catch (err) {
    return handleGeminiError(res, err);
  }
});

app.post('/api/skip-impact', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      code: 'NO_API_KEY',
      error: 'Gemini API is not configured. Use the instant offline calculation below instead.',
    });
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const deadline = typeof body.deadline === 'string' ? body.deadline.slice(0, 24) : '';
  const currentReadiness = clamp(Number(body.currentReadiness) || 0, 0, 100);
  const remainingHours = clamp(Number(body.remainingHours) || 0, 0, 300);
  const selectedModules = Array.isArray(body.selectedModules) ? body.selectedModules.slice(0, 15) : [];
  const allRemainingModules = Array.isArray(body.allRemainingModules) ? body.allRemainingModules.slice(0, 25) : [];

  if (selectedModules.length === 0) {
    return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Select at least one module to simulate skipping.' });
  }

  const prompt = [
    'You are an expert academic strategist for Indian engineering and university students preparing for exams under time pressure.',
    `Overall exam/deadline: ${deadline}`,
    `Current overall readiness: ${currentReadiness}%`,
    `Total remaining study hours available: ${remainingHours}`,
    'Student is considering SKIPPING the following modules:',
    JSON.stringify(selectedModules),
    'Full list of remaining modules (with mastery, priority, estimated hours, difficulty):',
    JSON.stringify(allRemainingModules),
    '',
    'Analyze the impact of completely skipping the selected modules honestly and realistically. Prefer reducing depth / light revision over a complete skip when high-priority or foundational modules are chosen. Keep tone supportive, direct, and grounded.',
  ].join('\n');

  try {
    const response = await withRetry(() =>
      ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: prompt,
        config: {
          systemInstruction:
            'Return strictly valid JSON matching the exact academic skip-impact schema with realistic numbers.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              newReadiness: { type: Type.NUMBER },
              readinessDrop: { type: Type.NUMBER },
              hoursFreed: { type: Type.NUMBER },
              riskLevel: { type: Type.STRING },
              riskExplanation: { type: Type.STRING },
              affectedHighPriorityTopics: { type: Type.ARRAY, items: { type: Type.STRING } },
              recommendation: { type: Type.STRING },
              smarterAlternative: {
                type: Type.OBJECT,
                properties: {
                  action: { type: Type.STRING },
                  modulesToKeepLight: { type: Type.ARRAY, items: { type: Type.STRING } },
                  suggestedTimeAllocation: { type: Type.STRING },
                },
                required: ['action', 'modulesToKeepLight', 'suggestedTimeAllocation'],
              },
              motivationalNote: { type: Type.STRING },
            },
            required: [
              'newReadiness',
              'readinessDrop',
              'hoursFreed',
              'riskLevel',
              'riskExplanation',
              'affectedHighPriorityTopics',
              'recommendation',
              'smarterAlternative',
              'motivationalNote',
            ],
          },
        },
      }),
    );

    const parsed = parseGeminiJson<Record<string, unknown>>(response.text, {});
    const alt = (parsed.smarterAlternative ?? {}) as Record<string, unknown>;
    const riskRaw = String(parsed.riskLevel ?? 'Medium');
    const riskLevel =
      riskRaw === 'Low' || riskRaw === 'Medium' || riskRaw === 'High' || riskRaw === 'Critical'
        ? riskRaw
        : 'Medium';
    const newReadiness = clamp(Math.round(Number(parsed.newReadiness) || 0), 0, 100);
    const readinessDrop = clamp(Math.round(Number(parsed.readinessDrop) || 0), 0, 100);

    return res.json({
      source: 'gemini',
      newReadiness,
      readinessDrop,
      hoursFreed: Math.round(clamp(Number(parsed.hoursFreed) || 0, 0, 200) * 10) / 10,
      riskLevel,
      riskExplanation: String(parsed.riskExplanation ?? '').trim(),
      affectedHighPriorityTopics: Array.isArray(parsed.affectedHighPriorityTopics)
        ? parsed.affectedHighPriorityTopics.filter((x): x is string => typeof x === 'string').slice(0, 8)
        : [],
      recommendation: String(parsed.recommendation ?? '').trim(),
      smarterAlternative: {
        action: String(alt.action ?? 'Reduce depth instead of full skip').trim(),
        modulesToKeepLight: Array.isArray(alt.modulesToKeepLight)
          ? alt.modulesToKeepLight.filter((x): x is string => typeof x === 'string').slice(0, 8)
          : [],
        suggestedTimeAllocation: String(alt.suggestedTimeAllocation ?? '').trim(),
      },
      motivationalNote: String(parsed.motivationalNote ?? '').trim(),
    });
  } catch (err) {
    return handleGeminiError(res, err);
  }
});

app.post('/api/resolve-overlaps', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      code: 'NO_API_KEY',
      error: 'Gemini API is not configured. The built-in offline graph resolver below is already active.',
    });
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const rawSubjects = Array.isArray(body.subjects) ? body.subjects.slice(0, 6) : [];
  if (rawSubjects.length < 2) {
    return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Select at least 2 subjects to resolve overlaps.' });
  }

  const rawConfig =
    typeof body.config === 'object' && body.config !== null
      ? (body.config as Partial<OverlapSolverConfig>)
      : {};

  const modules: SolverModuleInput[] = [];
  for (const sRaw of rawSubjects) {
    if (typeof sRaw !== 'object' || sRaw === null) continue;
    const s = sRaw as Record<string, unknown>;
    const subjectLabel = String(s.subject ?? 'Course').trim().slice(0, 120);
    const inferredCode = subjectLabel.split(/[·—:-]/)[0]?.trim().slice(0, 20) || 'SUBJ';
    const courseCode = String(s.courseCode ?? inferredCode).trim().slice(0, 20);
    const examDate = String(s.examDate ?? '').trim().slice(0, 16);
    const mods = Array.isArray(s.modules) ? s.modules.slice(0, 16) : [];
    mods.forEach((mRaw, idx) => {
      if (modules.length >= 44 || typeof mRaw !== 'object' || mRaw === null) return;
      const m = mRaw as Record<string, unknown>;
      const id = String(m.id ?? `${courseCode}-${idx}`).trim().slice(0, 64);
      const diffRaw = String(m.difficulty ?? 'Medium');
      const difficulty: Difficulty =
        diffRaw === 'Easy' || diffRaw === 'Hard' ? diffRaw : 'Medium';
      modules.push({
        id,
        title: String(m.title ?? 'Topic').trim().slice(0, 140),
        subject: subjectLabel,
        courseCode,
        examDate,
        unit: typeof m.unit === 'string' ? m.unit.slice(0, 48) : undefined,
        summary: typeof m.summary === 'string' ? m.summary.slice(0, 260) : undefined,
        keyTerms: Array.isArray(m.keyTerms) ? m.keyTerms.map(String).slice(0, 8) : [],
        estimatedHours: roundHalf(clamp(Number(m.estimatedHours) || 1.5, 0.5, 10)),
        priority: clamp(Math.round(Number(m.priority) || 75), 1, 100),
        difficulty,
        completed: Boolean(m.completed),
        unitIndex: idx,
      });
    });
  }

  if (modules.length < 2) {
    return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'At least 2 modules are required across selected courses.' });
  }

  const openMods = modules.filter((m) => !m.completed);
  const targetMods = openMods.length >= 2 ? openMods : modules;

  try {
    // Stage 1: Semantic embeddings via gemini-embedding-2 for cross-subject cosine similarity
    let embeddings: Record<string, number[]> | null = null;
    try {
      const contents = targetMods.map((m) =>
        `${m.courseCode} ${m.title}. ${m.keyTerms?.join(', ') ?? ''} ${m.summary ?? ''}`.trim(),
      );
      const embRes = await withRetry(
        () =>
          ai.models.embedContent({
            model: GEMINI_EMBEDDING_MODEL,
            contents,
          }),
        2,
      );
      if (Array.isArray(embRes.embeddings) && embRes.embeddings.length === targetMods.length) {
        const mapped: Record<string, number[]> = {};
        let validCount = 0;
        targetMods.forEach((m, idx) => {
          const vals = embRes.embeddings?.[idx]?.values;
          if (Array.isArray(vals) && vals.length > 0) {
            // Keep compact precision so client sliders can re-cluster without another API call
            mapped[m.id] = vals.map((v) => Math.round(v * 10000) / 10000);
            validCount += 1;
          }
        });
        if (validCount >= 2) embeddings = mapped;
      }
    } catch (embErr) {
      const embStatus = getStatusCode(embErr);
      if (embStatus === 400 || embStatus === 403 || embStatus === 429) {
        throw embErr;
      }
      embeddings = null;
    }

    const candidates = computeCrossSubjectCandidates(targetMods, embeddings, 0.48).slice(0, 14);

    // Stage 2: Gemini relationship classification, directionality, concept tags, and narrative strategy
    const prompt = [
      'You are an expert curriculum graph architect for Indian engineering university exams.',
      'Below are modules across multiple courses and the highest-scoring cross-subject similarity candidates:',
      'Modules:',
      JSON.stringify(
        targetMods.map((m) => ({
          id: m.id,
          courseCode: m.courseCode,
          title: m.title,
          summary: m.summary ?? '',
          priority: m.priority,
          hours: m.estimatedHours,
        })),
      ),
      'Top cross-subject similarity pairs:',
      JSON.stringify(
        candidates.map((c) => ({
          aId: c.aId,
          aTitle: c.aTitle,
          bId: c.bId,
          bTitle: c.bTitle,
          similarity: c.similarity,
        })),
      ),
      '',
      'Return directed edges (fromId -> toId where fromId is the foundational prerequisite to study FIRST, across different courses only) for genuine conceptual overlaps, prerequisites, or shared techniques. Reject false positives and add any subtle conceptual links missed above (max 12 edges).',
      'Also return compact shared conceptTags per module (for set-cover grouping), a crisp 2-3 sentence studyStrategySummary referencing the cross-subject sequence, and up to 4 short ordering warnings.',
    ].join('\n');

    const response = await withRetry(() =>
      ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: prompt,
        config: {
          systemInstruction:
            'Return strictly valid JSON matching the schema using ONLY exact module ids provided.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              edges: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    fromId: { type: Type.STRING },
                    toId: { type: Type.STRING },
                    concept: { type: Type.STRING },
                    relationship: {
                      type: Type.STRING,
                      enum: ['Foundation', 'Application', 'Shared Technique', 'Prerequisite'],
                    },
                    confidence: { type: Type.NUMBER },
                    rationale: { type: Type.STRING },
                  },
                  required: ['fromId', 'toId', 'concept', 'relationship', 'confidence', 'rationale'],
                },
              },
              moduleConcepts: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    moduleId: { type: Type.STRING },
                    concepts: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                  required: ['moduleId', 'concepts'],
                },
              },
              studyStrategySummary: { type: Type.STRING },
              warnings: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['edges', 'moduleConcepts', 'studyStrategySummary', 'warnings'],
          },
        },
      }),
    );

    const parsed = parseGeminiJson<Record<string, unknown>>(response.text, {});
    const validRel = new Set<ConflictRelation>(['Foundation', 'Application', 'Shared Technique', 'Prerequisite']);
    const rawEdges = Array.isArray(parsed.edges) ? (parsed.edges as Array<Record<string, unknown>>) : [];
    const aiEdges: AiProposedConflictEdge[] = rawEdges
      .slice(0, 14)
      .map((e) => ({
        fromId: String(e.fromId ?? '').trim(),
        toId: String(e.toId ?? '').trim(),
        concept: String(e.concept ?? '').trim().slice(0, 120),
        relationship: validRel.has(e.relationship as ConflictRelation)
          ? (e.relationship as ConflictRelation)
          : 'Shared Technique',
        confidence: clamp(Number(e.confidence) || 0.78, 0.4, 0.99),
        rationale: String(e.rationale ?? '').trim().slice(0, 260),
      }))
      .filter((e) => e.fromId && e.toId && e.fromId !== e.toId);

    const moduleConcepts: Record<string, string[]> = {};
    const rawConcepts = Array.isArray(parsed.moduleConcepts)
      ? (parsed.moduleConcepts as Array<Record<string, unknown>>)
      : [];
    for (const entry of rawConcepts) {
      const mid = String(entry.moduleId ?? '').trim();
      if (!mid || !Array.isArray(entry.concepts)) continue;
      moduleConcepts[mid] = entry.concepts.map((c) => String(c).trim()).filter(Boolean).slice(0, 6);
    }

    // Stage 3: Deterministic graph resolution (Tarjan SCC, feedback-arc break, PageRank, Union-Find, Set Cover, Kahn topo sort, CPM, EDF)
    const resolved = runHybridConflictResolver({
      modules: targetMods,
      config: rawConfig,
      embeddings,
      aiEdges,
      moduleConcepts,
      aiSummary: String(parsed.studyStrategySummary ?? '').trim(),
      aiWarnings: Array.isArray(parsed.warnings)
        ? parsed.warnings.filter((w): w is string => typeof w === 'string').slice(0, 4)
        : [],
      source: 'gemini',
    });

    return res.json(resolved);
  } catch (err) {
    return handleGeminiError(res, err);
  }
});

type StudentToolSpec = {
  system: string;
  buildPrompt: (input: Record<string, unknown>) => string;
  schema: Record<string, unknown>;
};

const STUDENT_TOOLS: Record<string, StudentToolSpec> = {
  'mistake-forensics': {
    system:
      'You are an engineering error-pattern debugger diagnosing root cognitive/technical bugs in exam solutions and student code. Never just give a generic textbook dump; pinpoint the exact failure pattern and build targeted fix-it drills. Use plain Unicode math.',
    buildPrompt: (i) =>
      `Course: ${String(i.courseTitle ?? '').slice(0, 100)}\nTopic: ${String(i.topic ?? '').slice(0, 120)}\nStudent mistakes / bug log:\n${String(i.text ?? '').slice(0, 6000)}\n\nDiagnose recurring root error patterns (e.g., Sign flip, Off-by-one, Misread constraint, Wrong theorem condition, Complexity slip, Base-case omission), give a crisp prevention checklist (3–4 checks), and produce 3 targeted multiple-choice "fix-it" drills (4 options each, correctIndex 0–3, explanation) attacking those exact bugs.`,
    schema: {
      type: Type.OBJECT,
      properties: {
        headline: { type: Type.STRING },
        patterns: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              category: { type: Type.STRING },
              severity: { type: Type.STRING },
              frequencyLabel: { type: Type.STRING },
              rootCause: { type: Type.STRING },
              guardrailRule: { type: Type.STRING },
            },
            required: ['category', 'severity', 'frequencyLabel', 'rootCause', 'guardrailRule'],
          },
        },
        preventionChecklist: { type: Type.ARRAY, items: { type: Type.STRING } },
        drills: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              patternTag: { type: Type.STRING },
              prompt: { type: Type.STRING },
              options: { type: Type.ARRAY, items: { type: Type.STRING } },
              correctIndex: { type: Type.INTEGER },
              explanation: { type: Type.STRING },
            },
            required: ['patternTag', 'prompt', 'options', 'correctIndex', 'explanation'],
          },
        },
      },
      required: ['headline', 'patterns', 'preventionChecklist', 'drills'],
    },
  },
  'concept-graph': {
    system:
      'You are a university engineering curriculum mapper explaining prerequisite chains and real-world motivation with crisp plain Unicode math.',
    buildPrompt: (i) =>
      `Course: ${String(i.courseTitle ?? '').slice(0, 100)}\nTarget tough topic: ${String(i.topic ?? '').slice(0, 140)}\n\nReturn:\n- whyItMatters (2 crisp sentences answering "Why am I learning this?")\n- coreMentalModel (1 crisp sentence)\n- prerequisites: 3–4 foundational concepts needed FIRST (id, name, level: "Core"|"Helpful", whyNeeded, quickDiagnosticQuestion, miniLesson: 3–4 clear sentences, workedExample)\n- downstream: 3–4 later semester topics, internships, or real engineering systems that rely on this topic (name, context, connection).`,
    schema: {
      type: Type.OBJECT,
      properties: {
        topic: { type: Type.STRING },
        whyItMatters: { type: Type.STRING },
        coreMentalModel: { type: Type.STRING },
        prerequisites: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              name: { type: Type.STRING },
              level: { type: Type.STRING },
              whyNeeded: { type: Type.STRING },
              quickDiagnosticQuestion: { type: Type.STRING },
              miniLesson: { type: Type.STRING },
              workedExample: { type: Type.STRING },
            },
            required: ['id', 'name', 'level', 'whyNeeded', 'quickDiagnosticQuestion', 'miniLesson', 'workedExample'],
          },
        },
        downstream: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              context: { type: Type.STRING },
              connection: { type: Type.STRING },
            },
            required: ['name', 'context', 'connection'],
          },
        },
      },
      required: ['topic', 'whyItMatters', 'coreMentalModel', 'prerequisites', 'downstream'],
    },
  },
  'slide-diagram': {
    system:
      'You turn dense messy lecture notes or slides into compact visual mental models, clean flowcharts, and comparison tables using Unicode math.',
    buildPrompt: (i) =>
      `Topic / title: ${String(i.title ?? '').slice(0, 120)}\nRaw messy lecture notes:\n${String(i.notes ?? '').slice(0, 7000)}\n\nProduce:\n- title\n- oneLineModel (compact mental model)\n- flowSteps: 4–6 ordered flowchart nodes (step, title, detail, branchNote — optional condition/decision arrow label or empty string)\n- comparison: { heading, columns (3 column names), rows (3–5 rows of exactly 3 short cell strings) }\n- beforeAfter: { beforeTitle, beforePoints (3 items), afterTitle, afterPoints (3 items) } showing naive/before state vs optimized/after state.`,
    schema: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        oneLineModel: { type: Type.STRING },
        flowSteps: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              step: { type: Type.INTEGER },
              title: { type: Type.STRING },
              detail: { type: Type.STRING },
              branchNote: { type: Type.STRING },
            },
            required: ['step', 'title', 'detail', 'branchNote'],
          },
        },
        comparison: {
          type: Type.OBJECT,
          properties: {
            heading: { type: Type.STRING },
            columns: { type: Type.ARRAY, items: { type: Type.STRING } },
            rows: { type: Type.ARRAY, items: { type: Type.ARRAY, items: { type: Type.STRING } } },
          },
          required: ['heading', 'columns', 'rows'],
        },
        beforeAfter: {
          type: Type.OBJECT,
          properties: {
            beforeTitle: { type: Type.STRING },
            beforePoints: { type: Type.ARRAY, items: { type: Type.STRING } },
            afterTitle: { type: Type.STRING },
            afterPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['beforeTitle', 'beforePoints', 'afterTitle', 'afterPoints'],
        },
      },
      required: ['title', 'oneLineModel', 'flowSteps', 'comparison', 'beforeAfter'],
    },
  },
  'commute-brief': {
    system:
      'You write warm, crisp spoken-first audio study scripts tailored for Indian day-scholar students commuting by bus, metro, or train. Write sentences that sound natural when read aloud (no ugly raw markdown or symbols).',
    buildPrompt: (i) =>
      `Topic: ${String(i.topic ?? '').slice(0, 140)}\nCommute length (minutes): ${clamp(Number(i.minutes) || 15, 5, 60)}\nNotes/context:\n${String(i.notes ?? '').slice(0, 5000)}\n\nCreate:\n- title\n- estimatedMinutes (number)\n- segments: 3–4 short spoken briefing chapters (heading, spokenScript: 3–4 natural spoken sentences, checkpointPrompt: 1 quick mental yes/no or recall pause question, checkpointAnswer: 1 crisp sentence)\n- recapQuiz: 3 quick post-commute 4-option MCQs (prompt, options, correctIndex, explanation).`,
    schema: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        estimatedMinutes: { type: Type.INTEGER },
        segments: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              heading: { type: Type.STRING },
              spokenScript: { type: Type.STRING },
              checkpointPrompt: { type: Type.STRING },
              checkpointAnswer: { type: Type.STRING },
            },
            required: ['heading', 'spokenScript', 'checkpointPrompt', 'checkpointAnswer'],
          },
        },
        recapQuiz: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              prompt: { type: Type.STRING },
              options: { type: Type.ARRAY, items: { type: Type.STRING } },
              correctIndex: { type: Type.INTEGER },
              explanation: { type: Type.STRING },
            },
            required: ['prompt', 'options', 'correctIndex', 'explanation'],
          },
        },
      },
      required: ['title', 'estimatedMinutes', 'segments', 'recapQuiz'],
    },
  },
  'paper-practice': {
    system:
      'You convert dense professor handouts, slides, and readings into core rules and graded step-by-step practice problems (Easy → Medium → Exam-Hard) with progressive hints that avoid spoiling the final answer too early. Use plain Unicode math.',
    buildPrompt: (i) =>
      `Handout / slide title: ${String(i.title ?? '').slice(0, 120)}\nMaterial:\n${String(i.content ?? '').slice(0, 7500)}\n\nExtract 3–5 coreRules (rule, whenToUse) and generate EXACTLY 3 graded practice problems ("Easy", "Medium", "Exam-Hard") each with title, difficulty, prompt, hints (array of 3 progressive hints from gentle nudge → setup → key calculation), and solution (concise step-by-step final answer).`,
    schema: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        coreRules: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              rule: { type: Type.STRING },
              whenToUse: { type: Type.STRING },
            },
            required: ['rule', 'whenToUse'],
          },
        },
        problems: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              difficulty: { type: Type.STRING },
              prompt: { type: Type.STRING },
              hints: { type: Type.ARRAY, items: { type: Type.STRING } },
              solution: { type: Type.STRING },
            },
            required: ['title', 'difficulty', 'prompt', 'hints', 'solution'],
          },
        },
      },
      required: ['title', 'coreRules', 'problems'],
    },
  },
  'lab-integrator': {
    system:
      'You map Indian engineering lab manuals and experiments onto the exact theory syllabus modules they depend on, estimate realistic prep hours, and draft sharp pre-lab checklists.',
    buildPrompt: (i) =>
      `Course: ${String(i.courseTitle ?? '').slice(0, 120)}\nExisting theory modules:\n${JSON.stringify(Array.isArray(i.modules) ? i.modules.slice(0, 18) : [])}\n\nLab manual / experiment list:\n${String(i.labText ?? '').slice(0, 6000)}\n\nReturn 3–8 structured experiments with title, dependsOnTheory (1–3 theory module titles), estimatedHours (0.5 to 3.0), difficulty ("Easy"|"Medium"|"Hard"), objective (1 crisp sentence), and preLabChecklist (3–4 short actionable checks).`,
    schema: {
      type: Type.OBJECT,
      properties: {
        summary: { type: Type.STRING },
        experiments: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              dependsOnTheory: { type: Type.ARRAY, items: { type: Type.STRING } },
              estimatedHours: { type: Type.NUMBER },
              difficulty: { type: Type.STRING },
              objective: { type: Type.STRING },
              preLabChecklist: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['title', 'dependsOnTheory', 'estimatedHours', 'difficulty', 'objective', 'preLabChecklist'],
          },
        },
      },
      required: ['summary', 'experiments'],
    },
  },
  'lab-report': {
    system:
      'You are an academic integrity-first lab report companion. CRITICAL GUARDRAIL: NEVER invent, fabricate, alter, or fill in fake numerical measurements or observations. Analyze ONLY the real numbers provided by the student; if data is missing or anomalous, transparently flag it and explain physically plausible causes and how to re-measure.',
    buildPrompt: (i) =>
      `Experiment: ${String(i.title ?? '').slice(0, 140)}\nAim / notes: ${String(i.aim ?? '').slice(0, 800)}\nStudent-recorded trials (JSON — analyze ONLY these numbers, never invent new readings):\n${JSON.stringify(Array.isArray(i.readings) ? i.readings.slice(0, 20) : [])}\nClient-computed stats summary: ${String(i.statsSummary ?? '').slice(0, 500)}\n\nReturn structured guidance: integrityNote (1 sentence confirming only supplied readings were analyzed), hypothesis (crisp testable sentence), anomalyNotes (array explaining any outlier or trend visible in the supplied readings), errorSources (3–4 specific systematic/random sources of error with mitigation), conclusionDraft (3–4 honest scientific sentences referencing only the supplied metrics), and missingChecks (2–3 items the student must still fill from their own lab sheet).`,
    schema: {
      type: Type.OBJECT,
      properties: {
        integrityNote: { type: Type.STRING },
        hypothesis: { type: Type.STRING },
        anomalyNotes: { type: Type.ARRAY, items: { type: Type.STRING } },
        errorSources: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              source: { type: Type.STRING },
              type: { type: Type.STRING },
              mitigation: { type: Type.STRING },
            },
            required: ['source', 'type', 'mitigation'],
          },
        },
        conclusionDraft: { type: Type.STRING },
        missingChecks: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ['integrityNote', 'hypothesis', 'anomalyNotes', 'errorSources', 'conclusionDraft', 'missingChecks'],
    },
  },
  'skill-bridge': {
    system:
      'You bridge Indian engineering course syllabi to real-world software/hardware skills, internships, and buildable weekend mini-projects.',
    buildPrompt: (i) =>
      `Course: ${String(i.courseTitle ?? '').slice(0, 120)}\nTarget role / domain: ${String(i.targetRole ?? '').slice(0, 120)}\nSyllabus modules:\n${JSON.stringify(Array.isArray(i.modules) ? i.modules.slice(0, 16) : [])}\n\nReturn:\n- gapSummary (2 crisp sentences)\n- syllabusMappings: 4–6 items mapping a syllabus topic to an industry skill, statusHint ("Foundational"|"Direct interview overlap"|"Needs practical build"), and missingPrereq (short phrase or "None")\n- projects: EXACTLY 3 bite-sized buildable mini-projects (title, pitch, difficulty: "Starter"|"Intermediate"|"Portfolio", skillsPracticed: 3–4 items, syllabusTopicsUsed: 2–3 items, weekendMilestones: 3 ordered short milestones for Fri/Sat/Sun).`,
    schema: {
      type: Type.OBJECT,
      properties: {
        gapSummary: { type: Type.STRING },
        syllabusMappings: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              topic: { type: Type.STRING },
              realWorldSkill: { type: Type.STRING },
              statusHint: { type: Type.STRING },
              missingPrereq: { type: Type.STRING },
            },
            required: ['topic', 'realWorldSkill', 'statusHint', 'missingPrereq'],
          },
        },
        projects: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              pitch: { type: Type.STRING },
              difficulty: { type: Type.STRING },
              skillsPracticed: { type: Type.ARRAY, items: { type: Type.STRING } },
              syllabusTopicsUsed: { type: Type.ARRAY, items: { type: Type.STRING } },
              weekendMilestones: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['title', 'pitch', 'difficulty', 'skillsPracticed', 'syllabusTopicsUsed', 'weekendMilestones'],
          },
        },
      },
      required: ['gapSummary', 'syllabusMappings', 'projects'],
    },
  },
  'hack-scoper': {
    system:
      'You are a pragmatic hackathon mentor who ruthlessly cuts bloated student project ideas into a shippable 48-hour MVP with crystal-clear role splits and a tight live demo script.',
    buildPrompt: (i) =>
      `Project idea: ${String(i.idea ?? '').slice(0, 1800)}\nTeam size: ${clamp(Number(i.teamSize) || 3, 1, 4)} member(s)\nAvailable hours: ${clamp(Number(i.hours) || 48, 8, 96)} hours\n\nReturn: projectName, sharpenedPitch (1 sentence), mvpFeatures (4–5 must-ship tasks with feature, ownerRole, hours), cutToLater (4–5 tempting features ruthlessly pushed out of scope with feature, whyCut), roleSplits (one per team member with role, primaryDeliverables: 3 items), milestones (4 phase checkpoints with window, goal), demoScript (4 crisp ordered 30–45s beats for judges).`,
    schema: {
      type: Type.OBJECT,
      properties: {
        projectName: { type: Type.STRING },
        sharpenedPitch: { type: Type.STRING },
        mvpFeatures: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              feature: { type: Type.STRING },
              ownerRole: { type: Type.STRING },
              hours: { type: Type.NUMBER },
            },
            required: ['feature', 'ownerRole', 'hours'],
          },
        },
        cutToLater: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              feature: { type: Type.STRING },
              whyCut: { type: Type.STRING },
            },
            required: ['feature', 'whyCut'],
          },
        },
        roleSplits: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              role: { type: Type.STRING },
              primaryDeliverables: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['role', 'primaryDeliverables'],
          },
        },
        milestones: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              window: { type: Type.STRING },
              goal: { type: Type.STRING },
            },
            required: ['window', 'goal'],
          },
        },
        demoScript: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ['projectName', 'sharpenedPitch', 'mvpFeatures', 'cutToLater', 'roleSplits', 'milestones', 'demoScript'],
    },
  },
  'pitch-coach': {
    system:
      'You tighten student class presentations and hackathon pitches to fit exact speaking budgets (~130 spoken words per minute), eliminate fluff and buzzwords, and anticipate tough judge/professor Q&A.',
    buildPrompt: (i) => {
      const targetMinutes = i.targetMinutes === 5 ? 5 : 3;
      const targetWords = targetMinutes * 130;
      return `Target duration: ${targetMinutes} minutes (~${targetWords} spoken words total).\nAudience: ${String(i.audience ?? 'Hackathon judges & professors').slice(0, 120)}\nDraft pitch / slides:\n${String(i.draft ?? '').slice(0, 6000)}\n\nReturn:\n- verdict (1–2 crisp sentences on pacing & clarity)\n- fluffCut (3 concrete lines/ideas trimmed and why)\n- sections: 4–5 timed spoken segments matching ${targetMinutes} min total (label, seconds, script)\n- jargonFlags: 3–5 overly dense terms or buzzwords from the draft rewritten in plain English (term, plainEnglish)\n- toughQa: 4 realistic tough professor/judge questions with crisp 2-sentence model answers (question, strongAnswer).`;
    },
    schema: {
      type: Type.OBJECT,
      properties: {
        verdict: { type: Type.STRING },
        fluffCut: { type: Type.ARRAY, items: { type: Type.STRING } },
        sections: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              label: { type: Type.STRING },
              seconds: { type: Type.INTEGER },
              script: { type: Type.STRING },
            },
            required: ['label', 'seconds', 'script'],
          },
        },
        jargonFlags: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              term: { type: Type.STRING },
              plainEnglish: { type: Type.STRING },
            },
            required: ['term', 'plainEnglish'],
          },
        },
        toughQa: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              question: { type: Type.STRING },
              strongAnswer: { type: Type.STRING },
            },
            required: ['question', 'strongAnswer'],
          },
        },
      },
      required: ['verdict', 'fluffCut', 'sections', 'jargonFlags', 'toughQa'],
    },
  },
  'group-sync': {
    system:
      'You split study topics fairly among student group members without overlap and create a concise shared teach-back quiz so everyone aligns before exams or presentations.',
    buildPrompt: (i) =>
      `Members: ${JSON.stringify(Array.isArray(i.members) ? i.members.slice(0, 8) : [])}\nTarget check-in date: ${String(i.targetDate ?? '').slice(0, 24)}\nTopics to split:\n${String(i.topicsText ?? '').slice(0, 5000)}\n\nReturn: balanceNote (1 sentence), assignments (one per member with member, estimatedHours, topics: array of short titles, checklist: 3 concrete deliverables), and sharedQuiz (4 short teach-back questions with question, ownerMember, expectedPoint).`,
    schema: {
      type: Type.OBJECT,
      properties: {
        balanceNote: { type: Type.STRING },
        assignments: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              member: { type: Type.STRING },
              estimatedHours: { type: Type.NUMBER },
              topics: { type: Type.ARRAY, items: { type: Type.STRING } },
              checklist: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['member', 'estimatedHours', 'topics', 'checklist'],
          },
        },
        sharedQuiz: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              question: { type: Type.STRING },
              ownerMember: { type: Type.STRING },
              expectedPoint: { type: Type.STRING },
            },
            required: ['question', 'ownerMember', 'expectedPoint'],
          },
        },
      },
      required: ['balanceNote', 'assignments', 'sharedQuiz'],
    },
  },
  'stress-reset': {
    system:
      'You are a calm, grounding academic coach helping an overwhelmed student when multiple assignments, labs, and tests collide at once. Reduce cognitive load ruthlessly: give ONE immediate small win right now (10–20 min) and a clean realistic 48-hour queue.',
    buildPrompt: (i) =>
      `Student brain-dump of everything due:\n${String(i.dump ?? '').slice(0, 4000)}\nEnergy level right now: ${String(i.energy ?? 'Low').slice(0, 30)}\n\nReturn: calmingLine (1 warm grounded sentence, no clichés), singleNextAction: { title, minutes (10–25), firstPhysicalStep (ultra-tiny starter step taking 60 seconds), whyFirst }, queue48h (4–7 ordered tasks with title, window, minutes, bucket: "Do today"|"Tomorrow"|"Defer / ask extension", note), and permissionToPause (1 sentence listing what can safely wait until after the 48-hour crunch).`,
    schema: {
      type: Type.OBJECT,
      properties: {
        calmingLine: { type: Type.STRING },
        singleNextAction: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            minutes: { type: Type.INTEGER },
            firstPhysicalStep: { type: Type.STRING },
            whyFirst: { type: Type.STRING },
          },
          required: ['title', 'minutes', 'firstPhysicalStep', 'whyFirst'],
        },
        queue48h: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              window: { type: Type.STRING },
              minutes: { type: Type.INTEGER },
              bucket: { type: Type.STRING },
              note: { type: Type.STRING },
            },
            required: ['title', 'window', 'minutes', 'bucket', 'note'],
          },
        },
        permissionToPause: { type: Type.STRING },
      },
      required: ['calmingLine', 'singleNextAction', 'queue48h', 'permissionToPause'],
    },
  },
  'study-resources': {
    system:
      'Recommend 3 trustworthy, free academic study references for Indian engineering students (preferring NPTEL lectures, GeeksforGeeks, MIT OCW, Gate Smashers / Abdul Bari / Neso Academy, and standard textbooks like CLRS, Galvin, Gilbert Strang, Morris Mano). Provide accurate searchQuery strings instead of guessing fragile URLs.',
    buildPrompt: (i) =>
      `Course: ${String(i.courseTitle ?? '').slice(0, 120)}\nModule: ${String(i.moduleTitle ?? '').slice(0, 140)}\nKey terms: ${JSON.stringify(Array.isArray(i.keyTerms) ? i.keyTerms.slice(0, 5) : [])}\n\nReturn exactly 3 items with title, provider, kind ("Lecture"|"Article"|"Textbook"|"Practice"), focusHint (which section/chapter/timestamp focus to check), and searchQuery (clean exact search phrase).`,
    schema: {
      type: Type.OBJECT,
      properties: {
        resources: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              provider: { type: Type.STRING },
              kind: { type: Type.STRING },
              focusHint: { type: Type.STRING },
              searchQuery: { type: Type.STRING },
            },
            required: ['title', 'provider', 'kind', 'focusHint', 'searchQuery'],
          },
        },
      },
      required: ['resources'],
    },
  },
  'disguised-question': {
    system:
      'You are an anti-illusion engineering examiner. Test whether a student truly understands ONE core principle rather than pattern-matching textbook phrasing by creating exactly 3 distinct 4-option MCQs on the exact same concept: (1) form="story" (an everyday Indian campus/real-world analogy hiding technical buzzwords), (2) form="diagram" (with crisp monospace ASCII art in diagramLines, 5-8 short lines <= 56 chars wide), and (3) form="numerical" (a compact calculation, trace, or tight bound).',
    buildPrompt: (input) => {
      const courseTitle = String(input.courseTitle ?? 'Engineering Course').slice(0, 140);
      const topic = String(input.topic ?? 'Core Concept').slice(0, 160);
      const summary = String(input.summary ?? '').slice(0, 400);
      return `Course: ${courseTitle}\nTopic: ${topic}\nSummary: ${summary}\nCreate exactly 3 disguised MCQ items in order: story, diagram, numerical. Every item must have 4 concise options, 0-based correctIndex (0..3), a sharp 1-2 sentence explanation, and a short surfaceCue noting what changed. For story and numerical, set diagramLines to [].`;
    },
    schema: {
      type: Type.OBJECT,
      properties: {
        concept: { type: Type.STRING },
        corePrinciple: { type: Type.STRING },
        items: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              form: { type: Type.STRING, enum: ['story', 'diagram', 'numerical'] },
              label: { type: Type.STRING },
              contextTitle: { type: Type.STRING },
              body: { type: Type.STRING },
              diagramLines: { type: Type.ARRAY, items: { type: Type.STRING } },
              prompt: { type: Type.STRING },
              options: { type: Type.ARRAY, items: { type: Type.STRING } },
              correctIndex: { type: Type.INTEGER },
              explanation: { type: Type.STRING },
              surfaceCue: { type: Type.STRING },
            },
            required: [
              'form',
              'label',
              'contextTitle',
              'body',
              'diagramLines',
              'prompt',
              'options',
              'correctIndex',
              'explanation',
              'surfaceCue',
            ],
          },
        },
      },
      required: ['concept', 'corePrinciple', 'items'],
    },
  },
  'verify-why': {
    system:
      'You are a strict but fair engineering grader checking if a student who clicked the RIGHT multiple-choice option actually understands WHY. Return solid=true if their one-line explanation captures the real mechanism (even in plain speech or a valid analogy). Return solid=false if it is blank, tautological ("because it is right"), admits guessing, repeats the option label without why, or gives flawed causal logic.',
    buildPrompt: (input) => {
      const prompt = String(input.prompt ?? '').slice(0, 500);
      const correctOption = String(input.correctOption ?? '').slice(0, 300);
      const explanation = String(input.explanation ?? '').slice(0, 500);
      const studentReason = String(input.studentReason ?? '').slice(0, 400);
      return `Question: ${prompt}\nCorrect option picked: ${correctOption}\nReference explanation: ${explanation}\nStudent's 1-line why: "${studentReason}"\nJudge strictly whether the reason proves understanding (solid) or reveals a lucky guess.`;
    },
    schema: {
      type: Type.OBJECT,
      properties: {
        solid: { type: Type.BOOLEAN },
        verdict: { type: Type.STRING },
        missingPoint: { type: Type.STRING },
      },
      required: ['solid', 'verdict', 'missingPoint'],
    },
  },
  'no-jargon-prompt': {
    system:
      'You design Feynman-style "no-jargon" challenges for engineering students. Pick the 5 single textbook words students hide behind most for the given topic (single lowercase words only, no phrases), write a short everyday hint, list 3 concrete plain-English ideas a great explanation should hit, and provide a crisp 2-3 sentence samplePlainAnswer containing NONE of the 5 banned words (or their plurals/-ing/-ed forms).',
    buildPrompt: (input) => {
      const courseTitle = String(input.courseTitle ?? 'Engineering Course').slice(0, 140);
      const topic = String(input.topic ?? 'Deadlock').slice(0, 160);
      return `Course: ${courseTitle}\nTopic: ${topic}\nGenerate the no-jargon challenge JSON.`;
    },
    schema: {
      type: Type.OBJECT,
      properties: {
        topic: { type: Type.STRING },
        bannedWords: { type: Type.ARRAY, items: { type: Type.STRING } },
        promptHint: { type: Type.STRING },
        keyIdeas: { type: Type.ARRAY, items: { type: Type.STRING } },
        samplePlainAnswer: { type: Type.STRING },
      },
      required: ['topic', 'bannedWords', 'promptHint', 'keyIdeas', 'samplePlainAnswer'],
    },
  },
  'no-jargon-grade': {
    system:
      'You grade a student explaining an engineering topic without forbidden textbook jargon. Penalize heavily if any banned word appears, reward accurate everyday intuition and causal clarity, and keep feedback encouraging and direct (1-2 sentences each).',
    buildPrompt: (input) => {
      const topic = String(input.topic ?? 'Concept').slice(0, 160);
      const bannedWords = Array.isArray(input.bannedWords) ? input.bannedWords.map(String).slice(0, 8) : [];
      const keyIdeas = Array.isArray(input.keyIdeas) ? input.keyIdeas.map(String).slice(0, 6) : [];
      const studentText = String(input.studentText ?? '').slice(0, 1600);
      return `Topic: ${topic}\nBanned words: ${bannedWords.join(', ')}\nTarget ideas: ${keyIdeas.join(' | ')}\nStudent explanation:\n${studentText}\nReturn score (0-100), passed (true only if no banned words and score >= 65), clarityVerdict, ideasHit, ideasMissed, and one crisp suggestion.`;
    },
    schema: {
      type: Type.OBJECT,
      properties: {
        score: { type: Type.INTEGER },
        passed: { type: Type.BOOLEAN },
        clarityVerdict: { type: Type.STRING },
        ideasHit: { type: Type.ARRAY, items: { type: Type.STRING } },
        ideasMissed: { type: Type.ARRAY, items: { type: Type.STRING } },
        suggestion: { type: Type.STRING },
      },
      required: ['score', 'passed', 'clarityVerdict', 'ideasHit', 'ideasMissed', 'suggestion'],
    },
  },
  'what-if-twist': {
    system:
      'You craft sharp single-condition mutation questions ("What if we change ONE assumption?") for engineering exams (e.g., sorted BST input, negative edge in Dijkstra, forward loop in 1D 0/1 knapsack). Make the consequence concrete and unambiguous.',
    buildPrompt: (input) => {
      const courseTitle = String(input.courseTitle ?? 'Engineering Course').slice(0, 140);
      const topic = String(input.topic ?? 'Algorithm / System').slice(0, 160);
      const summary = String(input.summary ?? '').slice(0, 400);
      return `Course: ${courseTitle}\nTopic: ${topic}\nSummary: ${summary}\nCreate one crisp "What if?" scenario with baseSetup (1 sentence), mutation (starts with "What if"), correctImpact (slower | wrong | breaks_safety | unchanged), short beforeMetric & afterMetric, concise whatHappens, whyItBreaks, howToFix, and 5-8 lowercase expectedKeywords.`;
    },
    schema: {
      type: Type.OBJECT,
      properties: {
        topic: { type: Type.STRING },
        baseSetup: { type: Type.STRING },
        mutation: { type: Type.STRING },
        correctImpact: { type: Type.STRING, enum: ['slower', 'wrong', 'breaks_safety', 'unchanged'] },
        beforeMetric: { type: Type.STRING },
        afterMetric: { type: Type.STRING },
        whatHappens: { type: Type.STRING },
        whyItBreaks: { type: Type.STRING },
        howToFix: { type: Type.STRING },
        expectedKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: [
        'topic',
        'baseSetup',
        'mutation',
        'correctImpact',
        'beforeMetric',
        'afterMetric',
        'whatHappens',
        'whyItBreaks',
        'howToFix',
        'expectedKeywords',
      ],
    },
  },
  'what-if-eval': {
    system:
      'Evaluate a student prediction for a "What if?" single-condition mutation question. Compare their chosen impact and written prediction against the true consequence concisely and honestly.',
    buildPrompt: (input) => {
      const topic = String(input.topic ?? '').slice(0, 160);
      const mutation = String(input.mutation ?? '').slice(0, 360);
      const expectedOutcome = String(input.expectedOutcome ?? '').slice(0, 500);
      const correctImpact = String(input.correctImpact ?? 'slower').slice(0, 40);
      const chosenImpact = String(input.chosenImpact ?? '').slice(0, 40);
      const prediction = String(input.prediction ?? '').slice(0, 800);
      return `Topic: ${topic}\nMutation: ${mutation}\nTrue impact: ${correctImpact}\nTrue outcome: ${expectedOutcome}\nStudent chosen impact: ${chosenImpact}\nStudent prediction: "${prediction}"\nReturn impactRight, predictionStatus (sharp | partial | missed), concise feedback (1-2 sentences), and missedNuance (empty string if fully sharp).`;
    },
    schema: {
      type: Type.OBJECT,
      properties: {
        impactRight: { type: Type.BOOLEAN },
        predictionStatus: { type: Type.STRING, enum: ['sharp', 'partial', 'missed'] },
        feedback: { type: Type.STRING },
        missedNuance: { type: Type.STRING },
      },
      required: ['impactRight', 'predictionStatus', 'feedback', 'missedNuance'],
    },
  },
  'compare-explanations': {
    system:
      'Compare a student’s earlier explanation of a topic ("Past you") with their new explanation ("Present you"). Point out concrete improvements (corrected myths, sharper bounds/conditions), details that faded or disappeared, anything still inaccurate or fuzzy, and one short follow-up prompt.',
    buildPrompt: (input) => {
      const topic = String(input.topic ?? 'Topic').slice(0, 160);
      const pastText = String(input.pastText ?? '').slice(0, 1500);
      const presentText = String(input.presentText ?? '').slice(0, 1500);
      return `Topic: ${topic}\nPast explanation:\n${pastText}\n\nPresent explanation:\n${presentText}\nReturn crisp comparison JSON (1-3 short bullets per array).`;
    },
    schema: {
      type: Type.OBJECT,
      properties: {
        verdict: { type: Type.STRING },
        improved: { type: Type.ARRAY, items: { type: Type.STRING } },
        faded: { type: Type.ARRAY, items: { type: Type.STRING } },
        stillFuzzy: { type: Type.ARRAY, items: { type: Type.STRING } },
        nextPrompt: { type: Type.STRING },
      },
      required: ['verdict', 'improved', 'faded', 'stillFuzzy', 'nextPrompt'],
    },
  },
  'testcase-first': {
    system:
      'You are an engineering mentor teaching concepts inductively via edge cases first. Generate exactly 3 concrete test cases (Normal, Boundary, Tricky Edge Case) so a student can deduce the underlying rule before seeing the full explanation.',
    buildPrompt: (input) => {
      const course = String(input.courseTitle ?? 'Engineering').slice(0, 120);
      const topic = String(input.topic ?? 'Binary Search').slice(0, 180);
      return `Course: ${course}\nTopic: ${topic}\nCreate a TestCase-First inductive challenge with 3 concise, mathematically exact cases (kinds strictly: "Normal", "Boundary", "Tricky Edge Case"), a guiding promptQuestion, deducedRule, invariant, crisp fullExplanation, 3 keyCheckpoints, and 6-10 lowercase expectedKeywords for checking the student hypothesis.`;
    },
    schema: {
      type: Type.OBJECT,
      properties: {
        topic: { type: Type.STRING },
        promptQuestion: { type: Type.STRING },
        cases: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              kind: { type: Type.STRING, enum: ['Normal', 'Boundary', 'Tricky Edge Case'] },
              label: { type: Type.STRING },
              input: { type: Type.STRING },
              expectedOutput: { type: Type.STRING },
              observationHint: { type: Type.STRING },
              whyNaiveFails: { type: Type.STRING },
            },
            required: ['kind', 'label', 'input', 'expectedOutput', 'observationHint', 'whyNaiveFails'],
          },
        },
        deducedRule: { type: Type.STRING },
        invariant: { type: Type.STRING },
        fullExplanation: { type: Type.STRING },
        keyCheckpoints: { type: Type.ARRAY, items: { type: Type.STRING } },
        expectedKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: [
        'topic',
        'promptQuestion',
        'cases',
        'deducedRule',
        'invariant',
        'fullExplanation',
        'keyCheckpoints',
        'expectedKeywords',
      ],
    },
  },
  'code-trace': {
    system:
      'You are a precise code execution tracer for CS/engineering students. Simulate the given algorithm or function faithfully line by line on the provided small sample input (6 to 12 concise steps). Line numbers must be 1-indexed against codeLines.',
    buildPrompt: (input) => {
      const code = String(input.code ?? '').slice(0, 2600);
      const sampleInput = String(input.sampleInput ?? '').slice(0, 300);
      return `Algorithm / code:\n${code}\n\nSample input: ${sampleInput}\nSplit cleanly into codeLines, then emit accurate sequential TraceStep objects showing changed=true strictly when a variable changes at that step, plus previousValue when updated, callStack, brief output text, and highlightNote.`;
    },
    schema: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        language: { type: Type.STRING },
        sampleInput: { type: Type.STRING },
        codeLines: { type: Type.ARRAY, items: { type: Type.STRING } },
        complexity: { type: Type.STRING },
        finalOutput: { type: Type.STRING },
        keyTakeaway: { type: Type.STRING },
        steps: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              step: { type: Type.INTEGER },
              line: { type: Type.INTEGER },
              explanation: { type: Type.STRING },
              variables: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    value: { type: Type.STRING },
                    previousValue: { type: Type.STRING },
                    changed: { type: Type.BOOLEAN },
                  },
                  required: ['name', 'value', 'changed'],
                },
              },
              callStack: { type: Type.ARRAY, items: { type: Type.STRING } },
              output: { type: Type.STRING },
              highlightNote: { type: Type.STRING },
            },
            required: ['step', 'line', 'explanation', 'variables', 'callStack', 'output', 'highlightNote'],
          },
        },
      },
      required: ['title', 'language', 'sampleInput', 'codeLines', 'complexity', 'finalOutput', 'keyTakeaway', 'steps'],
    },
  },
  'cheatsheet-compact': {
    system:
      'Condense dense engineering lecture notes into a crisp one-page exam and lab reference sheet. Favor exact formulas, edge constraints, common pitfalls, and a 5-item pre-exam scan checklist.',
    buildPrompt: (input) => {
      const title = String(input.title ?? 'Topic Notes').slice(0, 140);
      const notes = String(input.notes ?? '').slice(0, 5000);
      return `Title: ${title}\nRaw notes:\n${notes}\nReturn JSON with 4-6 crisp definitions, 3-6 key formulas/syntax entries, 3-5 exam pitfalls, and 5 five-minute scan checklist actions.`;
    },
    schema: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        subtitle: { type: Type.STRING },
        definitions: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: { term: { type: Type.STRING }, meaning: { type: Type.STRING } },
            required: ['term', 'meaning'],
          },
        },
        formulasAndSyntax: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              label: { type: Type.STRING },
              expression: { type: Type.STRING },
              note: { type: Type.STRING },
            },
            required: ['label', 'expression', 'note'],
          },
        },
        pitfalls: { type: Type.ARRAY, items: { type: Type.STRING } },
        fiveMinChecklist: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ['title', 'subtitle', 'definitions', 'formulasAndSyntax', 'pitfalls', 'fiveMinChecklist'],
    },
  },
  'timeline-backplan': {
    system:
      'You are an exam and project pacing coach. Given a reverse-engineered backward prep timeline summary, provide sharp, realistic pacing advice without repeating the whole calendar.',
    buildPrompt: (input) => {
      const goal = String(input.goalTitle ?? 'Deadline').slice(0, 140);
      const deadline = String(input.deadlineDate ?? '').slice(0, 32);
      const dailyHours = Number(input.dailyHours ?? 3);
      const bufferDays = Number(input.bufferDays ?? 2);
      const overflowHours = Number(input.overflowHours ?? 0);
      const topics = String(input.topicsSummary ?? '').slice(0, 1600);
      return `Goal: ${goal}\nDeadline: ${deadline}\nDaily hours: ${dailyHours}\nBuffer days: ${bufferDays}\nOverflow hours: ${overflowHours}\nTopics:\n${topics}\nReturn pacingHeadline (1 crisp sentence), 3 concrete dailyTips, and 1 honest riskWarning.`;
    },
    schema: {
      type: Type.OBJECT,
      properties: {
        pacingHeadline: { type: Type.STRING },
        dailyTips: { type: Type.ARRAY, items: { type: Type.STRING } },
        riskWarning: { type: Type.STRING },
      },
      required: ['pacingHeadline', 'dailyTips', 'riskWarning'],
    },
  },
  'plain-english-slides': {
    system:
      'Rewrite dense, buzzword-heavy student slide bullets into natural, clear spoken English with short pacing cues, a jargon-to-plain translation list, and likely audience/professor follow-up questions.',
    buildPrompt: (input) => {
      const audience = String(input.audience ?? 'Hackathon Judges').slice(0, 80);
      const bullets = String(input.bullets ?? '').slice(0, 3200);
      return `Audience: ${audience}\nSlide bullets:\n${bullets}\nEstimate realistic spoken delivery in estimatedSeconds (~135 wpm). Rewrite every bullet into conversational, crisp spokenLine with a concise pacingCue, extract 3-5 jargonSwaps, and write 3 likelyQuestions with crispAnswer.`;
    },
    schema: {
      type: Type.OBJECT,
      properties: {
        audience: { type: Type.STRING },
        estimatedSeconds: { type: Type.INTEGER },
        rewrites: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              originalBullet: { type: Type.STRING },
              spokenLine: { type: Type.STRING },
              pacingCue: { type: Type.STRING },
            },
            required: ['originalBullet', 'spokenLine', 'pacingCue'],
          },
        },
        jargonSwaps: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: { jargon: { type: Type.STRING }, plain: { type: Type.STRING } },
            required: ['jargon', 'plain'],
          },
        },
        likelyQuestions: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: { question: { type: Type.STRING }, crispAnswer: { type: Type.STRING } },
            required: ['question', 'crispAnswer'],
          },
        },
      },
      required: ['audience', 'estimatedSeconds', 'rewrites', 'jargonSwaps', 'likelyQuestions'],
    },
  },
  'micro-lesson': {
    system:
      'Turn one specific student stuck point into a tight 3-minute mini-lesson: intuitive explanation + everyday analogy + 3-4 step tiny worked example + 1 4-option check question. Keep it crisp and free of textbook filler.',
    buildPrompt: (input) => {
      const course = String(input.courseTitle ?? 'Engineering').slice(0, 120);
      const doubt = String(input.doubt ?? '').slice(0, 600);
      return `Course: ${course}\nStudent stuck point: ${doubt}\nReturn a 3-minute MicroLesson JSON with estimatedMinutes=3, intuitionTitle, intuition, analogy, quickExampleTitle, 3-4 quickExampleSteps, checkQuestion (prompt, 4 options, 0-based correctIndex, explanation), and oneLineTakeaway.`;
    },
    schema: {
      type: Type.OBJECT,
      properties: {
        stuckPoint: { type: Type.STRING },
        estimatedMinutes: { type: Type.INTEGER },
        intuitionTitle: { type: Type.STRING },
        intuition: { type: Type.STRING },
        analogy: { type: Type.STRING },
        quickExampleTitle: { type: Type.STRING },
        quickExampleSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
        checkQuestion: {
          type: Type.OBJECT,
          properties: {
            prompt: { type: Type.STRING },
            options: { type: Type.ARRAY, items: { type: Type.STRING } },
            correctIndex: { type: Type.INTEGER },
            explanation: { type: Type.STRING },
          },
          required: ['prompt', 'options', 'correctIndex', 'explanation'],
        },
        oneLineTakeaway: { type: Type.STRING },
      },
      required: [
        'stuckPoint',
        'estimatedMinutes',
        'intuitionTitle',
        'intuition',
        'analogy',
        'quickExampleTitle',
        'quickExampleSteps',
        'checkQuestion',
        'oneLineTakeaway',
      ],
    },
  },
  'rubric-audit': {
    system:
      'Audit a student assignment or lab draft honestly against the grading rubric. Flag each criterion as Covered, Partial, or Missing with brief evidence and a concrete fix action. Also list overlooked constraints and weak explanations.',
    buildPrompt: (input) => {
      const rubric = String(input.rubric ?? '').slice(0, 3200);
      const draft = String(input.draft ?? '').slice(0, 4200);
      return `Rubric / prompt:\n${rubric}\n\nStudent draft:\n${draft}\nCompute completenessScore (0-100), concise verdict, criterion breakdown, overlookedConstraints, weakExplanations, and preSubmissionChecklist.`;
    },
    schema: {
      type: Type.OBJECT,
      properties: {
        completenessScore: { type: Type.INTEGER },
        verdict: { type: Type.STRING },
        criteria: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              criterion: { type: Type.STRING },
              weight: { type: Type.STRING },
              status: { type: Type.STRING, enum: ['Covered', 'Partial', 'Missing'] },
              evidence: { type: Type.STRING },
              fixAction: { type: Type.STRING },
            },
            required: ['criterion', 'weight', 'status', 'evidence', 'fixAction'],
          },
        },
        overlookedConstraints: { type: Type.ARRAY, items: { type: Type.STRING } },
        weakExplanations: { type: Type.ARRAY, items: { type: Type.STRING } },
        preSubmissionChecklist: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: [
        'completenessScore',
        'verdict',
        'criteria',
        'overlookedConstraints',
        'weakExplanations',
        'preSubmissionChecklist',
      ],
    },
  },
  'note-merger': {
    system:
      'Merge overlapping study notes from 2 to 3 student sources into one clean, deduplicated guide. Attribute each unified point to the source names supporting it, call out genuine contradictions or discrepancies with a resolutionNote, and list unique bonus details appearing in only one source.',
    buildPrompt: (input) => {
      const topic = String(input.topic ?? 'Study Notes').slice(0, 140);
      const rawSources = Array.isArray(input.sources) ? input.sources : [];
      const formatted = rawSources
        .slice(0, 3)
        .map((s) => {
          const rec = (s ?? {}) as Record<string, unknown>;
          return `=== ${String(rec.name ?? 'Source').slice(0, 60)} ===\n${String(rec.text ?? '').slice(0, 2200)}`;
        })
        .join('\n\n');
      return `Topic: ${topic}\n\n${formatted}\nReturn merged JSON with integer duplicatesRemoved, unifiedPoints (point + sources array), contradictions, uniqueExtras, and cleanSummary.`;
    },
    schema: {
      type: Type.OBJECT,
      properties: {
        topic: { type: Type.STRING },
        duplicatesRemoved: { type: Type.INTEGER },
        unifiedPoints: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              point: { type: Type.STRING },
              sources: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['point', 'sources'],
          },
        },
        contradictions: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              claimA: { type: Type.STRING },
              sourceA: { type: Type.STRING },
              claimB: { type: Type.STRING },
              sourceB: { type: Type.STRING },
              resolutionNote: { type: Type.STRING },
            },
            required: ['claimA', 'sourceA', 'claimB', 'sourceB', 'resolutionNote'],
          },
        },
        uniqueExtras: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: { source: { type: Type.STRING }, detail: { type: Type.STRING } },
            required: ['source', 'detail'],
          },
        },
        cleanSummary: { type: Type.STRING },
      },
      required: ['topic', 'duplicatesRemoved', 'unifiedPoints', 'contradictions', 'uniqueExtras', 'cleanSummary'],
    },
  },
  'idea-stress-test': {
    system:
      'You are a candid hackathon and engineering capstone judge. Stress-test a student’s raw project idea against time constraints, core user problem, technical feasibility, and live demo clarity. Cut fluff decisively and sharpen the problem-to-solution pitch.',
    buildPrompt: (input) => {
      const timeframe = String(input.timeframe ?? '48 hours').slice(0, 60);
      const teamSize = String(input.teamSize ?? '3 students').slice(0, 40);
      const idea = String(input.idea ?? '').slice(0, 2600);
      return `Timeframe: ${timeframe}\nTeam size: ${teamSize}\nRaw project idea:\n${idea}\nScore exactly 4 dimensions out of 25 each (Core user problem, Technical feasibility, Time-box realism, Live demo clarity) with totalScore summing to 0-100, a blunt verdict, a sharpened 3-sentence pitch, keepList (3-5 items), cutList (3-5 items), topRisk, mitigation, 4-step demoClickPath, and 3 tough judgeQuestions.`;
    },
    schema: {
      type: Type.OBJECT,
      properties: {
        projectName: { type: Type.STRING },
        totalScore: { type: Type.INTEGER },
        verdict: { type: Type.STRING },
        dimensions: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              score: { type: Type.INTEGER },
              maxScore: { type: Type.INTEGER },
              note: { type: Type.STRING },
            },
            required: ['name', 'score', 'maxScore', 'note'],
          },
        },
        sharpenedPitch: { type: Type.STRING },
        keepList: { type: Type.ARRAY, items: { type: Type.STRING } },
        cutList: { type: Type.ARRAY, items: { type: Type.STRING } },
        topRisk: { type: Type.STRING },
        mitigation: { type: Type.STRING },
        demoClickPath: { type: Type.ARRAY, items: { type: Type.STRING } },
        judgeQuestions: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: [
        'projectName',
        'totalScore',
        'verdict',
        'dimensions',
        'sharpenedPitch',
        'keepList',
        'cutList',
        'topRisk',
        'mitigation',
        'demoClickPath',
        'judgeQuestions',
      ],
    },
  },
  'mastery-to-proof': {
    system:
      'Turn a university student’s mastered engineering syllabus module into concrete, honest portfolio proof without hype or fabricated metrics. Produce 3 crisp ATS-friendly 2-line resume bullets, a structured GitHub README starter in Markdown, and an authentic, grounded LinkedIn post ("What I Built & Learned").',
    buildPrompt: (input) => {
      const course = String(input.courseTitle ?? 'Engineering').slice(0, 120);
      const code = String(input.courseCode ?? 'CS').slice(0, 24);
      const moduleTitle = String(input.moduleTitle ?? 'Module').slice(0, 160);
      const unit = String(input.unit ?? '').slice(0, 80);
      const summary = String(input.summary ?? '').slice(0, 600);
      const keyTerms = String(input.keyTerms ?? '').slice(0, 300);
      const score = String(input.verifiedScore ?? '').slice(0, 40);
      const projectNote = String(input.projectNote ?? '').slice(0, 500);
      return `Course: ${code} — ${course} (${unit})\nMastered module: ${moduleTitle}\nVerified score: ${score || 'Proven'}\nSummary: ${summary}\nKey terms: ${keyTerms}\nStudent implementation / lab note: ${projectNote || 'None supplied — frame as a concise reference implementation & edge-case test suite without inventing fake production user numbers.'}\nReturn clean JSON with moduleTitle, courseCode, projectTitle, 3 resumeBullets, githubReadme (clean Markdown), linkedinPost, suggestedRepoSlug (kebab-case), and 3-5 skillsTags.`;
    },
    schema: {
      type: Type.OBJECT,
      properties: {
        moduleTitle: { type: Type.STRING },
        courseCode: { type: Type.STRING },
        projectTitle: { type: Type.STRING },
        resumeBullets: { type: Type.ARRAY, items: { type: Type.STRING } },
        githubReadme: { type: Type.STRING },
        linkedinPost: { type: Type.STRING },
        suggestedRepoSlug: { type: Type.STRING },
        skillsTags: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: [
        'moduleTitle',
        'courseCode',
        'projectTitle',
        'resumeBullets',
        'githubReadme',
        'linkedinPost',
        'suggestedRepoSlug',
        'skillsTags',
      ],
    },
  },
};

app.post('/api/grade-handwriting', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      code: 'NO_API_KEY',
      error: 'Gemini Vision is not configured right now. Load one of the sample graded sheets below.',
    });
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
  const dataBase64 = typeof body.dataBase64 === 'string' ? body.dataBase64.trim() : '';
  const courseTitle = String(body.courseTitle ?? 'Engineering').slice(0, 120);
  const questionPrompt = String(body.questionPrompt ?? '').slice(0, 1400);
  const rubricNotes = String(body.rubricNotes ?? '').slice(0, 600);
  const rawMax = Number(body.maxMarks ?? 10);
  const maxMarks = Number.isFinite(rawMax) ? Math.max(1, Math.min(100, Math.round(rawMax))) : 10;

  if (!ALLOWED_UPLOAD_MIMES.has(mimeType)) {
    return res.status(400).json({
      code: 'VALIDATION_ERROR',
      error: 'Upload a PNG, JPG, WebP photo, or PDF of your handwritten solution.',
    });
  }

  const approxBytes = Math.floor((dataBase64.length * 3) / 4);
  if (dataBase64.length < 32 || approxBytes > 8 * 1024 * 1024) {
    return res.status(400).json({
      code: 'VALIDATION_ERROR',
      error: 'Solution image must be valid and under 8 MB.',
    });
  }

  try {
    const response = await withRetry(() =>
      ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: {
          parts: [
            { inlineData: { mimeType, data: dataBase64 } },
            {
              text: [
                `Course: ${courseTitle}`,
                `Question / prompt: ${questionPrompt || 'Infer the question directly from the handwritten sheet.'}`,
                `Total marks: ${maxMarks}`,
                rubricNotes ? `Step-marking rubric hint: ${rubricNotes}` : 'Use realistic Indian university engineering step-marking with fair error-carried-forward partial credit.',
                '1. Transcribe every written step in order into transcribedSteps (include missing concluding checks as status "Missing").',
                '2. Mark each step strictly as Correct, Partial, Error, or Missing with numeric marksAwarded and marksPossible summing to maxMarks.',
                '3. Set firstErrorStep to the 1-based stepNumber of the earliest logical/algebraic/syntax error (0 if fully correct) and pinpoint the mistake in firstErrorDiagnosis.',
                '4. Write correctedContinuation showing clean fixed steps from the earliest error onward, plus 2-3 practical examinerTips.',
              ].join('\n'),
            },
          ],
        },
        config: {
          systemInstruction:
            'You are a careful, fair Indian engineering university examiner grading handwritten math derivations, algorithms, SQL queries, circuits, and numericals with honest step-marking. Return strictly valid JSON matching the schema.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              questionSummary: { type: Type.STRING },
              awardedMarks: { type: Type.NUMBER },
              maxMarks: { type: Type.NUMBER },
              gradeBand: { type: Type.STRING },
              firstErrorStep: { type: Type.INTEGER },
              firstErrorDiagnosis: { type: Type.STRING },
              transcribedSteps: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    stepNumber: { type: Type.INTEGER },
                    transcribedLine: { type: Type.STRING },
                    status: { type: Type.STRING, enum: ['Correct', 'Partial', 'Error', 'Missing'] },
                    marksAwarded: { type: Type.NUMBER },
                    marksPossible: { type: Type.NUMBER },
                    feedback: { type: Type.STRING },
                  },
                  required: ['stepNumber', 'transcribedLine', 'status', 'marksAwarded', 'marksPossible', 'feedback'],
                },
              },
              correctedContinuation: { type: Type.ARRAY, items: { type: Type.STRING } },
              examinerTips: { type: Type.ARRAY, items: { type: Type.STRING } },
              detectedTopic: { type: Type.STRING },
            },
            required: [
              'questionSummary',
              'awardedMarks',
              'maxMarks',
              'gradeBand',
              'firstErrorStep',
              'firstErrorDiagnosis',
              'transcribedSteps',
              'correctedContinuation',
              'examinerTips',
              'detectedTopic',
            ],
          },
        },
      }),
    );

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      return res.status(422).json({
        code: 'EMPTY_RESPONSE',
        error: 'Could not read handwriting clearly. Try a brighter, flat photo of the page.',
      });
    }
    const data = parseGeminiJson<Record<string, unknown>>(rawText);
    return res.json({ source: 'gemini', data });
  } catch (err) {
    return handleGeminiError(res, err);
  }
});

app.post('/api/student-tool', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const tool = typeof body.tool === 'string' ? body.tool.trim() : '';
  const input = typeof body.input === 'object' && body.input !== null ? (body.input as Record<string, unknown>) : {};
  const spec = STUDENT_TOOLS[tool];

  if (!spec) {
    return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Unknown student tool requested.' });
  }

  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      code: 'NO_API_KEY',
      error: 'Gemini API is not configured. Click the offline demo option to inspect sample output immediately.',
    });
  }

  try {
    const response = await withRetry(() =>
      ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: spec.buildPrompt(input),
        config: {
          systemInstruction: `${spec.system} Return strictly valid JSON matching the schema.`,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: spec.schema,
        },
      }),
    );

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      return res.status(502).json({ code: 'EMPTY_RESPONSE', error: 'Empty response returned. Please retry.' });
    }
    const data = parseGeminiJson<Record<string, unknown>>(rawText);
    return res.json({ source: 'gemini', data });
  } catch (err) {
    return handleGeminiError(res, err);
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response, next) => {
      if (req.path.startsWith('/api/')) return next();
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        return res.sendFile(indexPath);
      }
      return res.status(404).send('Build output missing. Run npm run build first.');
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SyllabusSprint AI listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
