/**
 * Strict media MIME & file extension helpers for Backend Cloudinary uploads.
 * Normalizes codec-suffixed MIME types (e.g. "video/webm;codecs=vp8,opus" -> "video/webm")
 * and enforces image/video whitelists while rejecting dangerous extensions.
 */

export const ALLOWED_IMAGE_MIME_TYPES = Object.freeze([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export const ALLOWED_VIDEO_MIME_TYPES = Object.freeze([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-matroska',
]);

export const ALLOWED_MEDIA_MIME_TYPES = Object.freeze([
  ...ALLOWED_IMAGE_MIME_TYPES,
  ...ALLOWED_VIDEO_MIME_TYPES,
]);

const ALLOWED_IMAGE_MIME_SET = new Set(ALLOWED_IMAGE_MIME_TYPES);
const ALLOWED_VIDEO_MIME_SET = new Set(ALLOWED_VIDEO_MIME_TYPES);
const ALLOWED_MEDIA_MIME_SET = new Set(ALLOWED_MEDIA_MIME_TYPES);

const BLOCKED_MEDIA_EXTENSIONS = new Set([
  '.svg',
  '.html',
  '.htm',
  '.xhtml',
  '.js',
  '.mjs',
  '.cjs',
  '.jsx',
  '.ts',
  '.exe',
  '.bat',
  '.cmd',
  '.sh',
  '.php',
  '.asp',
  '.aspx',
  '.jsp',
]);

/**
 * Strips codec/charset parameters and lowercases a raw MIME type string.
 */
export const normalizeMimeType = (rawMime) => {
  if (!rawMime || typeof rawMime !== 'string') return '';
  return rawMime.split(';')[0].trim().toLowerCase();
};

/**
 * Checks whether the normalized MIME type is explicitly allowed for image, video, or both.
 */
export const isAllowedMediaMime = (rawMime, mode = 'both') => {
  const base = normalizeMimeType(rawMime);
  if (!base) return false;
  if (mode === 'image' || mode === 'photo') return ALLOWED_IMAGE_MIME_SET.has(base);
  if (mode === 'video') return ALLOWED_VIDEO_MIME_SET.has(base);
  return ALLOWED_MEDIA_MIME_SET.has(base);
};

/**
 * Checks whether the filename carries a blocked dangerous extension (e.g. .svg, .html, .js, .exe).
 */
export const hasBlockedMediaExtension = (fileName) => {
  if (!fileName || typeof fileName !== 'string') return false;
  const clean = fileName.trim().toLowerCase();
  const dotIdx = clean.lastIndexOf('.');
  if (dotIdx < 0) return false;
  return BLOCKED_MEDIA_EXTENSIONS.has(clean.slice(dotIdx));
};
