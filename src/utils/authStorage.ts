import type { AuthMethod, AuthSessionProfile } from '../types';

export const SESSION_PROFILE_KEY = 'syllabussprint_session_profile_v1';

export const STUDY_LOCAL_STORAGE_KEYS = [
  'syllabussprint_workspace_v1',
  'syllabussprint_spaced_queue_v1',
  'syllabussprint_ia_strategy_v1',
] as const;

export interface CountryCodeOption {
  code: string;
  label: string;
  shortName: string;
  placeholder: string;
  hint: string;
}

export const COUNTRY_CODES: CountryCodeOption[] = [
  { code: '+91', label: 'India (+91)', shortName: 'IN', placeholder: '98765 43210', hint: '10-digit Indian mobile number starting with 6–9' },
  { code: '+1', label: 'US / Canada (+1)', shortName: 'US', placeholder: '415 555 0198', hint: '10-digit mobile number' },
  { code: '+44', label: 'United Kingdom (+44)', shortName: 'UK', placeholder: '7700 900123', hint: '10-digit mobile number without leading 0' },
  { code: '+65', label: 'Singapore (+65)', shortName: 'SG', placeholder: '8123 4567', hint: '8-digit mobile number' },
  { code: '+61', label: 'Australia (+61)', shortName: 'AU', placeholder: '412 345 678', hint: '9-digit mobile number without leading 0' },
  { code: '+971', label: 'UAE (+971)', shortName: 'AE', placeholder: '50 123 4567', hint: '9-digit mobile number' },
  { code: '+49', label: 'Germany (+49)', shortName: 'DE', placeholder: '151 23456789', hint: '10–11 digit mobile number' },
  { code: '+81', label: 'Japan (+81)', shortName: 'JP', placeholder: '90 1234 5678', hint: '10-digit mobile number' },
];

// Bearer token lives exclusively in JS memory for the active tab lifecycle.
// Never persisted to localStorage or browser tab storage.
let memoryAuthToken: string | null = null;
let memoryPendingEmailForLink: string | null = null;

export function getMemoryAuthToken(): string | null {
  return memoryAuthToken;
}

export function setMemoryAuthToken(token: string | null): void {
  memoryAuthToken = token && token.trim().length > 0 ? token.trim() : null;
}

export function getPendingEmailLinkAddress(): string | null {
  return memoryPendingEmailForLink;
}

export function setPendingEmailLinkAddress(email: string | null): void {
  memoryPendingEmailForLink = email && email.trim().length > 0 ? email.trim().toLowerCase() : null;
}

export function sanitizePhoneDigits(raw: string): string {
  return raw.replace(/[\s\-().]/g, '');
}

export function validatePhoneInput(
  countryCode: string,
  rawPhone: string,
): { valid: true; digits: string } | { valid: false; error: string } {
  const code = countryCode.trim();
  if (!/^\+[1-9]\d{0,3}$/.test(code)) {
    return { valid: false, error: 'Select a valid country dial code.' };
  }
  const digits = sanitizePhoneDigits(rawPhone.trim());
  if (!digits) {
    return { valid: false, error: 'Enter your mobile number to receive an OTP.' };
  }
  if (!/^\d+$/.test(digits)) {
    return { valid: false, error: 'Mobile number should contain digits only.' };
  }
  if (code === '+91') {
    if (digits.length !== 10 || !/^[6-9]\d{9}$/.test(digits)) {
      return { valid: false, error: 'Enter a valid 10-digit Indian mobile number starting with 6–9.' };
    }
    return { valid: true, digits };
  }
  const totalDigits = code.length - 1 + digits.length;
  if (digits.length < 4 || totalDigits < 7 || totalDigits > 15) {
    return { valid: false, error: 'Enter a valid international mobile number (7–15 digits including country code).' };
  }
  return { valid: true, digits };
}

const SAFE_EMAIL_REGEX =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

export function validateEmailInput(
  rawEmail: string,
): { valid: true; email: string } | { valid: false; error: string } {
  const email = rawEmail.trim().toLowerCase();
  if (!email) {
    return { valid: false, error: 'Enter your email address to continue.' };
  }
  if (email.length > 254 || email.includes('..') || !SAFE_EMAIL_REGEX.test(email)) {
    return { valid: false, error: 'Enter a valid email address (for example, name@college.edu.in).' };
  }
  const [localPart] = email.split('@');
  if (!localPart || localPart.startsWith('.') || localPart.endsWith('.')) {
    return { valid: false, error: 'Enter a valid email address.' };
  }
  return { valid: true, email };
}

export function maskPhoneNumber(e164OrDigits: string): string {
  const cleaned = e164OrDigits.trim();
  if (cleaned.startsWith('+91') && cleaned.length === 13) {
    return `+91 ••••• •${cleaned.slice(-4)}`;
  }
  const match = /^(\+[1-9]\d{0,2})(\d+)$/.exec(cleaned);
  if (match) {
    const [, cc, rest] = match;
    const visible = rest.length <= 5 ? 2 : 4;
    const maskedCount = Math.max(2, rest.length - visible);
    return `${cc} ${'•'.repeat(maskedCount)}${rest.slice(-visible)}`;
  }
  const visible = cleaned.slice(-4);
  return `••••• ${visible}`;
}

export function maskEmailAddress(rawEmail: string): string {
  const [local, domain] = rawEmail.trim().toLowerCase().split('@');
  if (!local || !domain) return '•••@•••';
  if (local.length <= 2) {
    return `${local[0] ?? '•'}•@${domain}`;
  }
  const dotCount = Math.min(6, Math.max(2, local.length - 3));
  return `${local.slice(0, 2)}${'•'.repeat(dotCount)}${local.slice(-1)}@${domain}`;
}

export function createDefaultGuestProfile(): AuthSessionProfile {
  return {
    method: 'guest',
    mode: 'guest',
    maskedIdentifier: 'Guest Demo',
    loggedInAt: new Date().toISOString(),
  };
}

const VALID_METHODS = new Set<string>([
  'phone_otp',
  'email_otp',
  'firebase_phone',
  'firebase_email_link',
  'firebase_email_password',
  'firebase_google',
  'guest',
]);

const VALID_MODES = new Set<string>(['live', 'sandbox', 'firebase', 'guest']);

function isValidSessionProfile(value: unknown): value is AuthSessionProfile {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.method !== 'string' || !VALID_METHODS.has(candidate.method)) {
    return false;
  }
  if (typeof candidate.mode !== 'string' || !VALID_MODES.has(candidate.mode)) {
    return false;
  }
  if (
    typeof candidate.maskedIdentifier !== 'string' ||
    candidate.maskedIdentifier.length === 0 ||
    candidate.maskedIdentifier.length > 120
  ) {
    return false;
  }
  if (typeof candidate.loggedInAt !== 'string' || Number.isNaN(Date.parse(candidate.loggedInAt))) {
    return false;
  }
  if (candidate.countryCode !== undefined && typeof candidate.countryCode !== 'string') {
    return false;
  }
  if (candidate.uid !== undefined && typeof candidate.uid !== 'string') {
    return false;
  }
  return true;
}

export function loadSessionProfile(): AuthSessionProfile | null {
  try {
    const raw = window.localStorage.getItem(SESSION_PROFILE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isValidSessionProfile(parsed)) {
      window.localStorage.removeItem(SESSION_PROFILE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveSessionProfile(profile: AuthSessionProfile): void {
  try {
    // Only non-secret masked display metadata is stored.
    const safeProfile: AuthSessionProfile = {
      method: profile.method,
      mode: profile.mode,
      maskedIdentifier: profile.maskedIdentifier.slice(0, 120),
      loggedInAt: profile.loggedInAt,
      ...(profile.countryCode ? { countryCode: profile.countryCode } : {}),
      ...(profile.uid ? { uid: profile.uid } : {}),
      ...(profile.linkedPhone !== undefined ? { linkedPhone: profile.linkedPhone } : {}),
      ...(profile.linkedEmail !== undefined ? { linkedEmail: profile.linkedEmail } : {}),
      ...(profile.emailVerified !== undefined ? { emailVerified: profile.emailVerified } : {}),
    };
    window.localStorage.setItem(SESSION_PROFILE_KEY, JSON.stringify(safeProfile));
  } catch {
    // Ignore storage quota or restricted mode failures gracefully
  }
}

export function clearSessionProfile(): void {
  try {
    window.localStorage.removeItem(SESSION_PROFILE_KEY);
  } catch {
    // Ignore storage access failures
  }
}

export function clearAllStudyLocalData(): void {
  try {
    for (const key of STUDY_LOCAL_STORAGE_KEYS) {
      window.localStorage.removeItem(key);
    }
    window.localStorage.removeItem(SESSION_PROFILE_KEY);
  } catch {
    // Ignore storage access failures
  }
}

export function formatAuthMethodLabel(method: AuthMethod, mode: AuthSessionProfile['mode']): string {
  if (method === 'firebase_phone') return 'Firebase Phone SMS';
  if (method === 'firebase_email_link') return 'Firebase Email Link';
  if (method === 'firebase_email_password') return 'Firebase Email Auth';
  if (method === 'firebase_google') return 'Firebase Google Sign-In';
  if (method === 'phone_otp') {
    return mode === 'sandbox' ? 'Phone OTP · Preview' : 'Phone OTP';
  }
  if (method === 'email_otp') {
    return mode === 'sandbox' ? 'Email OTP · Preview' : 'Email OTP';
  }
  return 'Guest Demo';
}

export function formatCompactAccountLabel(profile: AuthSessionProfile | null): string {
  if (!profile) return 'Sign in';
  if (profile.method === 'guest') return 'Guest';
  if (profile.method === 'phone_otp' || profile.method === 'firebase_phone') {
    const tail = profile.maskedIdentifier.replace(/[^0-9]/g, '').slice(-4);
    return tail ? `••${tail}` : 'Phone';
  }
  const atIndex = profile.maskedIdentifier.indexOf('@');
  if (atIndex > 0) {
    const local = profile.maskedIdentifier.slice(0, atIndex);
    return local.length > 9 ? `${local.slice(0, 8)}…` : local;
  }
  return 'Account';
}

export function formatSessionTimestamp(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return 'Just now';
  return parsed.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}
