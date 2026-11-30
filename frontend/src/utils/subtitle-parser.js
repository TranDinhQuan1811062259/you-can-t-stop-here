/**
 * Tiện ích phân tích & làm sạch phụ đề Video (WebVTT .vtt, SubRip .srt và cú pháp dòng `00:00 - 00:05 | Nội dung`).
 * Bảo mật XSS: Loại bỏ 100% thẻ HTML/script/event handler; chỉ xử lý và render dạng plain text.
 */

export const MAX_SUBTITLE_BYTES = 50 * 1024; // ~50KB
const MAX_SUBTITLE_CUES = 500;

const RANGE_LINE_REGEX =
  /^\s*((?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)\s*-->\s*((?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)(?:\s+[^\n]*)?$/;
const QUICK_LINE_REGEX =
  /^\s*((?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)\s*[-–—]\s*((?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)\s*(?:\||:)\s*(.+)$/;

export const getUtf8ByteLength = (text = '') => {
  const str = String(text || '');
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).length;
  }
  return str.length;
};

/**
 * Loại bỏ toàn bộ thẻ HTML, thẻ <script>/<style>, event handlers (onclick=...) và giao thức nguy hiểm.
 */
export const stripUnsafeSubtitleHtml = (rawLine = '') => {
  return String(rawLine || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]{0,2000}>/g, '')
    .replace(/\bon[a-z]+\s*=/gi, '')
    .replace(/(?:javascript|vbscript|data:text\/html)\s*:/gi, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
};

const parseTimestampToSeconds = (rawToken = '') => {
  const clean = String(rawToken || '').trim().replace(',', '.');
  const parts = clean.split(':');
  if (parts.length < 2 || parts.length > 3) return null;

  let hours = 0;
  let minutes = 0;
  let secRaw = '0';

  if (parts.length === 2) {
    minutes = Number.parseInt(parts[0], 10);
    secRaw = parts[1];
  } else {
    hours = Number.parseInt(parts[0], 10);
    minutes = Number.parseInt(parts[1], 10);
    secRaw = parts[2];
  }

  const [secPart, msPart = '0'] = secRaw.split('.');
  const seconds = Number.parseInt(secPart, 10);
  const millis = Number.parseInt(msPart.padEnd(3, '0').slice(0, 3), 10);

  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes) ||
    !Number.isFinite(seconds) ||
    !Number.isFinite(millis) ||
    hours < 0 ||
    minutes < 0 ||
    minutes > 59 ||
    seconds < 0 ||
    seconds > 59
  ) {
    return null;
  }

  return hours * 3600 + minutes * 60 + seconds + millis / 1000;
};

export const formatSecondsToVtt = (secondsTotal) => {
  const totalMs = Math.max(0, Math.round(Number(secondsTotal || 0) * 1000));
  const hours = Math.floor(totalMs / 3600000);
  const minutes = Math.floor((totalMs % 3600000) / 60000);
  const seconds = Math.floor((totalMs % 60000) / 1000);
  const millis = totalMs % 1000;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
};

/**
 * Phân tích đầu vào phụ đề (.vtt, .srt hoặc từng dòng `00:00 - 00:05 | Nội dung`) thành danh sách cue sạch & chuỗi WebVTT.
 */
export const parseSubtitleInputToVtt = (rawInput = '') => {
  const str = String(rawInput || '').replace(/^\uFEFF/, '');
  if (!str.trim()) {
    return { valid: true, vtt: '', cues: [], error: '' };
  }

  if (getUtf8ByteLength(str) > MAX_SUBTITLE_BYTES) {
    return {
      valid: false,
      vtt: '',
      cues: [],
      error: 'Dung lượng phụ đề vượt quá giới hạn tối đa 50KB.',
    };
  }

  const lines = str.replace(/\r\n?/g, '\n').split('\n');
  const cues = [];

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.toUpperCase() === 'WEBVTT' || /^\d+$/.test(trimmed)) {
      continue;
    }

    const quickMatch = QUICK_LINE_REGEX.exec(trimmed);
    if (quickMatch) {
      const startSeconds = parseTimestampToSeconds(quickMatch[1]);
      const endSeconds = parseTimestampToSeconds(quickMatch[2]);
      const text = stripUnsafeSubtitleHtml(quickMatch[3]);
      if (startSeconds !== null && endSeconds !== null && endSeconds > startSeconds && text) {
        cues.push({ startSeconds, endSeconds, text });
      }
      if (cues.length >= MAX_SUBTITLE_CUES) break;
      continue;
    }

    const rangeMatch = RANGE_LINE_REGEX.exec(trimmed);
    if (rangeMatch) {
      const startSeconds = parseTimestampToSeconds(rangeMatch[1]);
      const endSeconds = parseTimestampToSeconds(rangeMatch[2]);
      const textParts = [];

      let j = i + 1;
      while (j < lines.length && lines[j].trim() !== '') {
        if (RANGE_LINE_REGEX.test(lines[j].trim()) || QUICK_LINE_REGEX.test(lines[j].trim())) {
          break;
        }
        const safeLine = stripUnsafeSubtitleHtml(lines[j]);
        if (safeLine) textParts.push(safeLine);
        j += 1;
      }
      i = j - 1;

      const text = textParts.join('\n').trim();
      if (startSeconds !== null && endSeconds !== null && endSeconds > startSeconds && text) {
        cues.push({ startSeconds, endSeconds, text });
      }
      if (cues.length >= MAX_SUBTITLE_CUES) break;
    }
  }

  if (cues.length === 0) {
    return {
      valid: false,
      vtt: '',
      cues: [],
      error: 'Chưa nhận diện được mốc thời gian hợp lệ (Mẫu: 00:00 - 00:05 | Nội dung hoặc tệp .vtt/.srt).',
    };
  }

  const vtt = [
    'WEBVTT',
    '',
    ...cues.map(
      (cue) => `${formatSecondsToVtt(cue.startSeconds)} --> ${formatSecondsToVtt(cue.endSeconds)}\n${cue.text}\n`
    ),
  ]
    .join('\n')
    .trim();

  if (getUtf8ByteLength(vtt) > MAX_SUBTITLE_BYTES) {
    return {
      valid: false,
      vtt: '',
      cues: [],
      error: 'Phụ đề sau chuẩn hóa vượt quá giới hạn tối đa 50KB.',
    };
  }

  return { valid: true, vtt, cues, error: '' };
};

/**
 * Chuyển chuỗi WebVTT thành danh sách cue để render overlay phụ đề đồng bộ thời gian phát video.
 */
export const parseVttToCues = (vttText = '') => {
  if (!vttText || typeof vttText !== 'string') return [];
  const parsed = parseSubtitleInputToVtt(vttText);
  return parsed.valid ? parsed.cues : [];
};

/**
 * Tìm câu phụ đề đang hiển thị tại thời điểm currentTime (giây) của trình phát Video.
 */
export const findActiveSubtitleCue = (cues = [], currentTime = 0) => {
  if (!Array.isArray(cues) || cues.length === 0) return null;
  for (let i = 0; i < cues.length; i += 1) {
    const cue = cues[i];
    if (currentTime >= cue.startSeconds && currentTime <= cue.endSeconds) {
      return cue;
    }
  }
  return null;
};
