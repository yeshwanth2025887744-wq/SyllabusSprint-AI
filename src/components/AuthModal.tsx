import { useEffect, useRef, useState } from 'react';
import type { ClipboardEvent, FormEvent, KeyboardEvent } from 'react';
import type { ConfirmationResult, RecaptchaVerifier } from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  Mail,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  UserCheck,
  X,
} from 'lucide-react';
import {
  FIREBASE_CONSOLE_AUTH_URL,
  auth,
  completeFirebaseEmailLink,
  createFirebaseRecaptcha,
  isIncomingEmailLinkIntent,
  linkEmailPasswordToCurrentUser,
  linkPhoneToFirebaseAccount,
  mapFirebaseUserToProfile,
  parseFirebaseAuthError,
  sendCurrentFirebaseUserVerificationEmail,
  sendFirebaseEmailSignInLink,
  sendFirebaseSmsOtp,
  signInWithFirebaseEmailPassword,
  signInWithFirebaseGoogle,
  syncFirebaseUserToFirestore,
} from '../firebase';
import type { AuthChannel, AuthSessionProfile } from '../types';
import {
  ApiClientError,
  requestOtpCode,
  startGuestSession,
  verifyOtpCode,
  type RequestOtpResponse,
} from '../utils/api';
import {
  COUNTRY_CODES,
  createDefaultGuestProfile,
  formatAuthMethodLabel,
  getPendingEmailLinkAddress,
  setPendingEmailLinkAddress,
  validateEmailInput,
  validatePhoneInput,
} from '../utils/authStorage';

interface AuthModalProps {
  open: boolean;
  initialChannel?: AuthChannel;
  pendingEmailLinkCompletion?: boolean;
  currentSession: AuthSessionProfile | null;
  logoutBanner: 'kept' | 'wiped' | null;
  onClose: () => void;
  onAuthenticated: (profile: AuthSessionProfile, token: string | null, customNotice?: string) => void;
}

type EmailFlowMode = 'link' | 'password';

const OTP_LENGTH = 6;
const EMPTY_DIGITS = ['', '', '', '', '', ''];

function formatMmSs(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function AuthModal({
  open,
  initialChannel,
  pendingEmailLinkCompletion = false,
  currentSession,
  logoutBanner,
  onClose,
  onAuthenticated,
}: AuthModalProps) {
  const [channel, setChannel] = useState<AuthChannel>(initialChannel ?? 'phone');
  const [countryCode, setCountryCode] = useState<string>('+91');
  const [phoneInput, setPhoneInput] = useState<string>('');
  const [emailInput, setEmailInput] = useState<string>('');
  const [passwordInput, setPasswordInput] = useState<string>('');
  const [emailFlowMode, setEmailFlowMode] = useState<EmailFlowMode>('link');
  const [isEmailSignUp, setIsEmailSignUp] = useState<boolean>(true);
  const [emailLinkSentTo, setEmailLinkSentTo] = useState<string | null>(null);
  const [awaitingEmailLinkConfirm, setAwaitingEmailLinkConfirm] = useState<boolean>(
    pendingEmailLinkCompletion,
  );

  // Active OTP state (handles both Firebase SMS ConfirmationResult and Server Sandbox OTP)
  const [firebaseConfirm, setFirebaseConfirm] = useState<ConfirmationResult | null>(null);
  const [firebasePhoneMasked, setFirebasePhoneMasked] = useState<string>('');
  const [serverChallenge, setServerChallenge] = useState<RequestOtpResponse | null>(null);
  const [otpDigits, setOtpDigits] = useState<string[]>(EMPTY_DIGITS);
  const [resendSeconds, setResendSeconds] = useState<number>(0);
  const [expirySeconds, setExpirySeconds] = useState<number>(0);

  const [sending, setSending] = useState<boolean>(false);
  const [verifying, setVerifying] = useState<boolean>(false);
  const [googleLoading, setGoogleLoading] = useState<boolean>(false);
  const [guestLoading, setGuestLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [consoleHint, setConsoleHint] = useState<string | null>(null);
  const [offerPreviewFallback, setOfferPreviewFallback] = useState<boolean>(false);
  const [recaptchaMode, setRecaptchaMode] = useState<'invisible' | 'normal'>('invisible');
  const [filledFeedback, setFilledFeedback] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const phoneFieldRef = useRef<HTMLInputElement | null>(null);
  const emailFieldRef = useRef<HTMLInputElement | null>(null);
  const digitRefs = useRef<Array<HTMLInputElement | null>>([]);
  const recaptchaHostRef = useRef<HTMLDivElement | null>(null);
  const recaptchaVerifierRef = useRef<RecaptchaVerifier | null>(null);

  const selectedCountry =
    COUNTRY_CODES.find((item) => item.code === countryCode) ?? COUNTRY_CODES[0];

  const activeFirebaseUser = auth.currentUser;
  const isLinkingEmailToPhone =
    Boolean(activeFirebaseUser) &&
    currentSession?.mode === 'firebase' &&
    Boolean(activeFirebaseUser?.phoneNumber) &&
    !activeFirebaseUser?.email;
  const isLinkingPhoneToEmail =
    Boolean(activeFirebaseUser) &&
    currentSession?.mode === 'firebase' &&
    Boolean(activeFirebaseUser?.email) &&
    !activeFirebaseUser?.phoneNumber;

  const hasOtpChallenge = firebaseConfirm !== null || serverChallenge !== null;

  useEffect(() => {
    if (!open) return;
    if (initialChannel) {
      setChannel(initialChannel);
    }
    setAwaitingEmailLinkConfirm(pendingEmailLinkCompletion);
    if (pendingEmailLinkCompletion) {
      setChannel('email');
      setEmailFlowMode('link');
      const remembered = getPendingEmailLinkAddress();
      if (remembered) setEmailInput(remembered);
    }
  }, [open, initialChannel, pendingEmailLinkCompletion]);

  useEffect(() => {
    if (!open) {
      if (recaptchaVerifierRef.current) {
        try {
          recaptchaVerifierRef.current.clear();
        } catch {
          // ignore cleanup errors
        }
        recaptchaVerifierRef.current = null;
      }
      return;
    }
    setErrorMessage(null);
    setConsoleHint(null);
    setOfferPreviewFallback(false);
    setFilledFeedback(false);
    const timer = window.setTimeout(() => {
      if (hasOtpChallenge) {
        digitRefs.current[0]?.focus();
      } else if (channel === 'phone') {
        phoneFieldRef.current?.focus();
      } else {
        emailFieldRef.current?.focus();
      }
    }, 30);
    return () => window.clearTimeout(timer);
  }, [open, channel, hasOtpChallenge]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !sending && !verifying && !guestLoading && !googleLoading) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, sending, verifying, guestLoading, googleLoading, onClose]);

  useEffect(() => {
    if (!open || resendSeconds <= 0) return;
    const id = window.setInterval(() => {
      setResendSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [open, resendSeconds]);

  useEffect(() => {
    if (!open || !hasOtpChallenge || expirySeconds <= 0) return;
    const id = window.setInterval(() => {
      setExpirySeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [open, hasOtpChallenge, expirySeconds]);

  if (!open) return null;

  const isBusy = sending || verifying || guestLoading || googleLoading;
  const otpValue = otpDigits.join('');

  const resetChallengeState = () => {
    setFirebaseConfirm(null);
    setFirebasePhoneMasked('');
    setServerChallenge(null);
    setOtpDigits(EMPTY_DIGITS);
    setErrorMessage(null);
    setConsoleHint(null);
    setOfferPreviewFallback(false);
    setFilledFeedback(false);
    setStatusMessage(null);
    setEmailLinkSentTo(null);
  };

  const handleSwitchChannel = (next: AuthChannel) => {
    if (isBusy || next === channel) return;
    setChannel(next);
    resetChallengeState();
  };

  const formatMaskedPhoneFromDigits = (code: string, digits: string): string => {
    if (code === '+91' && digits.length === 10) {
      return `+91 ••••• •${digits.slice(-4)}`;
    }
    const visible = digits.length <= 5 ? 2 : 4;
    const maskedCount = Math.max(2, digits.length - visible);
    return `${code} ${'•'.repeat(maskedCount)}${digits.slice(-visible)}`;
  };

  const clearRecaptchaInstance = () => {
    if (recaptchaVerifierRef.current) {
      try {
        recaptchaVerifierRef.current.clear();
      } catch {
        // ignore stale verifier
      }
      recaptchaVerifierRef.current = null;
    }
    if (recaptchaHostRef.current) {
      recaptchaHostRef.current.innerHTML = '';
    }
  };

  const getOrCreateRecaptcha = (): RecaptchaVerifier => {
    clearRecaptchaInstance();
    if (!recaptchaHostRef.current) {
      throw new Error('Verification container is not ready. Please try again.');
    }
    const verifier = createFirebaseRecaptcha(recaptchaHostRef.current, recaptchaMode);
    recaptchaVerifierRef.current = verifier;
    return verifier;
  };

  const handleSendFirebaseSms = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (isBusy) return;
    setErrorMessage(null);
    setConsoleHint(null);
    setOfferPreviewFallback(false);
    setStatusMessage(null);

    const check = validatePhoneInput(countryCode, phoneInput);
    if (!check.valid) {
      setErrorMessage(check.error);
      phoneFieldRef.current?.focus();
      return;
    }

    const e164Phone = `${countryCode}${check.digits}`;
    const masked = formatMaskedPhoneFromDigits(countryCode, check.digits);

    setSending(true);
    try {
      const verifier = getOrCreateRecaptcha();
      const confirmation = isLinkingPhoneToEmail
        ? await linkPhoneToFirebaseAccount(e164Phone, verifier)
        : await sendFirebaseSmsOtp(e164Phone, verifier);

      setFirebaseConfirm(confirmation);
      setFirebasePhoneMasked(masked);
      setServerChallenge(null);
      setOtpDigits(EMPTY_DIGITS);
      setResendSeconds(30);
      setExpirySeconds(300);
      setStatusMessage(
        isLinkingPhoneToPhoneNotice(isLinkingPhoneToEmail, masked),
      );
    } catch (err) {
      clearRecaptchaInstance();
      const parsed = parseFirebaseAuthError(err);
      setErrorMessage(parsed.message);
      if (parsed.consoleHint) setConsoleHint(parsed.consoleHint);
      if (parsed.needsConsoleEnablement) setOfferPreviewFallback(true);
    } finally {
      setSending(false);
    }
  };

  const handleRequestServerOtpFallback = async (targetChannel: AuthChannel) => {
    if (isBusy) return;
    setErrorMessage(null);
    setConsoleHint(null);
    setOfferPreviewFallback(false);
    setStatusMessage(null);

    if (targetChannel === 'phone') {
      const check = validatePhoneInput(countryCode, phoneInput);
      if (!check.valid) {
        setErrorMessage(check.error);
        phoneFieldRef.current?.focus();
        return;
      }
      setSending(true);
      try {
        const result = await requestOtpCode({
          channel: 'phone',
          countryCode,
          phone: check.digits,
        });
        setFirebaseConfirm(null);
        setServerChallenge(result);
        setOtpDigits(EMPTY_DIGITS);
        setResendSeconds(result.resendAfterSeconds);
        setExpirySeconds(result.expiresInSeconds);
      } catch (err) {
        if (err instanceof ApiClientError) {
          setErrorMessage(err.message);
          if (err.retryAfterSeconds && err.retryAfterSeconds > 0) {
            setResendSeconds(err.retryAfterSeconds);
          }
        } else {
          setErrorMessage('Could not start preview OTP. Continue as Guest Demo below.');
        }
      } finally {
        setSending(false);
      }
      return;
    }

    const emailCheck = validateEmailInput(emailInput);
    if (!emailCheck.valid) {
      setErrorMessage(emailCheck.error);
      emailFieldRef.current?.focus();
      return;
    }
    setSending(true);
    try {
      const result = await requestOtpCode({
        channel: 'email',
        email: emailCheck.email,
      });
      setFirebaseConfirm(null);
      setServerChallenge(result);
      setOtpDigits(EMPTY_DIGITS);
      setResendSeconds(result.resendAfterSeconds);
      setExpirySeconds(result.expiresInSeconds);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMessage(err.message);
        if (err.retryAfterSeconds && err.retryAfterSeconds > 0) {
          setResendSeconds(err.retryAfterSeconds);
        }
      } else {
        setErrorMessage('Could not send preview email OTP. Continue as Guest Demo below.');
      }
    } finally {
      setSending(false);
    }
  };

  const handleFirebaseEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    setErrorMessage(null);
    setConsoleHint(null);
    setOfferPreviewFallback(false);
    setStatusMessage(null);

    const emailCheck = validateEmailInput(emailInput);
    if (!emailCheck.valid) {
      setErrorMessage(emailCheck.error);
      emailFieldRef.current?.focus();
      return;
    }

    // Completing an incoming passwordless Firebase Email Sign-In Link (supports linking to SMS user or signing in)
    if (awaitingEmailLinkConfirm) {
      setVerifying(true);
      try {
        const shouldLink = isLinkingEmailToPhone || isIncomingEmailLinkIntent();
        const { credential, linked } = await completeFirebaseEmailLink(emailCheck.email, shouldLink);
        setPendingEmailLinkAddress(null);
        setAwaitingEmailLinkConfirm(false);
        await syncFirebaseUserToFirestore(
          credential.user,
          linked ? 'firebase_phone' : 'firebase_email_link',
        ).catch(() => {
          // Non-blocking sync error already logged by handleFirestoreError
        });
        const profile = mapFirebaseUserToProfile(
          credential.user,
          linked ? 'firebase_phone' : 'firebase_email_link',
        );
        onAuthenticated(
          profile,
          null,
          linked
            ? `Email verified and linked to your SMS account (${profile.maskedIdentifier}).`
            : `Signed in via Firebase Email Link as ${profile.maskedIdentifier}.`,
        );
      } catch (err) {
        const parsed = parseFirebaseAuthError(err);
        setErrorMessage(parsed.message);
        if (parsed.consoleHint) setConsoleHint(parsed.consoleHint);
      } finally {
        setVerifying(false);
      }
      return;
    }

    // Passwordless Firebase Email Sign-In Link (for sign-in OR linking Email onto Phone SMS without a password)
    if (emailFlowMode === 'link') {
      setSending(true);
      try {
        await sendFirebaseEmailSignInLink(
          emailCheck.email,
          isLinkingEmailToPhone ? 'link' : 'signin',
        );
        setPendingEmailLinkAddress(emailCheck.email);
        setEmailLinkSentTo(emailCheck.email);
        setResendSeconds(30);
      } catch (err) {
        const parsed = parseFirebaseAuthError(err);
        setErrorMessage(parsed.message);
        if (parsed.consoleHint) setConsoleHint(parsed.consoleHint);
        if (parsed.needsConsoleEnablement) setOfferPreviewFallback(true);
      } finally {
        setSending(false);
      }
      return;
    }

    // Linking an Email + Password credential onto an active Firebase SMS user ("SMS gateway -> Email")
    if (isLinkingEmailToPhone) {
      if (passwordInput.length < 6) {
        setErrorMessage('Choose a password (at least 6 characters) to link this email to your SMS account.');
        return;
      }
      setSending(true);
      try {
        const { credential, verificationSent } = await linkEmailPasswordToCurrentUser(
          emailCheck.email,
          passwordInput,
        );
        await syncFirebaseUserToFirestore(credential.user, 'firebase_phone').catch(() => {
          // Non-blocking
        });
        const profile = mapFirebaseUserToProfile(credential.user, 'firebase_phone');
        setPasswordInput('');
        onAuthenticated(
          profile,
          null,
          verificationSent
            ? `Email linked and verification link sent! Signed in as ${profile.maskedIdentifier}.`
            : `Email linked to your SMS account (${profile.maskedIdentifier}).`,
        );
      } catch (err) {
        const parsed = parseFirebaseAuthError(err);
        setErrorMessage(parsed.message);
        if (parsed.consoleHint) setConsoleHint(parsed.consoleHint);
        if (parsed.needsConsoleEnablement) setOfferPreviewFallback(true);
      } finally {
        setSending(false);
      }
      return;
    }

    // Standard Firebase Email + Password (with Firebase email verification)
    if (passwordInput.length < 6) {
      setErrorMessage('Enter a password of at least 6 characters.');
      return;
    }

    setSending(true);
    try {
      const { credential, verificationSent } = await signInWithFirebaseEmailPassword(
        emailCheck.email,
        passwordInput,
        isEmailSignUp,
      );
      await syncFirebaseUserToFirestore(credential.user, 'firebase_email_password').catch(() => {
        // Verified check in syncFirebaseUserToFirestore handles unverified email safely
      });
      const profile = mapFirebaseUserToProfile(credential.user, 'firebase_email_password');
      setPasswordInput('');
      onAuthenticated(
        profile,
        null,
        verificationSent
          ? `Account created and verification email sent to ${profile.maskedIdentifier}.`
          : `Signed in via Firebase Email as ${profile.maskedIdentifier}.`,
      );
    } catch (err) {
      const parsed = parseFirebaseAuthError(err);
      setErrorMessage(parsed.message);
      if (parsed.consoleHint) setConsoleHint(parsed.consoleHint);
      if (parsed.needsConsoleEnablement) setOfferPreviewFallback(true);
    } finally {
      setSending(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (isBusy) return;
    setGoogleLoading(true);
    setErrorMessage(null);
    setConsoleHint(null);
    setOfferPreviewFallback(false);
    try {
      const cred = await signInWithFirebaseGoogle();
      await syncFirebaseUserToFirestore(cred.user, 'firebase_google').catch(() => {
        // Handled cleanly
      });
      const profile = mapFirebaseUserToProfile(cred.user, 'firebase_google');
      onAuthenticated(profile, null, `Signed in with Google as ${profile.maskedIdentifier}.`);
    } catch (err) {
      const parsed = parseFirebaseAuthError(err);
      setErrorMessage(parsed.message);
      if (parsed.consoleHint) setConsoleHint(parsed.consoleHint);
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleResendVerificationForCurrentUser = async () => {
    if (isBusy) return;
    setSending(true);
    setErrorMessage(null);
    try {
      await sendCurrentFirebaseUserVerificationEmail();
      setStatusMessage('Verification email sent again. Check your inbox and spam folder.');
    } catch (err) {
      const parsed = parseFirebaseAuthError(err);
      setErrorMessage(parsed.message);
    } finally {
      setSending(false);
    }
  };

  const applyDigitsFromIndex = (startIndex: number, raw: string) => {
    const cleaned = raw.replace(/\D/g, '');
    if (!cleaned) return;
    setErrorMessage(null);
    setOtpDigits((prev) => {
      const next = [...prev];
      let cursor = startIndex;
      for (const ch of cleaned) {
        if (cursor >= OTP_LENGTH) break;
        next[cursor] = ch;
        cursor += 1;
      }
      return next;
    });
    const focusIndex = Math.min(OTP_LENGTH - 1, startIndex + cleaned.length);
    window.requestAnimationFrame(() => {
      digitRefs.current[focusIndex]?.focus();
    });
  };

  const handleDigitChange = (index: number, rawValue: string) => {
    if (verifying) return;
    if (rawValue === '') {
      setErrorMessage(null);
      setOtpDigits((prev) => {
        const next = [...prev];
        next[index] = '';
        return next;
      });
      return;
    }
    applyDigitsFromIndex(index, rawValue);
  };

  const handleDigitKeyDown = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (otpDigits[index]) {
        setErrorMessage(null);
        setOtpDigits((prev) => {
          const next = [...prev];
          next[index] = '';
          return next;
        });
      } else if (index > 0) {
        e.preventDefault();
        setErrorMessage(null);
        setOtpDigits((prev) => {
          const next = [...prev];
          next[index - 1] = '';
          return next;
        });
        digitRefs.current[index - 1]?.focus();
      }
    } else if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      digitRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < OTP_LENGTH - 1) {
      e.preventDefault();
      digitRefs.current[index + 1]?.focus();
    }
  };

  const handleDigitPaste = (index: number, e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text');
    const digits = pasted.replace(/\D/g, '');
    if (!digits) return;
    e.preventDefault();
    const targetStart = digits.length >= OTP_LENGTH ? 0 : index;
    applyDigitsFromIndex(targetStart, digits);
  };

  const handleFillSandboxOtp = () => {
    if (!serverChallenge?.sandboxOtp) return;
    const digits = serverChallenge.sandboxOtp.replace(/\D/g, '').slice(0, OTP_LENGTH).split('');
    if (digits.length !== OTP_LENGTH) return;
    setOtpDigits(digits);
    setErrorMessage(null);
    setFilledFeedback(true);
    digitRefs.current[OTP_LENGTH - 1]?.focus();
  };

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    if (!hasOtpChallenge || isBusy) return;
    if (expirySeconds <= 0) {
      setErrorMessage('This code has expired. Request a fresh verification code.');
      return;
    }
    if (otpValue.length !== OTP_LENGTH) {
      setErrorMessage('Enter all 6 digits of your verification code.');
      const firstEmpty = otpDigits.findIndex((d) => !d);
      digitRefs.current[firstEmpty >= 0 ? firstEmpty : 0]?.focus();
      return;
    }

    setVerifying(true);
    setErrorMessage(null);

    if (firebaseConfirm) {
      try {
        const cred = await firebaseConfirm.confirm(otpValue);
        await syncFirebaseUserToFirestore(cred.user, 'firebase_phone').catch(() => {
          // Handled cleanly
        });
        const profile = mapFirebaseUserToProfile(cred.user, 'firebase_phone');
        resetChallengeState();
        onAuthenticated(
          profile,
          null,
          isLinkingPhoneToEmail
            ? `Mobile number linked via Firebase SMS (${profile.maskedIdentifier}).`
            : `Signed in via Firebase SMS as ${profile.maskedIdentifier}.`,
        );
      } catch (err) {
        const parsed = parseFirebaseAuthError(err);
        setErrorMessage(parsed.message);
        if (parsed.code === 'auth/code-expired') {
          setExpirySeconds(0);
        }
      } finally {
        setVerifying(false);
      }
      return;
    }

    if (serverChallenge) {
      try {
        const result = await verifyOtpCode({
          challengeId: serverChallenge.challengeId,
          otp: otpValue,
        });
        resetChallengeState();
        onAuthenticated(result.profile, result.token);
      } catch (err) {
        if (err instanceof ApiClientError) {
          setErrorMessage(err.message);
          if (
            err.code === 'TOO_MANY_ATTEMPTS' ||
            err.code === 'OTP_EXPIRED' ||
            err.code === 'INVALID_CHALLENGE'
          ) {
            setOtpDigits(EMPTY_DIGITS);
            setExpirySeconds(0);
          } else {
            digitRefs.current[OTP_LENGTH - 1]?.focus();
          }
        } else {
          setErrorMessage('Could not verify that code. Retry or continue as Guest Demo.');
        }
      } finally {
        setVerifying(false);
      }
    }
  };

  const handleGuestContinue = async () => {
    if (isBusy) return;
    setGuestLoading(true);
    setErrorMessage(null);
    try {
      const result = await startGuestSession();
      resetChallengeState();
      onAuthenticated(result.profile, result.token);
    } catch {
      resetChallengeState();
      onAuthenticated(createDefaultGuestProfile(), null);
    } finally {
      setGuestLoading(false);
    }
  };

  const activeIdentifierLabel = firebaseConfirm
    ? firebasePhoneMasked
    : serverChallenge?.maskedIdentifier ?? '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#101828]/50 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isBusy) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        className="w-full max-w-[460px] rounded-2xl border border-[#E4E7EC] bg-white shadow-2xl"
      >
        {/* Firebase reCAPTCHA mount point (invisible by default, visible if user switches) */}
        <div
          ref={recaptchaHostRef}
          className={recaptchaMode === 'normal' ? 'flex justify-center pt-3' : ''}
        />

        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#F2F4F7] px-6 pt-5 pb-4">
          <div>
            <p className="text-xs font-medium text-[#1D4ED8]">
              SyllabusSprint AI · Firebase Auth
            </p>
            <h2
              id="auth-modal-title"
              className="mt-0.5 font-display text-xl font-bold tracking-tight text-[#101828]"
            >
              {awaitingEmailLinkConfirm
                ? 'Confirm email to finish sign-in'
                : isLinkingEmailToPhone
                  ? 'Link email to your SMS account'
                  : isLinkingPhoneToEmail
                    ? 'Link mobile SMS to your account'
                    : currentSession && currentSession.method !== 'guest'
                      ? 'Manage or switch account'
                      : 'Sign in with SMS, Email, or Google'}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#475467]">
              Authenticate via Firebase Phone SMS, Firebase Email, or 1-click Google — or jump
              straight into Guest Demo.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            aria-label="Close sign in dialog"
            className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#667085] transition-colors hover:bg-[#F2F4F7] hover:text-[#101828] disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-6 py-5">
          {logoutBanner && (
            <div
              role="status"
              className="mb-4 flex items-start gap-2.5 rounded-lg border border-[#D1FADF] bg-[#ECFDF3] px-3.5 py-2.5 text-xs text-[#065F46]"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#059669]" aria-hidden="true" />
              <span>
                {logoutBanner === 'wiped'
                  ? 'You are logged out and local study data has been cleared from this browser.'
                  : 'You are logged out. Your saved study plans, reality checks, and notes stayed safe in this browser.'}
              </span>
            </div>
          )}

          {currentSession?.mode === 'firebase' &&
            currentSession.method === 'firebase_email_password' &&
            currentSession.emailVerified === false && (
              <div className="mb-4 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-xs text-[#92400E]">
                <p className="font-semibold">Email verification pending</p>
                <p className="mt-0.5 text-[11px]">
                  Click the Firebase verification link sent to your inbox to enable cloud profile
                  sync.
                </p>
                <button
                  type="button"
                  onClick={handleResendVerificationForCurrentUser}
                  disabled={isBusy}
                  className="mt-1.5 cursor-pointer text-[11px] font-semibold text-[#B45309] underline"
                >
                  Resend verification email
                </button>
              </div>
            )}

          {/* Method tabs */}
          <div
            role="tablist"
            aria-label="Sign in method"
            className="grid grid-cols-2 rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={channel === 'phone'}
              onClick={() => handleSwitchChannel('phone')}
              className={`inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-2 rounded-md px-3 text-xs font-semibold transition-colors ${
                channel === 'phone'
                  ? 'bg-white text-[#101828] shadow-2xs ring-1 ring-[#E4E7EC]'
                  : 'text-[#475467] hover:text-[#101828]'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
              Phone SMS (OTP)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={channel === 'email'}
              onClick={() => handleSwitchChannel('email')}
              className={`inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-2 rounded-md px-3 text-xs font-semibold transition-colors ${
                channel === 'email'
                  ? 'bg-white text-[#101828] shadow-2xs ring-1 ring-[#E4E7EC]'
                  : 'text-[#475467] hover:text-[#101828]'
              }`}
            >
              <Mail className="h-3.5 w-3.5" aria-hidden="true" />
              Email Auth
            </button>
          </div>

          {/* Channel 1: Phone SMS */}
          {channel === 'phone' && !hasOtpChallenge && (
            <form onSubmit={handleSendFirebaseSms} className="mt-4 space-y-4" noValidate>
              {isLinkingPhoneToEmail && (
                <div className="flex items-start gap-2 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-2.5 text-xs text-[#1E3A8A]">
                  <Link2 className="mt-0.5 h-4 w-4 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
                  <span>
                    Verify a mobile number to link SMS login with your signed-in account (
                    <span className="font-mono font-semibold">{currentSession?.maskedIdentifier}</span>).
                  </span>
                </div>
              )}

              <div>
                <label
                  htmlFor="auth-phone-input"
                  className="block text-xs font-medium text-[#344054]"
                >
                  Mobile number (Firebase SMS Gateway)
                </label>
                <div className="mt-1.5 flex gap-2">
                  <select
                    aria-label="Country code"
                    value={countryCode}
                    onChange={(e) => {
                      setCountryCode(e.target.value);
                      setErrorMessage(null);
                      setConsoleHint(null);
                    }}
                    disabled={isBusy}
                    className="h-11 shrink-0 rounded-lg border border-[#D0D5DD] bg-white px-2.5 text-sm font-medium text-[#101828] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 focus:outline-none"
                  >
                    {COUNTRY_CODES.map((item) => (
                      <option key={item.code} value={item.code}>
                        {item.shortName} {item.code}
                      </option>
                    ))}
                  </select>
                  <input
                    ref={phoneFieldRef}
                    id="auth-phone-input"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    value={phoneInput}
                    onChange={(e) => {
                      setPhoneInput(e.target.value);
                      setErrorMessage(null);
                      setConsoleHint(null);
                    }}
                    placeholder={selectedCountry.placeholder}
                    disabled={isBusy}
                    className="h-11 w-full rounded-lg border border-[#D0D5DD] bg-white px-3.5 text-sm text-[#101828] placeholder:text-[#98A2B3] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 focus:outline-none"
                  />
                </div>
                <p className="mt-1.5 text-[11px] text-[#667085]">
                  {selectedCountry.hint}. You may receive an SMS verification code; standard rates apply.
                </p>
              </div>

              {errorMessage && (
                <div
                  role="alert"
                  className="space-y-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#991B1B]"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" aria-hidden="true" />
                    <span>{errorMessage}</span>
                  </div>
                  {consoleHint && (
                    <p className="pl-6 text-[11px] leading-relaxed text-[#7F1D1D]">
                      {consoleHint}{' '}
                      <a
                        href={FIREBASE_CONSOLE_AUTH_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 font-semibold underline"
                      >
                        Firebase Console
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-2 pl-6 pt-0.5">
                    {offerPreviewFallback && (
                      <button
                        type="button"
                        onClick={() => handleRequestServerOtpFallback('phone')}
                        disabled={isBusy}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[#BFDBFE] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#1D4ED8] hover:bg-[#EFF6FF]"
                      >
                        Use Preview Sandbox SMS OTP instead
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setRecaptchaMode((prev) => (prev === 'invisible' ? 'normal' : 'invisible'))
                      }
                      disabled={isBusy}
                      className="cursor-pointer text-[11px] font-medium text-[#7F1D1D] underline"
                    >
                      {recaptchaMode === 'invisible'
                        ? 'Try visible reCAPTCHA box'
                        : 'Use invisible reCAPTCHA'}
                    </button>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={isBusy}
                className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {sending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Sending Firebase SMS OTP…
                  </>
                ) : isLinkingPhoneToEmail ? (
                  'Send SMS code to link phone'
                ) : (
                  'Send SMS OTP'
                )}
              </button>

              <div className="flex items-center justify-between text-[11px] text-[#667085]">
                <span>Testing without Firebase Console SMS?</span>
                <button
                  type="button"
                  onClick={() => handleRequestServerOtpFallback('phone')}
                  disabled={isBusy}
                  className="cursor-pointer font-semibold text-[#1D4ED8] hover:underline disabled:opacity-50"
                >
                  Use Preview OTP
                </button>
              </div>
            </form>
          )}

          {/* Channel 2: Email Auth (Firebase Email Link / Email + Password / Phone->Email Linking) */}
          {channel === 'email' && !hasOtpChallenge && (
            <div className="mt-4 space-y-4">
              {isLinkingEmailToPhone && (
                <div className="flex items-start gap-2 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-2.5 text-xs text-[#1E3A8A]">
                  <Link2 className="mt-0.5 h-4 w-4 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
                  <span>
                    Signed in via Firebase SMS (
                    <span className="font-mono font-semibold">{currentSession?.maskedIdentifier}</span>). Add an email and password to link email verification to this account.
                  </span>
                </div>
              )}

              {emailLinkSentTo ? (
                <div className="space-y-3 rounded-xl border border-[#D1FADF] bg-[#ECFDF3] p-4 text-xs text-[#065F46]">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#059669]" aria-hidden="true" />
                    <div>
                      <p className="font-semibold">Firebase sign-in link sent</p>
                      <p className="mt-1 leading-relaxed">
                        Open the verification link sent to{' '}
                        <span className="font-mono font-semibold">{emailLinkSentTo}</span>. Clicking
                        that link signs you in automatically.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={() => setEmailLinkSentTo(null)}
                      className="cursor-pointer font-semibold text-[#047857] hover:underline"
                    >
                      Change email
                    </button>
                    {resendSeconds > 0 ? (
                      <span className="font-mono text-[11px] tabular-nums">
                        Resend in {resendSeconds}s
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleRequestServerOtpFallback('email')}
                        className="cursor-pointer font-semibold text-[#1D4ED8] hover:underline"
                      >
                        Prefer 6-digit Preview OTP?
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <form onSubmit={handleFirebaseEmailSubmit} className="space-y-3.5" noValidate>
                  {!awaitingEmailLinkConfirm && (
                    <div className="flex gap-1.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => {
                          setEmailFlowMode('link');
                          setErrorMessage(null);
                          setConsoleHint(null);
                        }}
                        className={`flex-1 cursor-pointer rounded-md border px-2.5 py-1.5 font-semibold transition-colors ${
                          emailFlowMode === 'link'
                            ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                            : 'border-[#E4E7EC] bg-white text-[#475467] hover:text-[#101828]'
                        }`}
                      >
                        Passwordless Email Link
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEmailFlowMode('password');
                          setErrorMessage(null);
                          setConsoleHint(null);
                        }}
                        className={`flex-1 cursor-pointer rounded-md border px-2.5 py-1.5 font-semibold transition-colors ${
                          emailFlowMode === 'password'
                            ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                            : 'border-[#E4E7EC] bg-white text-[#475467] hover:text-[#101828]'
                        }`}
                      >
                        Email + Password
                      </button>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="auth-email-input"
                      className="block text-xs font-medium text-[#344054]"
                    >
                      Email address
                    </label>
                    <input
                      ref={emailFieldRef}
                      id="auth-email-input"
                      type="email"
                      autoComplete="email"
                      value={emailInput}
                      onChange={(e) => {
                        setEmailInput(e.target.value);
                        setErrorMessage(null);
                        setConsoleHint(null);
                      }}
                      placeholder="student@college.edu.in"
                      disabled={isBusy}
                      className="mt-1.5 h-11 w-full rounded-lg border border-[#D0D5DD] bg-white px-3.5 text-sm text-[#101828] placeholder:text-[#98A2B3] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 focus:outline-none"
                    />
                  </div>

                  {emailFlowMode === 'password' && !awaitingEmailLinkConfirm && (
                    <div>
                      <div className="flex items-center justify-between">
                        <label
                          htmlFor="auth-password-input"
                          className="block text-xs font-medium text-[#344054]"
                        >
                          Password
                        </label>
                        {!isLinkingEmailToPhone && (
                          <button
                            type="button"
                            onClick={() => {
                              setIsEmailSignUp((prev) => !prev);
                              setErrorMessage(null);
                            }}
                            className="cursor-pointer text-[11px] font-semibold text-[#1D4ED8] hover:underline"
                          >
                            {isEmailSignUp ? 'Already have an account? Sign in' : 'New here? Create account'}
                          </button>
                        )}
                      </div>
                      <div className="relative mt-1.5">
                        <input
                          id="auth-password-input"
                          type="password"
                          autoComplete={isEmailSignUp || isLinkingEmailToPhone ? 'new-password' : 'current-password'}
                          value={passwordInput}
                          onChange={(e) => {
                            setPasswordInput(e.target.value);
                            setErrorMessage(null);
                          }}
                          placeholder="At least 6 characters"
                          disabled={isBusy}
                          className="h-11 w-full rounded-lg border border-[#D0D5DD] bg-white px-3.5 text-sm text-[#101828] placeholder:text-[#98A2B3] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 focus:outline-none"
                        />
                      </div>
                    </div>
                  )}

                  {errorMessage && (
                    <div
                      role="alert"
                      className="space-y-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#991B1B]"
                    >
                      <div className="flex items-start gap-2">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" aria-hidden="true" />
                        <span>{errorMessage}</span>
                      </div>
                      {consoleHint && (
                        <p className="pl-6 text-[11px] leading-relaxed text-[#7F1D1D]">
                          {consoleHint}{' '}
                          <a
                            href={FIREBASE_CONSOLE_AUTH_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-0.5 font-semibold underline"
                          >
                            Firebase Console
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        </p>
                      )}
                      {offerPreviewFallback && (
                        <div className="pl-6 pt-0.5">
                          <button
                            type="button"
                            onClick={() => handleRequestServerOtpFallback('email')}
                            disabled={isBusy}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[#BFDBFE] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#1D4ED8] hover:bg-[#EFF6FF]"
                          >
                            Send 6-Digit Preview Email OTP instead
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isBusy}
                    className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {sending || verifying ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        {awaitingEmailLinkConfirm ? 'Completing sign-in…' : 'Sending via Firebase…'}
                      </>
                    ) : awaitingEmailLinkConfirm ? (
                      isLinkingEmailToPhone ? 'Link Email & Verify' : 'Complete Email Sign-In'
                    ) : isLinkingEmailToPhone && emailFlowMode === 'link' ? (
                      'Send Email Link to Link Account'
                    ) : isLinkingEmailToPhone ? (
                      <>
                        <KeyRound className="h-4 w-4" aria-hidden="true" />
                        Link Email &amp; Send Verification
                      </>
                    ) : emailFlowMode === 'link' ? (
                      'Send Firebase Email Sign-In Link'
                    ) : isEmailSignUp ? (
                      'Create Account & Verify Email'
                    ) : (
                      'Sign in with Email'
                    )}
                  </button>

                  {!awaitingEmailLinkConfirm && !isLinkingEmailToPhone && (
                    <div className="flex items-center justify-between text-[11px] text-[#667085]">
                      <span>Prefer a 6-digit email OTP code?</span>
                      <button
                        type="button"
                        onClick={() => handleRequestServerOtpFallback('email')}
                        disabled={isBusy}
                        className="cursor-pointer font-semibold text-[#1D4ED8] hover:underline disabled:opacity-50"
                      >
                        Send 6-digit OTP
                      </button>
                    </div>
                  )}
                </form>
              )}
            </div>
          )}

          {/* Active 6-Digit OTP Verification Form (Firebase SMS OR Preview Fallback OTP) */}
          {hasOtpChallenge && (
            <form onSubmit={handleVerifyOtp} className="mt-4 space-y-4" noValidate>
              <div className="flex items-center justify-between gap-3 rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[#667085]">
                    {firebaseConfirm ? 'Firebase SMS OTP sent to' : 'Verification code sent to'}
                  </p>
                  <p className="truncate font-mono text-xs font-semibold text-[#101828]">
                    {activeIdentifierLabel}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={resetChallengeState}
                  disabled={isBusy}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline disabled:opacity-50"
                >
                  <ArrowLeft className="h-3 w-3" aria-hidden="true" />
                  Change
                </button>
              </div>

              {statusMessage && (
                <p className="text-xs text-[#475467]">{statusMessage}</p>
              )}

              {serverChallenge?.mode === 'sandbox' && serverChallenge.sandboxOtp && (
                <div className="rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3.5 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-[11px] font-semibold text-[#1E40AF]">
                        Demo / Sandbox OTP Helper
                      </p>
                      <p className="mt-0.5 font-mono text-lg font-bold tracking-[0.22em] text-[#101828] tabular-nums">
                        {serverChallenge.sandboxOtp.slice(0, 3)}{' '}
                        {serverChallenge.sandboxOtp.slice(3)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleFillSandboxOtp}
                      disabled={isBusy || expirySeconds <= 0}
                      className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-[#93C5FD] bg-white px-3 text-xs font-semibold text-[#1D4ED8] transition-colors hover:bg-[#DBEAFE]/60 disabled:opacity-50"
                    >
                      {filledFeedback ? (
                        <>
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          Filled
                        </>
                      ) : (
                        'Fill code'
                      )}
                    </button>
                  </div>
                  {serverChallenge.notice && (
                    <p className="mt-1.5 text-[11px] leading-relaxed text-[#1E3A8A]">
                      {serverChallenge.notice}
                    </p>
                  )}
                </div>
              )}

              {serverChallenge?.mode === 'live' && serverChallenge.notice && (
                <p className="text-xs text-[#475467]">{serverChallenge.notice}</p>
              )}

              <div>
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="otp-digit-0"
                    className="text-xs font-medium text-[#344054]"
                  >
                    Enter 6-digit OTP
                  </label>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      expirySeconds <= 30 ? 'font-semibold text-[#B42318]' : 'text-[#667085]'
                    }`}
                  >
                    {expirySeconds > 0 ? `Expires in ${formatMmSs(expirySeconds)}` : 'Code expired'}
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-6 gap-2">
                  {otpDigits.map((digit, index) => (
                    <input
                      key={index}
                      id={`otp-digit-${index}`}
                      ref={(el) => {
                        digitRefs.current[index] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={index === 0 ? 6 : 2}
                      autoComplete={index === 0 ? 'one-time-code' : 'off'}
                      aria-label={`Digit ${index + 1} of ${OTP_LENGTH}`}
                      value={digit}
                      onChange={(e) => handleDigitChange(index, e.target.value)}
                      onKeyDown={(e) => handleDigitKeyDown(index, e)}
                      onPaste={(e) => handleDigitPaste(index, e)}
                      disabled={isBusy}
                      className="h-12 w-full rounded-lg border border-[#D0D5DD] bg-white text-center font-mono text-lg font-semibold text-[#101828] tabular-nums transition-colors focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 focus:outline-none disabled:bg-[#F9FAFB]"
                    />
                  ))}
                </div>
              </div>

              {errorMessage && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#991B1B]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" aria-hidden="true" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isBusy || otpValue.length !== OTP_LENGTH || expirySeconds <= 0}
                className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-55"
              >
                {verifying ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Verifying…
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    Verify &amp; sign in
                  </>
                )}
              </button>

              <div className="flex items-center justify-between pt-0.5 text-xs text-[#667085]">
                <span>Didn’t receive a code?</span>
                {resendSeconds > 0 ? (
                  <span className="font-mono font-medium text-[#475467] tabular-nums">
                    Resend in {resendSeconds}s
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      firebaseConfirm
                        ? handleSendFirebaseSms()
                        : handleRequestServerOtpFallback(serverChallenge?.channel ?? channel)
                    }
                    disabled={isBusy}
                    className="inline-flex cursor-pointer items-center gap-1 font-semibold text-[#1D4ED8] hover:underline disabled:opacity-50"
                  >
                    <RefreshCw className="h-3 w-3" aria-hidden="true" />
                    Resend OTP
                  </button>
                )}
              </div>
            </form>
          )}

          {/* Divider */}
          <div className="my-4 flex items-center gap-3">
            <div className="h-px flex-1 bg-[#E4E7EC]" />
            <span className="text-[11px] font-medium text-[#667085]">or instant access</span>
            <div className="h-px flex-1 bg-[#E4E7EC]" />
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={isBusy}
              className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-[#D0D5DD] bg-white px-3 text-xs font-semibold text-[#101828] transition-colors hover:border-[#98A2B3] hover:bg-[#F9FAFB] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {googleLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
              )}
              Continue with Google
            </button>

            <button
              type="button"
              onClick={handleGuestContinue}
              disabled={isBusy}
              className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-[#D0D5DD] bg-[#F9FAFB] px-3 text-xs font-semibold text-[#101828] transition-colors hover:border-[#98A2B3] hover:bg-[#F2F4F7] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {guestLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <UserCheck className="h-3.5 w-3.5 text-[#1D4ED8]" aria-hidden="true" />
              )}
              Guest (Instant Demo)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function isLinkingPhoneToPhoneNotice(isLinking: boolean, masked: string): string {
  return isLinking
    ? `Enter the 6-digit SMS code sent to ${masked} to link it to your account.`
    : `Enter the 6-digit SMS code sent to ${masked}.`;
}

interface LogoutConfirmModalProps {
  open: boolean;
  session: AuthSessionProfile | null;
  hasActiveDraftHint: boolean;
  onCancel: () => void;
  onConfirm: (wipeLocalData: boolean) => Promise<void>;
}

export function LogoutConfirmModal({
  open,
  session,
  hasActiveDraftHint,
  onCancel,
  onConfirm,
}: LogoutConfirmModalProps) {
  const [wipeLocalData, setWipeLocalData] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setWipeLocalData(false);
      setSubmitting(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, onCancel]);

  if (!open || !session) return null;

  const handleConfirm = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await onConfirm(wipeLocalData);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#101828]/50 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) {
          onCancel();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="logout-modal-title"
        className="w-full max-w-[420px] rounded-2xl border border-[#E4E7EC] bg-white p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="logout-modal-title"
              className="font-display text-lg font-bold tracking-tight text-[#101828]"
            >
              Log out of SyllabusSprint AI?
            </h2>
            <p className="mt-1 text-xs text-[#475467]">
              Signed in via {formatAuthMethodLabel(session.method, session.mode)} as{' '}
              <span className="font-mono font-medium text-[#101828]">
                {session.maskedIdentifier}
              </span>
              .
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            aria-label="Cancel logout"
            className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#667085] transition-colors hover:bg-[#F2F4F7] hover:text-[#101828]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-4 text-xs leading-relaxed text-[#475467]">
          Your saved study sprints, Reality Check Illusion Map, Mistake Notebook, spaced queue, and
          IA marks stay safely saved in this browser by default.
        </p>

        {hasActiveDraftHint && (
          <p className="mt-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-[11px] leading-relaxed text-[#92400E]">
            Any unsubmitted form text or in-progress quiz attempt open right now will be closed
            unless you finish saving it first.
          </p>
        )}

        <label
          className={`mt-4 flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
            wipeLocalData
              ? 'border-[#FECACA] bg-[#FEF2F2]'
              : 'border-[#E4E7EC] bg-[#F9FAFB] hover:border-[#D0D5DD]'
          }`}
        >
          <input
            type="checkbox"
            checked={wipeLocalData}
            onChange={(e) => setWipeLocalData(e.target.checked)}
            disabled={submitting}
            className="mt-0.5 h-4 w-4 rounded border-[#D0D5DD] accent-[#DC2626]"
          />
          <span className="text-xs leading-snug">
            <span
              className={`block font-semibold ${
                wipeLocalData ? 'text-[#991B1B]' : 'text-[#101828]'
              }`}
            >
              Clear local data on logout
            </span>
            <span className={`mt-0.5 block text-[11px] ${wipeLocalData ? 'text-[#B42318]' : 'text-[#667085]'}`}>
              {wipeLocalData
                ? 'This will remove saved syllabi, mistakes, revision cards, and IA marks from this browser.'
                : 'Leave unchecked to keep all study progress ready when you return.'}
            </span>
          </span>
        </label>

        <div className="mt-5 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="inline-flex h-10 cursor-pointer items-center justify-center rounded-lg border border-[#D0D5DD] bg-white px-4 text-xs font-semibold text-[#344054] transition-colors hover:bg-[#F9FAFB] disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={submitting}
            className={`inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-4 text-xs font-semibold text-white transition-colors disabled:opacity-60 ${
              wipeLocalData
                ? 'bg-[#DC2626] hover:bg-[#B91C1C]'
                : 'bg-[#101828] hover:bg-[#1D2939]'
            }`}
          >
            {submitting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Logging out…
              </>
            ) : (
              <>
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                {wipeLocalData ? 'Log out & clear data' : 'Log out'}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
