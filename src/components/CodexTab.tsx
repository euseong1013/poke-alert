import { Check, Lock, Play, X } from 'lucide-react';
import { useState } from 'react';
import type { CharacterEntry, UserProfile } from '../types.ts';

interface CodexTabProps {
  characters: CharacterEntry[];
  user: UserProfile | null;
  visitCount: number;
  selectedMascotId: string;
  onSelectMascot: (id: string) => void | Promise<void>;
  unlockedCharacterIds?: string[];
  serverAuthoritative?: boolean;
}

export function CodexTab({
  characters,
  user,
  visitCount,
  selectedMascotId,
  onSelectMascot,
  unlockedCharacterIds = [],
  serverAuthoritative = false,
}: CodexTabProps) {
  const [inspectChar, setInspectChar] = useState<CharacterEntry | null>(null);
  const [unlockPreviewChar, setUnlockPreviewChar] = useState<CharacterEntry | null>(null);
  const [swapNotice, setSwapNotice] = useState<string | null>(null);

  const isUnlocked = (char: CharacterEntry) => {
    if (char.isDefaultGuide) return true;
    if (serverAuthoritative) return unlockedCharacterIds.includes(char.id);
    if (visitCount >= char.requiredVisits) return true;
    if (user?.unlockedCharacterIds.includes(char.id)) return true;
    return false;
  };

  const unlockedCount = characters.filter(isUnlocked).length;
  const currentMascot = characters.find((c) => c.id === selectedMascotId) ?? characters[0];

  const applyCharacter = async (char: CharacterEntry) => {
    try {
      await onSelectMascot(char.id);
      setSwapNotice(`${char.name}(으)로 안내 캐릭터를 변경했어요!`);
    } catch {
      setSwapNotice('캐릭터를 변경하지 못했어요. 잠시 후 다시 시도해 주세요.');
    }
    window.setTimeout(() => setSwapNotice(null), 2600);
  };

  const handleCardClick = (char: CharacterEntry) => {
    if (isUnlocked(char)) {
      void applyCharacter(char);
      return;
    }
    setInspectChar(char);
  };

  return (
    <div className="space-y-7">
      <header className="space-y-2 pr-0 sm:pr-44">
        <h1 className="text-2xl sm:text-3xl tracking-tight text-[#241E2E] dark:text-[#F6F2FA]">
          캐릭터 도감
        </h1>
        <p className="text-sm sm:text-[15px] text-[#665D75] dark:text-[#B5ABC6] tabular-nums">
          누적 방문 {visitCount}일째 · 해금 {unlockedCount} / {characters.length}명 · 해금된 친구를
          클릭하면 오른쪽 위 안내 캐릭터로 바로 교체할 수 있어요.
        </p>
      </header>

      {swapNotice && (
        <div
          role="status"
          className="rounded-2xl bg-[#F2ECF9] dark:bg-[#282036] px-5 py-3 text-sm font-medium text-[#5E3EA3] dark:text-[#DDD1F8] animate-gentle-pop"
        >
          {swapNotice}
        </div>
      )}

      {/* Currently Equipped Guide Strip */}
      {currentMascot && (
        <section className="rounded-3xl bg-gradient-to-r from-[#ECF7EE] via-[#FFFFFF] to-[#F7F1FC] dark:from-[#1F2A23] dark:via-[#1E1A28] dark:to-[#251E33] p-5 sm:p-6 pastel-shadow flex flex-col sm:flex-row items-center sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div
              className="w-20 h-20 rounded-2xl flex items-center justify-center shrink-0 animate-soft-float"
              style={{ backgroundColor: currentMascot.softBgLight }}
            >
              <img
                src={currentMascot.image}
                alt={currentMascot.name}
                referrerPolicy="no-referrer"
                className="w-16 h-16 object-contain"
              />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#5E3EA3] dark:text-[#C5B0F9]">
                현재 안내 캐릭터 · {currentMascot.isDefaultGuide ? '기본 안내' : currentMascot.role}
              </p>
              <h2 className="text-xl text-[#241E2E] dark:text-[#F6F2FA] mt-0.5">
                {currentMascot.name}
              </h2>
              <p className="text-sm text-[#574E66] dark:text-[#C5BCD6] mt-0.5">
                &ldquo;{currentMascot.messages[0]}&rdquo;
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setInspectChar(currentMascot)}
            className="min-h-[42px] px-4 rounded-xl bg-[#F2ECF9] hover:bg-[#E7DDF4] dark:bg-[#2E273F] dark:hover:bg-[#3A3150] text-[#5E3EA3] dark:text-[#E2D6FA] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
          >
            캐릭터 소개 보기
          </button>
        </section>
      )}

      {/* 4-column Codex Grid matching Image 2 layout (last item centered neatly on desktop) */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5">
        {characters.map((char, idx) => {
          const unlocked = isUnlocked(char);
          const selected = char.id === selectedMascotId;
          const isOrphanLast = idx === characters.length - 1 && characters.length % 4 === 1;

          return (
            <button
              key={char.id}
              type="button"
              onClick={() => handleCardClick(char)}
              className={`group text-center rounded-[26px] p-5 sm:p-6 pastel-shadow transition-transform hover:-translate-y-0.5 flex flex-col items-center justify-center gap-3 ${
                selected
                  ? 'bg-[#FDF4F7] dark:bg-[#2E2231] ring-2 ring-[#D45B82] dark:ring-[#F29DB7]'
                  : 'bg-white dark:bg-[#1E1A28] ring-1 ring-[#F0EAF6] dark:ring-[#2E283D]'
              } ${isOrphanLast ? 'lg:col-start-2 lg:col-span-2 lg:max-w-[260px] lg:mx-auto lg:w-full' : ''}`}
            >
              <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-2xl flex items-center justify-center bg-[#FAF7FD] dark:bg-[#262033]">
                <img
                  src={char.image}
                  alt={char.name}
                  referrerPolicy="no-referrer"
                  className={`w-20 h-20 sm:w-24 sm:h-24 object-contain transition-all ${
                    unlocked ? 'opacity-100' : 'opacity-45 grayscale'
                  }`}
                />
                {selected && (
                  <span
                    className="w-6 h-6 rounded-full bg-[#D45B82] dark:bg-[#F29DB7] text-white dark:text-[#1D162B] flex items-center justify-center absolute -top-1.5 -right-1.5 shadow-xs"
                    aria-label="선택됨"
                  >
                    <Check className="w-3.5 h-3.5" strokeWidth={2.8} />
                  </span>
                )}
                {!unlocked && (
                  <span
                    className="w-6 h-6 rounded-full bg-white dark:bg-[#1B1726] text-[#7D738C] dark:text-[#B5ABC6] flex items-center justify-center shadow-xs absolute -bottom-1.5 -right-1.5"
                    aria-label="잠금"
                  >
                    <Lock className="w-3.5 h-3.5" />
                  </span>
                )}
              </div>

              <div className="space-y-1">
                <h3 className="text-base sm:text-lg text-[#241E2E] dark:text-[#F6F2FA]">
                  {char.name}
                </h3>
                <p
                  className={`text-xs tabular-nums ${
                    selected
                      ? 'text-[#B9466E] dark:text-[#F29DB7] font-semibold'
                      : unlocked
                        ? 'text-[#5E3EA3] dark:text-[#C5B0F9]'
                        : 'text-[#847A94] dark:text-[#988EAC]'
                  }`}
                >
                  {selected
                    ? '적용 중'
                    : unlocked
                      ? char.isDefaultGuide
                        ? '해금 완료'
                        : '클릭해서 교체'
                      : `${char.requiredVisits}회 방문 시 해금`}
                </p>
              </div>
            </button>
          );
        })}
      </section>

      {/* Character Info / Locked Condition Modal */}
      {inspectChar && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#181224]/50 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setInspectChar(null)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#1E1A28] text-[#241E2E] dark:text-[#F4F0FA] pastel-shadow p-6 animate-gentle-pop"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-[#7C5CBF] dark:text-[#B8A1F5] tabular-nums">
                  {isUnlocked(inspectChar)
                    ? inspectChar.isDefaultGuide
                      ? '기본 안내 캐릭터 · 해금 완료'
                      : '해금 완료 · 교체 가능'
                    : `${inspectChar.requiredVisits}회 방문 시 해금 (현재 ${visitCount}일째)`}
                </p>
                <h3 className="mt-1 text-2xl">{inspectChar.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectChar(null)}
                aria-label="창 닫기"
                className="min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center hover:bg-[#F2ECF9] dark:hover:bg-[#2B2439]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div
              className="mt-4 rounded-2xl p-6 flex items-center justify-center"
              style={{ backgroundColor: inspectChar.softBgLight }}
            >
              <img
                src={inspectChar.image}
                alt={inspectChar.name}
                referrerPolicy="no-referrer"
                className={`w-28 h-28 object-contain ${
                  isUnlocked(inspectChar) ? '' : 'opacity-60 grayscale'
                }`}
              />
            </div>

            <p className="mt-4 text-sm leading-relaxed text-[#4E455D] dark:text-[#CFC6DF]">
              {inspectChar.description}
            </p>

            <div className="mt-4 rounded-2xl bg-[#F6F2FB] dark:bg-[#262033] px-4 py-3 text-sm text-[#383047] dark:text-[#E2DAF0]">
              &ldquo;{inspectChar.messages[0]}&rdquo;
            </div>

            <div className="mt-5 flex flex-col sm:flex-row gap-2.5">
              {isUnlocked(inspectChar) ? (
                <button
                  type="button"
                  onClick={() => {
                    const target = inspectChar;
                    setInspectChar(null);
                    void applyCharacter(target);
                  }}
                  className="flex-1 min-h-[44px] px-4 rounded-2xl bg-[#7C5CBF] hover:bg-[#6A4AAE] dark:bg-[#B8A1F5] dark:hover:bg-[#A68CF0] text-white dark:text-[#1D162B] text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  안내 캐릭터로 적용하기
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    const target = inspectChar;
                    setInspectChar(null);
                    setUnlockPreviewChar(target);
                  }}
                  className="flex-1 min-h-[44px] px-4 rounded-2xl bg-[#FCEEF3] hover:bg-[#F8DCE6] dark:bg-[#382330] dark:hover:bg-[#462B3C] text-[#A83B60] dark:text-[#F5A8C0] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" />
                  해금 연출 미리보기
                </button>
              )}
              <button
                type="button"
                onClick={() => setInspectChar(null)}
                className="min-h-[44px] px-5 rounded-2xl bg-[#F2ECF9] dark:bg-[#2B2439] text-[#5E3EA3] dark:text-[#E2D6FA] text-xs font-semibold transition-colors whitespace-nowrap"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unlock Animation Preview Modal */}
      {unlockPreviewChar && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#181224]/65 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setUnlockPreviewChar(null)}
        >
          <div
            className="w-full max-w-sm rounded-[32px] bg-white dark:bg-[#1E1A28] p-7 text-center pastel-shadow animate-gentle-pop relative overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-xs font-semibold text-[#D45B82] dark:text-[#F29DB7]">
              해금 연출 미리보기 · 실제 방문 횟수 변경 없음
            </p>

            <div className="relative mx-auto my-6 w-36 h-36 flex items-center justify-center">
              <div
                className="absolute inset-0 rounded-full animate-halo-pulse"
                style={{
                  background: `radial-gradient(circle, ${unlockPreviewChar.accentHex}38 0%, transparent 72%)`,
                }}
              />
              <img
                src={unlockPreviewChar.image}
                alt={unlockPreviewChar.name}
                referrerPolicy="no-referrer"
                className="relative w-28 h-28 object-contain animate-soft-float"
              />
            </div>

            <h3 className="text-2xl text-[#241E2E] dark:text-[#F6F2FA]">
              {unlockPreviewChar.name}
            </h3>
            <p className="mt-1 text-sm text-[#665D75] dark:text-[#B5ABC6]">
              &ldquo;{unlockPreviewChar.messages[0]}&rdquo;
            </p>

            <button
              type="button"
              onClick={() => setUnlockPreviewChar(null)}
              className="mt-6 w-full min-h-[46px] rounded-2xl bg-[#7C5CBF] hover:bg-[#6A4AAE] dark:bg-[#B8A1F5] dark:hover:bg-[#A68CF0] text-white dark:text-[#1D162B] text-sm font-semibold transition-colors"
            >
              확인
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
