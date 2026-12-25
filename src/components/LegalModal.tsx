import { X } from 'lucide-react';
import { useEffect } from 'react';

export type LegalDocType = 'terms' | 'privacy' | 'marketing' | null;

interface LegalModalProps {
  doc: LegalDocType;
  onClose: () => void;
}

const DOC_CONTENT: Record<
  Exclude<LegalDocType, null>,
  { title: string; updatedAt: string; sections: { heading: string; body: string }[] }
> = {
  terms: {
    title: '서비스 이용약관 (필수)',
    updatedAt: '2026.12.25 초안 · 정식 운영 전 보호자 및 법률 검토 필요',
    sections: [
      {
        heading: '1. 서비스 목적',
        body: 'POKÉ ALERT는 포켓몬코리아 공식 사이트에 게시된 포켓몬 카드 게임 신상품 및 추첨·응모 소식을 확인하도록 돕는 비공식 안내 서비스입니다. 포켓몬 및 관련 권리자와 제휴하거나 공식 운영하는 서비스가 아닙니다.',
      },
      {
        heading: '2. 정보의 정확성 및 면책',
        body: '안내 대상은 공식 카드 신상품 및 추첨·응모 공지로 한정합니다. 정보 반영이 늦거나 누락될 수 있으며, 발매일·응모 조건·구매 제한은 변경될 수 있습니다. 신청 및 구매 전 반드시 공식 원문을 확인해 주세요.',
      },
      {
        heading: '3. 계정 관리 및 해지',
        body: '계정 기능은 카카오 OAuth 인증을 사용합니다. 카카오 로그인은 본인 계정 식별을 위한 인증이며 카카오톡 메시지 발송을 뜻하지 않습니다. 미성년자 이용 및 법정대리인 동의 절차는 정식 공개 전에 별도 검토·구현되어야 하며, 현재 문서는 테스트용 초안입니다.',
      },
    ],
  },
  privacy: {
    title: '개인정보 수집 및 이용 안내 (필수)',
    updatedAt: '2026.12.25 초안 · 정식 운영 전 보호자 및 법률 검토 필요',
    sections: [
      {
        heading: '1. 수집 항목 및 이용 목적',
        body: '카카오 로그인에서 제공되는 계정 식별값, 서비스 내부 계정 ID, 동의 기록, 알림 설정, 관심 저장 목록, 도감 방문 날짜, 로그인 세션의 해시값을 처리합니다. 사용자의 닉네임과 프로필 이미지는 현재 Worker 계정 API에서 수집하지 않습니다. 사용자가 웹 푸시를 직접 켜면 푸시 구독 정보가 추가로 저장되며, 구독 비밀값은 서버에서 암호화해 보관하도록 설계되어 있습니다.',
      },
      {
        heading: '2. 보관 분리 및 제3자 제공 금지',
        body: '카카오 인증은 로그인에 사용하고, 서비스 데이터는 Cloudflare 서버 및 D1 데이터베이스에서 처리하도록 설계되어 있습니다. 웹 푸시를 사용하면 브라우저·푸시 서비스 제공자가 알림 전달 과정에 관여할 수 있습니다. 인증 세션은 보안 쿠키로 관리하며 세션 원문은 데이터베이스에 해시 형태로 저장합니다. 실제 제3자 처리·위탁 범위는 정식 운영 전 확정해 공개해야 합니다.',
      },
      {
        heading: '3. 보유 기간 및 파기',
        body: '계정 삭제 요청 시 활성 데이터베이스의 계정 관련 행은 연결 관계에 따라 삭제하도록 설계되어 있습니다. 백업·운영 로그의 보유 기간과 파기 절차는 아직 확정되지 않았으므로 정식 운영 전에 별도 정책을 마련해야 합니다.',
      },
    ],
  },
  marketing: {
    title: '신상품·추첨 알림 수신 동의 (선택)',
    updatedAt: '2026.12.25 초안 · 정식 운영 전 보호자 및 법률 검토 필요',
    sections: [
      {
        heading: '1. 알림 내용',
        body: '포켓몬 카드 게임 신상품 및 공식 추첨·응모 공지를 웹 푸시로 전달할 수 있습니다. 카카오 로그인은 카카오톡 메시지 발송 기능이 아닙니다.',
      },
      {
        heading: '2. 동의 거부 및 철회',
        body: '선택 동의는 거부해도 공개 홈페이지의 정보 열람은 가능합니다. 웹 푸시는 선택 동의와 브라우저 권한을 모두 허용한 경우에만 등록할 수 있습니다. 설정에서 동의를 철회하면 서버 구독을 중지하고 기기 구독 해제를 요청합니다.',
      },
    ],
  },
};

export function LegalModal({ doc, onClose }: LegalModalProps) {
  useEffect(() => {
    if (!doc) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doc, onClose]);

  if (!doc) return null;
  const content = DOC_CONTENT[doc];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#181224]/50 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="legal-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#1E1A28] text-[#241E2E] dark:text-[#F4F0FA] pastel-shadow p-6 sm:p-7 max-h-[85vh] overflow-y-auto animate-gentle-pop"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs text-[#7C5CBF] dark:text-[#B8A1F5] tabular-nums">
              {content.updatedAt}
            </p>
            <h2 id="legal-modal-title" className="mt-1 text-xl font-bold tracking-tight">
              {content.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="약관 창 닫기"
            className="min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center text-[#665D75] dark:text-[#B5ABC6] hover:bg-[#F2ECF9] dark:hover:bg-[#2C253A] transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-5 space-y-4 text-sm leading-relaxed text-[#453C54] dark:text-[#CFC6DF]">
          {content.sections.map((section) => (
            <div key={section.heading}>
              <h3 className="font-semibold text-[#241E2E] dark:text-[#F4F0FA]">
                {section.heading}
              </h3>
              <p className="mt-1">{section.body}</p>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-6 w-full min-h-[46px] rounded-2xl bg-[#7C5CBF] hover:bg-[#6A4AAE] dark:bg-[#B8A1F5] dark:hover:bg-[#A68CF0] text-white dark:text-[#1D162B] text-sm font-semibold transition-colors"
        >
          확인했어요
        </button>
      </div>
    </div>
  );
}
