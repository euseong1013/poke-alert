import { ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatKoreanDate, getSafeExternalUrl } from '../lib/safeUrl.ts';
import type { CharacterEntry, OfficialItem } from '../types.ts';

interface EventsTabProps {
  events: OfficialItem[];
  characters: CharacterEntry[];
  onSelectItem: (item: OfficialItem) => void;
}

type EventFilter = 'all' | 'raffle' | 'tournament' | 'official_event' | 'store';
type StatusFilter = 'all' | 'active' | 'ended' | 'info';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

export function EventsTab({ events, characters, onSelectItem }: EventsTabProps) {
  const [filter, setFilter] = useState<EventFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [calYear, setCalYear] = useState(() => new Date().getFullYear());
  const [calMonth, setCalMonth] = useState(() => new Date().getMonth());
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const findChar = (id: string) => characters.find((c) => c.id === id);

  // Map YYYY-MM-DD -> official events
  const eventsByDate = useMemo(() => {
    const map = new Map<string, OfficialItem[]>();
    for (const ev of events) {
      if (!ev.calendarDate) continue;
      const list = map.get(ev.calendarDate) ?? [];
      list.push(ev);
      map.set(ev.calendarDate, list);
    }
    return map;
  }, [events]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(calYear, calMonth, 1).getDay();
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const cells: ({ day: number; iso: string } | null)[] = [];
    for (let i = 0; i < firstDay; i += 1) cells.push(null);
    for (let d = 1; d <= daysInMonth; d += 1) {
      const mm = String(calMonth + 1).padStart(2, '0');
      const dd = String(d).padStart(2, '0');
      cells.push({ day: d, iso: `${calYear}-${mm}-${dd}` });
    }
    return cells;
  }, [calYear, calMonth]);

  const filtered = useMemo(() => {
    return events.filter((ev) => {
      if (selectedDate && ev.calendarDate !== selectedDate) return false;
      if (filter !== 'all' && ev.category !== filter) return false;
      if (statusFilter === 'active' && ev.status !== 'active') return false;
      if (statusFilter === 'ended' && ev.status !== 'ended') return false;
      if (statusFilter === 'info' && ev.status !== 'info') return false;
      return true;
    });
  }, [events, filter, statusFilter, selectedDate]);

  const shiftMonth = (delta: number) => {
    setSelectedDate(null);
    const next = new Date(calYear, calMonth + delta, 1);
    setCalYear(next.getFullYear());
    setCalMonth(next.getMonth());
  };

  return (
    <div className="space-y-6 sm:space-y-8">
      <header className="space-y-2">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#241E2E] dark:text-[#F6F2FA]">
          이벤트 · 추첨 일정
        </h1>
        <p className="text-sm sm:text-[15px] text-[#665D75] dark:text-[#B5ABC6]">
          공식 발표된 추첨·응모 공지와 발매일, 대회 일정을 달력과 목록으로 확인하세요.
        </p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Interactive Calendar */}
        <section className="lg:col-span-5 rounded-3xl bg-white dark:bg-[#1E1A28] p-5 sm:p-6 pastel-shadow">
          <div className="flex items-center justify-between mb-5">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              aria-label="이전 달"
              className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center hover:bg-[#F2ECF9] dark:hover:bg-[#2B2439] text-[#574E66] dark:text-[#C5BCD6] transition-colors"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <h2 className="font-display text-lg font-bold tabular-nums text-[#241E2E] dark:text-[#F6F2FA]">
              {calYear}년 {calMonth + 1}월
            </h2>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              aria-label="다음 달"
              className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center hover:bg-[#F2ECF9] dark:hover:bg-[#2B2439] text-[#574E66] dark:text-[#C5BCD6] transition-colors"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-[#7B718B] dark:text-[#9F95B2] mb-2">
            {WEEKDAYS.map((d) => (
              <span key={d} className="py-1">
                {d}
              </span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {calendarCells.map((cell, idx) => {
              if (!cell) return <div key={`empty-${idx}`} className="h-11" />;
              const hasEvents = eventsByDate.has(cell.iso);
              const isSelected = selectedDate === cell.iso;

              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() =>
                    setSelectedDate((prev) => (prev === cell.iso ? null : hasEvents ? cell.iso : null))
                  }
                  className={`h-11 rounded-xl flex flex-col items-center justify-center text-sm tabular-nums transition-colors ${
                    isSelected
                      ? 'bg-[#D45B82] text-white font-bold'
                      : hasEvents
                        ? 'bg-[#FCEEF3] dark:bg-[#382330] text-[#B33D66] dark:text-[#F5A8C0] font-bold hover:bg-[#F8DCE6] dark:hover:bg-[#472B3C]'
                        : 'text-[#3B3348] dark:text-[#CBC2DC] hover:bg-[#F6F2FB] dark:hover:bg-[#282235]'
                  }`}
                >
                  <span>{cell.day}</span>
                  {hasEvents && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full mt-0.5 ${
                        isSelected ? 'bg-white' : 'bg-[#D45B82] dark:bg-[#F29DB7]'
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Calendar guide strip */}
          <div className="mt-5 pt-4 border-t border-[#F0EAF6] dark:border-[#2C2538] flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <img
                src="/assets/characters/dallyeoknyang.png"
                alt="달력냥"
                referrerPolicy="no-referrer"
                className="w-12 h-12 object-contain shrink-0"
              />
              <div className="min-w-0 text-xs leading-relaxed text-[#574E66] dark:text-[#C5BCD6]">
                {selectedDate ? (
                  <p className="font-semibold text-[#B33D66] dark:text-[#F5A8C0] tabular-nums">
                    {formatKoreanDate(selectedDate)} 공식 일정 선택됨
                  </p>
                ) : (
                  <p>분홍색으로 표시된 날짜를 누르면 해당 일정을 모아 볼 수 있어요.</p>
                )}
              </div>
            </div>
            {selectedDate && (
              <button
                type="button"
                onClick={() => setSelectedDate(null)}
                className="min-h-[36px] px-3 rounded-lg bg-[#F2ECF9] dark:bg-[#2B2439] text-xs font-semibold text-[#5E3EA3] dark:text-[#D5C5FA] whitespace-nowrap shrink-0"
              >
                해제
              </button>
            )}
          </div>
        </section>

        {/* Right: Filters & Official Event Feed */}
        <section className="lg:col-span-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              className="inline-flex items-center gap-1 p-1 rounded-2xl bg-[#EFEAF5] dark:bg-[#221D2D] overflow-x-auto max-w-full"
              role="tablist"
              aria-label="이벤트 유형"
            >
              {[
                { id: 'all' as EventFilter, label: '전체' },
                { id: 'raffle' as EventFilter, label: '추첨·응모' },
                { id: 'tournament' as EventFilter, label: '공식 대회' },
                { id: 'official_event' as EventFilter, label: '공식 이벤트' },
                { id: 'store' as EventFilter, label: '매장·행사' },
              ].map((tab) => {
                const active = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFilter(tab.id)}
                    className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-sm font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'bg-white dark:bg-[#352D46] text-[#5E3EA3] dark:text-[#F4F0FA] shadow-xs'
                        : 'text-[#665D75] dark:text-[#B5ABC6] hover:text-[#241E2E] dark:hover:text-[#F4F0FA]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="inline-flex items-center gap-1 p-1 rounded-2xl bg-[#EFEAF5] dark:bg-[#221D2D]">
              {[
                { id: 'all' as StatusFilter, label: '전체' },
                { id: 'active' as StatusFilter, label: '진행 중' },
                { id: 'ended' as StatusFilter, label: '종료' },
                { id: 'info' as StatusFilter, label: '상태 미확인' },
              ].map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setStatusFilter(st.id)}
                  className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    statusFilter === st.id
                      ? 'bg-white dark:bg-[#352D46] text-[#241E2E] dark:text-[#F4F0FA]'
                      : 'text-[#665D75] dark:text-[#B5ABC6]'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="rounded-3xl bg-white dark:bg-[#1E1A28] p-8 text-center pastel-shadow space-y-2">
              <p className="text-base font-semibold text-[#241E2E] dark:text-[#F6F2FA]">
                해당 조건의 일정이 없습니다
              </p>
              <p className="text-sm text-[#665D75] dark:text-[#B5ABC6]">
                날짜 선택이나 상태 필터를 전체로 돌려 확인해 보세요.
              </p>
            </div>
          ) : (
            <div className="space-y-3.5">
              {filtered.map((ev) => {
                const char = findChar(ev.characterId);
                const safeHref = getSafeExternalUrl(ev.sourceUrl);
                const kindText =
                  ev.category === 'raffle'
                    ? '추첨·응모'
                    : ev.category === 'tournament'
                      ? '공식 대회'
                      : ev.category === 'official_event'
                        ? '공식 이벤트'
                        : '매장·행사';

                return (
                  <article
                    key={ev.id}
                    className="rounded-3xl bg-white dark:bg-[#1E1A28] p-5 pastel-shadow hover:-translate-y-0.5 transition-transform"
                  >
                    <div className="flex items-start gap-4">
                      <div
                        className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl flex items-center justify-center shrink-0"
                        style={{ backgroundColor: char ? char.softBgLight : '#F6F2FB' }}
                      >
                        {char && (
                          <img
                            src={char.image}
                            alt={char.name}
                            referrerPolicy="no-referrer"
                            className="w-12 h-12 sm:w-14 sm:h-14 object-contain"
                          />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="text-xs text-[#736983] dark:text-[#A49AAF] flex flex-wrap items-center gap-1.5">
                          <span
                            className={`font-semibold ${
                              ev.status === 'active'
                                ? 'text-[#C84A73] dark:text-[#F29DB7]'
                                : 'text-[#7C5CBF] dark:text-[#B8A1F5]'
                            }`}
                          >
                            {kindText}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{ev.statusLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{ev.eventDateLabel}</span>
                        </p>

                        <h3 className="mt-1.5 text-base sm:text-[17px] font-bold leading-snug text-[#241E2E] dark:text-[#F6F2FA]">
                          {ev.title}
                        </h3>
                        <p className="mt-1 text-sm text-[#665D75] dark:text-[#B5ABC6] line-clamp-2">
                          {ev.summary}
                        </p>

                        <div className="mt-3.5 flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            onClick={() => onSelectItem(ev)}
                            className="min-h-[38px] px-4 rounded-xl bg-[#F2ECF9] hover:bg-[#E7DDF4] dark:bg-[#2B2439] dark:hover:bg-[#362E48] text-[#5E3EA3] dark:text-[#E2D6FA] text-xs font-semibold transition-colors whitespace-nowrap"
                          >
                            상세 안내
                          </button>
                          {safeHref && (
                            <a
                              href={safeHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="min-h-[38px] px-2 inline-flex items-center gap-1 text-xs font-semibold text-[#665D75] dark:text-[#B5ABC6] hover:text-[#7C5CBF] dark:hover:text-[#B8A1F5] whitespace-nowrap"
                            >
                              {ev.sourceName}
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
