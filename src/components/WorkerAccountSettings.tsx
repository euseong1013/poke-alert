import { useCallback, useEffect, useState } from 'react';
import {
  beginWorkerKakaoLogin, deleteWorkerAccount, getWorkerConsents, getWorkerDeliveries,
  getWorkerPreferences, getWorkerPushPublicKey, getWorkerSession, logoutWorkerSession,
  revokeWorkerPushSubscription, saveWorkerConsents, saveWorkerPushSubscription,
  updateWorkerPreferences, withdrawWorkerNotificationConsent,
  type WorkerConsent, type WorkerDelivery, type WorkerPreferences, type WorkerSession,
} from '../lib/cloudflareWorkerApi.ts';

const card = 'rounded-3xl bg-white dark:bg-[#1E1A28] p-6 pastel-shadow space-y-4';

function decodeVapidPublicKey(value: string): ArrayBuffer {
  const padded = value + '='.repeat((4 - value.length % 4) % 4);
  const binary = window.atob(padded.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes.buffer as ArrayBuffer;
}

function sameVapidKey(subscription: PushSubscription, publicKey: string): boolean {
  const current = subscription.options.applicationServerKey;
  if (!current) return false;
  const expected = new Uint8Array(decodeVapidPublicKey(publicKey));
  const actual = new Uint8Array(current);
  return actual.length === expected.length &&
    actual.every((byte, index) => byte === expected[index]);
}

function deliveryStatus(status: string): string {
  const labels: Record<string, string> = {
    pending: '발송 대기', sent: '발송 완료', failed: '발송 실패',
    skipped: '발송 제외', delivered: '전달 완료',
  };
  return labels[status] ?? '상태 확인 중';
}

export function WorkerAccountSettings({ onSessionChanged, onOpenLegal }: { onSessionChanged?: () => void; onOpenLegal?: (doc: 'terms' | 'privacy') => void }) {
  const [session, setSession] = useState<WorkerSession | null>(null);
  const [preferences, setPreferences] = useState<WorkerPreferences | null>(null);
  const [consents, setConsents] = useState<WorkerConsent[]>([]);
  const [deliveries, setDeliveries] = useState<WorkerDelivery[]>([]);
  const [localPushSubscription, setLocalPushSubscription] = useState(false);
  const [pushPermission, setPushPermission] = useState('확인 전');
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [termsChecked, setTermsChecked] = useState(false);
  const [privacyChecked, setPrivacyChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const next = await getWorkerSession();
      setSession(next);
      if (!next.authenticated) {
        setPreferences(null); setConsents([]); setDeliveries([]);
        setLocalPushSubscription(false);
        return;
      }
      if (!next.required_consents_accepted) {
        setPreferences(null);
        setConsents([]);
        setDeliveries([]);
        setLocalPushSubscription(false);
        return;
      }
      const [nextPreferences, nextConsents, nextDeliveries] = await Promise.all([
        getWorkerPreferences(), getWorkerConsents(), getWorkerDeliveries(20),
      ]);
      setPreferences(nextPreferences);
      setConsents(nextConsents);
      setDeliveries(nextDeliveries);
      if ('serviceWorker' in navigator && 'PushManager' in window) {
        const registration = await navigator.serviceWorker.getRegistration();
        const subscription = await registration?.pushManager.getSubscription();
        setLocalPushSubscription(Boolean(subscription));
        setPushPermission(typeof Notification === 'undefined' ? '지원하지 않음' : Notification.permission);
      } else {
        setLocalPushSubscription(false);
        setPushPermission('이 브라우저는 푸시를 지원하지 않음');
      }
    } catch {
      setError('계정 정보를 불러오지 못했습니다. API 주소와 Worker 배포 상태를 확인해 주세요.');
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const handleLogout = async () => {
    setBusy(true); setError(null); setMessage(null);
    try {
      await logoutWorkerSession();
      setSession({ authenticated: false });
      setPreferences(null); setConsents([]); setDeliveries([]);
      onSessionChanged?.();
      setMessage('로그아웃되었습니다.');
    } catch {
      setError('로그아웃에 실패했습니다. 다시 시도해 주세요.');
    } finally { setBusy(false); }
  };

  const handleConsent = async (notifications: boolean) => {
    setBusy(true); setError(null); setMessage(null);
    try {
      await saveWorkerConsents(notifications);
      setTermsChecked(false); setPrivacyChecked(false);
      await refresh();
      onSessionChanged?.();
      setMessage(notifications
        ? '필수 약관과 알림 수신 동의를 저장했습니다.'
        : '필수 약관 동의를 저장했습니다. 선택 알림은 동의하지 않은 상태입니다.');
    } catch {
      setError('동의 기록을 저장하지 못했습니다. 약관 버전 설정과 API 연결을 확인해 주세요.');
    } finally { setBusy(false); }
  };

  const handleEnablePush = async () => {
    setBusy(true); setError(null); setMessage(null);
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || typeof Notification === 'undefined') {
        throw new Error('push_not_supported');
      }
      if (!notificationAccepted) {
        throw new Error('notification_consent_required');
      }
      if (!preferences?.notifications_enabled) {
        throw new Error('notifications_disabled');
      }
      const publicKey = await getWorkerPushPublicKey();
      const permission = Notification.permission === 'granted'
        ? 'granted' : await Notification.requestPermission();
      setPushPermission(permission);
      if (permission !== 'granted') throw new Error('notification_permission_not_granted');

      const registration = await navigator.serviceWorker.register('/poke-alert-sw.js', { scope: '/' });
      await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (subscription && !sameVapidKey(subscription, publicKey)) {
        // Revoke the old account record before removing the local subscription.
        // If revocation fails, keep the existing subscription so the user can retry.
        await revokeWorkerPushSubscription(subscription.endpoint);
        const unsubscribed = await subscription.unsubscribe();
        if (!unsubscribed) throw new Error('old_push_subscription_unsubscribe_failed');
        subscription = null;
      }
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeVapidPublicKey(publicKey),
        });
      }
      const serialized = subscription.toJSON();
      const p256dh = serialized.keys?.p256dh;
      const auth = serialized.keys?.auth;
      if (!subscription.endpoint || !p256dh || !auth) {
        throw new Error('invalid_push_subscription');
      }
      await saveWorkerPushSubscription({
        endpoint: subscription.endpoint,
        expirationTime: subscription.expirationTime,
        keys: { p256dh, auth },
      });
      setLocalPushSubscription(true);
      setMessage('이 기기의 웹 푸시 알림 연결을 완료했습니다.');
    } catch (cause) {
      const code = cause instanceof Error ? cause.message : 'push_setup_failed';
      const messages: Record<string, string> = {
        push_not_supported: '현재 브라우저는 웹 푸시를 지원하지 않습니다.',
        notifications_disabled: '먼저 전체 알림 설정을 켜 주세요.',
        notification_consent_required: '먼저 선택 알림 수신에 동의해 주세요.',
        notification_permission_not_granted: '브라우저 알림 권한이 허용되지 않았습니다. 브라우저 설정을 확인해 주세요.',
        invalid_push_subscription: '브라우저 구독 정보를 읽지 못했습니다. 다시 시도해 주세요.',
      };
      setError(messages[code] ?? '푸시 알림 연결에 실패했습니다. Worker의 VAPID 설정과 사이트 주소를 확인해 주세요.');
    } finally { setBusy(false); }
  };

  const handleDisablePush = async () => {
    setBusy(true); setError(null); setMessage(null);
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        await revokeWorkerPushSubscription(subscription.endpoint);
        await subscription.unsubscribe();
      }
      setLocalPushSubscription(false);
      setMessage('이 기기의 푸시 알림 연결을 해제했습니다.');
    } catch {
      setError('이 기기의 푸시 알림 연결을 해제하지 못했습니다.');
    } finally { setBusy(false); }
  };

  const handleWithdrawNotificationConsent = async () => {
    setBusy(true); setError(null); setMessage(null);
    try {
      await withdrawWorkerNotificationConsent();
      const registration = await navigator.serviceWorker?.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) await subscription.unsubscribe();
      setLocalPushSubscription(false);
      await refresh();
      setMessage('알림 수신 동의를 철회했습니다. 대기 중인 알림과 등록된 푸시 구독도 중지됩니다.');
    } catch {
      setError('알림 동의 철회에 실패했습니다. 다시 시도해 주세요.');
    } finally { setBusy(false); }
  };

  const handlePreference = async (key: keyof WorkerPreferences, value: boolean) => {
    if (!preferences) return;
    setBusy(true); setError(null); setMessage(null);
    try {
      const updated = await updateWorkerPreferences({ [key]: value });
      setPreferences(updated);
      setMessage('알림 설정을 저장했습니다.');
    } catch {
      setError('알림 설정을 저장하지 못했습니다.');
    } finally { setBusy(false); }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmation !== 'DELETE') return;
    setBusy(true); setError(null); setMessage(null);
    try {
      await deleteWorkerAccount();
      // The server has deleted the account and cascaded its subscriptions.
      // Best-effort local cleanup prevents an orphaned browser subscription.
      try {
        const registration = await navigator.serviceWorker?.getRegistration();
        const subscription = await registration?.pushManager.getSubscription();
        if (subscription) await subscription.unsubscribe();
      } catch {
        // Account deletion already succeeded; local cleanup must not misreport it.
      }
      setSession({ authenticated: false });
      setPreferences(null); setConsents([]); setDeliveries([]);
      setLocalPushSubscription(false);
      setDeleteConfirmation('');
      onSessionChanged?.();
      setMessage('계정 삭제 요청이 처리되었습니다. 계정에 연결된 데이터도 서버 정책에 따라 삭제됩니다.');
    } catch {
      setError('계정 삭제에 실패했습니다. 연결 상태를 확인한 뒤 다시 시도해 주세요.');
    } finally { setBusy(false); }
  };

  const notificationConsent = consents.find((item) => item.document_type === 'notification');
  const notificationAccepted = Boolean(notificationConsent && !notificationConsent.withdrawn_at);

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <header className="space-y-2">
        <h1 className="text-2xl sm:text-3xl font-bold text-[#241E2E] dark:text-[#F6F2FA]">계정 · 설정</h1>
        <p className="text-sm text-[#665D75] dark:text-[#B5ABC6]">계정 정보와 알림 동의, 발송 내역을 관리할 수 있습니다.</p>
        <div className="flex flex-wrap gap-3 text-xs font-semibold text-[#6B4BA5] dark:text-[#C5B0F9]">
          <button type="button" onClick={() => onOpenLegal?.('terms')} className="underline underline-offset-2">이용약관 보기</button>
          <button type="button" onClick={() => onOpenLegal?.('privacy')} className="underline underline-offset-2">개인정보 처리 안내 보기</button>
        </div>
      </header>
      {error && <p role="alert" className="rounded-2xl bg-[#FDECEF] dark:bg-[#3A2029] p-4 text-sm text-[#9B2C4B] dark:text-[#F7B2C4]">{error}</p>}
      {message && <p role="status" className="rounded-2xl bg-[#F1EBFA] dark:bg-[#282036] p-4 text-sm text-[#533893] dark:text-[#D9CCFA]">{message}</p>}
      <section className={card}>
        <h2 className="text-lg font-bold text-[#241E2E] dark:text-[#F6F2FA]">카카오 계정</h2>
        {session?.authenticated ? (
          <>
            <p className="text-sm text-[#665D75] dark:text-[#B5ABC6]">카카오 인증 세션이 연결되어 있습니다. 계정 식별 정보는 브라우저에 노출하지 않습니다.</p>
            <p className="text-xs text-[#736983] dark:text-[#9F95B2]">필수 동의 상태: {session.required_consents_accepted ? '완료' : '미완료'}</p>
            {!session.required_consents_accepted && (
              <div className="rounded-2xl bg-[#F6F2FB] dark:bg-[#262034] p-4 space-y-3">
                <p className="text-sm text-[#574E66] dark:text-[#C5BCD6]">계속 이용하려면 최신 이용약관과 개인정보 처리 안내를 확인하고 동의해야 합니다. 알림 수신 동의는 별도의 선택 항목입니다.</p>
                <div className="flex flex-wrap gap-3 text-xs font-semibold text-[#6B4BA5] dark:text-[#C5B0F9]">
                  <button type="button" onClick={() => onOpenLegal?.('terms')} className="underline underline-offset-2">이용약관 먼저 읽기</button>
                  <button type="button" onClick={() => onOpenLegal?.('privacy')} className="underline underline-offset-2">개인정보 처리 안내 읽기</button>
                </div>
                <label className="flex items-start gap-2 text-sm text-[#574E66] dark:text-[#C5BCD6]">
                  <input type="checkbox" checked={termsChecked} onChange={(event) => setTermsChecked(event.target.checked)} className="mt-0.5 accent-[#7C5CBF]" />
                  <span>이용약관을 확인했고 동의합니다. (필수)</span>
                </label>
                <label className="flex items-start gap-2 text-sm text-[#574E66] dark:text-[#C5BCD6]">
                  <input type="checkbox" checked={privacyChecked} onChange={(event) => setPrivacyChecked(event.target.checked)} className="mt-0.5 accent-[#7C5CBF]" />
                  <span>개인정보 처리 안내를 확인했고 동의합니다. (필수)</span>
                </label>
                <button type="button" disabled={busy || !termsChecked || !privacyChecked} onClick={() => void handleConsent(false)} className="min-h-[42px] px-4 rounded-xl bg-[#7C5CBF] text-white text-sm font-semibold disabled:opacity-40">필수 약관 동의 저장 (알림 선택 동의 안 함)</button>
              </div>
            )}
            <button type="button" disabled={busy} onClick={() => void handleLogout()} className="min-h-[42px] px-4 rounded-xl bg-[#F2ECF9] dark:bg-[#2B2439] text-[#4C357D] dark:text-[#E2D6FA] text-sm font-semibold disabled:opacity-60">로그아웃</button>
          </>
        ) : (
          <>
            <p className="text-sm text-[#665D75] dark:text-[#B5ABC6]">카카오 공식 인증 페이지에서 직접 로그인할 수 있습니다. 비밀번호나 인증번호를 이 사이트에 입력하지 마세요.</p>
            <button type="button" onClick={() => beginWorkerKakaoLogin()} className="min-h-[48px] w-full rounded-2xl bg-[#FEE500] text-[#191919] text-sm font-bold">카카오로 로그인 / 회원가입</button>
          </>
        )}
      </section>

      {session?.authenticated && session.required_consents_accepted && (
        <>
          <section className={card}>
            <h2 className="text-lg font-bold text-[#241E2E] dark:text-[#F6F2FA]">선택 알림 수신 동의</h2>
            <p className="text-sm text-[#665D75] dark:text-[#B5ABC6]">신상품·추첨·대회·공식 이벤트 소식 알림을 받기 위한 선택 동의입니다. 동의하지 않아도 계정 설정과 사이트 이용은 가능합니다.</p>
            <p className="text-sm font-semibold text-[#574E66] dark:text-[#C5BCD6]">현재 상태: {notificationAccepted ? '동의함' : '동의하지 않음'}</p>
            {!notificationAccepted ? (
              <button type="button" disabled={busy} onClick={() => void handleConsent(true)} className="min-h-[44px] px-4 rounded-xl bg-[#7C5CBF] text-white text-sm font-semibold disabled:opacity-60">알림 수신에 동의하기</button>
            ) : (
              <button type="button" disabled={busy} onClick={() => void handleWithdrawNotificationConsent()} className="min-h-[44px] px-4 rounded-xl bg-[#F2ECF9] dark:bg-[#2B2439] text-[#4C357D] dark:text-[#E2D6FA] text-sm font-semibold disabled:opacity-60">알림 수신 동의 철회</button>
            )}
            {notificationAccepted ? (
              <div className="rounded-2xl bg-[#F8F5FB] dark:bg-[#262034] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-[#241E2E] dark:text-[#F6F2FA]">이 기기의 웹 푸시</span>
                  <span className="text-xs text-[#736983] dark:text-[#9F95B2]">브라우저 권한: {pushPermission}</span>
                </div>
                <p className="text-xs text-[#736983] dark:text-[#9F95B2]">알림 수신 동의와 브라우저 권한은 별도입니다. 버튼을 눌렀을 때만 브라우저 권한을 요청합니다.</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy || !preferences?.notifications_enabled} onClick={() => void handleEnablePush()} className="min-h-[42px] px-4 rounded-xl bg-[#7C5CBF] text-white text-sm font-semibold disabled:opacity-60">{localPushSubscription ? '이 기기 연결 갱신' : '이 기기 알림 켜기'}</button>
                  <button type="button" disabled={busy || !localPushSubscription} onClick={() => void handleDisablePush()} className="min-h-[42px] px-4 rounded-xl bg-[#F2ECF9] dark:bg-[#2B2439] text-[#4C357D] dark:text-[#E2D6FA] text-sm font-semibold disabled:opacity-40">이 기기 알림 끄기</button>
                </div>
                {!preferences?.notifications_enabled && <p className="text-xs text-[#9B2C4B] dark:text-[#F7B2C4]">전체 알림을 켜야 이 기기에 푸시를 등록할 수 있습니다.</p>}
              </div>
            ) : (
              <p className="rounded-2xl bg-[#F8F5FB] dark:bg-[#262034] p-4 text-xs text-[#736983] dark:text-[#9F95B2]">선택 알림 수신에 동의하면 이 기기의 웹 푸시 설정이 표시됩니다.</p>
            )}
          </section>

          <section className={card}>
            <h2 className="text-lg font-bold text-[#241E2E] dark:text-[#F6F2FA]">계정별 알림 설정</h2>
            {([
              ['notifications_enabled', '전체 알림'],
              ['product_enabled', '신상품 출시 알림'],
              ['raffle_enabled', '추첨 · 응모 알림'],
              ['tournament_enabled', '카드 대회 알림'],
              ['official_event_enabled', '공식 이벤트 알림'],
            ] as const).map(([key, label]) => (
              <div key={key} className="flex items-center justify-between gap-4 border-t border-[#EFEAF5] dark:border-[#2A2438] pt-3">
                <span className="text-sm font-semibold text-[#241E2E] dark:text-[#F6F2FA]">{label}</span>
                <button type="button" role="switch" aria-checked={Boolean(preferences?.[key])} disabled={busy || !preferences} onClick={() => void handlePreference(key, !Boolean(preferences?.[key]))} className={`w-12 h-7 rounded-full p-1 transition-colors ${preferences?.[key] ? 'bg-[#7C5CBF]' : 'bg-[#D9D1E5]'} disabled:opacity-60`}>
                  <span className={`block w-5 h-5 rounded-full bg-white transition-transform ${preferences?.[key] ? 'translate-x-5' : 'translate-x-0'}`} />
                </button>
              </div>
            ))}
          </section>

          <section className={card}>
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-bold text-[#241E2E] dark:text-[#F6F2FA]">알림 발송 내역</h2>
              <button type="button" disabled={busy} onClick={() => void refresh()} className="text-xs font-semibold text-[#6B4BA5] dark:text-[#C5B0F9] disabled:opacity-60">새로고침</button>
            </div>
            {deliveries.length === 0 ? (
              <p className="text-sm text-[#736983] dark:text-[#9F95B2]">아직 표시할 발송 내역이 없습니다.</p>
            ) : (
              <ul className="space-y-3">
                {deliveries.map((delivery) => (
                  <li key={delivery.id} className="rounded-2xl bg-[#F8F5FB] dark:bg-[#262034] p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#6B4BA5] dark:text-[#C5B0F9]">{({ product: '신상품', raffle: '추첨 · 응모', tournament: '카드 대회', official_event: '공식 이벤트' }[delivery.category || delivery.kind] ?? '포켓몬 카드 소식')}</span>
                      <span className="text-xs text-[#736983] dark:text-[#9F95B2]">{deliveryStatus(delivery.status)}</span>
                    </div>
                    <a href={delivery.url} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-[#241E2E] dark:text-[#F6F2FA] underline underline-offset-2">{delivery.title}</a>
                    <p className="text-xs text-[#736983] dark:text-[#9F95B2]">기록: {new Date(delivery.created_at).toLocaleString('ko-KR')}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      {session?.authenticated && (
        <section className="rounded-3xl border border-[#E9C8D2] dark:border-[#59313F] bg-white dark:bg-[#1E1A28] p-6 space-y-3">
          <h2 className="text-lg font-bold text-[#9B2C4B] dark:text-[#F7B2C4]">계정 삭제</h2>
          <p className="text-sm text-[#665D75] dark:text-[#B5ABC6]">계정과 연결된 저장 정보는 복구할 수 없게 삭제될 수 있습니다. 진행 전 보호자와 함께 확인해 주세요.</p>
          <label htmlFor="delete-account-confirm" className="block text-xs font-semibold text-[#665D75] dark:text-[#B5ABC6]">확인을 위해 DELETE를 입력하세요.</label>
          <input id="delete-account-confirm" value={deleteConfirmation} onChange={(event) => setDeleteConfirmation(event.target.value)} autoComplete="off" className="w-full min-h-[44px] rounded-xl border border-[#E9DDEB] dark:border-[#40364F] bg-white dark:bg-[#17131F] px-3 text-sm text-[#241E2E] dark:text-[#F6F2FA]" />
          <button type="button" disabled={busy || deleteConfirmation !== 'DELETE'} onClick={() => void handleDeleteAccount()} className="min-h-[44px] px-4 rounded-xl bg-[#A83E5C] text-white text-sm font-semibold disabled:opacity-40">계정 영구 삭제</button>
        </section>
      )}

      <p className="text-xs leading-relaxed text-[#736983] dark:text-[#9F95B2]">관심 저장과 도감 방문 기록은 로그인한 계정별로 저장됩니다. 카카오 로그인은 계정 인증 기능이며 카카오톡 메시지 발송을 의미하지 않습니다. 웹 푸시는 선택 동의 후 기기별로 연결할 수 있습니다.</p>
    </div>
  );
}
