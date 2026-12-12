import { initializeApp } from 'firebase/app';
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  RecaptchaVerifier,
  createUserWithEmailAndPassword,
  getAuth,
  isSignInWithEmailLink,
  linkWithCredential,
  linkWithPhoneNumber,
  sendEmailVerification,
  sendSignInLinkToEmail,
  signInWithEmailAndPassword,
  signInWithEmailLink,
  signInWithPhoneNumber,
  signInWithPopup,
  signOut,
  type ConfirmationResult,
  type User,
  type UserCredential,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import type { AuthMethod, AuthSessionProfile } from './types';
import { maskEmailAddress, maskPhoneNumber } from './utils/authStorage';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_CONSOLE_AUTH_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

function buildMaskedIdentifierFromUser(user: User): string {
  if (user.phoneNumber && user.email) {
    return `${maskPhoneNumber(user.phoneNumber)} · ${maskEmailAddress(user.email)}`;
  }
  if (user.phoneNumber) {
    return maskPhoneNumber(user.phoneNumber);
  }
  if (user.email) {
    return maskEmailAddress(user.email);
  }
  return `Student (${user.uid.slice(0, 6)})`;
}

export function detectFirebaseAuthMethod(user: User, preferred?: AuthMethod): AuthMethod {
  if (preferred && preferred.startsWith('firebase_')) {
    return preferred;
  }
  const providers = user.providerData.map((p) => p.providerId);
  if (providers.includes('phone') || user.phoneNumber) return 'firebase_phone';
  if (providers.includes('google.com')) return 'firebase_google';
  if (providers.includes('password')) return 'firebase_email_password';
  return 'firebase_email_link';
}

export function mapFirebaseUserToProfile(user: User, preferred?: AuthMethod): AuthSessionProfile {
  const method = detectFirebaseAuthMethod(user, preferred);
  return {
    method,
    mode: 'firebase',
    maskedIdentifier: buildMaskedIdentifierFromUser(user).slice(0, 120),
    loggedInAt: new Date().toISOString(),
    uid: user.uid,
    linkedPhone: Boolean(user.phoneNumber),
    linkedEmail: Boolean(user.email),
    emailVerified: user.emailVerified,
  };
}

function mapProviderForFirestore(
  user: User,
  method: AuthMethod,
): 'phone' | 'email_link' | 'email_password' | 'google' | 'linked' {
  if (user.phoneNumber && user.email) return 'linked';
  if (method === 'firebase_phone' || user.phoneNumber) return 'phone';
  if (method === 'firebase_google') return 'google';
  if (method === 'firebase_email_password') return 'email_password';
  return 'email_link';
}

export async function syncFirebaseUserToFirestore(
  user: User,
  preferredMethod?: AuthMethod,
): Promise<void> {
  // Firestore rules require verified identity (email_verified == true or verified phone_number).
  const isVerified = user.emailVerified || Boolean(user.phoneNumber);
  if (!isVerified || !/^[a-zA-Z0-9_-]{1,128}$/.test(user.uid)) {
    return;
  }

  const profilePath = `users/${user.uid}`;
  const privatePath = `users/${user.uid}/private/info`;
  const profileRef = doc(db, 'users', user.uid);
  const privateRef = doc(db, 'users', user.uid, 'private', 'info');

  let profileExists = false;
  let existingCreatedAt: unknown = null;
  try {
    const snap = await getDoc(profileRef);
    if (snap.exists()) {
      profileExists = true;
      existingCreatedAt = snap.data().createdAt;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, profilePath);
  }

  let privateExists = false;
  let existingPrivateCreatedAt: unknown = null;
  try {
    const privateSnap = await getDoc(privateRef);
    if (privateSnap.exists()) {
      privateExists = true;
      existingPrivateCreatedAt = privateSnap.data().createdAt;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, privatePath);
  }

  const resolvedMethod = detectFirebaseAuthMethod(user, preferredMethod);
  const maskedIdentifier = buildMaskedIdentifierFromUser(user).slice(0, 120);
  const nowStamp = serverTimestamp();

  const batch = writeBatch(db);

  if (profileExists && existingCreatedAt) {
    batch.update(profileRef, {
      authProvider: mapProviderForFirestore(user, resolvedMethod),
      maskedIdentifier,
      linkedEmail: Boolean(user.email),
      linkedPhone: Boolean(user.phoneNumber),
      updatedAt: nowStamp,
    });
  } else {
    batch.set(profileRef, {
      uid: user.uid,
      authProvider: mapProviderForFirestore(user, resolvedMethod),
      maskedIdentifier,
      linkedEmail: Boolean(user.email),
      linkedPhone: Boolean(user.phoneNumber),
      createdAt: nowStamp,
      updatedAt: nowStamp,
    });
  }

  const privatePayload: Record<string, unknown> = {
    uid: user.uid,
    emailVerified: Boolean(user.emailVerified),
    phoneVerified: Boolean(user.phoneNumber),
    updatedAt: nowStamp,
  };
  if (user.email) {
    privatePayload.email = user.email.slice(0, 254);
  }
  if (user.phoneNumber) {
    privatePayload.phoneNumber = user.phoneNumber.slice(0, 24);
  }

  if (privateExists && existingPrivateCreatedAt) {
    batch.update(privateRef, privatePayload);
  } else {
    batch.set(privateRef, {
      ...privatePayload,
      createdAt: nowStamp,
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${profilePath} & ${privatePath}`);
  }
}

export function createFirebaseRecaptcha(
  container: HTMLElement,
  size: 'invisible' | 'normal' = 'invisible',
): RecaptchaVerifier {
  auth.useDeviceLanguage();
  container.innerHTML = '';
  return new RecaptchaVerifier(auth, container, { size });
}

export async function sendFirebaseSmsOtp(
  e164Phone: string,
  verifier: RecaptchaVerifier,
): Promise<ConfirmationResult> {
  auth.useDeviceLanguage();
  return signInWithPhoneNumber(auth, e164Phone, verifier);
}

export async function linkPhoneToFirebaseAccount(
  e164Phone: string,
  verifier: RecaptchaVerifier,
): Promise<ConfirmationResult> {
  if (!auth.currentUser) {
    throw new Error('Sign in first before linking a mobile number.');
  }
  auth.useDeviceLanguage();
  return linkWithPhoneNumber(auth.currentUser, e164Phone, verifier);
}

export async function sendFirebaseEmailSignInLink(
  email: string,
  intent: 'signin' | 'link' = 'signin',
): Promise<void> {
  auth.useDeviceLanguage();
  const baseUrl = `${window.location.origin}${window.location.pathname}`;
  const actionUrl = intent === 'link' ? `${baseUrl}?emailLinkMode=link` : baseUrl;
  await sendSignInLinkToEmail(auth, email, {
    url: actionUrl,
    handleCodeInApp: true,
  });
}

export function isIncomingFirebaseEmailLink(): boolean {
  return isSignInWithEmailLink(auth, window.location.href);
}

export function isIncomingEmailLinkIntent(): boolean {
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('emailLinkMode') === 'link';
  } catch {
    return false;
  }
}

export async function completeFirebaseEmailLink(
  email: string,
  linkToCurrentUser = false,
): Promise<{ credential: UserCredential; linked: boolean }> {
  const href = window.location.href;
  let credential: UserCredential;
  let linked = false;

  if (linkToCurrentUser && auth.currentUser && !auth.currentUser.email) {
    const emailLinkCred = EmailAuthProvider.credentialWithLink(email, href);
    credential = await linkWithCredential(auth.currentUser, emailLinkCred);
    linked = true;
  } else {
    credential = await signInWithEmailLink(auth, email, href);
  }

  window.history.replaceState(null, '', `${window.location.pathname}${window.location.hash}`);
  return { credential, linked };
}

export async function signInWithFirebaseEmailPassword(
  email: string,
  password: string,
  isSignUp: boolean,
): Promise<{ credential: UserCredential; verificationSent: boolean }> {
  auth.useDeviceLanguage();
  if (isSignUp) {
    const credential = await createUserWithEmailAndPassword(auth, email, password);
    let verificationSent = false;
    try {
      await sendEmailVerification(credential.user);
      verificationSent = true;
    } catch {
      verificationSent = false;
    }
    return { credential, verificationSent };
  }
  const credential = await signInWithEmailAndPassword(auth, email, password);
  return { credential, verificationSent: false };
}

export async function sendCurrentFirebaseUserVerificationEmail(): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('No signed-in user to verify.');
  }
  auth.useDeviceLanguage();
  await sendEmailVerification(auth.currentUser);
}

export async function linkEmailPasswordToCurrentUser(
  email: string,
  password: string,
): Promise<{ credential: UserCredential; verificationSent: boolean }> {
  if (!auth.currentUser) {
    throw new Error('Sign in with Phone SMS first before linking an email address.');
  }
  auth.useDeviceLanguage();
  const emailCred = EmailAuthProvider.credential(email, password);
  const credential = await linkWithCredential(auth.currentUser, emailCred);
  let verificationSent = false;
  try {
    await sendEmailVerification(credential.user);
    verificationSent = true;
  } catch {
    verificationSent = false;
  }
  return { credential, verificationSent };
}

export async function signInWithFirebaseGoogle(): Promise<UserCredential> {
  googleProvider.setCustomParameters({ prompt: 'select_account' });
  return signInWithPopup(auth, googleProvider);
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export interface ParsedFirebaseAuthError {
  code: string;
  message: string;
  needsConsoleEnablement: boolean;
  consoleHint?: string;
}

export function parseFirebaseAuthError(err: unknown): ParsedFirebaseAuthError {
  const rawCode =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';
  const rawMsg = err instanceof Error ? err.message : String(err ?? '');

  switch (rawCode) {
    case 'auth/operation-not-allowed':
      return {
        code: rawCode,
        needsConsoleEnablement: true,
        message: 'This Firebase sign-in provider or SMS region is not enabled in Firebase Console yet.',
        consoleHint:
          'Open Firebase Console → Authentication → Sign-in method (enable Phone and Email/Password + Email link), and check Settings → SMS region policy (new projects allow no regions until enabled), or use Preview OTP below.',
      };
    case 'auth/unauthorized-domain':
      return {
        code: rawCode,
        needsConsoleEnablement: true,
        message: `Add "${window.location.hostname}" to Firebase Authorized domains to run live Firebase auth here.`,
        consoleHint:
          'Firebase Console → Authentication → Settings → Authorized domains → Add domain. You can also use Preview OTP or Guest Demo immediately.',
      };
    case 'auth/billing-not-enabled':
      return {
        code: rawCode,
        needsConsoleEnablement: true,
        message: 'Live Firebase SMS requires Blaze/SMS billing or Firebase Console fictional test numbers.',
        consoleHint:
          'In Firebase Console → Authentication → Sign-in method → Phone → "Phone numbers for testing", add a test number (e.g. +1 650-555-3434 / 654321), or use Preview Sandbox OTP below.',
      };
    case 'auth/captcha-check-failed':
    case 'auth/invalid-app-credential':
      return {
        code: rawCode,
        needsConsoleEnablement: true,
        message: 'reCAPTCHA / app verification failed for Firebase SMS in this browser view.',
        consoleHint:
          'Ensure this domain is in Firebase Authorized domains, try switching to the visible reCAPTCHA checkbox, or use Preview Sandbox OTP below.',
      };
    case 'auth/invalid-action-code':
    case 'auth/expired-action-code':
      return {
        code: rawCode,
        needsConsoleEnablement: false,
        message: 'That email sign-in link has expired or was already used. Request a fresh Email Link.',
      };
    case 'auth/too-many-requests':
    case 'auth/quota-exceeded':
      return {
        code: rawCode,
        needsConsoleEnablement: false,
        message: 'Verification quota throttled for now. Wait a moment, try a test phone number, or continue as Guest Demo.',
      };
    case 'auth/invalid-verification-code':
      return {
        code: rawCode,
        needsConsoleEnablement: false,
        message: 'That 6-digit SMS code is incorrect. Check the code and try again.',
      };
    case 'auth/code-expired':
      return {
        code: rawCode,
        needsConsoleEnablement: false,
        message: 'That SMS verification code expired. Request a new code.',
      };
    case 'auth/invalid-phone-number':
      return {
        code: rawCode,
        needsConsoleEnablement: false,
        message: 'Enter a valid mobile number with country code (for example, +91 98765 43210).',
      };
    case 'auth/popup-closed-by-user':
      return {
        code: rawCode,
        needsConsoleEnablement: false,
        message: 'Sign-in popup was closed before completing. Try again or pick Phone/Email.',
      };
    case 'auth/popup-blocked':
      return {
        code: rawCode,
        needsConsoleEnablement: false,
        message: 'Browser blocked the sign-in popup. Allow popups for this site or use Phone / Email.',
      };
    case 'auth/email-already-in-use':
      return {
        code: rawCode,
        needsConsoleEnablement: false,
        message: 'An account with this email already exists. Switch to Sign In mode or use Email Link.',
      };
    case 'auth/weak-password':
      return {
        code: rawCode,
        needsConsoleEnablement: false,
        message: 'Use a stronger password (at least 6 characters).',
      };
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return {
        code: rawCode,
        needsConsoleEnablement: false,
        message: 'Email or password did not match. Double-check or use Passwordless Email Link.',
      };
    case 'auth/credential-already-in-use':
      return {
        code: rawCode,
        needsConsoleEnablement: false,
        message: 'That email or phone number is already linked to another Firebase account.',
      };
    case 'auth/requires-recent-login':
      return {
        code: rawCode,
        needsConsoleEnablement: false,
        message: 'For security, sign in again briefly before linking a new email or phone.',
      };
    default:
      return {
        code: rawCode || 'FIREBASE_AUTH_ERROR',
        needsConsoleEnablement: false,
        message: rawMsg || 'Authentication could not be completed. Try again or continue as Guest Demo.',
      };
  }
}
