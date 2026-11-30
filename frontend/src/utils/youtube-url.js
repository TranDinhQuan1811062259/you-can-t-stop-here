/**
 * Strict YouTube URL parser & embed builder.
 * Validates scheme (http/https), hostname allowlist, and strict 11-char videoId format
 * to block XSS/open-redirect payloads such as javascript:, evil domains, or malformed strings.
 */

const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

const YOUTUBE_VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

/**
 * Parses a raw YouTube URL and returns the 11-char videoId if valid, or null otherwise.
 */
export const extractStrictYouTubeId = (rawUrl) => {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\u0000-\u001F\u007F<>"'`\s]/.test(trimmed)) return null;

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch (_) {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    return null;
  }

  let candidateId = '';
  const pathSegments = parsed.pathname.split('/').filter(Boolean);

  if (host === 'youtu.be' || host === 'www.youtu.be') {
    candidateId = pathSegments[0] || '';
  } else {
    const queryId = parsed.searchParams.get('v');
    if (queryId) {
      candidateId = queryId;
    } else if (pathSegments.length >= 2 && ['embed', 'shorts', 'live', 'v'].includes(pathSegments[0].toLowerCase())) {
      candidateId = pathSegments[1] || '';
    }
  }

  return YOUTUBE_VIDEO_ID_REGEX.test(candidateId) ? candidateId : null;
};

/**
 * Builds a privacy-enhanced youtube-nocookie embed URL for a verified videoId, or returns empty string.
 */
export const buildYouTubeNocookieEmbedUrl = (videoId) => {
  if (!videoId || typeof videoId !== 'string') return '';
  const cleanId = videoId.trim();
  if (!YOUTUBE_VIDEO_ID_REGEX.test(cleanId)) return '';
  return `https://www.youtube-nocookie.com/embed/${cleanId}?rel=0&modestbranding=1`;
};
