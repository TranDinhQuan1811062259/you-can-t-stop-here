/**
 * Tiện ích kiểm tra, làm sạch chống XSS và chuẩn hóa phụ đề Video sang WebVTT (<= 50KB).
 * Hỗ trợ: .vtt (WebVTT), .srt (SubRip) và cú pháp nhanh `MM:SS - MM:SS | Nội dung`.
 */

export const MAX_SUBTITLE_BYTES = 50 * 1024;
const MAX_SUBTITLE_CUES = 500;

const RANGE_LINE_REGEX =
  /^\s*((?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)\s*-->\s*((?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)(?:\s+[^\n]*)?$/;
const QUICK_LINE_REGEX =
  /^\s*((?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)\s*[-–—]\s*((?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)\s*(?:\||:)\s*(.+)$/;

const createValidationError = (message) => {
  const err = new Error(message);
  err.statusCode = 400;
  return err;
};

/**
 * Loại bỏ toàn bộ thẻ HTML, script, event handler & ký tự điều khiển để phụ đề chỉ còn văn bản thuần an toàn.
 */
export const stripSubtitleUnsafeHtml = (rawLine = '') => {
  return String(rawLine || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]{0,2000}>/g, '')
    .replace(/\bon[a-z]+\s*=/gi, '')
    .replace(/(?:javascript|vbscript|data:text\/html)\s*:/gi, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
};

const parseTimestampToMs = (rawToken = '') => {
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

  return ((hours * 3600 + minutes * 60 + seconds) * 1000) + millis;
};

const formatMsToVtt = (totalMs) => {
  const safeMs = Math.max(0, Math.floor(totalMs));
  const hours = Math.floor(safeMs / 3600000);
  const minutes = Math.floor((safeMs % 3600000) / 60000);
  const seconds = Math.floor((safeMs % 60000) / 1000);
  const millis = safeMs % 1000;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
};

/**
 * Chuẩn hóa phụ đề (.vtt, .srt hoặc từng dòng `00:00 - 00:05 | Text`) thành WebVTT sạch, giới hạn <= 50KB.
 * Nếu có gắn transformer văn bản (ví dụ maskSensitiveText), sẽ áp dụng riêng cho phần chữ, giữ nguyên mốc thời gian.
 */
export const sanitizeSubtitleToVtt = (rawInput, textTransformer = null) => {
  if (rawInput === undefined || rawInput === null) return '';
  const strInput = String(rawInput).replace(/^\uFEFF/, '');
  if (!strInput.trim()) return '';

  const inputBytes = Buffer.byteLength(strInput, 'utf8');
  if (inputBytes > MAX_SUBTITLE_BYTES) {
    throw createValidationError('Dung lượng phụ đề video vượt quá giới hạn tối đa 50KB.');
  }

  const lines = strInput.replace(/\r\n?/g, '\n').split('\n');
  const cues = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.toUpperCase() === 'WEBVTT' || /^\d+$/.test(trimmed)) {
      continue;
    }

    const quickMatch = QUICK_LINE_REGEX.exec(trimmed);
    if (quickMatch) {
      const startMs = parseTimestampToMs(quickMatch[1]);
      const endMs = parseTimestampToMs(quickMatch[2]);
      const cleanText = stripSubtitleUnsafeHtml(quickMatch[3]);
      if (startMs !== null && endMs !== null && endMs > startMs && cleanText) {
        cues.push({
          startMs,
          endMs,
          text: typeof textTransformer === 'function' ? textTransformer(cleanText) : cleanText,
        });
      }
      if (cues.length >= MAX_SUBTITLE_CUES) break;
      continue;
    }

    const rangeMatch = RANGE_LINE_REGEX.exec(trimmed);
    if (rangeMatch) {
      const startMs = parseTimestampToMs(rangeMatch[1]);
      const endMs = parseTimestampToMs(rangeMatch[2]);
      const textParts = [];

      let j = i + 1;
      while (j < lines.length && lines[j].trim() !== '') {
        if (RANGE_LINE_REGEX.test(lines[j].trim()) || QUICK_LINE_REGEX.test(lines[j].trim())) {
          break;
        }
        const safePart = stripSubtitleUnsafeHtml(lines[j]);
        if (safePart) {
          textParts.push(typeof textTransformer === 'function' ? textTransformer(safePart) : safePart);
        }
        j += 1;
      }
      i = j - 1;

      const joinedText = textParts.join('\n').trim();
      if (startMs !== null && endMs !== null && endMs > startMs && joinedText) {
        cues.push({ startMs, endMs, text: joinedText });
      }
      if (cues.length >= MAX_SUBTITLE_CUES) break;
    }
  }

  if (cues.length === 0) {
    throw createValidationError(
      'Định dạng phụ đề chưa hợp lệ. Hãy tải tệp .vtt / .srt hoặc nhập theo mẫu: 00:00 - 00:05 | Nội dung phụ đề'
    );
  }

  const normalizedVtt = [
    'WEBVTT',
    '',
    ...cues.map((cue) => `${formatMsToVtt(cue.startMs)} --> ${formatMsToVtt(cue.endMs)}\n${cue.text}\n`),
  ]
    .join('\n')
    .trim();

  if (Buffer.byteLength(normalizedVtt, 'utf8') > MAX_SUBTITLE_BYTES) {
    throw createValidationError('Phụ đề sau chuẩn hóa vượt quá giới hạn tối đa 50KB.');
  }

  return normalizedVtt;
};
