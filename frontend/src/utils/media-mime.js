/**
 * Strict media MIME normalization & file validation helpers for Frontend uploads and Webcam recording.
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

export const IMAGE_INPUT_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif';
export const VIDEO_INPUT_ACCEPT = 'video/mp4,video/webm,video/quicktime';
export const BOTH_MEDIA_INPUT_ACCEPT = `${IMAGE_INPUT_ACCEPT},${VIDEO_INPUT_ACCEPT}`;

const ALLOWED_IMAGE_MIME_SET = new Set(ALLOWED_IMAGE_MIME_TYPES);
const ALLOWED_VIDEO_MIME_SET = new Set(ALLOWED_VIDEO_MIME_TYPES);
const ALLOWED_MEDIA_MIME_SET = new Set(ALLOWED_MEDIA_MIME_TYPES);

/**
 * Strips codec parameters (e.g. ";codecs=vp8,opus") and normalizes to lowercase base MIME.
 */
export const normalizeMimeType = (rawMime) => {
  if (!rawMime || typeof rawMime !== 'string') return '';
  return rawMime.split(';')[0].trim().toLowerCase();
};

/**
 * Validates whether a MIME string is in the allowed image/video whitelist.
 */
export const isAllowedMediaMime = (rawMime, mode = 'both') => {
  const base = normalizeMimeType(rawMime);
  if (!base) return false;
  if (mode === 'photo' || mode === 'image') return ALLOWED_IMAGE_MIME_SET.has(base);
  if (mode === 'video') return ALLOWED_VIDEO_MIME_SET.has(base);
  return ALLOWED_MEDIA_MIME_SET.has(base);
};

/**
 * Maps a raw MediaRecorder / Blob video MIME (including codecs) to a clean container MIME + extension.
 */
export const getCleanVideoMimeAndExt = (rawMime) => {
  const base = normalizeMimeType(rawMime);
  if (base === 'video/mp4') return { mimeType: 'video/mp4', ext: 'mp4' };
  if (base === 'video/quicktime') return { mimeType: 'video/quicktime', ext: 'mov' };
  if (base === 'video/x-matroska') return { mimeType: 'video/x-matroska', ext: 'mkv' };
  return { mimeType: 'video/webm', ext: 'webm' };
};

/**
 * Maps a File object's MIME/extension into a validated image/video category when browser omits MIME for rare video files.
 */
export const resolveValidatedMediaFile = (file, expectedMode = 'both') => {
  if (!file || typeof file !== 'object') {
    return { valid: false, mediaType: '', cleanMime: '', reason: 'Không tìm thấy tệp hợp lệ.' };
  }

  let baseMime = normalizeMimeType(file.type);
  if (baseMime === 'image/jpg') {
    baseMime = 'image/jpeg';
  }

  if (!baseMime && typeof file.name === 'string') {
    const lowerName = file.name.trim().toLowerCase();
    if (lowerName.endsWith('.mp4')) baseMime = 'video/mp4';
    else if (lowerName.endsWith('.webm')) baseMime = 'video/webm';
    else if (lowerName.endsWith('.mov')) baseMime = 'video/quicktime';
    else if (lowerName.endsWith('.mkv')) baseMime = 'video/x-matroska';
    else if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) baseMime = 'image/jpeg';
    else if (lowerName.endsWith('.png')) baseMime = 'image/png';
    else if (lowerName.endsWith('.webp')) baseMime = 'image/webp';
    else if (lowerName.endsWith('.gif')) baseMime = 'image/gif';
  }

  if (ALLOWED_IMAGE_MIME_SET.has(baseMime)) {
    if (expectedMode === 'video') {
      return {
        valid: false,
        mediaType: 'image',
        cleanMime: baseMime,
        reason: 'Tab Video ngắn chỉ chấp nhận tệp video (.mp4, .webm, .mov).',
      };
    }
    return { valid: true, mediaType: 'image', cleanMime: baseMime, reason: '' };
  }

  if (ALLOWED_VIDEO_MIME_SET.has(baseMime)) {
    if (expectedMode === 'photo' || expectedMode === 'image') {
      return {
        valid: false,
        mediaType: 'video',
        cleanMime: baseMime,
        reason: 'Tab Ảnh chỉ chấp nhận tệp ảnh (JPG, PNG, WEBP, GIF).',
      };
    }
    return { valid: true, mediaType: 'video', cleanMime: baseMime, reason: '' };
  }

  const label = baseMime || file.name || 'không xác định';
  return {
    valid: false,
    mediaType: '',
    cleanMime: baseMime,
    reason: `Định dạng tệp "${label}" không được hỗ trợ. Vui lòng chọn ảnh (JPG, PNG, WEBP, GIF) hoặc video (MP4, WebM, MOV).`,
  };
};
