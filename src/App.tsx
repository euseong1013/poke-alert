/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BookOpen, CalendarDays, Home, Moon, Settings, Star, Sun } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CodexTab } from './components/CodexTab.tsx';
import { EventsTab } from './components/EventsTab.tsx';
import { FloatingMascotBubble } from './components/FloatingMascotBubble.tsx';
import { HomeTab } from './components/HomeTab.tsx';
import { ItemDetailModal } from './components/ItemDetailModal.tsx';
import { LegalModal, type LegalDocType } from './components/LegalModal.tsx';
import { ProductsTab } from './components/ProductsTab.tsx';
import { SettingsTab } from './components/SettingsTab.tsx';
import { WelcomeGuideModal } from './components/WelcomeGuideModal.tsx';
import { WorkerAccountSettings } from './components/WorkerAccountSettings.tsx';
import { CHARACTER_LIST } from './data/characters.ts';
import { parseVerifiedEventCalendarDate } from './lib/verifiedEventDate.ts';
import { getWorkerAnnouncements, getWorkerBookmarks, getWorkerSession, recordWorkerCodexVisit, removeWorkerBookmark, saveWorkerCodexSelection, saveWorkerBookmark, updateWorkerPreferences } from './lib/cloudflareWorkerApi.ts';
import type {
  AuthStatusResponse,
  CharacterEntry,
  OfficialItem,
  ServiceNotice,
  TabId,
  UserProfile,
} from './types.ts';

// Enable the Worker API independently from its base URL. An empty base URL
// intentionally means same-origin /api routes, preserving Secure SameSite=Lax cookies.
const workerApiEnabled = import.meta.env.VITE_POKE_WORKER_API_ENABLED !== 'false' ||
  Boolean(import.meta.env.VITE_POKE_API_BASE_URL);

const TABS: { id: TabId; label: string; icon: typeof Home }[] = [
  { id: 'home', label: '홈', icon: Home },
  { id: 'products', label: '신제품', icon: Star },
  { id: 'events', label: '이벤트', icon: CalendarDays },
  { id: 'codex', label: '도감', icon: BookOpen },
  { id: 'settings', label: '설정', icon: Settings },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('home');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('poke-alert-theme');
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
    } catch {
      return false;
    }
  });

  const [products, setProducts] = useState<OfficialItem[]>([]);
  const [events, setEvents] = useState<OfficialItem[]>([]);
  const [notices, setNotices] = useState<ServiceNotice[]>([]);
  const [characters, setCharacters] = useState<CharacterEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [user, setUser] = useState<UserProfile | null>(null);
  const [workerAuthenticated, setWorkerAuthenticated] = useState(false);
  const [workerAccountReady, setWorkerAccountReady] = useState(false);
  const [workerBookmarks, setWorkerBookmarks] = useState<string[]>([]);
  const [oauthConfigured, setOauthConfigured] = useState(false);

  const [selectedItem, setSelectedItem] = useState<OfficialItem | null>(null);
  const [legalDoc, setLegalDoc] = useState<LegalDocType>(null);

  // Show onboarding guide automatically only on the user's first visit
  const [guideOpen, setGuideOpen] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('poke-alert-onboarding-done') !== '1';
    } catch {
      return false;
    }
  });

  const handleCloseGuide = useCallback((preferences?: {
    product_enabled: boolean;
    raffle_enabled: boolean;
    tournament_enabled: boolean;
    official_event_enabled: boolean;
  }) => {
    setGuideOpen(false);
    try {
      window.localStorage.setItem('poke-alert-onboarding-done', '1');
      // Keep first-visit choices pending until a signed-in account has accepted
      // the required terms. Category choices are not legal notification consent.
      if (preferences) {
        window.localStorage.setItem(
          'poke-alert-pending-notification-preferences',
          JSON.stringify(preferences),
        );
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  // Track unique daily visits for authentic character codex unlocks
  const [visitCount, setVisitCount] = useState<number>(() => {
    if (workerApiEnabled) return 0;
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
      }).formatToParts(new Date());
      const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
      const today = `${part('year')}-${part('month')}-${part('day')}`;
      const raw = window.localStorage.getItem('poke-alert-visits');
      if (raw) {
        const parsed = JSON.parse(raw) as { count?: number; lastDate?: string };
        const prevCount = typeof parsed.count === 'number' && parsed.count >= 1 ? parsed.count : 1;
        if (parsed.lastDate === today) return prevCount;
        const nextCount = prevCount + 1;
        window.localStorage.setItem(
          'poke-alert-visits',
          JSON.stringify({ count: nextCount, lastDate: today }),
        );
        return nextCount;
      }
      window.localStorage.setItem('poke-alert-visits', JSON.stringify({ count: 1, lastDate: today }));
      return 1;
    } catch {
      return 1;
    }
  });

  const [workerCodexUnlockedIds, setWorkerCodexUnlockedIds] = useState<string[]>(['saeromi']);

  const [selectedMascotId, setSelectedMascotId] = useState<string>(() => {
    if (workerApiEnabled) return 'saeromi';
    try {
      return window.localStorage.getItem('poke-alert-mascot') || 'saeromi';
    } catch {
      return 'saeromi';
    }
  });

  useEffect(() => {
    if (workerApiEnabled && characters.length > 0 &&
        !workerCodexUnlockedIds.includes(selectedMascotId)) {
      // A shared browser may switch between accounts with different unlock progress.
      // Account-backed mode keeps the selected character only in Worker/D1.
      setSelectedMascotId('saeromi');
    }
  }, [characters, selectedMascotId, workerApiEnabled, workerCodexUnlockedIds]);

  const [bubbleIntervalSec, setBubbleIntervalSec] = useState<number>(() => {
    try {
      const saved = window.localStorage.getItem('poke-alert-bubble-interval');
      if (saved !== null) {
        const parsed = Number(saved);
        if ([0, 5, 10, 20, 30, 60].includes(parsed)) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return 10;
  });

  const [showBubble, setShowBubble] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('poke-alert-bubble-hidden') !== '1';
    } catch {
      return true;
    }
  });

  const handleSelectMascot = useCallback(async (id: string) => {
    if (workerApiEnabled) {
      if (!workerAuthenticated || !workerCodexUnlockedIds.includes(id)) {
        throw new Error('character_locked_or_unauthenticated');
      }
      const selection = await saveWorkerCodexSelection(id);
      setSelectedMascotId(selection.selected_character_id);
      setWorkerCodexUnlockedIds(selection.unlocked_character_ids);
      setShowBubble(true);
      return;
    }
    setSelectedMascotId(id);
    setShowBubble(true);
    try {
      window.localStorage.setItem('poke-alert-mascot', id);
      window.localStorage.setItem('poke-alert-bubble-hidden', '0');
    } catch {
      // ignore
    }
  }, [workerAuthenticated, workerCodexUnlockedIds]);

  const handleChangeBubbleInterval = useCallback((sec: number) => {
    setBubbleIntervalSec(sec);
    try {
      window.localStorage.setItem('poke-alert-bubble-interval', String(sec));
    } catch {
      // ignore
    }
  }, []);

  const handleToggleShowBubble = useCallback(() => {
    setShowBubble((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('poke-alert-bubble-hidden', next ? '0' : '1');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem('poke-alert-theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  const authRefreshSequence = useRef(0);

  const refreshAuth = useCallback(async () => {
    const refreshId = ++authRefreshSequence.current;
    if (workerApiEnabled) {
      // Clear account-scoped UI immediately; never show the previous account while
      // a new session is being checked or when the request is offline.
      setWorkerAuthenticated(false);
      setWorkerAccountReady(false);
      setWorkerBookmarks([]);
      setVisitCount(0);
      setWorkerCodexUnlockedIds(['saeromi']);
      setSelectedMascotId('saeromi');
    }
    try {
      if (workerApiEnabled) {
        const session = await getWorkerSession();
        if (refreshId !== authRefreshSequence.current) return;
        setWorkerAuthenticated(session.authenticated);
        const accountReady = session.authenticated && Boolean(session.required_consents_accepted);
        setWorkerAccountReady(accountReady);
        if (accountReady) {
          // Apply first-visit category choices only after this account is authenticated
          // and required consents are accepted. The optional notification consent remains
          // separate; this updates category preferences only, never grants consent.
          try {
            const pendingRaw = window.localStorage.getItem('poke-alert-pending-notification-preferences');
            if (pendingRaw) {
              const pending = JSON.parse(pendingRaw) as Record<string, unknown>;
              const keys = ['product_enabled', 'raffle_enabled', 'tournament_enabled', 'official_event_enabled'] as const;
              if (keys.every((key) => typeof pending[key] === 'boolean')) {
                await updateWorkerPreferences({
                  product_enabled: pending.product_enabled as boolean,
                  raffle_enabled: pending.raffle_enabled as boolean,
                  tournament_enabled: pending.tournament_enabled as boolean,
                  official_event_enabled: pending.official_event_enabled as boolean,
                });
                window.localStorage.removeItem('poke-alert-pending-notification-preferences');
              }
            }
          } catch {
            // Keep the pending selection for a later authenticated retry.
          }
          if (refreshId !== authRefreshSequence.current) return;
          try {
            const bookmarks = await getWorkerBookmarks();
            if (refreshId !== authRefreshSequence.current) return;
            setWorkerBookmarks(bookmarks);
          } catch {
            if (refreshId !== authRefreshSequence.current) return;
            setWorkerBookmarks([]);
          }
          try {
            const progress = await recordWorkerCodexVisit();
            if (refreshId !== authRefreshSequence.current) return;
            setVisitCount(progress.visit_count);
            setWorkerCodexUnlockedIds(progress.unlocked_character_ids);
            setSelectedMascotId(progress.selected_character_id);
          } catch {
            if (refreshId !== authRefreshSequence.current) return;
            setVisitCount(0);
            setWorkerCodexUnlockedIds(['saeromi']);
            setSelectedMascotId('saeromi');
          }
        } else {
          setWorkerBookmarks([]);
          setVisitCount(0);
          setWorkerCodexUnlockedIds(['saeromi']);
          setSelectedMascotId('saeromi');
        }
        setOauthConfigured(true);
        // Worker session intentionally exposes no nickname/profile fields.
        // Do not manufacture a legacy UserProfile from the limited session payload.
        setUser(null);
        return;
      }
      setWorkerAuthenticated(false);
      setWorkerAccountReady(false);
      setWorkerBookmarks([]);
      const resp = await fetch('/api/auth/status', { credentials: 'include' });
      if (!resp.ok) return;
      const data = (await resp.json()) as AuthStatusResponse;
      setOauthConfigured(Boolean(data.oauthConfigured));
      setUser(data.authenticated && data.user ? data.user : null);
    } catch {
      if (workerApiEnabled && refreshId === authRefreshSequence.current) {
        // Fail closed so a stale session never exposes the previous account's data.
        setWorkerAuthenticated(false);
        setWorkerAccountReady(false);
        setWorkerBookmarks([]);
        setVisitCount(0);
        setWorkerCodexUnlockedIds(['saeromi']);
        setSelectedMascotId('saeromi');
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    const loadAll = async () => {
      setLoading(true);
      setLoadError(null);
      try {
        // Character artwork and unlock rules are public catalogue data, not account data.
        // Bundle the catalogue locally; the Worker owns only private account progress.
        const charsData = { characters: CHARACTER_LIST };
        if (workerApiEnabled) {
          const announcements = await getWorkerAnnouncements(50);
          const workerItems: OfficialItem[] = announcements.map((item) => {
            const isProduct = item.kind === 'product';
            const categoryLabel = item.kind === 'raffle' ? '공식 추첨 · 응모 안내'
              : item.kind === 'tournament' ? '공식 카드 대회 안내'
              : item.kind === 'official_event' ? '공식 이벤트 안내'
              : '공식 신상품 안내';
            const publishedDate = /^\d{4}-\d{2}-\d{2}/.test(item.published_at) ? item.published_at.slice(0, 10) : '';
            const releaseDate = item.release_date && /^\d{4}-\d{2}-\d{2}/.test(item.release_date) ? item.release_date.slice(0, 10) : undefined;
            const applicationEnd = item.application_end_at && /^\d{4}-\d{2}-\d{2}/.test(item.application_end_at) ? item.application_end_at.slice(0, 10) : undefined;
            const eventDetails = item.event_details && typeof item.event_details === 'object' ? item.event_details : null;
            const detailLabels = [
              ['schedule', '일정'], ['venue', '장소'],
              ['registration', '참가·신청'], ['fee', '참가비'],
            ] as const;
            const verifiedDetails = detailLabels
              .filter(([key]) => typeof eventDetails?.[key] === 'string' && eventDetails[key]!.trim())
              .map(([key, label]) => `${label}: ${eventDetails![key]}`);
            return {
              id: item.id, kind: isProduct ? 'product' : 'event',
              category: isProduct ? 'official' : item.kind === 'raffle' ? 'raffle' : item.kind === 'tournament' ? 'tournament' : 'official_event',
              title: item.title,
              subtitle: categoryLabel,
              summary: isProduct ? '포켓몬코리아 공식 신상품 안내입니다. 상품 구성과 발매 세부 정보는 원문에서 확인해 주세요.'
                : '포켓몬코리아 공식 일정 안내입니다. 날짜와 참여 조건은 공식 원문에서 확인해 주세요.',
              publishedDate,
              eventDateLabel: releaseDate ? '발매일 ' + releaseDate : applicationEnd ? '응모 마감 ' + applicationEnd : eventDetails?.schedule ? eventDetails.schedule : '공식 공지 확인',
              calendarDate: releaseDate || applicationEnd || parseVerifiedEventCalendarDate(eventDetails?.schedule),
              status: 'info', statusLabel: '공식 안내',
              details: verifiedDetails.length ? verifiedDetails : ['세부 정보는 공식 원문에서 확인해 주세요.'],
              sourceName: '포켓몬코리아 공식', sourceUrl: item.url, characterId: 'saeromi',
            };
          });
          if (!active) return;
          setProducts(workerItems.filter((item) => item.kind === 'product'));
          setEvents(workerItems.filter((item) => item.kind === 'event'));
          setNotices([]);
        } else {
          const newsResp = await fetch('/api/news');
          if (!newsResp.ok) throw new Error('공식 소식 데이터를 불러오지 못했습니다.');
          const newsData = (await newsResp.json()) as { products: OfficialItem[]; events: OfficialItem[]; notices: ServiceNotice[] };
          if (!active) return;
          setProducts(newsData.products); setEvents(newsData.events); setNotices(newsData.notices);
        }
        if (!active) return;
        setCharacters(charsData.characters);
      } catch {
        if (active) setLoadError('공식 소식 데이터를 불러오는 중 문제가 발생했습니다.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadAll();
    void refreshAuth();
    return () => {
      active = false;
    };
  }, [refreshAuth]);

  const handleNavigateTab = useCallback((tab: TabId) => {
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleToggleBookmark = useCallback(async (itemId: string) => {
    if (workerApiEnabled) {
      if (!workerAccountReady) return;
      const isSaved = workerBookmarks.includes(itemId);
      try {
        if (isSaved) await removeWorkerBookmark(itemId);
        else await saveWorkerBookmark(itemId);
        setWorkerBookmarks((current) => isSaved
          ? current.filter((id) => id !== itemId)
          : current.includes(itemId) ? current : [...current, itemId]);
      } catch {
        // Keep the UI unchanged when the server rejects or cannot save the bookmark.
      }
      return;
    }
    try {
      const resp = await fetch('/api/me/bookmarks', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ itemId }),
      });
      if (!resp.ok) return;
      const data = (await resp.json()) as { user?: UserProfile };
      if (data.user) setUser(data.user);
    } catch {
      // ignore transient network failure
    }
  }, [workerAccountReady, workerBookmarks]);

  const allItems = useMemo(() => [...products, ...events], [products, events]);
  const selectedCharacter = selectedItem
    ? characters.find((c) => c.id === selectedItem.characterId)
    : undefined;

  const activeMascot = useMemo(() => {
    const found = characters.find((c) => c.id === selectedMascotId);
    const unlocked = workerApiEnabled
      ? workerCodexUnlockedIds.includes(found?.id ?? '')
      : Boolean(found && (found.isDefaultGuide || visitCount >= found.requiredVisits || user?.unlockedCharacterIds.includes(found.id)));
    if (found && unlocked) return found;
    return characters.find((c) => c.id === 'saeromi') ?? characters[0];
  }, [characters, selectedMascotId, visitCount, user, workerCodexUnlockedIds]);

  return (
    <div className="min-h-screen flex flex-col bg-[#FCFAF7] dark:bg-[#15121C] text-[#241E2E] dark:text-[#F4F0FA] transition-colors">
      {/* Top-right floating mascot speech bubble */}
      {showBubble && activeTab !== 'codex' && activeMascot && (
        <FloatingMascotBubble
          character={activeMascot}
          visitCount={visitCount}
          intervalSeconds={bubbleIntervalSec}
        />
      )}

      {/* Desktop Top Bar (Strict 3-zone contract: wordmark — 5 links — 1 primary action) */}
      <header className="sticky top-0 z-30 bg-[#FCFAF7]/90 dark:bg-[#15121C]/90 backdrop-blur-md border-b border-[#EFEAF5] dark:border-[#262033]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => handleNavigateTab('home')}
            className="font-display text-lg sm:text-xl font-extrabold tracking-tight text-[#D45B82] dark:text-[#F29DB7] whitespace-nowrap shrink-0"
          >
            POKÉ <span className="text-[#2E273A] dark:text-[#F4F0FA]">ALERT</span>
          </button>

          <nav
            className="hidden md:flex items-center gap-7"
            aria-label="주요 메뉴"
          >
            {TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleNavigateTab(tab.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`py-2 text-sm font-semibold whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                    active
                      ? 'text-[#5E3EA3] dark:text-[#C5B0F9] border-[#7C5CBF] dark:border-[#B8A1F5]'
                      : 'text-[#665D75] dark:text-[#B5ABC6] border-transparent hover:text-[#241E2E] dark:hover:text-[#F6F2FA]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label={darkMode ? '라이트 모드로 전환' : '다크 모드로 전환'}
              title={darkMode ? '라이트 모드' : '다크 모드'}
              className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center bg-[#F2ECF9] hover:bg-[#E7DDF4] dark:bg-[#262034] dark:hover:bg-[#332B45] text-[#5E3EA3] dark:text-[#DFD2FB] transition-colors shrink-0"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => handleNavigateTab('settings')}
              className="min-h-[40px] px-4 py-1.5 rounded-xl bg-[#7C5CBF] hover:bg-[#6A4AAE] dark:bg-[#B8A1F5] dark:hover:bg-[#A68CF0] text-white dark:text-[#1D162B] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              {workerApiEnabled ? (workerAuthenticated ? '계정 설정' : '로그인') : user ? user.nickname : '로그인'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 pt-6 sm:pt-10 pb-28 md:pb-16">
        {loading ? (
          <div className="py-24 text-center space-y-3">
            <img
              src="/assets/characters/leafni.png"
              alt="새로미"
              referrerPolicy="no-referrer"
              className="w-16 h-16 object-contain mx-auto animate-soft-float"
            />
            <p className="text-sm text-[#665D75] dark:text-[#B5ABC6]">
              공식 소식을 불러오고 있어요...
            </p>
          </div>
        ) : loadError ? (
          <div className="rounded-3xl bg-white dark:bg-[#1E1A28] p-8 text-center pastel-shadow space-y-3 max-w-md mx-auto my-12">
            <p className="text-base font-bold text-[#241E2E] dark:text-[#F6F2FA]">
              {loadError}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[42px] px-5 rounded-xl bg-[#7C5CBF] text-white text-sm font-semibold"
            >
              다시 시도
            </button>
          </div>
        ) : (
          <>
            {activeTab === 'home' && (
              <HomeTab
                products={products}
                events={events}
                notices={notices}
                characters={characters}
                user={user}
                accountAuthenticated={workerApiEnabled && workerAuthenticated}
                oauthConfigured={oauthConfigured}
                darkMode={darkMode}
                onToggleDark={() => setDarkMode((d) => !d)}
                onNavigateTab={handleNavigateTab}
                onSelectItem={setSelectedItem}
              />
            )}
            {activeTab === 'products' && (
              <ProductsTab
                products={products}
                characters={characters}
                authenticated={workerApiEnabled ? workerAccountReady : Boolean(user)}
                bookmarks={workerApiEnabled ? workerBookmarks : user?.bookmarks ?? []}
                onSelectItem={setSelectedItem}
              />
            )}
            {activeTab === 'events' && (
              <EventsTab
                events={events}
                characters={characters}
                onSelectItem={setSelectedItem}
              />
            )}
            {activeTab === 'codex' && (
              <CodexTab
                characters={characters}
                user={user}
                visitCount={visitCount}
                selectedMascotId={selectedMascotId}
                unlockedCharacterIds={workerCodexUnlockedIds}
                serverAuthoritative={workerApiEnabled}
                onSelectMascot={handleSelectMascot}
              />
            )}
            {activeTab === 'settings' && (
              workerApiEnabled ? (
                <WorkerAccountSettings onSessionChanged={() => void refreshAuth()} onOpenLegal={(doc) => setLegalDoc(doc)} />
              ) : (
                <SettingsTab
                  user={user}
                  oauthConfigured={oauthConfigured}
                  darkMode={darkMode}
                  bubbleIntervalSec={bubbleIntervalSec}
                  showBubble={showBubble}
                  allItems={allItems}
                  onToggleDark={() => setDarkMode((d) => !d)}
                  onChangeBubbleInterval={handleChangeBubbleInterval}
                  onToggleShowBubble={handleToggleShowBubble}
                  onRefreshAuth={refreshAuth}
                  onUserUpdated={setUser}
                  onUserCleared={() => setUser(null)}
                  onOpenLegal={setLegalDoc}
                  onSelectItem={setSelectedItem}
                  onOpenGuide={() => setGuideOpen(true)}
                />
              )
            )}
          </>
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="hidden md:block border-t border-[#EFEAF5] dark:border-[#262033] py-8 px-6 text-xs text-[#736983] dark:text-[#9F95B2]">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <p>
            © 2026 POKÉ ALERT · 비공식 포켓몬 카드 정보 알림 서비스 (공식 출처 기준 안내)
          </p>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => setLegalDoc('terms')}
              className="hover:text-[#7C5CBF] dark:hover:text-[#B8A1F5]"
            >
              이용약관
            </button>
            <button
              type="button"
              onClick={() => setLegalDoc('privacy')}
              className="hover:text-[#7C5CBF] dark:hover:text-[#B8A1F5]"
            >
              개인정보 처리
            </button>
            <a
              href="https://pokemoncard.co.kr/"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[#7C5CBF] dark:hover:text-[#B8A1F5]"
            >
              포켓몬코리아 공식
            </a>
          </div>
        </div>
      </footer>

      {/* Mobile Fixed Bottom Tab Bar (5 tabs, compact 60px + safe area to respect 15% cap) */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/92 dark:bg-[#191523]/94 backdrop-blur-md border-t border-[#ECE6F3] dark:border-[#2A2438] pb-safe"
        aria-label="하단 탭 메뉴"
      >
        <div className="grid grid-cols-5 items-center h-[60px]">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleNavigateTab(tab.id)}
                aria-current={active ? 'page' : undefined}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  active
                    ? 'text-[#D45B82] dark:text-[#F29DB7]'
                    : 'text-[#736983] dark:text-[#9F95B2]'
                }`}
              >
                <Icon className="w-5 h-5" strokeWidth={active ? 2.4 : 1.9} />
                <span className={`text-[11px] leading-none ${active ? 'font-bold' : 'font-medium'}`}>
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modals */}
      <ItemDetailModal
        item={selectedItem}
        character={selectedCharacter}
        authenticated={workerApiEnabled ? workerAccountReady : Boolean(user)}
        bookmarked={selectedItem ? (workerApiEnabled ? workerBookmarks.includes(selectedItem.id) : Boolean(user?.bookmarks.includes(selectedItem.id))) : false}
        onToggleBookmark={(id) => void handleToggleBookmark(id)}
        onRequireLogin={() => {
          setSelectedItem(null);
          handleNavigateTab('settings');
        }}
        onClose={() => setSelectedItem(null)}
      />

      <LegalModal doc={legalDoc} onClose={() => setLegalDoc(null)} />
      <WelcomeGuideModal open={guideOpen} onComplete={handleCloseGuide} />
    </div>
  );
}
