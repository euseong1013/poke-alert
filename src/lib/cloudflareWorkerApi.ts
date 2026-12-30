/** Typed client for the Cloudflare Worker API. No prototype-only profile fields are fabricated. */
export interface WorkerAnnouncement {
  id: string; title: string; url: string; kind: 'product' | 'raffle' | 'tournament' | 'official_event';
  published_at: string; release_date?: string | null; application_end_at?: string | null;
  event_details?: { schedule?: string; venue?: string; registration?: string; fee?: string } | null;
}
export interface WorkerSession {
  authenticated: boolean; required_consents_accepted?: boolean; user?: { created_at: string };
}
export interface WorkerPreferences {
  notifications_enabled: number; product_enabled: number; raffle_enabled: number;
  tournament_enabled: number; official_event_enabled: number;
}
export interface WorkerConsent {
  document_type: 'terms' | 'privacy' | 'notification'; document_version: string;
  accepted_at: string; withdrawn_at: string | null;
}
export interface WorkerDelivery {
  id: string; status: string; attempts: number; sent_at: string | null; created_at: string;
  announcement_id: string; title: string; url: string; kind: 'product' | 'raffle'; category: 'product' | 'raffle' | 'tournament' | 'official_event'; published_at: string;
}
const API_BASE = (import.meta.env.VITE_POKE_API_BASE_URL || '').replace(/\/$/, '');
export class WorkerApiError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(`POKÉ ALERT API 요청 실패 (${status}): ${code}`);
    this.name = 'WorkerApiError';
  }
}
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await fetch(`${API_BASE}${path}`, {
    ...init, headers, credentials: 'include', cache: 'no-store',
    redirect: 'error', signal: init.signal ?? AbortSignal.timeout(15000),
  });
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) throw new WorkerApiError(response.status,
    typeof payload.error === 'string' ? payload.error : 'request_failed');
  return payload as T;
}
export async function getWorkerSession(): Promise<WorkerSession> {
  return request('/api/v1/session');
}
export async function getWorkerAnnouncements(limit = 50): Promise<WorkerAnnouncement[]> {
  const data = await request<{ announcements: WorkerAnnouncement[] }>(
    `/api/v1/announcements?limit=${Math.max(1, Math.min(50, Math.trunc(limit)))}`);
  return Array.isArray(data.announcements) ? data.announcements : [];
}
export async function getWorkerPreferences(): Promise<WorkerPreferences> {
  return (await request<{ preferences: WorkerPreferences }>('/api/v1/preferences')).preferences;
}
export async function updateWorkerPreferences(patch: Partial<Record<keyof WorkerPreferences, boolean>>): Promise<WorkerPreferences> {
  const keys = ['notifications_enabled', 'product_enabled', 'raffle_enabled', 'tournament_enabled', 'official_event_enabled'] as const;
  const body: Partial<Record<keyof WorkerPreferences, boolean>> = {};
  for (const key of keys) if (patch[key] !== undefined) body[key] = Boolean(patch[key]);
  if (!Object.keys(body).length) throw new TypeError('At least one preference is required.');
  return (await request<{ preferences: WorkerPreferences }>('/api/v1/preferences', {
    method: 'POST', body: JSON.stringify(body),
  })).preferences;
}
export async function getWorkerConsents(): Promise<WorkerConsent[]> {
  const data = await request<{ consents: WorkerConsent[] }>('/api/v1/consents');
  return Array.isArray(data.consents) ? data.consents : [];
}
export async function saveWorkerConsents(acceptNotifications: boolean): Promise<void> {
  await request('/api/v1/consents', { method: 'POST', body: JSON.stringify({
    accept_terms: true, accept_privacy: true, accept_notifications: acceptNotifications,
  }) });
}
export async function withdrawWorkerNotificationConsent(): Promise<void> {
  await request('/api/v1/consents/notification/withdraw', { method: 'POST' });
}
export async function getWorkerDeliveries(limit = 20): Promise<WorkerDelivery[]> {
  const data = await request<{ deliveries: WorkerDelivery[] }>(
    `/api/v1/deliveries?limit=${Math.max(1, Math.min(50, Math.trunc(limit)))}`);
  return Array.isArray(data.deliveries) ? data.deliveries : [];
}
export async function logoutWorkerSession(): Promise<void> {
  await request('/api/v1/logout', { method: 'POST' });
}
export async function deleteWorkerAccount(): Promise<void> {
  await request('/api/v1/account/delete', { method: 'POST', body: JSON.stringify({ confirm: 'DELETE' }) });
}
/** Starts the Worker OAuth flow; navigation is required for its HttpOnly state cookie. */
export function beginWorkerKakaoLogin(): void {
  window.location.assign(`${API_BASE}/auth/kakao/start`);
}

export async function getWorkerBookmarks(): Promise<string[]> {
  const data = await request<{ bookmarks: { announcement_id: string }[] }>('/api/v1/bookmarks');
  return Array.isArray(data.bookmarks)
    ? data.bookmarks.map((item) => item.announcement_id).filter((id) => /^[a-f0-9]{64}$/.test(id))
    : [];
}
export async function saveWorkerBookmark(announcementId: string): Promise<void> {
  if (!/^[a-f0-9]{64}$/.test(announcementId)) throw new TypeError('Invalid announcement ID.');
  await request('/api/v1/bookmarks', {
    method: 'POST', body: JSON.stringify({ announcement_id: announcementId }),
  });
}
export async function removeWorkerBookmark(announcementId: string): Promise<void> {
  if (!/^[a-f0-9]{64}$/.test(announcementId)) throw new TypeError('Invalid announcement ID.');
  await request('/api/v1/bookmarks', {
    method: 'DELETE', body: JSON.stringify({ announcement_id: announcementId }),
  });
}

export interface WorkerCodexProgress {
  visit_count: number;
  last_visit_date: string | null;
  visited_today: boolean;
  unlocked_character_ids: string[];
  selected_character_id: string;
}
const CODEX_CHARACTER_IDS = new Set([
  'saeromi', 'yellow_bolt', 'yellow_bell', 'white_cat', 'white_bunny',
  'black_monster', 'brown_round', 'gray_grumpy', 'purple_dragon',
]);
function validateCodexProgress(data: WorkerCodexProgress): WorkerCodexProgress {
  if (!Number.isSafeInteger(data.visit_count) || data.visit_count < 0 ||
      (data.last_visit_date !== null && typeof data.last_visit_date !== 'string') ||
      typeof data.visited_today !== 'boolean' ||
      !Array.isArray(data.unlocked_character_ids) ||
      data.unlocked_character_ids.some((id) => !CODEX_CHARACTER_IDS.has(id)) ||
      !CODEX_CHARACTER_IDS.has(data.selected_character_id) ||
      !data.unlocked_character_ids.includes(data.selected_character_id)) {
    throw new TypeError('Invalid codex progress response.');
  }
  return data;
}
/** Records today's visit using the server's Asia/Seoul calendar date. */
export async function recordWorkerCodexVisit(): Promise<WorkerCodexProgress> {
  const data = await request<WorkerCodexProgress>('/api/v1/codex/visit', { method: 'POST' });
  return validateCodexProgress(data);
}
export async function getWorkerCodexProgress(): Promise<WorkerCodexProgress> {
  const data = await request<WorkerCodexProgress>('/api/v1/codex/progress');
  return validateCodexProgress(data);
}
export async function saveWorkerCodexSelection(characterId: string): Promise<Pick<WorkerCodexProgress, 'selected_character_id' | 'unlocked_character_ids'>> {
  if (!CODEX_CHARACTER_IDS.has(characterId)) throw new TypeError('Invalid codex character.');
  const data = await request<Pick<WorkerCodexProgress, 'selected_character_id' | 'unlocked_character_ids'>>(
    '/api/v1/codex/selection', { method: 'POST', body: JSON.stringify({ character_id: characterId }) });
  if (data.selected_character_id !== characterId || !Array.isArray(data.unlocked_character_ids) ||
      data.unlocked_character_ids.some((id) => !CODEX_CHARACTER_IDS.has(id)) ||
      !data.unlocked_character_ids.includes(characterId)) {
    throw new TypeError('Invalid codex selection response.');
  }
  return data;
}
export interface WorkerPushSubscription {
  endpoint: string;
  expirationTime?: number | null;
  keys: { p256dh: string; auth: string };
}
export async function getWorkerPushPublicKey(): Promise<string> {
  const data = await request<{ public_key: string }>('/api/v1/push/public-key');
  if (typeof data.public_key !== 'string' || !/^[A-Za-z0-9_-]+$/.test(data.public_key)) {
    throw new TypeError('Invalid push public key response.');
  }
  return data.public_key;
}
export async function saveWorkerPushSubscription(subscription: WorkerPushSubscription): Promise<void> {
  await request('/api/v1/push/subscriptions', {
    method: 'POST', body: JSON.stringify(subscription),
  });
}
export async function revokeWorkerPushSubscription(endpoint: string): Promise<void> {
  await request('/api/v1/push/subscriptions/revoke', {
    method: 'POST', body: JSON.stringify({ endpoint }),
  });
}
