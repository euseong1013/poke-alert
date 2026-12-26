const ALLOWED_HOSTS = new Set([
  'pokemoncard.co.kr',
  'www.pokemoncard.co.kr',
  'pokemonkorea.co.kr',
  'www.pokemonkorea.co.kr',
  'pokemonstore.co.kr',
  'www.pokemonstore.co.kr',
  'github.com',
  'euseong1013.github.io',
  'poke-alert-test.pages.dev',
]);

export function getSafeExternalUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return null;
    if (!ALLOWED_HOSTS.has(parsed.hostname)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isTrustedOAuthOrigin(origin: string): boolean {
  return origin === window.location.origin;
}

export function formatKoreanDate(isoOrDate: string): string {
  const datePart = isoOrDate.slice(0, 10);
  const parts = datePart.split('-');
  if (parts.length !== 3) return isoOrDate;
  return `${parts[0]}.${parts[1]}.${parts[2]}`;
}
