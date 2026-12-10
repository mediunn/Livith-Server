export type ExternalApi =
  | 'lastfm'
  | 'spotify'
  | 'youtube'
  | 'kakao'
  | 'apple'
  | 'instagram';

/** 호스트가 정확히 일치해야 하는 API */
const HOST_MAP: Record<string, ExternalApi> = {
  'ws.audioscrobbler.com': 'lastfm',
  'api.spotify.com': 'spotify',
  'accounts.spotify.com': 'spotify',
  'www.googleapis.com': 'youtube',
  'kapi.kakao.com': 'kakao',
  'appleid.apple.com': 'apple',
};

/** CDN처럼 서브도메인이 계속 바뀌는 API (예: scontent-icn2-1.cdninstagram.com) */
const HOST_SUFFIX_MAP: Array<[string, ExternalApi]> = [
  ['cdninstagram.com', 'instagram'],
  ['instagram.com', 'instagram'],
];

export function resolveApi(url?: string): ExternalApi | null {
  if (!url) return null;
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    const exact = HOST_MAP[hostname];
    if (exact) return exact;

    for (const [suffix, api] of HOST_SUFFIX_MAP) {
      if (hostname === suffix || hostname.endsWith('.' + suffix)) return api;
    }
    return null; // 매핑 안되면 skip
  } catch {
    return null;
  }
}

export function statusClass(status?: number): string {
  if (!status) return 'error';
  return `${Math.floor(status / 100)}xx`; // 2xx / 4xx / 5xx
}
