/**
 * Kiểm tra đường dẫn URL hợp lệ, chặn các giao thức nguy hiểm như javascript:, vbscript:, data:text/html, data:image/svg+xml
 */
export const isSafeMediaUrl = (
  rawUrl,
  { allowRelative = true, allowDataImage = true } = {}
) => {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const clean = rawUrl.trim();
  if (!clean) return false;
  if (/[\u0000-\u001F\u007F]/.test(clean)) return false;

  if (clean.startsWith('/')) {
    return allowRelative && !clean.startsWith('//');
  }

  if (/^data:/i.test(clean)) {
    return (
      allowDataImage &&
      /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(clean)
    );
  }

  try {
    const parsed = new URL(clean);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch (_) {
    return false;
  }
};

/**
 * Chuẩn hóa URL media (ảnh / video / avatar) về giá trị an toàn hoặc fallback
 */
export const sanitizeSafeMediaUrl = (
  rawUrl,
  fallback = '',
  options = { allowRelative: true, allowDataImage: true }
) => {
  if (!rawUrl || typeof rawUrl !== 'string') return fallback;
  const clean = rawUrl.trim();
  return isSafeMediaUrl(clean, options) ? clean : fallback;
};

/**
 * Chuẩn hóa liên kết href an toàn (chặn javascript:, vbscript:, data:)
 */
export const sanitizeSafeHref = (rawUrl, fallback = '#') => {
  if (!rawUrl || typeof rawUrl !== 'string') return fallback;
  const clean = rawUrl.trim();
  if (!clean || /[\u0000-\u001F\u007F]/.test(clean)) return fallback;
  if (clean.startsWith('#') || (clean.startsWith('/') && !clean.startsWith('//'))) {
    return clean;
  }
  try {
    const parsed = new URL(clean);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return clean;
    }
  } catch (_) {
    return fallback;
  }
  return fallback;
};
