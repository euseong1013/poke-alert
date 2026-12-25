import { useEffect, useState } from 'react';
import type { CharacterEntry } from '../types.ts';

interface FloatingMascotBubbleProps {
  character: CharacterEntry;
  visitCount: number;
  intervalSeconds: number; // 0 means manual click only
}

export function FloatingMascotBubble({
  character,
  visitCount,
  intervalSeconds,
}: FloatingMascotBubbleProps) {
  const [msgIndex, setMsgIndex] = useState(0);
  const [minimized, setMinimized] = useState(false);

  // Reset message index when switching characters
  useEffect(() => {
    setMsgIndex(0);
  }, [character.id]);

  // Rotate speech line according to user-selected interval
  useEffect(() => {
    if (intervalSeconds <= 0 || minimized || character.messages.length <= 1) return;
    const timer = window.setInterval(() => {
      setMsgIndex((prev) => (prev + 1) % character.messages.length);
    }, intervalSeconds * 1000);
    return () => window.clearInterval(timer);
  }, [intervalSeconds, minimized, character.messages.length]);

  const currentMessage = character.messages[msgIndex % character.messages.length];

  const handleCycle = () => {
    if (minimized) {
      setMinimized(false);
      return;
    }
    setMsgIndex((prev) => (prev + 1) % character.messages.length);
  };

  return (
    <aside
      aria-label={`${character.name} 안내 말풍선`}
      className="fixed top-[62px] sm:top-[76px] right-3 sm:right-5 z-30 flex flex-col items-end pointer-events-none max-w-[275px] sm:max-w-[320px]"
    >
      {/* Floating Character Button overlapping top-right edge of the bubble like the reference screenshot */}
      <div className="flex items-end gap-1.5 pointer-events-auto">
        {!minimized && (
          <button
            type="button"
            onClick={() => setMinimized(true)}
            aria-label="말풍선 접기"
            className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-white/85 dark:bg-[#231D30]/90 text-[#736983] dark:text-[#B5ABC6] hover:text-[#241E2E] dark:hover:text-[#F4F0FA] shadow-xs transition-colors mb-1"
          >
            접기
          </button>
        )}
        <button
          type="button"
          onClick={handleCycle}
          title={minimized ? `${character.name} 말풍선 열기` : '눌러서 다음 안내 보기'}
          className="relative -mb-4 mr-1 w-14 h-14 sm:w-[68px] sm:h-[68px] flex items-center justify-center transition-transform hover:scale-105 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1F5] rounded-full animate-soft-float"
        >
          <img
            src={character.image}
            alt={character.name}
            referrerPolicy="no-referrer"
            className="w-full h-full object-contain drop-shadow-[0_4px_10px_rgba(36,30,46,0.16)]"
          />
        </button>
      </div>

      {/* Speech Bubble Card matching reference Image 1 */}
      {!minimized && (
        <button
          type="button"
          onClick={handleCycle}
          key={`${character.id}-${msgIndex}`}
          className="pointer-events-auto text-left w-full rounded-[22px] bg-white/95 dark:bg-[#231E30]/95 backdrop-blur-md px-4 pt-4 pb-3 pastel-shadow border border-[#EFEAF5] dark:border-[#342C45] hover:border-[#D9CCF0] dark:hover:border-[#4B3F63] transition-colors animate-gentle-pop"
        >
          <p className="text-[13px] sm:text-sm font-medium leading-snug text-[#241E2E] dark:text-[#F6F2FA] pr-8">
            {currentMessage}
          </p>
          <p className="mt-1.5 text-[11px] sm:text-xs text-[#7B718B] dark:text-[#ABA1BD] tabular-nums">
            오늘 방문 {visitCount}일째 · {character.name}
          </p>
        </button>
      )}
    </aside>
  );
}
