/**
 * Chặn tuyệt đối các giao thức nguy hiểm trong URL media (javascript:, vbscript:, data:text/html, data:image/svg+xml)
 * Đồng thời hỗ trợ https:, http:, đường dẫn nội bộ (/...), và cho phép blob:, data:image/, data:video/ khi xem trước (preview).
 */
export const isSafeMediaUrl = (
  rawUrl,
  {
    allowRelative = true,
    allowDataImage = true,
    allowDataVideo = false,
    allowBlob = false,
  } = {}
) => {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const clean = rawUrl.trim();
  if (!clean) return false;
  if (/[\u0000-\u001F\u007F]/.test(clean)) return false;

  const lower = clean.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('file:') ||
    lower.startsWith('data:text/html') ||
    lower.startsWith('data:image/svg+xml')
  ) {
    return false;
  }

  if (clean.startsWith('/')) {
    return allowRelative && !clean.startsWith('//');
  }

  if (lower.startsWith('blob:')) {
    if (!allowBlob) return false;
    try {
      const parsedBlob = new URL(clean);
      return parsedBlob.protocol === 'blob:';
    } catch (_) {
      return /^blob:(?:https?:\/\/|null\/)?[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=%-]+$/i.test(clean);
    }
  }

  if (lower.startsWith('data:')) {
    if (allowDataImage && /^data:image\/(?:png|jpeg|jpg|webp|gif|bmp|avif);base64,[A-Za-z0-9+/=]+$/i.test(clean)) {
      return true;
    }
    if (allowDataVideo && /^data:video\/(?:mp4|webm|ogg|quicktime|x-matroska|3gpp)(?:;[^,]*)?;base64,[A-Za-z0-9+/=]+$/i.test(clean)) {
      return true;
    }
    return false;
  }

  try {
    const parsed = new URL(clean);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch (_) {
    return false;
  }
};

/**
 * Validator dành riêng cho vùng xem trước (preview) ảnh/video khi chọn file hoặc quay/chụp từ Webcam:
 * Chặn tuyệt đối javascript:, vbscript:, data:text/html; cho phép https:, http:, blob:, data:image/, data:video/.
 */
export const isSafePreviewMediaUrl = (rawUrl) =>
  isSafeMediaUrl(rawUrl, {
    allowRelative: true,
    allowBlob: true,
    allowDataImage: true,
    allowDataVideo: true,
  });

/**
 * Chuẩn hóa URL media (ảnh / video / avatar) về giá trị an toàn hoặc fallback
 */
export const sanitizeSafeMediaUrl = (
  rawUrl,
  fallback = '',
  options = { allowRelative: true, allowDataImage: true, allowDataVideo: false, allowBlob: false }
) => {
  if (!rawUrl || typeof rawUrl !== 'string') return fallback;
  const clean = rawUrl.trim();
  return isSafeMediaUrl(clean, options) ? clean : fallback;
};

/**
 * Chuẩn hóa URL xem trước media (hỗ trợ blob:, data:image/, data:video/, http:, https:)
 */
export const sanitizeSafePreviewMediaUrl = (rawUrl, fallback = '') =>
  sanitizeSafeMediaUrl(rawUrl, fallback, {
    allowRelative: true,
    allowBlob: true,
    allowDataImage: true,
    allowDataVideo: true,
  });

/**
 * Nhận diện URL hoặc dữ liệu media có phải là Video trực tiếp hay không (.mp4, .webm, .mov, .ogg, /video/upload/, data:video/)
 * Giúp hiển thị đúng thẻ <video> thay vì <img> gây vỡ ảnh.
 */
export const isVideoUrl = (rawUrl, mediaTypeHint = '') => {
  if (mediaTypeHint === 'video') return true;
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const clean = rawUrl.trim();
  if (!clean) return false;
  const lower = clean.toLowerCase();
  if (lower.startsWith('data:video/')) return true;
  if (/\/video\/upload\//i.test(clean)) return true;
  if (/\.(mp4|webm|ogg|mov|m4v|mkv)(?:$|[?#])/i.test(clean)) return true;
  return false;
};

export const isVideoMediaUrl = isVideoUrl;

/**
 * Chuẩn hóa liên kết href an toàn (chặn javascript:, vbscript:, data:)
 */
export const sanitizeSafeHref = (rawUrl, fallback = '#') => {
  if (!rawUrl || typeof rawUrl !== 'string') return fallback;
  const clean = rawUrl.trim();
  if (!clean || /[\u0000-\u001F\u007F]/.test(clean)) return fallback;
  const lower = clean.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('vbscript:') || lower.startsWith('data:')) {
    return fallback;
  }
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
