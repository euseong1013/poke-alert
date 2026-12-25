import { Bookmark, BookmarkCheck, ExternalLink, X } from 'lucide-react';
import { useEffect } from 'react';
import { formatKoreanDate, getSafeExternalUrl } from '../lib/safeUrl.ts';
import type { CharacterEntry, OfficialItem } from '../types.ts';

interface ItemDetailModalProps {
  item: OfficialItem | null;
  character?: CharacterEntry;
  authenticated: boolean;
  bookmarked: boolean;
  onToggleBookmark: (itemId: string) => void;
  onRequireLogin: () => void;
  onClose: () => void;
}

export function ItemDetailModal({
  item,
  character,
  authenticated,
  bookmarked,
  onToggleBookmark,
  onRequireLogin,
  onClose,
}: ItemDetailModalProps) {
  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [item, onClose]);

  if (!item) return null;

  const safeHref = getSafeExternalUrl(item.sourceUrl);
  const categoryLabel =
    item.category === 'expansion'
      ? '확장팩'
      : item.category === 'deck'
        ? '덱·세트'
        : item.category === 'goods'
          ? '주변용품'
          : item.category === 'raffle'
            ? '추첨·응모'
            : item.category === 'tournament'
              ? '공식 대회'
              : '매장·행사';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#181224]/50 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="item-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#1E1A28] text-[#241E2E] dark:text-[#F4F0FA] pastel-shadow p-6 sm:p-7 max-h-[88vh] overflow-y-auto animate-gentle-pop"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile grab handle */}
        <div className="sm:hidden w-10 h-1 rounded-full bg-[#DED6EA] dark:bg-[#3A324B] mx-auto mb-4" />

        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#7C5CBF] dark:text-[#B8A1F5] flex flex-wrap items-center gap-1.5">
              <span>{categoryLabel}</span>
              <span aria-hidden="true">·</span>
              <span>{item.statusLabel}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">공지 {formatKoreanDate(item.publishedDate)}</span>
            </p>
            <h2
              id="item-modal-title"
              className="mt-2 text-xl sm:text-2xl font-bold leading-snug tracking-tight text-balance"
            >
              {item.title}
            </h2>
            <p className="mt-1 text-sm text-[#665D75] dark:text-[#B5ABC6]">{item.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="상세 창 닫기"
            className="min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center text-[#665D75] dark:text-[#B5ABC6] hover:bg-[#F2ECF9] dark:hover:bg-[#2C253A] transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Character visual strip */}
        {character && (
          <div className="mt-5 flex items-center gap-4 p-4 rounded-2xl bg-[#F6F2FB] dark:bg-[#262033]">
            <img
              src={character.image}
              alt={character.name}
              referrerPolicy="no-referrer"
              className="w-16 h-16 object-contain shrink-0"
            />
            <div className="min-w-0 text-sm">
              <p className="font-semibold text-[#241E2E] dark:text-[#F4F0FA]">
                일정 안내 · {item.eventDateLabel}
              </p>
              <p className="mt-0.5 text-xs text-[#665D75] dark:text-[#B5ABC6]">
                {character.name}({character.role})가 공식 출처 기준으로 정리한 소식이에요.
              </p>
            </div>
          </div>
        )}

        <p className="mt-5 text-sm leading-relaxed text-[#383047] dark:text-[#DDD6EB]">
          {item.summary}
        </p>

        <div className="mt-5 pt-4 border-t border-[#ECE6F3] dark:border-[#2F283D]">
          <h3 className="text-sm font-semibold text-[#241E2E] dark:text-[#F4F0FA]">
            확인된 상세 정보
          </h3>
          <ul className="mt-2.5 space-y-2 text-sm text-[#574E66] dark:text-[#C5BCD6]">
            {item.details.map((line, i) => (
              <li key={i} className="leading-relaxed pl-3 relative before:content-[''] before:w-1.5 before:h-1.5 before:rounded-full before:bg-[#B8A1F5] before:absolute before:left-0 before:top-2">
                {line}
              </li>
            ))}
          </ul>
        </div>

        <p className="mt-5 text-xs text-[#736983] dark:text-[#9F95B2]">
          출처: {item.sourceName} · 확인되지 않은 발매 시각이나 당첨 일정은 임의로 기재하지 않습니다.
        </p>

        <div className="mt-6 flex flex-col sm:flex-row gap-3">
          {safeHref && (
            <a
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 min-h-[46px] px-5 py-2.5 rounded-2xl bg-[#7C5CBF] hover:bg-[#6A4AAE] dark:bg-[#B8A1F5] dark:hover:bg-[#A68CF0] text-white dark:text-[#1D162B] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              공식 사이트에서 확인
              <ExternalLink className="w-4 h-4 shrink-0" />
            </a>
          )}
          <button
            type="button"
            onClick={() => (authenticated ? onToggleBookmark(item.id) : onRequireLogin())}
            className="min-h-[46px] px-5 py-2.5 rounded-2xl bg-[#F2ECF9] hover:bg-[#E7DDF4] dark:bg-[#2B2439] dark:hover:bg-[#362E48] text-[#4C357D] dark:text-[#E2D6FA] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            {bookmarked ? (
              <>
                <BookmarkCheck className="w-4 h-4 shrink-0" />
                저장됨
              </>
            ) : (
              <>
                <Bookmark className="w-4 h-4 shrink-0" />
                {authenticated ? '관심 저장' : '로그인 후 저장'}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
