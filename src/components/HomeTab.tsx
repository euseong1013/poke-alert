import { ArrowRight, Bell, CalendarDays, ChevronRight, ExternalLink, Moon, Sun } from 'lucide-react';
import { formatKoreanDate } from '../lib/safeUrl.ts';
import type { CharacterEntry, OfficialItem, ServiceNotice, TabId, UserProfile } from '../types.ts';

interface HomeTabProps {
  products: OfficialItem[];
  events: OfficialItem[];
  notices: ServiceNotice[];
  characters: CharacterEntry[];
  user: UserProfile | null;
  accountAuthenticated?: boolean;
  oauthConfigured: boolean;
  darkMode: boolean;
  onToggleDark: () => void;
  onNavigateTab: (tab: TabId) => void;
  onSelectItem: (item: OfficialItem) => void;
}

export function HomeTab({
  products,
  events,
  notices,
  characters,
  user,
  accountAuthenticated = false,
  oauthConfigured,
  darkMode,
  onToggleDark,
  onNavigateTab,
  onSelectItem,
}: HomeTabProps) {
  const saeromi = characters.find((c) => c.id === 'saeromi');
  const isLoggedIn = Boolean(user) || accountAuthenticated;
  const latestProduct = products[0];
  const nextEvent = events.find((e) => e.status === 'active') ?? events[0];
  const findChar = (id: string) => characters.find((c) => c.id === id);

  return (
    <div className="space-y-10 sm:space-y-14">
      {/* Hero Section */}
      <section className="rounded-[28px] bg-gradient-to-br from-[#F7F1FC] via-[#FFF9F6] to-[#FCEEF3] dark:from-[#241E32] dark:via-[#1E1A28] dark:to-[#291E29] p-6 sm:p-10 lg:p-12 pastel-shadow">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          <div className="lg:col-span-6 space-y-5 order-2 lg:order-1">
            <h1 className="text-[clamp(1.65rem,3.4vw,2.85rem)] leading-[1.26] text-[#241E2E] dark:text-[#F6F2FA] break-keep">
              <span className="block">포켓몬 카드 신상품부터</span>
              <span className="block sm:whitespace-nowrap">대회·공식 이벤트까지 챙겨요</span>
            </h1>

            <p className="text-[15px] sm:text-base leading-relaxed text-[#574E66] dark:text-[#C5BCD6] max-w-xl">
              POKÉ ALERT는 포켓몬코리아 공식 사이트의 카드 신상품 출시, 추첨·응모, 카드 대회와 공식 이벤트 소식을 모아
              카카오톡과 웹 알림으로 안내하는 다인용 알림 서비스입니다.
            </p>

            {/* Primary CTA row */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
              {isLoggedIn ? (
                <button
                  type="button"
                  onClick={() => onNavigateTab('settings')}
                  className="min-h-[48px] px-6 py-3 rounded-2xl bg-[#7C5CBF] hover:bg-[#6A4AAE] dark:bg-[#B8A1F5] dark:hover:bg-[#A68CF0] text-white dark:text-[#1D162B] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                >
                  {user?.nickname ? user.nickname + '님 마이페이지' : '내 계정 설정'}
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigateTab('settings')}
                  className="min-h-[48px] px-6 py-3 rounded-2xl bg-[#FEE500] hover:bg-[#F5DC00] text-[#191919] text-sm font-semibold inline-flex items-center justify-center gap-2.5 transition-colors whitespace-nowrap"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M12 3C6.48 3 2 6.58 2 11c0 2.86 1.88 5.37 4.71 6.78l-.96 3.56c-.08.31.26.55.53.37l4.23-2.81c.48.07.98.1 1.49.1 5.52 0 10-3.58 10-8s-4.48-8-10-8z" />
                  </svg>
                  카카오 계정으로 시작하기
                </button>
              )}

              <button
                type="button"
                onClick={() => onNavigateTab('products')}
                className="min-h-[48px] px-6 py-3 rounded-2xl bg-white/85 hover:bg-white dark:bg-[#2A2338] dark:hover:bg-[#352D46] text-[#3B304F] dark:text-[#EAE3F7] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
              >
                신제품 소식 보기
                <ChevronRight className="w-4 h-4 shrink-0" />
              </button>
            </div>

            <p className="text-xs text-[#6E647E] dark:text-[#A99EBE]">
              {isLoggedIn
                ? '로그인 상태가 유지되고 있어요 · 설정 탭에서 알림 항목을 바꿀 수 있습니다.'
                : oauthConfigured
                  ? '카카오 계정으로 로그인해 나만의 알림 설정을 관리할 수 있습니다.'
                  : '미리보기 모드: 신제품·이벤트·도감은 바로 볼 수 있으며, 카카오 로그인은 운영 키 등록 후 활성화됩니다.'}
            </p>
          </div>

          {/* Full POKÉ ALERT Logo Illustration sharpened at crisp scale */}
          <div className="lg:col-span-6 order-1 lg:order-2">
            <div className="rounded-3xl bg-[#FBF9FD] dark:bg-[#231D30] p-4 sm:p-5 pastel-shadow">
              <div className="rounded-2xl bg-[#FBF9FD] p-3 flex items-center justify-center">
                <img
                  src="/assets/characters/poke_alert_hero_crisp.png"
                  alt="POKÉ ALERT 공식 로고 및 친구들 일러스트"
                  referrerPolicy="no-referrer"
                  className="w-full max-w-[330px] mx-auto h-auto rounded-xl object-contain"
                />
              </div>

              {/* Compact codex link row (live speech lives in top-right floating bubble) */}
              {saeromi && (
                <div className="mt-4 pt-3.5 border-t border-[#ECE6F3] dark:border-[#342C45] flex items-center justify-between gap-3">
                  <p className="text-xs sm:text-sm text-[#574E66] dark:text-[#D9D0EA] min-w-0 truncate">
                    기본 안내 캐릭터 <span className="text-[#7C5CBF] dark:text-[#B8A1F5] font-semibold">{saeromi.name}</span>와 8명의 친구들
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('codex')}
                    className="min-h-[38px] px-3.5 rounded-xl bg-[#F2ECF9] hover:bg-[#E7DDF4] dark:bg-[#312944] dark:hover:bg-[#3D3354] text-[#5E3EA3] dark:text-[#E2D6FA] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
                  >
                    도감 보기
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Latest Verified Highlights (2 balanced columns) */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {latestProduct && (
          <button
            type="button"
            onClick={() => onSelectItem(latestProduct)}
            className="text-left rounded-3xl bg-white dark:bg-[#1E1A28] p-6 pastel-shadow hover:-translate-y-0.5 transition-transform flex flex-col justify-between gap-4"
          >
            <div className="flex items-start justify-between gap-4 w-full">
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#D45B82] dark:text-[#F29DB7] flex items-center gap-1.5">
                  <span>최신 신제품</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{formatKoreanDate(latestProduct.publishedDate)}</span>
                </p>
                <h2 className="mt-2 text-lg sm:text-xl font-bold leading-snug text-[#241E2E] dark:text-[#F6F2FA]">
                  {latestProduct.title}
                </h2>
                <p className="mt-1.5 text-sm text-[#665D75] dark:text-[#B5ABC6] line-clamp-2">
                  {latestProduct.summary}
                </p>
              </div>
              {findChar(latestProduct.characterId) && (
                <img
                  src={findChar(latestProduct.characterId)!.image}
                  alt={findChar(latestProduct.characterId)!.name}
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 sm:w-20 sm:h-20 object-contain shrink-0"
                />
              )}
            </div>
            <div className="w-full flex items-center justify-between pt-3 border-t border-[#F0EAF6] dark:border-[#2C2538] text-xs font-semibold text-[#7C5CBF] dark:text-[#B8A1F5]">
              <span>{latestProduct.eventDateLabel}</span>
              <span className="inline-flex items-center gap-1">
                자세히 <ChevronRight className="w-3.5 h-3.5" />
              </span>
            </div>
          </button>
        )}

        {nextEvent && (
          <button
            type="button"
            onClick={() => onNavigateTab('events')}
            className="text-left rounded-3xl bg-white dark:bg-[#1E1A28] p-6 pastel-shadow hover:-translate-y-0.5 transition-transform flex flex-col justify-between gap-4"
          >
            <div className="flex items-start justify-between gap-4 w-full">
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#7C5CBF] dark:text-[#B8A1F5] flex items-center gap-1.5">
                  <span>주요 공식 일정</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{nextEvent.eventDateLabel}</span>
                </p>
                <h2 className="mt-2 text-lg sm:text-xl font-bold leading-snug text-[#241E2E] dark:text-[#F6F2FA]">
                  {nextEvent.title}
                </h2>
                <p className="mt-1.5 text-sm text-[#665D75] dark:text-[#B5ABC6] line-clamp-2">
                  {nextEvent.summary}
                </p>
              </div>
              {findChar(nextEvent.characterId) && (
                <img
                  src={findChar(nextEvent.characterId)!.image}
                  alt={findChar(nextEvent.characterId)!.name}
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 sm:w-20 sm:h-20 object-contain shrink-0"
                />
              )}
            </div>
            <div className="w-full flex items-center justify-between pt-3 border-t border-[#F0EAF6] dark:border-[#2C2538] text-xs font-semibold text-[#7C5CBF] dark:text-[#B8A1F5]">
              <span>{nextEvent.sourceName}</span>
              <span className="inline-flex items-center gap-1">
                일정표 보기 <ChevronRight className="w-3.5 h-3.5" />
              </span>
            </div>
          </button>
        )}
      </section>

      {/* Core Features & How to Use (Asymmetric editorial flow) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-5 space-y-3">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#241E2E] dark:text-[#F6F2FA] text-balance">
            복잡하지 않게, 꼭 필요한 카드 소식만
          </h2>
          <p className="text-sm sm:text-[15px] leading-relaxed text-[#665D75] dark:text-[#B5ABC6]">
            가입부터 알림 수신까지 3단계로 간단하게 이용할 수 있도록 설계했습니다. 확인되지 않은
            루머 대신 공식 출처가 있는 공지만 정리합니다.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={onToggleDark}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#F2ECF9] hover:bg-[#E7DDF4] dark:bg-[#252031] dark:hover:bg-[#312A40] text-[#4C357D] dark:text-[#DDD1F8] text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              {darkMode ? '라이트 모드로 보기' : '다크 모드로 보기'}
            </button>
          </div>
        </div>

        <div className="lg:col-span-7 divide-y divide-[#ECE6F3] dark:divide-[#2A2438] rounded-3xl bg-white dark:bg-[#1E1A28] pastel-shadow px-6 py-2">
          <div className="py-5 flex items-start gap-4">
            <span className="font-display text-sm font-bold text-[#7C5CBF] dark:text-[#B8A1F5] tabular-nums pt-0.5 shrink-0">
              01
            </span>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-[#241E2E] dark:text-[#F6F2FA]">
                카카오 계정 로그인 및 필수·선택 동의 구분
              </h3>
              <p className="mt-1 text-sm text-[#665D75] dark:text-[#B5ABC6] leading-relaxed">
                이용약관과 개인정보 처리 동의는 필수로, 신상품·추첨·대회·공식 이벤트 알림 수신은 선택으로
                분리해 안전하게 가입할 수 있습니다.
              </p>
            </div>
          </div>
          <div className="py-5 flex items-start gap-4">
            <span className="font-display text-sm font-bold text-[#7C5CBF] dark:text-[#B8A1F5] tabular-nums pt-0.5 shrink-0">
              02
            </span>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-[#241E2E] dark:text-[#F6F2FA]">
                나만의 알림 항목과 야간 방해 금지 시간 설정
              </h3>
              <p className="mt-1 text-sm text-[#665D75] dark:text-[#B5ABC6] leading-relaxed">
                신상품 출시, 추첨·응모, 카드 대회, 공식 이벤트 알림을 각각 켜고 끌 수 있으며 계정별 알림 기록은
                서로 완전히 분리됩니다.
              </p>
            </div>
          </div>
          <div className="py-5 flex items-start gap-4">
            <span className="font-display text-sm font-bold text-[#7C5CBF] dark:text-[#B8A1F5] tabular-nums pt-0.5 shrink-0">
              03
            </span>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-[#241E2E] dark:text-[#F6F2FA]">
                공식 출처 확인 및 도감 친구들과 함께하기
              </h3>
              <p className="mt-1 text-sm text-[#665D75] dark:text-[#B5ABC6] leading-relaxed">
                신제품·이벤트 탭의 모든 카드는 포켓몬코리아 공식 사이트로 연결되며, 기본 안내
                캐릭터 새로미와 8명의 친구들을 도감에서 만날 수 있습니다.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Quick Category Jump Row */}
      <section className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <button
          type="button"
          onClick={() => onNavigateTab('events')}
          className="text-left rounded-3xl bg-[#FCEEF3] dark:bg-[#2C1F2A] p-6 flex items-center justify-between gap-4 hover:-translate-y-0.5 transition-transform"
        >
          <div className="space-y-1.5 min-w-0">
            <p className="text-xs font-medium text-[#B9466E] dark:text-[#F29DB7] flex items-center gap-1.5">
              <CalendarDays className="w-3.5 h-3.5" />
              추첨 · 응모 달력
            </p>
            <h3 className="text-lg font-bold text-[#241E2E] dark:text-[#F6F2FA]">
              공식 발표 일정 한눈에 보기
            </h3>
          </div>
          <img
            src="/assets/characters/dallyeoknyang.png"
            alt="달력냥"
            referrerPolicy="no-referrer"
            className="w-16 h-16 object-contain shrink-0"
          />
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('settings')}
          className="text-left rounded-3xl bg-[#F2ECF9] dark:bg-[#262034] p-6 flex items-center justify-between gap-4 hover:-translate-y-0.5 transition-transform"
        >
          <div className="space-y-1.5 min-w-0">
            <p className="text-xs font-medium text-[#6B4BAE] dark:text-[#C4B0F8] flex items-center gap-1.5">
              <Bell className="w-3.5 h-3.5" />
              마이페이지 · 알림 관리
            </p>
            <h3 className="text-lg font-bold text-[#241E2E] dark:text-[#F6F2FA]">
              수신 동의와 알림 설정 열기
            </h3>
          </div>
          <img
            src="/assets/characters/beongaering.png"
            alt="번개링"
            referrerPolicy="no-referrer"
            className="w-16 h-16 object-contain shrink-0"
          />
        </button>
      </section>

      {/* Recent Updates & Notices */}
      <section className="space-y-4">
        <div className="flex items-end justify-between gap-4">
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#241E2E] dark:text-[#F6F2FA]">
            최근 업데이트 및 공지
          </h2>
          <a
            href="https://pokemoncard.co.kr/"
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs font-semibold text-[#7C5CBF] dark:text-[#B8A1F5] inline-flex items-center gap-1 hover:underline whitespace-nowrap"
          >
            포켓몬코리아 공식 소식
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        <div className="rounded-3xl bg-white dark:bg-[#1E1A28] pastel-shadow divide-y divide-[#EFEAF5] dark:divide-[#2A2438]">
          {notices.map((notice) => (
            <div key={notice.id} className="p-5 sm:p-6">
              <p className="text-xs text-[#736983] dark:text-[#A49AAF] flex items-center gap-1.5">
                <span className="font-medium text-[#7C5CBF] dark:text-[#B8A1F5]">{notice.tag}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{notice.date}</span>
              </p>
              <h3 className="mt-1.5 text-base font-bold text-[#241E2E] dark:text-[#F6F2FA]">
                {notice.title}
              </h3>
              <p className="mt-1 text-sm leading-relaxed text-[#665D75] dark:text-[#B5ABC6]">
                {notice.body}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
