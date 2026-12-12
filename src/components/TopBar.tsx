import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ChevronDown,
  Compass,
  Link2,
  LogIn,
  LogOut,
  Menu,
  Search,
  User,
  X,
} from 'lucide-react';
import type { ActiveView, AuthChannel, AuthSessionProfile } from '../types';
import {
  formatAuthMethodLabel,
  formatCompactAccountLabel,
  formatSessionTimestamp,
} from '../utils/authStorage';

interface TopBarProps {
  activeView: ActiveView;
  tourActive: boolean;
  session: AuthSessionProfile | null;
  onNavigate: (view: ActiveView) => void;
  onOpenCommandPalette: () => void;
  onStartJudgeTour: () => void;
  onOpenAuth: (channel?: AuthChannel) => void;
  onRequestLogout: () => void;
}

const NAV_ITEMS: Array<{ id: ActiveView; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'decomposer', label: 'Decomposer' },
  { id: 'studio', label: 'Study Studio' },
  { id: 'schedule', label: 'Schedule' },
  { id: 'prep', label: 'Exam Prep' },
];

export function TopBar({
  activeView,
  tourActive,
  session,
  onNavigate,
  onOpenCommandPalette,
  onStartJudgeTour,
  onOpenAuth,
  onRequestLogout,
}: TopBarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setAccountMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [accountMenuOpen]);

  const handleSelect = (view: ActiveView) => {
    onNavigate(view);
    setMobileOpen(false);
  };

  const compactLabel = formatCompactAccountLabel(session);
  const canLinkEmail =
    session?.mode === 'firebase' && Boolean(session.linkedPhone) && !session.linkedEmail;
  const canLinkPhone =
    session?.mode === 'firebase' && Boolean(session.linkedEmail) && !session.linkedPhone;

  return (
    <header className="sticky top-0 z-30 border-b border-[#E4E7EC] bg-white/95 backdrop-blur-xs">
      <div className="mx-auto flex h-16 max-w-[1280px] items-center justify-between gap-3 px-4 sm:px-6 lg:gap-5 lg:px-8">
        {/* Zone 1: Wordmark */}
        <button
          type="button"
          onClick={() => handleSelect('overview')}
          className="cursor-pointer font-display text-[17px] font-bold tracking-tight text-[#101828] whitespace-nowrap shrink-0 rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1D4ED8] sm:text-[18px]"
        >
          SyllabusSprint AI
        </button>

        {/* Zone 2: Clean single-line text navigation */}
        <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-4 xl:gap-6">
          {NAV_ITEMS.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative cursor-pointer py-5 text-sm font-medium transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] ${
                  active ? 'text-[#1D4ED8]' : 'text-[#475467] hover:text-[#101828]'
                }`}
              >
                {item.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[2px] bg-[#1D4ED8]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Quick command trigger, 60-second Judge Tour, primary CTA & account control */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenCommandPalette}
            aria-label="Open quick search command palette (Ctrl+K)"
            className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-[#F9FAFB] px-2.5 text-xs font-medium text-[#475467] transition-colors hover:border-[#98A2B3] hover:text-[#101828] whitespace-nowrap shrink-0"
          >
            <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden 2xl:inline">What do you need?</span>
            <kbd className="hidden sm:inline rounded border border-[#D0D5DD] bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#667085]">
              Ctrl K
            </kbd>
          </button>

          <button
            type="button"
            onClick={onStartJudgeTour}
            className={`hidden sm:inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 xl:px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              tourActive
                ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                : 'border-[#BFDBFE] bg-[#EFF6FF]/60 text-[#1D4ED8] hover:bg-[#EFF6FF]'
            }`}
          >
            <Compass className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="xl:hidden">{tourActive ? 'Tour' : '60s Tour'}</span>
            <span className="hidden xl:inline">{tourActive ? 'Tour active' : '60s Judge Tour'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelect('decomposer')}
            className="hidden sm:inline-flex min-h-[38px] cursor-pointer items-center justify-center rounded-lg bg-[#1D4ED8] px-3 xl:px-3.5 py-2 text-xs font-medium text-white transition-colors duration-150 hover:bg-[#1E40AF] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
          >
            New Sprint
          </button>

          {/* Compact Account / Sign In control */}
          {session ? (
            <div ref={menuContainerRef} className="relative hidden sm:block shrink-0">
              <button
                type="button"
                onClick={() => setAccountMenuOpen((prev) => !prev)}
                aria-haspopup="menu"
                aria-expanded={accountMenuOpen}
                aria-label={`Account menu (${session.maskedIdentifier})`}
                className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-2.5 text-xs font-medium text-[#344054] transition-colors hover:border-[#98A2B3] hover:text-[#101828] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
              >
                <User className="h-3.5 w-3.5 shrink-0 text-[#475467]" aria-hidden="true" />
                <span className="max-w-[92px] truncate">{compactLabel}</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 shrink-0 text-[#667085] transition-transform ${
                    accountMenuOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {accountMenuOpen && (
                <div
                  role="menu"
                  aria-label="Account options"
                  className="absolute right-0 mt-2 w-68 rounded-xl border border-[#E4E7EC] bg-white p-1.5 shadow-lg"
                >
                  <div className="px-3 py-2.5">
                    <p className="text-[11px] font-medium text-[#667085]">
                      {formatAuthMethodLabel(session.method, session.mode)}
                    </p>
                    <p className="mt-0.5 truncate font-mono text-xs font-semibold text-[#101828]">
                      {session.maskedIdentifier}
                    </p>
                    <p className="mt-1 text-[11px] text-[#667085]">
                      Active since {formatSessionTimestamp(session.loggedInAt)}
                    </p>
                  </div>
                  <div className="my-1 h-px bg-[#F2F4F7]" />
                  {canLinkEmail && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        onOpenAuth('email');
                      }}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#1D4ED8] transition-colors hover:bg-[#EFF6FF]"
                    >
                      <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Link email to SMS account
                    </button>
                  )}
                  {canLinkPhone && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        onOpenAuth('phone');
                      }}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#1D4ED8] transition-colors hover:bg-[#EFF6FF]"
                    >
                      <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Link phone SMS to account
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      onOpenAuth();
                    }}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#344054] transition-colors hover:bg-[#F9FAFB] hover:text-[#101828]"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5 text-[#475467]" aria-hidden="true" />
                    {session.method === 'guest' ? 'Sign in with Phone or Email' : 'Switch account / method'}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      onRequestLogout();
                    }}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#B42318] transition-colors hover:bg-[#FEF2F2]"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    Log out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onOpenAuth()}
              className="hidden sm:inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3 text-xs font-semibold text-[#101828] transition-colors hover:border-[#98A2B3] hover:bg-[#F9FAFB] whitespace-nowrap shrink-0"
            >
              <LogIn className="h-3.5 w-3.5 text-[#1D4ED8]" aria-hidden="true" />
              Sign in
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-[#344054] transition-colors hover:bg-slate-100 lg:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <nav
          aria-label="Mobile navigation"
          className="border-t border-[#E4E7EC] bg-white px-4 py-3 lg:hidden"
        >
          <div className="flex flex-col divide-y divide-[#F2F4F7]">
            {NAV_ITEMS.map((item) => {
              const active = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelect(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex min-h-[44px] w-full cursor-pointer items-center justify-between text-left text-sm font-medium transition-colors ${
                    active ? 'text-[#1D4ED8]' : 'text-[#344054] hover:text-[#101828]'
                  }`}
                >
                  <span>{item.label}</span>
                  {active && <span className="text-xs text-[#1D4ED8]">Current</span>}
                </button>
              );
            })}
          </div>

          <div className="mt-3 border-t border-[#F2F4F7] pt-3">
            {session ? (
              <div className="rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] p-3">
                <p className="text-[11px] font-medium text-[#667085]">
                  {formatAuthMethodLabel(session.method, session.mode)}
                </p>
                <p className="mt-0.5 truncate font-mono text-xs font-semibold text-[#101828]">
                  {session.maskedIdentifier}
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {canLinkEmail && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileOpen(false);
                        onOpenAuth('email');
                      }}
                      className="inline-flex min-h-[38px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3 text-xs font-medium text-[#1D4ED8]"
                    >
                      <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Link email to SMS account
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMobileOpen(false);
                      onOpenAuth();
                    }}
                    className="inline-flex min-h-[38px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3 text-xs font-medium text-[#101828]"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                    {session.method === 'guest' ? 'Sign in' : 'Switch'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileOpen(false);
                      onRequestLogout();
                    }}
                    className="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#FECACA] bg-white px-3 text-xs font-medium text-[#B42318]"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    Log out
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  onOpenAuth();
                }}
                className="flex min-h-[42px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-4 text-sm font-medium text-[#101828]"
              >
                <LogIn className="h-4 w-4 text-[#1D4ED8]" aria-hidden="true" />
                Sign in with Phone or Email
              </button>
            )}
          </div>

          <div className="flex flex-col gap-2 pt-3 sm:hidden">
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onStartJudgeTour();
              }}
              className="flex min-h-[42px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-4 text-sm font-medium text-[#1D4ED8]"
            >
              <Compass className="h-4 w-4" aria-hidden="true" />
              Start 60-Second Judge Tour
            </button>
            <button
              type="button"
              onClick={() => handleSelect('decomposer')}
              className="flex min-h-[42px] w-full cursor-pointer items-center justify-center rounded-lg bg-[#1D4ED8] px-4 text-sm font-medium text-white hover:bg-[#1E40AF]"
            >
              New Sprint
            </button>
          </div>
        </nav>
      )}
    </header>
  );
}
