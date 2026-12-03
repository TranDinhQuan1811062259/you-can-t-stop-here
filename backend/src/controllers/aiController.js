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

const GEMINI_TIMEOUT_MS = 8000;

/**
 * Extracts text cleanly from a Gemini generateContent JSON response.
 */
const extractGeminiReplyText = (payload) => {
  const parts = payload?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  const combined = parts
    .map((p) => (typeof p?.text === 'string' ? p.text : ''))
    .filter(Boolean)
    .join('\n')
    .trim();
  return sanitizeAiText(combined);
};

/**
 * Calls Google Gemini generateContent API over HTTPS with x-goog-api-key header & 8s abort guard.
 */
const requestGeminiCompanion = async ({ apiKey, model, message, history }) => {
  const normalizedHistory = [...history];
  while (normalizedHistory.length > 0 && normalizedHistory[0].role !== 'user') {
    normalizedHistory.shift();
  }

  const contents = [
    ...normalizedHistory.map((turn) => ({
      role: turn.role,
      parts: [{ text: turn.text }],
    })),
    {
      role: 'user',
      parts: [{ text: message }],
    },
  ];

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
          temperature: 0.72,
          maxOutputTokens: 450,
        },
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Gemini API HTTP ${response.status}`);
    }

    const json = await response.json();
    const replyText = extractGeminiReplyText(json);
    if (!replyText) {
      throw new Error('Gemini API returned empty text candidate');
    }

    return replyText;
  } finally {
    clearTimeout(timeoutId);
  }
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

  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  const model = String(process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim() || 'gemini-2.5-flash';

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
    const geminiReply = await requestGeminiCompanion({
      apiKey,
      model,
      message,
      history,
    });

    const suggestedActions = detectSuggestedActionsForText(message, geminiReply, false);
    return sendSuccess(res, {
      message: 'Phản hồi từ Bạn Đồng Hành Gemini AI',
      data: {
        reply: geminiReply,
        suggestedActions,
        mode: 'gemini',
        isSafetyPriority: false,
      },
    });
  } catch (err) {
    console.warn('[AI Companion] Chuyển sang chế độ dự phòng:', err?.name || err?.message || 'Upstream unavailable');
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
