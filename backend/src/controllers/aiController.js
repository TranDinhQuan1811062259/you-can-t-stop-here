import { sendSuccess, sendError } from '../utils/apiResponse.js';
import {
  SYSTEM_INSTRUCTION,
  COMPANION_ACTIONS,
  validateAiChatPayload,
  isCrisisMessage,
  detectSuggestedActionsForText,
  buildCompanionFallbackReply,
  sanitizeAiText,
} from '../utils/aiGuard.js';

const GEMINI_TIMEOUT_MS = 15000;
const GEMINI_MAX_OUTPUT_TOKENS = 900;
const DEFAULT_FALLBACK_MODELS = Object.freeze([
  'gemini-3.5-flash-lite',
  'gemini-3.6-flash',
  'gemini-2.5-flash-lite',
  'gemini-3.8-flash',
]);

class GeminiUpstreamError extends Error {
  constructor({ model, httpStatus = 0, googleErrorStatus = '', googleErrorMessage = '' }) {
    const snippet = String(googleErrorMessage || 'Unknown Gemini API error').slice(0, 200);
    super(`[${model}] HTTP ${httpStatus}${googleErrorStatus ? ` (${googleErrorStatus})` : ''}: ${snippet}`);
    this.name = 'GeminiUpstreamError';
    this.model = model;
    this.httpStatus = httpStatus;
    this.googleErrorStatus = googleErrorStatus;
    this.googleErrorMessage = snippet;
  }
}

const stripSurroundingQuotes = (raw) => {
  const trimmed = String(raw || '').trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
};

const sanitizeLogSnippet = (raw) => {
  return String(raw || '')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
};

export const buildCandidateGeminiModels = (configuredModel = '') => {
  const cleanConfigured = stripSurroundingQuotes(configuredModel).replace(/^models\//i, '').trim();
  const candidates = [];
  if (cleanConfigured) {
    candidates.push(cleanConfigured);
  }
  for (const fallbackModel of DEFAULT_FALLBACK_MODELS) {
    if (!candidates.includes(fallbackModel)) {
      candidates.push(fallbackModel);
    }
  }
  return candidates;
};

/**
 * Extracts non-thought answer text cleanly from a Gemini generateContent JSON response.
 */
const extractGeminiReplyText = (payload) => {
  const parts = payload?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  const combined = parts
    .filter((p) => p && p.thought !== true && typeof p.text === 'string')
    .map((p) => p.text)
    .filter(Boolean)
    .join('\n')
    .trim();
  return sanitizeAiText(combined);
};

/**
 * Normalizes multi-turn history so Gemini receives alternating user/model turns ending with current user message.
 */
const buildAlternatingContents = (history = [], currentMessage = '') => {
  const normalized = [];
  for (const turn of history) {
    if (!turn || (turn.role !== 'user' && turn.role !== 'model') || !turn.text) continue;
    const prev = normalized[normalized.length - 1];
    if (prev && prev.role === turn.role) {
      prev.parts[0].text = `${prev.parts[0].text}\n${turn.text}`;
    } else {
      normalized.push({ role: turn.role, parts: [{ text: turn.text }] });
    }
  }

  while (normalized.length > 0 && normalized[0].role !== 'user') {
    normalized.shift();
  }

  const last = normalized[normalized.length - 1];
  if (last && last.role === 'user') {
    last.parts[0].text = `${last.parts[0].text}\n${currentMessage}`;
  } else {
    normalized.push({ role: 'user', parts: [{ text: currentMessage }] });
  }

  return normalized;
};

/**
 * Calls Google Gemini generateContent API over HTTPS with x-goog-api-key header & 15s abort guard.
 */
const requestGeminiSingleModel = async ({ apiKey, model, message, history }) => {
  const contents = buildAlternatingContents(history, message);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort();
  }, GEMINI_TIMEOUT_MS);

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent`;

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: SYSTEM_INSTRUCTION }],
        },
        contents,
        generationConfig: {
          maxOutputTokens: GEMINI_MAX_OUTPUT_TOKENS,
        },
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      let errJson = null;
      let rawText = '';
      try {
        rawText = await response.text();
        errJson = rawText ? JSON.parse(rawText) : null;
      } catch (_) {}

      const googleErrorStatus = sanitizeLogSnippet(errJson?.error?.status || '');
      const googleErrorMessage = sanitizeLogSnippet(
        errJson?.error?.message || rawText || response.statusText || `HTTP ${response.status}`
      );

      throw new GeminiUpstreamError({
        model,
        httpStatus: response.status,
        googleErrorStatus,
        googleErrorMessage,
      });
    }

    const json = await response.json();
    const replyText = extractGeminiReplyText(json);
    if (!replyText) {
      const finishReason = sanitizeLogSnippet(json?.candidates?.[0]?.finishReason || 'EMPTY');
      throw new GeminiUpstreamError({
        model,
        httpStatus: response.status,
        googleErrorStatus: finishReason,
        googleErrorMessage: `Gemini returned empty text candidate (${finishReason})`,
      });
    }

    return replyText;
  } catch (err) {
    if (err instanceof GeminiUpstreamError) {
      throw err;
    }
    const isAbort = err?.name === 'AbortError';
    throw new GeminiUpstreamError({
      model,
      httpStatus: isAbort ? 408 : 0,
      googleErrorStatus: isAbort ? 'DEADLINE_EXCEEDED' : sanitizeLogSnippet(err?.name || 'FETCH_ERROR'),
      googleErrorMessage: isAbort
        ? `Request timed out after ${GEMINI_TIMEOUT_MS}ms`
        : sanitizeLogSnippet(err?.message || 'Network request failed'),
    });
  } finally {
    clearTimeout(timeoutId);
  }
};

/**
 * Tries candidate Gemini Flash models sequentially when encountering 404 (not found/deprecated) or 429 (quota/rate limit).
 */
const requestGeminiCompanionWithFallback = async ({ apiKey, configuredModel, message, history }) => {
  const modelsToTry = buildCandidateGeminiModels(configuredModel);
  let lastError = null;

  for (let i = 0; i < modelsToTry.length; i += 1) {
    const model = modelsToTry[i];
    try {
      const replyText = await requestGeminiSingleModel({ apiKey, model, message, history });
      return { replyText, model };
    } catch (err) {
      lastError = err;
      const shouldTryNextModel =
        (err?.httpStatus === 404 || err?.httpStatus === 429) && i < modelsToTry.length - 1;

      if (shouldTryNextModel) {
        console.warn('[AI Companion] Model thử nghiệm gặp lỗi, chuyển model dự phòng nhẹ:', {
          model: err.model,
          httpStatus: err.httpStatus,
          googleErrorStatus: err.googleErrorStatus || 'N/A',
          googleErrorMessage: err.googleErrorMessage,
        });
        continue;
      }

      throw err;
    }
  }

  throw lastError;
};

/**
 * POST /api/ai/chat
 * Trò chuyện cùng Bạn Đồng Hành AI (Gemini Backend + Safety Guard + Graceful Local Fallback).
 */
export const chatWithCompanion = async (req, res) => {
  const validation = validateAiChatPayload(req.body);
  if (!validation.valid) {
    return sendError(res, {
      message: validation.error,
      status: 400,
    });
  }

  const { message, history } = validation;

  // Ưu tiên an toàn tâm lý tuyệt đối khi phát hiện tín hiệu khủng hoảng / tự hại cấp tính
  if (isCrisisMessage(message)) {
    const safetyReply = buildCompanionFallbackReply(message, history);
    return sendSuccess(res, {
      message: 'Phản hồi ưu tiên an toàn từ Bạn Đồng Hành',
      data: {
        reply: safetyReply.reply,
        suggestedActions: [COMPANION_ACTIONS.sos, COMPANION_ACTIONS.music],
        mode: 'fallback',
        isSafetyPriority: true,
      },
    });
  }

  const apiKey = stripSurroundingQuotes(process.env.GEMINI_API_KEY);
  const configuredModel = stripSurroundingQuotes(process.env.GEMINI_MODEL);

  if (!apiKey) {
    const fallback = buildCompanionFallbackReply(message, history);
    return sendSuccess(res, {
      message: 'Phản hồi từ Bạn Đồng Hành (chế độ dự phòng)',
      data: {
        reply: fallback.reply,
        suggestedActions: fallback.suggestedActions,
        mode: 'fallback',
        isSafetyPriority: false,
      },
    });
  }

  try {
    const { replyText } = await requestGeminiCompanionWithFallback({
      apiKey,
      configuredModel,
      message,
      history,
    });

    const suggestedActions = detectSuggestedActionsForText(message, replyText, false);
    return sendSuccess(res, {
      message: 'Phản hồi từ Bạn Đồng Hành Gemini AI',
      data: {
        reply: replyText,
        suggestedActions,
        mode: 'gemini',
        isSafetyPriority: false,
      },
    });
  } catch (err) {
    console.warn('[AI Companion] Chuyển sang chế độ dự phòng:', {
      model: err?.model || configuredModel || DEFAULT_FALLBACK_MODELS[0],
      httpStatus: err?.httpStatus ?? 0,
      googleErrorStatus: err?.googleErrorStatus || 'UNKNOWN',
      googleErrorMessage: sanitizeLogSnippet(err?.googleErrorMessage || err?.message || 'Upstream unavailable'),
    });

    const fallback = buildCompanionFallbackReply(message, history);
    return sendSuccess(res, {
      message: 'Phản hồi từ Bạn Đồng Hành (chế độ dự phòng)',
      data: {
        reply: fallback.reply,
        suggestedActions: fallback.suggestedActions,
        mode: 'fallback',
        isSafetyPriority: false,
      },
    });
  }
};
