import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Crown,
  Eye,
  EyeOff,
  Globe,
  Hash,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { api } from '../api';
import {
  COUNTRY_OPTIONS,
  formatPhoneWithDialCode,
  getCountryOption,
  getStoredUserCountry,
  setStoredUserCountry,
} from '../services/countryCatalog';
import { syncTranslationLangWithCountry } from '../services/translationService';
import { useBackHandler } from '../hooks/useBackNavigation';
import { MotherlandLogo } from './layout/MotherlandLogo';
import { useFirebase } from '../contexts/FirebaseContext';
import type { RegisterPayload, UserProfile } from '../types';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAuthSuccess: (user: UserProfile) => void;
  initialTab?: 'login' | 'register';
  expiredSessionHint?: {
    displayName?: string;
    username?: string;
    avatar?: string;
  } | null;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  onAuthSuccess,
  initialTab = 'login',
  expiredSessionHint = null,
}) => {
  const [activeTab, setActiveTab] = useState<'login' | 'register' | 'forgot' | 'founder_setup'>(initialTab);
  const [needsFounderBootstrap, setNeedsFounderBootstrap] = useState(false);

  // Sign In state
  const [loginIdentifier, setLoginIdentifier] = useState(expiredSessionHint?.username || '');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Create Account state
  const [regIdentifier, setRegIdentifier] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [regFullName, setRegFullName] = useState('');
  const [regCountry, setRegCountry] = useState<string>(() => getStoredUserCountry() || 'BD');
  const [regOtpCode, setRegOtpCode] = useState('');
  const [isSendingRegOtp, setIsSendingRegOtp] = useState(false);
  const [isVerifyingRegOtp, setIsVerifyingRegOtp] = useState(false);
  const [regOtpSent, setRegOtpSent] = useState(false);
  const [regOtpVerified, setRegOtpVerified] = useState(false);
  const [regOtpPreview, setRegOtpPreview] = useState('');
  const [regOtpNotice, setRegOtpNotice] = useState('');

  // First-Run Founder Setup state (active ONLY when 0 accounts exist)
  const [founderNumber, setFounderNumber] = useState('');
  const [founderPassword, setFounderPassword] = useState('');
  const [showFounderPassword, setShowFounderPassword] = useState(false);

  // Shared auth status state
  const [authError, setAuthError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);

  // Forgot Password state
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotCode, setForgotCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [isForgotOtpSent, setIsForgotOtpSent] = useState(false);
  const [forgotNotice, setForgotNotice] = useState('');
  const [forgotError, setForgotError] = useState('');

  const { signInWithFirebaseGoogle } = useFirebase();
  const savedAccounts = api.getSavedAccounts();

  useEffect(() => {
    if (!isOpen) return;
    setAuthError('');
    setForgotError('');
    setRegOtpCode('');
    setRegOtpSent(false);
    setRegOtpVerified(false);
    setRegOtpPreview('');
    setRegOtpNotice('');
    setRegCountry(getStoredUserCountry() || 'BD');
    setNeedsFounderBootstrap(false);
    if (expiredSessionHint?.username) {
      setActiveTab('login');
      setLoginIdentifier((prev) => prev || expiredSessionHint.username || '');
    } else {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab, expiredSessionHint?.username]);

  useBackHandler(
    'auth-modal',
    isOpen,
    () => {
      if (activeTab === 'forgot') {
        setActiveTab('login');
        setForgotError('');
        return;
      }
      onClose();
    },
    65
  );

  if (!isOpen) return null;

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const identifier = loginIdentifier.trim();
    if (!identifier || !loginPassword) {
      setAuthError('Please enter your Login Number, phone, or Gmail and password.');
      return;
    }

    setAuthError('');
    setIsSubmitting(true);
    try {
      const res = await api.login({
        identifier,
        password: loginPassword,
      });

      if (res.token && res.user) {
        onAuthSuccess(res.user);
        onClose();
      } else {
        setAuthError(res.message || 'Invalid credentials');
      }
    } catch (err: any) {
      setAuthError(err?.message || 'Failed to sign in');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFounderSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNum = founderNumber.trim();
    if (!cleanNum || !founderPassword) {
      setAuthError('Please enter a non-mobile Login Number and password.');
      return;
    }
    setAuthError('');
    setIsSubmitting(true);
    try {
      const res = await api.bootstrapFounder({
        loginNumber: cleanNum,
        password: founderPassword,
      });
      if (res.token && res.user) {
        setNeedsFounderBootstrap(false);
        onAuthSuccess(res.user);
        onClose();
      } else {
        setAuthError(res.message || 'Could not initialize Founder account');
      }
    } catch (err: any) {
      setAuthError(err?.message || 'Failed to initialize Founder account');
    } finally {
      setIsSubmitting(false);
    }
  };

  const selectedCountryOption = getCountryOption(regCountry);
  const trimmedRegId = regIdentifier.trim();
  const isPhoneRegInput =
    Boolean(trimmedRegId) &&
    !trimmedRegId.includes('@') &&
    !/[a-zA-Z]/.test(trimmedRegId) &&
    /\d/.test(trimmedRegId);

  const handleSendRegOtp = async () => {
    if (!isPhoneRegInput || trimmedRegId.replace(/\D/g, '').length < 6) {
      setAuthError('Please enter a valid mobile number first.');
      return;
    }
    setAuthError('');
    setRegOtpNotice('');
    setIsSendingRegOtp(true);
    try {
      const res = await api.sendOtp(trimmedRegId, 'register', regCountry);
      if (res.success) {
        setRegOtpSent(true);
        setRegOtpVerified(false);
        setRegOtpPreview(res.previewCode || '');
        setRegOtpNotice(res.message || 'Verification code sent to your mobile number.');
      } else {
        setAuthError(res.message || 'Could not send verification code.');
      }
    } catch (err: any) {
      setAuthError(err?.message || 'Failed to send verification code.');
    } finally {
      setIsSendingRegOtp(false);
    }
  };

  const handleVerifyRegOtp = async () => {
    const cleanCode = regOtpCode.trim();
    if (!cleanCode) {
      setAuthError('Please enter the 6-digit verification code.');
      return;
    }
    setAuthError('');
    setIsVerifyingRegOtp(true);
    try {
      const res = await api.verifyOtp(trimmedRegId, cleanCode, 'register', regCountry);
      if (res.success) {
        setRegOtpVerified(true);
        setRegOtpNotice('Mobile number verified!');
      } else {
        setAuthError(res.message || 'Invalid verification code.');
      }
    } catch (err: any) {
      setAuthError(err?.message || 'Verification failed.');
    } finally {
      setIsVerifyingRegOtp(false);
    }
  };

  const handleCreateAccountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const identifier = regIdentifier.trim();
    if (!identifier || !regPassword) {
      setAuthError('Please enter a phone number or Gmail and password.');
      return;
    }
    if (regPassword.length < 6) {
      setAuthError('Password must be at least 6 characters.');
      return;
    }
    if (isPhoneRegInput && !regOtpVerified) {
      setAuthError('Please verify your mobile number with the one-step OTP code before creating your account.');
      return;
    }

    setAuthError('');
    setIsSubmitting(true);
    try {
      const normalizedIdentifier = isPhoneRegInput
        ? formatPhoneWithDialCode(identifier, regCountry)
        : identifier;
      const payload: RegisterPayload = {
        identifier: normalizedIdentifier,
        password: regPassword,
        fullName: regFullName.trim() || undefined,
        country: regCountry,
        phoneOtpVerified: isPhoneRegInput ? regOtpVerified : true,
      };
      const res = await api.register(payload);
      if (res.token && res.user) {
        const activeCode = setStoredUserCountry(res.user.country || regCountry);
        syncTranslationLangWithCountry(activeCode, true);
        onAuthSuccess(res.user);
        onClose();
      } else {
        setAuthError(res.message || 'Could not create account');
      }
    } catch (err: any) {
      setAuthError(err?.message || 'Failed to create account');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthError('');
    setIsGoogleLoading(true);
    try {
      const user = await signInWithFirebaseGoogle();
      onAuthSuccess(user);
      onClose();
    } catch (err: any) {
      setAuthError(err?.message || 'Google sign-in failed');
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleSendForgotOtp = async () => {
    setForgotError('');
    setForgotNotice('');
    const identifier = forgotIdentifier.trim();
    if (!identifier) {
      setForgotError('Enter your registered Gmail or phone number.');
      return;
    }
    try {
      const res = await api.forgotPassword(identifier);
      if (res.success) {
        setIsForgotOtpSent(true);
        setForgotNotice('Reset code requested. Check your registered contact.');
      } else {
        setForgotError(res.message || 'Could not send reset code');
      }
    } catch (err: any) {
      setForgotError(err?.message || 'Error requesting reset code');
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotError('');
    const identifier = forgotIdentifier.trim();
    if (!identifier || !forgotCode.trim() || !newPassword) {
      setForgotError('Please fill in all fields.');
      return;
    }
    try {
      const res = await api.resetPassword({
        identifier,
        code: forgotCode.trim(),
        newPassword,
      });
      if (res.success) {
        setForgotNotice('Password updated! Redirecting to Sign In...');
        setTimeout(() => {
          setActiveTab('login');
          setLoginIdentifier(identifier);
          setLoginPassword('');
        }, 1200);
      } else {
        setForgotError(res.message || 'Password reset failed');
      }
    } catch (err: any) {
      setForgotError(err?.message || 'Password reset failed');
    }
  };

  const isBusy = isSubmitting || isGoogleLoading;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-md overflow-y-auto animate-in fade-in duration-200"
    >
      <div className="relative w-full max-w-md ml-glass-elevated border border-amber-400/25 rounded-2xl shadow-2xl p-6 sm:p-8 text-[var(--text-primary)] my-8">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close authentication modal"
          className="absolute top-3.5 right-3.5 w-10 h-10 rounded-xl ml-glass-icon flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="text-center mb-6">
          <div className="flex justify-center mb-3">
            <MotherlandLogo size={54} showText={false} />
          </div>
          <h2 className="text-2xl font-black tracking-wider text-[var(--text-primary)]">MOTHERLAND</h2>
          <p className="text-xs text-[var(--text-secondary)] tracking-wide mt-1">
            {activeTab === 'founder_setup'
              ? 'First-run Founder & Owner security setup'
              : activeTab === 'register'
              ? 'Create your account with phone, Gmail, or Google'
              : activeTab === 'forgot'
              ? 'Recover access to your account'
              : 'Sign in with Login Number, phone, Gmail, or Google'}
          </p>
        </div>

        {activeTab !== 'forgot' && activeTab !== 'founder_setup' && (
          <div className="flex bg-[var(--bg-surface-alt)] p-1 rounded-xl border border-[var(--border-subtle)] mb-5">
            <button
              type="button"
              onClick={() => {
                setActiveTab('login');
                setAuthError('');
              }}
              className={`flex-1 min-h-[42px] py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                activeTab === 'login'
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] shadow-md'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('register');
                setAuthError('');
              }}
              className={`flex-1 min-h-[42px] py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                activeTab === 'register'
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] shadow-md'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Create Account
            </button>
          </div>
        )}

        {expiredSessionHint && activeTab === 'login' && (
          <div
            data-testid="expired-session-hint"
            className="mb-4 p-3 bg-[var(--accent-gold-soft)] border border-[var(--accent-gold-border)] rounded-xl flex items-center justify-between gap-2.5 text-xs"
          >
            <div className="min-w-0">
              <p className="font-bold text-[var(--text-primary)]">
                Session expired for {expiredSessionHint.displayName || `@${expiredSessionHint.username}`}
              </p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Sign in below to restore your account.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setLoginIdentifier('')}
              className="text-[11px] font-semibold text-[var(--accent-primary)] hover:underline whitespace-nowrap shrink-0"
            >
              Use another
            </button>
          </div>
        )}

        {authError && activeTab !== 'forgot' && (
          <div className="mb-4 p-3 bg-[var(--danger-soft)] border border-[var(--danger)]/35 rounded-xl space-y-2 text-[var(--danger)] text-xs">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
            {/iframe|full tab|পপ-আপ|popup/i.test(authError) && typeof window !== 'undefined' && (
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] font-bold text-[11px] hover:opacity-90 transition-opacity"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>Open in Full Tab for Google Sign-In</span>
              </a>
            )}
          </div>
        )}

        {activeTab === 'founder_setup' && needsFounderBootstrap && (
          <form onSubmit={handleFounderSetupSubmit} className="space-y-4">
            <div className="p-3 rounded-xl bg-[var(--accent-gold-soft)] border border-[var(--accent-gold-border)] flex items-start gap-2.5 text-xs">
              <Crown className="w-4 h-4 text-[var(--accent-gold)] shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-[var(--text-primary)]">One-Time Founder &amp; Owner Claim</p>
                <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                  Configure your dedicated numeric Login ID and password. This setup locks permanently once completed.
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Dedicated Login Number (Non-Mobile ID)
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={founderNumber}
                  onChange={(e) => setFounderNumber(e.target.value)}
                  placeholder="Enter 6-20 digit Login Number"
                  autoComplete="username"
                  required
                  className="w-full bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl px-4 py-2.5 pl-10 text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] transition-colors"
                />
                <Hash className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-3" />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Founder Password
              </label>
              <div className="relative">
                <input
                  type={showFounderPassword ? 'text' : 'password'}
                  value={founderPassword}
                  onChange={(e) => setFounderPassword(e.target.value)}
                  placeholder="Enter Founder password"
                  autoComplete="new-password"
                  required
                  className="w-full bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl px-4 py-2.5 pl-10 pr-11 text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] transition-colors"
                />
                <Lock className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-3" />
                <button
                  type="button"
                  onClick={() => setShowFounderPassword((prev) => !prev)}
                  aria-label={showFounderPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg ml-glass-icon flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  {showFounderPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isBusy}
              className="w-full min-h-[44px] py-3 bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-contrast)] font-bold rounded-xl text-sm transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{isSubmitting ? 'Initializing Owner...' : 'Activate Founder Account'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setAuthError('');
                setActiveTab('login');
              }}
              className="w-full text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] py-1.5 cursor-pointer"
            >
              Switch to standard Sign In
            </button>
          </form>
        )}

        {activeTab === 'login' && (
          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Login Number, Phone, or Gmail
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={loginIdentifier}
                  onChange={(e) => setLoginIdentifier(e.target.value)}
                  placeholder="Enter Login Number, phone, or Gmail"
                  autoComplete="username"
                  required
                  className="w-full bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl px-4 py-2.5 pl-10 text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] transition-colors"
                />
                <Mail className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-3" />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-[var(--text-secondary)]">Password</label>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('forgot');
                    setForgotIdentifier(loginIdentifier);
                    setForgotError('');
                    setForgotNotice('');
                  }}
                  className="text-[11px] text-[var(--accent-primary)] hover:underline py-0.5 cursor-pointer"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative">
                <input
                  type={showLoginPassword ? 'text' : 'password'}
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  required
                  className="w-full bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl px-4 py-2.5 pl-10 pr-11 text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] transition-colors"
                />
                <Lock className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-3" />
                <button
                  type="button"
                  onClick={() => setShowLoginPassword((prev) => !prev)}
                  aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg ml-glass-icon flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isBusy}
              className="w-full min-h-[44px] py-3 bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-contrast)] font-bold rounded-xl text-sm transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <span>{isSubmitting ? 'Signing In...' : 'Sign In'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-[var(--border-subtle)]" />
              <span className="px-3 text-[10px] uppercase tracking-wider text-[var(--text-muted)]">or</span>
              <div className="flex-grow border-t border-[var(--border-subtle)]" />
            </div>

            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={isBusy}
              data-testid="firebase-google-signin-btn"
              className="w-full min-h-[44px] py-2.5 px-4 ml-glass-chip hover:border-amber-400/50 text-[var(--text-primary)] font-bold rounded-xl text-xs transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Globe className="w-4 h-4 text-[var(--accent-gold)]" />
              <span>{isGoogleLoading ? 'Connecting Google...' : 'Continue with Google'}</span>
            </button>

            {savedAccounts.length > 0 && (
              <div className="pt-4 border-t border-[var(--border-subtle)]">
                <p className="text-[10px] text-[var(--text-muted)] uppercase tracking-wider mb-1.5">
                  Saved Sessions on Device
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {savedAccounts.map((acc) => (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={async () => {
                        setAuthError('');
                        api.setToken(acc.token);
                        if (acc.refreshToken) {
                          api.setRefreshToken(acc.refreshToken);
                        }
                        try {
                          let res = await api.getCurrentUser();
                          if (!res.user && !res.transientError && acc.refreshToken) {
                            const refreshed = await api.refreshSession(acc.refreshToken);
                            if (refreshed.ok && refreshed.user) {
                              res = { user: refreshed.user, isGuest: false, transientError: false };
                            }
                          }
                          if (res.user) {
                            onAuthSuccess(res.user);
                            onClose();
                          } else if (res.transientError) {
                            setAuthError('Network unavailable. Please try again in a moment.');
                          } else {
                            api.setToken('');
                            api.setRefreshToken('');
                            setAuthError(
                              `Saved session for ${acc.displayName} expired. Please enter your password.`
                            );
                            setLoginIdentifier(acc.username || '');
                          }
                        } catch {
                          setAuthError('Network unavailable. Could not verify saved session.');
                        }
                      }}
                      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg ml-glass-chip hover:border-amber-400/50 text-[11px] text-[var(--text-primary)] transition-colors cursor-pointer"
                    >
                      {acc.avatar ? (
                        <img src={acc.avatar} alt="" className="w-4 h-4 rounded-full object-cover" />
                      ) : (
                        <span className="w-4 h-4 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-center text-[9px] font-bold">
                          {(acc.displayName || 'M').slice(0, 1).toUpperCase()}
                        </span>
                      )}
                      <span>{acc.displayName}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </form>
        )}

        {activeTab === 'register' && (
          <form onSubmit={handleCreateAccountSubmit} className="space-y-4">
            {/* Recommended Country Selection FIRST so phone prefix & personalized country feed match */}
            <div className="p-3 rounded-xl bg-[var(--accent-primary-soft)]/50 border border-[var(--accent-primary-border)] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-bold text-[var(--text-primary)]">
                  Country (দেশ নির্বাচন করুন)
                </label>
                <span className="text-[10px] font-bold text-[var(--accent-primary)]">
                  Recommended
                </span>
              </div>
              <div className="relative">
                <select
                  aria-label="Country"
                  value={regCountry}
                  onChange={(e) => {
                    setRegCountry(e.target.value);
                    setRegOtpSent(false);
                    setRegOtpVerified(false);
                    setRegOtpPreview('');
                    setRegOtpNotice('');
                  }}
                  className="w-full appearance-none bg-[var(--bg-surface-solid)] border border-[var(--border-subtle)] rounded-xl px-4 py-2.5 pl-10 pr-10 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)] transition-colors"
                >
                  {COUNTRY_OPTIONS.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.flag} {c.name} ({c.dialCode})
                    </option>
                  ))}
                </select>
                <Globe className="w-4 h-4 text-[var(--accent-primary)] absolute left-3.5 top-3 pointer-events-none" />
                <ChevronDown className="w-4 h-4 text-[var(--text-muted)] absolute right-3.5 top-3 pointer-events-none" />
              </div>
              <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
                আপনি যে দেশ বেছে নেবেন, সেই দেশের ভিডিও সবচেয়ে বেশি গুরুত্ব পাবে (তারপর বাংলা, হিন্দি, উর্দু ও বিশ্বব্যাপী ভিডিও)।
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Phone Number or Gmail
              </label>
              <div className="flex items-center gap-2">
                {isPhoneRegInput && (
                  <div
                    data-testid="reg-country-dial-badge"
                    className="min-h-[42px] px-3 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)] shrink-0"
                  >
                    <span>{selectedCountryOption.flag}</span>
                    <span className="tabular-nums">{selectedCountryOption.dialCode}</span>
                  </div>
                )}
                <div className="relative flex-1">
                  <input
                    type="text"
                    value={regIdentifier}
                    onChange={(e) => {
                      setRegIdentifier(e.target.value);
                      if (regOtpSent || regOtpVerified) {
                        setRegOtpSent(false);
                        setRegOtpVerified(false);
                        setRegOtpCode('');
                        setRegOtpPreview('');
                        setRegOtpNotice('');
                      }
                    }}
                    placeholder={`Mobile (${selectedCountryOption.dialCode}...) or Gmail`}
                    autoComplete="username"
                    required
                    className="w-full bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl px-4 py-2.5 pl-10 text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] transition-colors"
                  />
                  {isPhoneRegInput ? (
                    <Phone className="w-4 h-4 text-[var(--accent-primary)] absolute left-3.5 top-3" />
                  ) : (
                    <Mail className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-3" />
                  )}
                </div>
              </div>
            </div>

            {/* 1-Step Mobile OTP Verification (auto-appears when registering with phone number) */}
            {isPhoneRegInput && (
              <div className="p-3 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                    {regOtpVerified ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                    ) : (
                      <ShieldCheck className="w-4 h-4 text-[var(--accent-primary)]" />
                    )}
                    {regOtpVerified ? 'Mobile Verified (ভেরিফাইড)' : '1-Step Mobile Verification'}
                  </span>
                  {!regOtpVerified && (
                    <button
                      type="button"
                      onClick={handleSendRegOtp}
                      disabled={isSendingRegOtp}
                      className="min-h-[34px] px-3 py-1 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-contrast)] text-[11px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {isSendingRegOtp && <Loader2 className="w-3 h-3 animate-spin" />}
                      <span>{regOtpSent ? 'Resend Code' : 'Send Code'}</span>
                    </button>
                  )}
                </div>

                {regOtpNotice && (
                  <p className={`text-[11px] font-medium ${regOtpVerified ? 'text-emerald-500' : 'text-[var(--text-secondary)]'}`}>
                    {regOtpNotice}
                    {regOtpPreview && !regOtpVerified && (
                      <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] font-mono font-bold">
                        Code: {regOtpPreview}
                      </span>
                    )}
                  </p>
                )}

                {regOtpSent && !regOtpVerified && (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={regOtpCode}
                      onChange={(e) => setRegOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="6-digit OTP code"
                      className="flex-1 bg-[var(--bg-surface-solid)] border border-[var(--border-subtle)] rounded-xl px-3 py-2 text-sm text-[var(--text-primary)] font-mono tracking-widest placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                    />
                    <button
                      type="button"
                      onClick={handleVerifyRegOtp}
                      disabled={isVerifyingRegOtp || regOtpCode.length < 4}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {isVerifyingRegOtp && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Verify</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Password
              </label>
              <div className="relative">
                <input
                  type={showRegPassword ? 'text' : 'password'}
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  autoComplete="new-password"
                  minLength={6}
                  required
                  className="w-full bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl px-4 py-2.5 pl-10 pr-11 text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] transition-colors"
                />
                <Lock className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-3" />
                <button
                  type="button"
                  onClick={() => setShowRegPassword((prev) => !prev)}
                  aria-label={showRegPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg ml-glass-icon flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  {showRegPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Display Name <span className="text-[var(--text-muted)]">(Optional)</span>
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={regFullName}
                  onChange={(e) => setRegFullName(e.target.value)}
                  placeholder="Your name"
                  autoComplete="name"
                  className="w-full bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl px-4 py-2.5 pl-10 text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] transition-colors"
                />
                <User className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-3" />
              </div>
            </div>

            <button
              type="submit"
              disabled={isBusy}
              className="w-full min-h-[44px] py-3 bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-contrast)] font-bold rounded-xl text-sm transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <span>{isSubmitting ? 'Creating Account...' : 'Create Account'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-[var(--border-subtle)]" />
              <span className="px-3 text-[10px] uppercase tracking-wider text-[var(--text-muted)]">or</span>
              <div className="flex-grow border-t border-[var(--border-subtle)]" />
            </div>

            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={isBusy}
              data-testid="firebase-google-signup-btn"
              className="w-full min-h-[44px] py-2.5 px-4 ml-glass-chip hover:border-amber-400/50 text-[var(--text-primary)] font-bold rounded-xl text-xs transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Globe className="w-4 h-4 text-[var(--accent-gold)]" />
              <span>{isGoogleLoading ? 'Connecting Google...' : 'Continue with Google'}</span>
            </button>
          </form>
        )}

        {activeTab === 'forgot' && (
          <form onSubmit={handleResetPasswordSubmit} className="space-y-4">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[var(--accent-gold)]" />
                Reset Account Password
              </h3>
              <button
                type="button"
                onClick={() => setActiveTab('login')}
                className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] py-1.5 px-2 cursor-pointer"
              >
                Back to Sign In
              </button>
            </div>

            {forgotError && (
              <div className="p-3 bg-[var(--danger-soft)] border border-[var(--danger)]/35 rounded-xl text-[var(--danger)] text-xs">
                {forgotError}
              </div>
            )}

            {forgotNotice && (
              <div className="p-3 bg-[var(--accent-primary-soft)] border border-[var(--accent-primary-border)] rounded-xl text-[var(--accent-primary)] text-xs">
                {forgotNotice}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Registered Phone Number or Gmail
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={forgotIdentifier}
                  onChange={(e) => setForgotIdentifier(e.target.value)}
                  placeholder="Enter phone number or Gmail"
                  required
                  className="flex-1 bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl px-4 py-2 text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                />
                <button
                  type="button"
                  onClick={handleSendForgotOtp}
                  className="px-3 py-2 bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-contrast)] font-bold text-xs rounded-xl whitespace-nowrap cursor-pointer"
                >
                  {isForgotOtpSent ? 'Resend' : 'Send Code'}
                </button>
              </div>
            </div>

            {isForgotOtpSent && (
              <>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    6-Digit OTP Code
                  </label>
                  <input
                    type="text"
                    value={forgotCode}
                    onChange={(e) => setForgotCode(e.target.value)}
                    placeholder="123456"
                    maxLength={6}
                    required
                    className="w-full bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl px-4 py-2 text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    New Password
                  </label>
                  <div className="relative">
                    <input
                      type={showNewPassword ? 'text' : 'password'}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="At least 6 characters"
                      minLength={6}
                      required
                      className="w-full bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl px-4 py-2 pr-10 text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((prev) => !prev)}
                      aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg ml-glass-icon flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  className="w-full min-h-[44px] py-3 bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-contrast)] font-bold rounded-xl text-sm shadow-md cursor-pointer"
                >
                  Update Password &amp; Sign In
                </button>
              </>
            )}
          </form>
        )}
      </div>
    </div>
  );
};
