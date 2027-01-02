import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useState } from 'react';

export interface WelcomeGuideNotificationPreferences {
  product_enabled: boolean;
  raffle_enabled: boolean;
  tournament_enabled: boolean;
  official_event_enabled: boolean;
}

interface WelcomeGuideModalProps {
  open: boolean;
  onComplete: (preferences?: WelcomeGuideNotificationPreferences) => void;
}

const GUIDE_STEPS = [
  {
    title: 'POKÉ ALERT에 오신 걸 환영해요!',
    body: '포켓몬코리아 공식 사이트에 올라오는 카드 신상품, 추첨·응모, 카드 대회와 공식 이벤트 소식을 모아 쉽고 빠르게 확인하는 홈페이지예요.',
    hint: '기본 안내 캐릭터 새로미와 함께 하나씩 살펴볼까요?',
    bgLight: '#ECF7EE',
    bgDark: '#1E2C22',
    images: [{ src: '/assets/characters/leafni.png', alt: '새로미' }],
  },
  {
    title: '신제품과 이벤트 일정을 한눈에!',
    body: '신제품 탭에서는 확장팩·덱 세트·굿즈 정보를 검색하고, 이벤트 탭에서는 추첨·카드 대회·공식 이벤트 일정을 확인할 수 있어요.',
    hint: '확인되지 않은 일정은 임의로 넣지 않고 공식 출처 링크로 연결해요.',
    bgLight: '#FCEEF3',
    bgDark: '#2E1F2A',
    images: [
      { src: '/assets/characters/newspi.png', alt: '하얀 고양이' },
      { src: '/assets/characters/dallyeoknyang.png', alt: '하얀 토끼' },
    ],
  },
  {
    title: '방문할수록 새 친구들이 합류해요',
    body: '오늘처럼 홈페이지에 방문하면 도감에서 친구들이 차례로 해금돼요! 해금된 친구를 클릭하면 오른쪽 위 안내 캐릭터가 바로 바뀌고 말투도 달라져요.',
    hint: '2회부터 11회 방문까지 총 9명의 친구를 모두 만나 보세요.',
    bgLight: '#F2ECF9',
    bgDark: '#251E33',
    images: [
      { src: '/assets/characters/shadow_smile.png', alt: '검은 몬스터' },
      { src: '/assets/characters/brown_smile.png', alt: '갈색 둥근이' },
      { src: '/assets/characters/draki.png', alt: '보라 드래곤' },
    ],
  },
  {
    title: '설정에서 나에게 딱 맞게 조정해요',
    body: '카카오 로그인으로 개인 알림과 동의 기록을 관리하고, 다크 모드 전환과 캐릭터 말풍선 변경 간격까지 자유롭게 바꿀 수 있어요.',
    hint: '이 안내는 처음 한 번만 열리며, 설정 탭의 「다시 안내 보기」에서 언제든 다시 볼 수 있어요.',
    bgLight: '#FFF8E3',
    bgDark: '#2B251A',
    images: [
      { src: '/assets/characters/beongaering.png', alt: '노란 번개' },
      { src: '/assets/characters/rock_smile.png', alt: '회색 찡그리' },
    ],
  },
  {
    title: '어떤 소식을 받아볼까요?',
    body: '관심 있는 소식을 선택해 주세요. 선택 내용은 로그인 후 해당 계정의 알림 설정에 저장돼요.',
    hint: '선택 알림 수신 동의와 브라우저 알림 권한은 별도로 확인하며, 지금 선택만으로 알림이 발송되지는 않아요.',
    bgLight: '#F2ECF9',
    bgDark: '#251E33',
    images: [],
  },
];

export function WelcomeGuideModal({ open, onComplete }: WelcomeGuideModalProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [preferences, setPreferences] = useState<WelcomeGuideNotificationPreferences>({
    product_enabled: true,
    raffle_enabled: true,
    tournament_enabled: false,
    official_event_enabled: false,
  });

  useEffect(() => {
    if (open) setStepIndex(0);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setStepIndex(GUIDE_STEPS.length - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onComplete]);

  if (!open) return null;

  const step = GUIDE_STEPS[stepIndex];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === GUIDE_STEPS.length - 1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#181224]/55 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-guide-title"
      onClick={() => setStepIndex(GUIDE_STEPS.length - 1)}
    >
      <div
        className="w-full max-w-md rounded-[32px] bg-white dark:bg-[#1E1A28] text-[#241E2E] dark:text-[#F4F0FA] pastel-shadow p-6 sm:p-7 animate-gentle-pop relative"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-semibold text-[#7C5CBF] dark:text-[#B8A1F5] tabular-nums">
            이용 안내 · {stepIndex + 1} / {GUIDE_STEPS.length}
          </span>
          <button
            type="button"
            onClick={() => setStepIndex(GUIDE_STEPS.length - 1)}
            aria-label="안내 닫기"
            className="min-w-[38px] min-h-[38px] rounded-full flex items-center justify-center text-[#736983] dark:text-[#B5ABC6] hover:bg-[#F2ECF9] dark:hover:bg-[#2C253A] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Character illustration area */}
        <div
          className="mt-4 rounded-3xl py-7 px-4 flex items-center justify-center gap-3 sm:gap-4"
          style={{ backgroundColor: step.bgLight }}
        >
          {step.images.map((img, i) => (
            <img
              key={img.src}
              src={img.src}
              alt={img.alt}
              referrerPolicy="no-referrer"
              className={`${
                step.images.length === 1
                  ? 'w-28 h-28'
                  : step.images.length === 2
                    ? 'w-24 h-24'
                    : 'w-20 h-20'
              } object-contain ${i % 2 === 0 ? 'animate-soft-float' : 'animate-soft-float-delay'}`}
            />
          ))}
        </div>

        <div className="mt-5 text-center space-y-2">
          <h2
            id="welcome-guide-title"
            className="text-xl sm:text-2xl leading-snug text-[#241E2E] dark:text-[#F6F2FA] text-balance"
          >
            {step.title}
          </h2>
          <p className="text-sm leading-relaxed text-[#574E66] dark:text-[#CFC6DF]">
            {step.body}
          </p>
          <p className="text-xs text-[#7B718B] dark:text-[#ABA1BD] pt-1">{step.hint}</p>
        </div>

        {isLast && (
          <fieldset className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-2 text-left">
            <legend className="sr-only">받고 싶은 소식 선택</legend>
            {([
              ['product_enabled', '카드 신상품 소식'],
              ['raffle_enabled', '카드 추첨·응모 소식'],
              ['tournament_enabled', '포켓몬 카드 대회 소식'],
              ['official_event_enabled', '포켓몬 공식 이벤트 소식'],
            ] as const).map(([key, label]) => (
              <label
                key={key}
                className="flex min-h-[48px] items-center gap-3 rounded-2xl border border-[#E8E0F1] dark:border-[#40364F] bg-[#FCFAFF] dark:bg-[#292333] px-3 py-2 text-sm font-medium"
              >
                <input
                  type="checkbox"
                  checked={preferences[key]}
                  onChange={(event) => setPreferences((current) => ({
                    ...current,
                    [key]: event.target.checked,
                  }))}
                  className="h-5 w-5 accent-[#7C5CBF]"
                />
                <span>{label}</span>
              </label>
            ))}
          </fieldset>
        )}

        {/* Step dots */}
        <div className="mt-5 flex items-center justify-center gap-1.5" aria-hidden="true">
          {GUIDE_STEPS.map((_, idx) => (
            <span
              key={idx}
              className={`h-2 rounded-full transition-all ${
                idx === stepIndex
                  ? 'w-6 bg-[#7C5CBF] dark:bg-[#B8A1F5]'
                  : 'w-2 bg-[#DED6EA] dark:bg-[#3A324B]'
              }`}
            />
          ))}
        </div>

        {/* Controls */}
        <div className="mt-6 flex items-center gap-2.5">
          {isFirst ? (
            <button
              type="button"
              onClick={() => setStepIndex(GUIDE_STEPS.length - 1)}
              className="min-h-[46px] px-4 rounded-2xl bg-[#F2ECF9] hover:bg-[#E7DDF4] dark:bg-[#2B2439] dark:hover:bg-[#362E48] text-[#5E3EA3] dark:text-[#E2D6FA] text-xs font-semibold whitespace-nowrap transition-colors"
            >
              건너뛰기
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
              className="min-h-[46px] px-4 rounded-2xl bg-[#F2ECF9] hover:bg-[#E7DDF4] dark:bg-[#2B2439] dark:hover:bg-[#362E48] text-[#5E3EA3] dark:text-[#E2D6FA] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
              이전
            </button>
          )}

          {isLast ? (
            <button
              type="button"
              onClick={() => onComplete(preferences)}
              className="flex-1 min-h-[46px] px-5 rounded-2xl bg-[#7C5CBF] hover:bg-[#6A4AAE] dark:bg-[#B8A1F5] dark:hover:bg-[#A68CF0] text-white dark:text-[#1D162B] text-sm font-semibold transition-colors"
            >
              선택 저장하고 시작하기
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setStepIndex((i) => Math.min(GUIDE_STEPS.length - 1, i + 1))}
              className="flex-1 min-h-[46px] px-5 rounded-2xl bg-[#7C5CBF] hover:bg-[#6A4AAE] dark:bg-[#B8A1F5] dark:hover:bg-[#A68CF0] text-white dark:text-[#1D162B] text-sm font-semibold inline-flex items-center justify-center gap-1 transition-colors"
            >
              다음
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
