export type TabId = 'home' | 'products' | 'events' | 'codex' | 'settings';

export type ProductCategory = 'all' | 'expansion' | 'deck' | 'goods';

export interface OfficialItem {
  id: string;
  kind: 'product' | 'event';
  category: 'expansion' | 'deck' | 'goods' | 'official' | 'raffle' | 'tournament' | 'official_event' | 'store';
  title: string;
  subtitle: string;
  summary: string;
  publishedDate: string; // YYYY-MM-DD (verified announcement/release date)
  eventDateLabel: string; // Honest label (verified date or "공식 공지 확인")
  calendarDate?: string; // YYYY-MM-DD strictly when officially verified
  status: 'active' | 'ended' | 'info';
  statusLabel: string;
  details: string[];
  sourceName: string;
  sourceUrl: string;
  characterId: string;
}

export interface CharacterEntry {
  id: string;
  name: string;
  role: string;
  image: string;
  accentHex: string;
  softBgLight: string;
  softBgDark: string;
  description: string;
  messages: string[];
  isDefaultGuide: boolean;
  unlockedByDefault: boolean;
  requiredVisits: number;
  unlockCondition: string;
}

export interface NotificationPreferences {
  newProducts: boolean;
  raffles: boolean;
  tournaments: boolean;
  quietHoursEnabled: boolean;
  quietStart: string;
  quietEnd: string;
}

export interface ConsentRecord {
  termsAgreedAt: string | null;
  privacyAgreedAt: string | null;
  marketingAlertAgreedAt: string | null;
}

export interface NotificationLogEntry {
  id: string;
  title: string;
  category: '신제품' | '추첨·응모' | '공식 대회' | '시스템 안내';
  sentAt: string;
  channel: '카카오톡' | '웹 알림';
  url?: string;
}

export interface UserProfile {
  id: string;
  nickname: string;
  profileImage: string | null;
  createdAt: string;
  consents: ConsentRecord;
  preferences: NotificationPreferences;
  bookmarks: string[];
  unlockedCharacterIds: string[];
  notificationHistory: NotificationLogEntry[];
}

export interface AuthStatusResponse {
  oauthConfigured: boolean;
  authenticated: boolean;
  user: UserProfile | null;
  environment: 'preview' | 'production';
}

export interface ServiceNotice {
  id: string;
  date: string;
  title: string;
  body: string;
  tag: string;
}
