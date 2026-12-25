import { Bookmark, ChevronRight, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatKoreanDate } from '../lib/safeUrl.ts';
import type { CharacterEntry, OfficialItem, ProductCategory } from '../types.ts';

interface ProductsTabProps {
  products: OfficialItem[];
  characters: CharacterEntry[];
  authenticated: boolean;
  bookmarks: string[];
  onSelectItem: (item: OfficialItem) => void;
}

const CATEGORIES: { id: ProductCategory; label: string }[] = [
  { id: 'all', label: '전체' },
  { id: 'expansion', label: '확장팩' },
  { id: 'deck', label: '덱·세트' },
  { id: 'goods', label: '주변용품' },
];

export function ProductsTab({
  products,
  characters,
  authenticated,
  bookmarks,
  onSelectItem,
}: ProductsTabProps) {
  const [category, setCategory] = useState<ProductCategory>('all');
  const [query, setQuery] = useState('');
  const [onlyBookmarked, setOnlyBookmarked] = useState(false);

  const findChar = (id: string) => characters.find((c) => c.id === id);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products.filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (onlyBookmarked && !bookmarks.includes(item.id)) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q)
      );
    });
  }, [products, category, query, onlyBookmarked, bookmarks]);

  return (
    <div className="space-y-6 sm:space-y-8">
      <header className="space-y-2">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#241E2E] dark:text-[#F6F2FA]">
          신제품 소식
        </h1>
        <p className="text-sm sm:text-[15px] text-[#665D75] dark:text-[#B5ABC6]">
          포켓몬코리아 공식 사이트 기준으로 확인된 확장팩, 덱·세트, 주변용품 안내입니다.
        </p>
      </header>

      {/* Toolbar: Segmented categories + search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div
          className="inline-flex items-center gap-1 p-1 rounded-2xl bg-[#EFEAF5] dark:bg-[#221D2D] self-start overflow-x-auto max-w-full"
          role="tablist"
          aria-label="신제품 카테고리"
        >
          {CATEGORIES.map((cat) => {
            const active = category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setCategory(cat.id)}
                className={`min-h-[40px] px-4 py-1.5 rounded-xl text-sm font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-white dark:bg-[#352D46] text-[#5E3EA3] dark:text-[#F4F0FA] shadow-xs'
                    : 'text-[#665D75] dark:text-[#B5ABC6] hover:text-[#241E2E] dark:hover:text-[#F4F0FA]'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2.5 w-full md:w-auto">
          <div className="relative flex-1 md:w-64">
            <Search
              className="w-4 h-4 text-[#7E748E] dark:text-[#9D93AE] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="상품명 검색"
              aria-label="상품명 검색"
              className="w-full min-h-[44px] pl-10 pr-4 rounded-2xl bg-white dark:bg-[#1E1A28] border border-[#E5DDF0] dark:border-[#322B40] text-sm text-[#241E2E] dark:text-[#F4F0FA] placeholder:text-[#8E849E] focus:outline-none focus:ring-2 focus:ring-[#B8A1F5]"
            />
          </div>

          {authenticated && (
            <button
              type="button"
              onClick={() => setOnlyBookmarked((v) => !v)}
              aria-pressed={onlyBookmarked}
              className={`min-h-[44px] px-3.5 rounded-2xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                onlyBookmarked
                  ? 'bg-[#7C5CBF] text-white dark:bg-[#B8A1F5] dark:text-[#1D162B]'
                  : 'bg-white dark:bg-[#1E1A28] border border-[#E5DDF0] dark:border-[#322B40] text-[#574E66] dark:text-[#C5BCD6]'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" />
              저장만
            </button>
          )}
        </div>
      </div>

      {/* Product Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-3xl bg-white dark:bg-[#1E1A28] p-10 text-center pastel-shadow space-y-3">
          <img
            src="/assets/characters/brown_smile.png"
            alt="갈색 둥근이"
            referrerPolicy="no-referrer"
            className="w-20 h-20 object-contain mx-auto opacity-90"
          />
          <p className="text-base font-semibold text-[#241E2E] dark:text-[#F6F2FA]">
            조건에 맞는 신제품이 없어요
          </p>
          <p className="text-sm text-[#665D75] dark:text-[#B5ABC6]">
            다른 카테고리를 선택하거나 검색어를 지워 보세요.
          </p>
          <button
            type="button"
            onClick={() => {
              setCategory('all');
              setQuery('');
              setOnlyBookmarked(false);
            }}
            className="mt-2 min-h-[42px] px-5 rounded-xl bg-[#F2ECF9] dark:bg-[#2B2439] text-[#5E3EA3] dark:text-[#DFD2FB] text-xs font-semibold"
          >
            필터 초기화
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((item) => {
            const char = findChar(item.characterId);
            const saved = bookmarks.includes(item.id);
            const catText =
              item.category === 'expansion'
                ? '확장팩'
                : item.category === 'deck'
                  ? '덱·세트'
                  : item.category === 'goods' ? '주변용품' : '공식 안내';

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectItem(item)}
                className="text-left rounded-3xl bg-white dark:bg-[#1E1A28] p-5 sm:p-6 pastel-shadow hover:-translate-y-0.5 transition-transform flex flex-col h-full"
              >
                <div className="flex items-start justify-between gap-3 w-full">
                  <div className="text-xs text-[#736983] dark:text-[#A89EC0] flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-[#7C5CBF] dark:text-[#B8A1F5]">{catText}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatKoreanDate(item.publishedDate)}</span>
                  </div>
                  {saved && (
                    <Bookmark
                      className="w-4 h-4 text-[#D45B82] dark:text-[#F29DB7] fill-current shrink-0"
                      aria-label="관심 저장됨"
                    />
                  )}
                </div>

                <div className="mt-4 flex items-center gap-4 w-full">
                  <div
                    className="w-16 h-16 rounded-2xl flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: char ? char.softBgLight : '#F6F2FB',
                    }}
                  >
                    {char && (
                      <img
                        src={char.image}
                        alt={char.name}
                        referrerPolicy="no-referrer"
                        className="w-13 h-13 object-contain"
                      />
                    )}
                  </div>
                  <h2 className="text-base font-bold leading-snug text-[#241E2E] dark:text-[#F6F2FA] line-clamp-2">
                    {item.title}
                  </h2>
                </div>

                <p className="mt-3 text-sm leading-relaxed text-[#665D75] dark:text-[#B5ABC6] line-clamp-2">
                  {item.summary}
                </p>

                <div className="mt-auto pt-4 w-full flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[#4F4660] dark:text-[#CEC5DF] truncate">
                    {item.eventDateLabel}
                  </span>
                  <span className="inline-flex items-center gap-0.5 font-semibold text-[#7C5CBF] dark:text-[#B8A1F5] whitespace-nowrap shrink-0">
                    상세 <ChevronRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      <p className="text-xs text-[#736983] dark:text-[#9F95B2] leading-relaxed">
        안내: 확인되지 않은 출시일, 재입고 시각, 구매 수량 제한은 임의로 기재하지 않습니다. 모든
        항목의 상세 창에서 포켓몬코리아 공식 사이트 링크를 확인할 수 있습니다.
      </p>
    </div>
  );
}
