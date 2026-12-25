import {
  Bell,
  Bookmark,
  ExternalLink,
  LogOut,
  Moon,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatKoreanDate, isTrustedOAuthOrigin } from '../lib/safeUrl.ts';
import type { LegalDocType } from './LegalModal.tsx';
import type { OfficialItem, UserProfile } from '../types.ts';

interface SettingsTabProps {
  user: UserProfile | null;
  oauthConfigured: boolean;
  darkMode: boolean;
  bubbleIntervalSec: number;
  showBubble: boolean;
  allItems: OfficialItem[];
  onToggleDark: () => void;
  onChangeBubbleInterval: (sec: number) => void;
  onToggleShowBubble: () => void;
  onRefreshAuth: () => Promise<void>;
  onUserUpdated: (user: UserProfile) => void;
  onUserCleared: () => void;
  onOpenLegal: (doc: LegalDocType) => void;
  onSelectItem: (item: OfficialItem) => void;
  onOpenGuide: () => void;
}

export function SettingsTab({
  user,
  oauthConfigured,
  darkMode,
  bubbleIntervalSec,
  showBubble,
  allItems,
  onToggleDark,
  onChangeBubbleInterval,
  onToggleShowBubble,
  onRefreshAuth,
  onUserUpdated,
  onUserCleared,
  onOpenLegal,
  onSelectItem,
  onOpenGuide,
}: SettingsTabProps) {
  // Pre-login consent checkboxes (strictly separated required vs optional)
  const [termsAgreed, setTermsAgreed] = useState(false);
  const [privacyAgreed, setPrivacyAgreed] = useState(false);
  const [marketingAgreed, setMarketingAgreed] = useState(false);

  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [savingPref, setSavingPref] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const [withdrawBusy, setWithdrawBusy] = useState(false);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const pushSupported =
    typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator;

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (!popupRef.current || event.source !== popupRef.current) return;
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setAuthBusy(false);
        setAuthError(null);
        setStatusMessage('카카오 로그인이 완료되었습니다.');
        void onRefreshAuth();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setAuthBusy(false);
        setAuthError(
          typeof event.data.error === 'string'
            ? event.data.error
            : '카카오 로그인에 실패했습니다. 잠시 후 다시 시도해 주세요.',
        );
      }
    };
    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [onRefreshAuth]);

  const handleKakaoLogin = async () => {
    setAuthError(null);
    setStatusMessage(null);

    if (!termsAgreed || !privacyAgreed) {
      setAuthError('필수 이용약관과 개인정보 수집·이용에 모두 동의해야 계속할 수 있습니다.');
      return;
    }

    setAuthBusy(true);
    try {
      const qs = new URLSearchParams({
        terms: termsAgreed ? '1' : '0',
        privacy: privacyAgreed ? '1' : '0',
        marketing: marketingAgreed ? '1' : '0',
      });
      const resp = await fetch(`/api/auth/url?${qs.toString()}`, {
        credentials: 'include',
      });
      const data = (await resp.json()) as { url?: string; error?: string };
      if (!resp.ok || !data.url) {
        setAuthBusy(false);
        setAuthError(
          data.error ||
            '카카오 로그인 연결을 준비하지 못했습니다. 서버 환경 변수를 확인해 주세요.',
        );
        return;
      }

      const popup = window.open(data.url, 'kakao_oauth_popup', 'width=520,height=680');
      if (!popup) {
        setAuthBusy(false);
        setAuthError('브라우저 팝업이 차단되었습니다. 팝업을 허용한 뒤 다시 눌러 주세요.');
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setAuthBusy(false);
        await onRefreshAuth();
      }, 500);
    } catch {
      setAuthBusy(false);
      setAuthError('네트워크 오류가 발생했습니다. 연결 상태를 확인한 뒤 다시 시도해 주세요.');
    }
  };

  const handleLogout = async () => {
    setAuthError(null);
    setStatusMessage(null);
    try {
      const resp = await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
      });
      if (!resp.ok) throw new Error('logout failed');
      onUserCleared();
      setStatusMessage('로그아웃되었습니다.');
    } catch {
      setAuthError('로그아웃 처리 중 문제가 발생했습니다. 다시 시도해 주세요.');
    }
  };

  const handleUpdatePref = async (patch: Record<string, boolean | string>) => {
    if (!user) return;
    setSavingPref(true);
    setAuthError(null);
    setStatusMessage(null);
    try {
      const resp = await fetch('/api/me/preferences', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = (await resp.json()) as { user?: UserProfile; error?: string };
      if (!resp.ok || !data.user) {
        setAuthError(data.error || '알림 설정을 저장하지 못했습니다.');
        return;
      }
      onUserUpdated(data.user);
      setStatusMessage('설정이 저장되었습니다.');
    } catch {
      setAuthError('알림 설정 저장 중 오류가 발생했습니다.');
    } finally {
      setSavingPref(false);
    }
  };

  const handleToggleMarketingConsent = async () => {
    if (!user) return;
    setSavingPref(true);
    setAuthError(null);
    setStatusMessage(null);
    const nextValue = !user.consents.marketingAlertAgreedAt;
    try {
      const resp = await fetch('/api/me/consents', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ marketingAlertAgreed: nextValue }),
      });
      const data = (await resp.json()) as { user?: UserProfile; error?: string };
      if (!resp.ok || !data.user) {
        setAuthError(data.error || '알림 수신 동의를 변경하지 못했습니다.');
        return;
      }
      onUserUpdated(data.user);
      setStatusMessage(
        nextValue ? '알림 수신 동의가 등록되었습니다.' : '알림 수신 동의가 철회되었습니다.',
      );
    } catch {
      setAuthError('동의 상태 변경 중 오류가 발생했습니다.');
    } finally {
      setSavingPref(false);
    }
  };

  const handleWithdraw = async () => {
    setWithdrawBusy(true);
    setAuthError(null);
    try {
      const resp = await fetch('/api/me', {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!resp.ok) throw new Error('withdraw failed');
      setConfirmWithdraw(false);
      onUserCleared();
      setStatusMessage('회원 탈퇴와 개인 데이터 삭제가 완료되었습니다.');
    } catch {
      setAuthError('회원 탈퇴 처리 중 오류가 발생했습니다.');
    } finally {
      setWithdrawBusy(false);
    }
  };

  const bookmarkedItems = user
    ? allItems.filter((item) => user.bookmarks.includes(item.id))
    : [];

  return (
    <div className="space-y-7 max-w-4xl mx-auto">
      <header className="space-y-2">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#241E2E] dark:text-[#F6F2FA]">
          {user ? '마이페이지 · 설정' : '로그인 · 설정'}
        </h1>
        <p className="text-sm sm:text-[15px] text-[#665D75] dark:text-[#B5ABC6]">
          {user
            ? '내 계정과 완전히 분리된 알림 설정, 수신 동의, 과거 기록을 관리합니다.'
            : '카카오 계정으로 로그인하거나 화면 테마와 서비스 정보를 설정할 수 있습니다.'}
        </p>
      </header>

      {/* Feedback Banner */}
      {authError && (
        <div
          role="alert"
          className="rounded-2xl bg-[#FDECEF] dark:bg-[#3A2029] px-5 py-3.5 text-sm text-[#9B2C4B] dark:text-[#F7B2C4]"
        >
          {authError}
        </div>
      )}
      {statusMessage && (
        <div
          role="status"
          className="rounded-2xl bg-[#F1EBFA] dark:bg-[#282036] px-5 py-3.5 text-sm text-[#533893] dark:text-[#D9CCFA]"
        >
          {statusMessage}
        </div>
      )}

      {/* Account / Auth Section */}
      {!user ? (
        <section className="rounded-3xl bg-white dark:bg-[#1E1A28] p-6 sm:p-8 pastel-shadow space-y-6">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1.5">
              <h2 className="text-xl font-bold text-[#241E2E] dark:text-[#F6F2FA]">
                카카오 계정으로 로그인 · 회원가입
              </h2>
              <p className="text-sm text-[#665D75] dark:text-[#B5ABC6] leading-relaxed">
                기존 회원은 바로 로그인되고, 신규 이용자는 동의 확인 후 개인 계정이 생성됩니다.
              </p>
            </div>
            <img
              src="/assets/characters/rock_smile.png"
              alt="회색 찡그리"
              referrerPolicy="no-referrer"
              className="w-16 h-16 object-contain shrink-0 hidden sm:block"
            />
          </div>

          {!oauthConfigured && (
            <div className="rounded-2xl bg-[#F6F2FB] dark:bg-[#262034] p-4 space-y-1.5 text-xs leading-relaxed text-[#574E66] dark:text-[#C5BCD6]">
              <p className="font-semibold text-[#5E3EA3] dark:text-[#C8B4F9]">
                실제 카카오 OAuth 연동 대기 중 (가짜 로그인 없음)
              </p>
              <p>
                현재 서버에 <code>KAKAO_CLIENT_ID</code> 환경 변수가 설정되지 않아 실제 로그인이
                비활성화되어 있습니다. 카카오 디벨로퍼스 Redirect URI로{' '}
                <code className="break-all font-medium text-[#241E2E] dark:text-[#F4F0FA]">
                  {typeof window !== 'undefined' ? `${window.location.origin}/auth/callback` : '/auth/callback'}
                </code>
                를 등록하고 Secrets에 키를 추가하면 즉시 작동합니다.
              </p>
            </div>
          )}

          {/* Clearly separated required vs optional consents */}
          <div className="space-y-3 pt-1">
            <label className="flex items-start gap-3 cursor-pointer p-3 rounded-2xl hover:bg-[#FAF7FD] dark:hover:bg-[#262033] transition-colors">
              <input
                type="checkbox"
                checked={termsAgreed}
                onChange={(e) => setTermsAgreed(e.target.checked)}
                className="mt-0.5 w-5 h-5 accent-[#7C5CBF] rounded shrink-0"
              />
              <span className="text-sm text-[#2E273A] dark:text-[#E5DEF2] flex-1">
                <strong className="text-[#C84A73] dark:text-[#F29DB7]">[필수]</strong> 서비스
                이용약관에 동의합니다.
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenLegal('terms');
                }}
                className="text-xs font-semibold text-[#7C5CBF] dark:text-[#B8A1F5] hover:underline whitespace-nowrap shrink-0"
              >
                전문 보기
              </button>
            </label>

            <label className="flex items-start gap-3 cursor-pointer p-3 rounded-2xl hover:bg-[#FAF7FD] dark:hover:bg-[#262033] transition-colors">
              <input
                type="checkbox"
                checked={privacyAgreed}
                onChange={(e) => setPrivacyAgreed(e.target.checked)}
                className="mt-0.5 w-5 h-5 accent-[#7C5CBF] rounded shrink-0"
              />
              <span className="text-sm text-[#2E273A] dark:text-[#E5DEF2] flex-1">
                <strong className="text-[#C84A73] dark:text-[#F29DB7]">[필수]</strong> 개인정보
                수집 및 이용에 동의합니다.
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenLegal('privacy');
                }}
                className="text-xs font-semibold text-[#7C5CBF] dark:text-[#B8A1F5] hover:underline whitespace-nowrap shrink-0"
              >
                전문 보기
              </button>
            </label>

            <label className="flex items-start gap-3 cursor-pointer p-3 rounded-2xl hover:bg-[#FAF7FD] dark:hover:bg-[#262033] transition-colors">
              <input
                type="checkbox"
                checked={marketingAgreed}
                onChange={(e) => setMarketingAgreed(e.target.checked)}
                className="mt-0.5 w-5 h-5 accent-[#7C5CBF] rounded shrink-0"
              />
              <span className="text-sm text-[#2E273A] dark:text-[#E5DEF2] flex-1">
                <span className="text-[#665D75] dark:text-[#B5ABC6] font-semibold">[선택]</span>{' '}
                신상품·추첨 알림 수신에 동의합니다.
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenLegal('marketing');
                }}
                className="text-xs font-semibold text-[#7C5CBF] dark:text-[#B8A1F5] hover:underline whitespace-nowrap shrink-0"
              >
                전문 보기
              </button>
            </label>
          </div>

          <button
            type="button"
            onClick={handleKakaoLogin}
            disabled={authBusy}
            className="w-full min-h-[50px] px-6 rounded-2xl bg-[#FEE500] hover:bg-[#F5DC00] disabled:opacity-60 text-[#191919] text-sm font-bold inline-flex items-center justify-center gap-2.5 transition-colors"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 3C6.48 3 2 6.58 2 11c0 2.86 1.88 5.37 4.71 6.78l-.96 3.56c-.08.31.26.55.53.37l4.23-2.81c.48.07.98.1 1.49.1 5.52 0 10-3.58 10-8s-4.48-8-10-8z" />
            </svg>
            {authBusy ? '카카오 인증 창 확인 중...' : '카카오로 로그인 / 회원가입'}
          </button>

          <p className="text-xs text-[#736983] dark:text-[#9F95B2] leading-relaxed">
            인증 토큰은 브라우저에 노출하지 않고 서버 세션 쿠키(HttpOnly)로만 안전하게 검증합니다.
          </p>
        </section>
      ) : (
        <div className="space-y-6">
          {/* Authenticated Profile Card */}
          <section className="rounded-3xl bg-white dark:bg-[#1E1A28] p-6 pastel-shadow flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              {user.profileImage ? (
                <img
                  src={user.profileImage}
                  alt={user.nickname}
                  referrerPolicy="no-referrer"
                  className="w-14 h-14 rounded-2xl object-cover shrink-0"
                />
              ) : (
                <div className="w-14 h-14 rounded-2xl bg-[#F2ECF9] dark:bg-[#2B2439] flex items-center justify-center shrink-0">
                  <img
                    src="/assets/characters/leafni.png"
                    alt="새로미"
                    referrerPolicy="no-referrer"
                    className="w-11 h-11 object-contain"
                  />
                </div>
              )}
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-[#241E2E] dark:text-[#F6F2FA] truncate">
                  {user.nickname}님
                </h2>
                <p className="text-xs text-[#736983] dark:text-[#A49AAF] tabular-nums">
                  가입일 {formatKoreanDate(user.createdAt)} · 카카오 계정 연동됨
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="min-h-[42px] px-4 rounded-xl bg-[#F2ECF9] hover:bg-[#E7DDF4] dark:bg-[#2B2439] dark:hover:bg-[#362E48] text-[#4C357D] dark:text-[#E2D6FA] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <LogOut className="w-4 h-4" />
              로그아웃
            </button>
          </section>

          {/* Notification Preferences */}
          <section className="rounded-3xl bg-white dark:bg-[#1E1A28] p-6 pastel-shadow space-y-4">
            <div className="flex items-center gap-2">
              <Bell className="w-5 h-5 text-[#7C5CBF] dark:text-[#B8A1F5]" />
              <h2 className="text-lg font-bold text-[#241E2E] dark:text-[#F6F2FA]">알림 설정</h2>
            </div>

            <div className="divide-y divide-[#EFEAF5] dark:divide-[#2A2438]">
              {[
                {
                  key: 'newProducts' as const,
                  label: '신상품 출시 알림',
                  desc: '확장팩·덱 세트·주변용품 신규 등록 소식',
                  value: user.preferences.newProducts,
                },
                {
                  key: 'raffles' as const,
                  label: '추첨 및 응모 알림',
                  desc: '포켓몬 스토어 온라인 및 공식 추첨 일정 공지',
                  value: user.preferences.raffles,
                },
                {
                  key: 'tournaments' as const,
                  label: '공식 대회·행사 알림',
                  desc: '코리안리그, 카드샵 선행 발매 및 기념 이벤트',
                  value: user.preferences.tournaments,
                },
              ].map((row) => (
                <div key={row.key} className="py-4 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#241E2E] dark:text-[#F6F2FA]">
                      {row.label}
                    </p>
                    <p className="text-xs text-[#665D75] dark:text-[#B5ABC6] mt-0.5">{row.desc}</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={row.value}
                    aria-label={row.label}
                    disabled={savingPref}
                    onClick={() => void handleUpdatePref({ [row.key]: !row.value })}
                    className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${
                      row.value
                        ? 'bg-[#7C5CBF] dark:bg-[#B8A1F5]'
                        : 'bg-[#D9D1E5] dark:bg-[#3A324B]'
                    }`}
                  >
                    <span
                      className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                        row.value ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              ))}
            </div>

            {/* Quiet Hours */}
            <div className="pt-3 border-t border-[#EFEAF5] dark:border-[#2A2438] space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold text-[#241E2E] dark:text-[#F6F2FA]">
                    야간 방해 금지
                  </p>
                  <p className="text-xs text-[#665D75] dark:text-[#B5ABC6]">
                    지정한 시간에는 알림을 조용히 보류합니다.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={user.preferences.quietHoursEnabled}
                  aria-label="야간 방해 금지"
                  disabled={savingPref}
                  onClick={() =>
                    void handleUpdatePref({
                      quietHoursEnabled: !user.preferences.quietHoursEnabled,
                    })
                  }
                  className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${
                    user.preferences.quietHoursEnabled
                      ? 'bg-[#7C5CBF] dark:bg-[#B8A1F5]'
                      : 'bg-[#D9D1E5] dark:bg-[#3A324B]'
                  }`}
                >
                  <span
                    className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                      user.preferences.quietHoursEnabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
              {user.preferences.quietHoursEnabled && (
                <div className="flex items-center gap-2 text-sm tabular-nums">
                  <input
                    type="time"
                    value={user.preferences.quietStart}
                    onChange={(e) => void handleUpdatePref({ quietStart: e.target.value })}
                    className="min-h-[40px] px-3 rounded-xl bg-[#F6F2FB] dark:bg-[#262033] text-[#241E2E] dark:text-[#F4F0FA]"
                  />
                  <span className="text-[#736983]">~</span>
                  <input
                    type="time"
                    value={user.preferences.quietEnd}
                    onChange={(e) => void handleUpdatePref({ quietEnd: e.target.value })}
                    className="min-h-[40px] px-3 rounded-xl bg-[#F6F2FB] dark:bg-[#262033] text-[#241E2E] dark:text-[#F4F0FA]"
                  />
                </div>
              )}
            </div>
          </section>

          {/* Consents & Web Push */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <section className="rounded-3xl bg-white dark:bg-[#1E1A28] p-6 pastel-shadow space-y-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-[#7C5CBF] dark:text-[#B8A1F5]" />
                <h2 className="text-base font-bold text-[#241E2E] dark:text-[#F6F2FA]">
                  동의 기록 관리
                </h2>
              </div>
              <ul className="space-y-2 text-xs text-[#574E66] dark:text-[#C5BCD6] tabular-nums">
                <li>
                  이용약관 (필수):{' '}
                  {user.consents.termsAgreedAt
                    ? formatKoreanDate(user.consents.termsAgreedAt)
                    : '미동의'}
                </li>
                <li>
                  개인정보 수집·이용 (필수):{' '}
                  {user.consents.privacyAgreedAt
                    ? formatKoreanDate(user.consents.privacyAgreedAt)
                    : '미동의'}
                </li>
                <li>
                  알림 수신 (선택):{' '}
                  {user.consents.marketingAlertAgreedAt
                    ? `${formatKoreanDate(user.consents.marketingAlertAgreedAt)} 동의됨`
                    : '미동의 · 알림 중지'}
                </li>
              </ul>
              <button
                type="button"
                disabled={savingPref}
                onClick={handleToggleMarketingConsent}
                className="min-h-[40px] px-4 rounded-xl bg-[#F2ECF9] hover:bg-[#E7DDF4] dark:bg-[#2B2439] dark:hover:bg-[#362E48] text-[#4C357D] dark:text-[#E2D6FA] text-xs font-semibold transition-colors"
              >
                {user.consents.marketingAlertAgreedAt
                  ? '알림 수신 동의 철회'
                  : '알림 수신 동의하기'}
              </button>
            </section>

            <section className="rounded-3xl bg-white dark:bg-[#1E1A28] p-6 pastel-shadow space-y-3">
              <div className="flex items-center gap-2">
                <Smartphone className="w-5 h-5 text-[#7C5CBF] dark:text-[#B8A1F5]" />
                <h2 className="text-base font-bold text-[#241E2E] dark:text-[#F6F2FA]">
                  Web Push 알림 안내
                </h2>
              </div>
              <p className="text-xs leading-relaxed text-[#665D75] dark:text-[#B5ABC6]">
                {pushSupported
                  ? '현재 브라우저는 웹 알림을 지원합니다. 실제 푸시 발송은 Cloudflare Workers · VAPID 운영 키 연동 완료 후 활성화됩니다.'
                  : '현재 브라우저 환경에서는 Web Push API를 사용할 수 없습니다.'}
              </p>
            </section>
          </div>

          {/* Personal Notification History & Bookmarks */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <section className="rounded-3xl bg-white dark:bg-[#1E1A28] p-6 pastel-shadow space-y-3">
              <h2 className="text-base font-bold text-[#241E2E] dark:text-[#F6F2FA]">
                과거 알림 기록
              </h2>
              {user.notificationHistory.length === 0 ? (
                <p className="text-xs text-[#736983] dark:text-[#9F95B2]">
                  아직 수신한 알림 기록이 없습니다.
                </p>
              ) : (
                <ul className="divide-y divide-[#EFEAF5] dark:divide-[#2A2438]">
                  {user.notificationHistory.map((entry) => (
                    <li key={entry.id} className="py-3 text-sm">
                      <p className="text-[11px] text-[#736983] dark:text-[#A49AAF] tabular-nums">
                        {entry.category} · {entry.channel} · {formatKoreanDate(entry.sentAt)}
                      </p>
                      <p className="mt-1 font-medium text-[#241E2E] dark:text-[#F4F0FA]">
                        {entry.title}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-3xl bg-white dark:bg-[#1E1A28] p-6 pastel-shadow space-y-3">
              <h2 className="text-base font-bold text-[#241E2E] dark:text-[#F6F2FA] flex items-center gap-1.5">
                <Bookmark className="w-4 h-4 text-[#D45B82] dark:text-[#F29DB7]" />
                관심 저장 목록
              </h2>
              {bookmarkedItems.length === 0 ? (
                <p className="text-xs text-[#736983] dark:text-[#9F95B2]">
                  신제품·이벤트 상세 창에서 관심 소식을 저장해 보세요.
                </p>
              ) : (
                <ul className="divide-y divide-[#EFEAF5] dark:divide-[#2A2438]">
                  {bookmarkedItems.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => onSelectItem(item)}
                        className="w-full text-left py-3 text-sm hover:text-[#7C5CBF] dark:hover:text-[#B8A1F5] transition-colors"
                      >
                        <p className="font-semibold text-[#241E2E] dark:text-[#F4F0FA]">
                          {item.title}
                        </p>
                        <p className="text-xs text-[#736983] dark:text-[#A49AAF] mt-0.5">
                          {item.eventDateLabel}
                        </p>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Account Deletion */}
          <section className="rounded-3xl bg-white dark:bg-[#1E1A28] p-6 pastel-shadow flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-[#241E2E] dark:text-[#F6F2FA]">회원 탈퇴</h2>
              <p className="text-xs text-[#665D75] dark:text-[#B5ABC6] mt-0.5">
                탈퇴 시 개인 계정 정보, 알림 설정, 동의 및 과거 알림 기록이 모두 삭제됩니다.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setConfirmWithdraw(true)}
              className="min-h-[42px] px-4 rounded-xl bg-[#FDECEF] hover:bg-[#FBD6DD] dark:bg-[#3A2029] dark:hover:bg-[#4A2834] text-[#9B2C4B] dark:text-[#F7B2C4] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-4 h-4" />
              회원 탈퇴
            </button>
          </section>
        </div>
      )}

      {/* Common Preferences & Service Info */}
      <section className="rounded-3xl bg-white dark:bg-[#1E1A28] p-6 pastel-shadow divide-y divide-[#EFEAF5] dark:divide-[#2A2438]">
        {/* Character speech bubble interval setting matching Image 3 */}
        <div className="pb-5 space-y-3">
          <div>
            <h2 className="text-base sm:text-lg text-[#241E2E] dark:text-[#F6F2FA]">
              캐릭터 말풍선 변경 간격
            </h2>
            <p className="text-xs sm:text-sm text-[#665D75] dark:text-[#B5ABC6] mt-0.5">
              캐릭터가 새로운 안내 문구를 보여주는 간격이에요.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <select
              aria-label="캐릭터 말풍선 변경 간격"
              value={bubbleIntervalSec}
              onChange={(e) => onChangeBubbleInterval(Number(e.target.value))}
              className="min-h-[46px] min-w-[168px] px-4 pr-8 rounded-2xl bg-[#F2ECF9] dark:bg-[#262034] border border-[#E4DBF2] dark:border-[#362E48] text-sm font-medium text-[#241E2E] dark:text-[#F4F0FA] focus:outline-none focus:ring-2 focus:ring-[#B8A1F5] cursor-pointer"
            >
              <option value={5}>5초마다</option>
              <option value={10}>10초마다</option>
              <option value={20}>20초마다</option>
              <option value={30}>30초마다</option>
              <option value={60}>1분마다</option>
              <option value={0}>변경 안 함 (클릭만)</option>
            </select>

            <button
              type="button"
              onClick={onToggleShowBubble}
              className="min-h-[42px] px-4 rounded-xl bg-[#F2ECF9] hover:bg-[#E7DDF4] dark:bg-[#2B2439] dark:hover:bg-[#362E48] text-[#4C357D] dark:text-[#E2D6FA] text-xs font-semibold whitespace-nowrap transition-colors"
            >
              {showBubble ? '말풍선 숨기기' : '말풍선 다시 보기'}
            </button>
          </div>
        </div>

        <div className="py-4 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-[#241E2E] dark:text-[#F6F2FA]">화면 테마</h2>
            <p className="text-xs text-[#665D75] dark:text-[#B5ABC6] mt-0.5">
              파스텔 라이트 모드와 눈이 편한 다크 모드를 선택할 수 있습니다.
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleDark}
            className="min-h-[42px] px-4 rounded-xl bg-[#F2ECF9] hover:bg-[#E7DDF4] dark:bg-[#2B2439] dark:hover:bg-[#362E48] text-[#4C357D] dark:text-[#E2D6FA] text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            {darkMode ? '라이트 모드' : '다크 모드'}
          </button>
        </div>

        <div className="py-4 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-[#241E2E] dark:text-[#F6F2FA]">앱 이용 안내</h2>
            <p className="text-xs text-[#665D75] dark:text-[#B5ABC6] mt-0.5">
              처음 방문했을 때 나온 POKÉ ALERT 소개 안내를 다시 볼 수 있어요.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenGuide}
            className="min-h-[42px] px-4 rounded-xl bg-[#FCEEF3] hover:bg-[#F8DCE6] dark:bg-[#382330] dark:hover:bg-[#462B3C] text-[#A83B60] dark:text-[#F5A8C0] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
          >
            다시 안내 보기
          </button>
        </div>

        <div className="py-4 space-y-2.5">
          <h2 className="text-base font-bold text-[#241E2E] dark:text-[#F6F2FA]">
            약관 및 공식 연결 안내
          </h2>
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-[#665D75] dark:text-[#B5ABC6]">
            <button
              type="button"
              onClick={() => onOpenLegal('terms')}
              className="hover:text-[#7C5CBF] dark:hover:text-[#B8A1F5] underline-offset-4 hover:underline"
            >
              서비스 이용약관
            </button>
            <button
              type="button"
              onClick={() => onOpenLegal('privacy')}
              className="hover:text-[#7C5CBF] dark:hover:text-[#B8A1F5] underline-offset-4 hover:underline"
            >
              개인정보 처리 안내
            </button>
            <button
              type="button"
              onClick={() => onOpenLegal('marketing')}
              className="hover:text-[#7C5CBF] dark:hover:text-[#B8A1F5] underline-offset-4 hover:underline"
            >
              알림 수신 동의 안내
            </button>
          </div>
        </div>

        <div className="pt-4 space-y-2">
          <h2 className="text-base font-bold text-[#241E2E] dark:text-[#F6F2FA]">
            프로젝트 및 공식 출처
          </h2>
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-[#665D75] dark:text-[#B5ABC6]">
            <a
              href="https://github.com/euseong1013/poke-alert"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 hover:text-[#7C5CBF] dark:hover:text-[#B8A1F5]"
            >
              GitHub 저장소 <ExternalLink className="w-3 h-3" />
            </a>
            <a
              href="https://euseong1013.github.io/poke-alert/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 hover:text-[#7C5CBF] dark:hover:text-[#B8A1F5]"
            >
              기존 홈페이지 <ExternalLink className="w-3 h-3" />
            </a>
            <a
              href="https://poke-alert-test.pages.dev/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 hover:text-[#7C5CBF] dark:hover:text-[#B8A1F5]"
            >
              Cloudflare 테스트 배포 <ExternalLink className="w-3 h-3" />
            </a>
            <a
              href="https://pokemoncard.co.kr/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 hover:text-[#7C5CBF] dark:hover:text-[#B8A1F5]"
            >
              포켓몬 카드 게임 공식 <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      </section>

      {/* Withdraw Confirmation Modal */}
      {confirmWithdraw && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#181224]/55 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setConfirmWithdraw(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#1E1A28] p-6 pastel-shadow space-y-4 animate-gentle-pop"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold text-[#241E2E] dark:text-[#F6F2FA]">
              정말 탈퇴하시겠어요?
            </h3>
            <p className="text-sm text-[#665D75] dark:text-[#B5ABC6] leading-relaxed">
              회원 탈퇴를 진행하면 계정 정보, 알림 설정, 동의 기록, 관심 저장 및 과거 알림 기록이
              즉시 삭제되며 복구할 수 없습니다.
            </p>
            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setConfirmWithdraw(false)}
                className="flex-1 min-h-[44px] rounded-2xl bg-[#F2ECF9] dark:bg-[#2B2439] text-[#4C357D] dark:text-[#E2D6FA] text-sm font-semibold"
              >
                취소
              </button>
              <button
                type="button"
                disabled={withdrawBusy}
                onClick={handleWithdraw}
                className="flex-1 min-h-[44px] rounded-2xl bg-[#C84A73] hover:bg-[#AE3C61] text-white text-sm font-semibold disabled:opacity-60"
              >
                {withdrawBusy ? '처리 중...' : '탈퇴 확인'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
