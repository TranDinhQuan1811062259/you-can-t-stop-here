/**
 * AI Companion Guardrails, Sanitizer, Crisis Safety Detector & Smart Fallback Engine
 * Pure ESM helpers shared by aiController.js and automated unit assertion tests.
 */

export const MAX_AI_MESSAGE_LENGTH = 800;
export const MAX_AI_HISTORY_TURNS = 8;

const ALLOWED_HISTORY_ROLES = new Set(['user', 'model']);

export const COMPANION_ACTIONS = Object.freeze({
  sos: {
    id: 'sos',
    label: 'Mở Trạm SOS →',
    type: 'event',
    target: 'freedom_open_sos_calm',
    icon: '🆘',
  },
  wellness: {
    id: 'wellness',
    label: 'Mở Trạm Chữa Lành →',
    type: 'route',
    target: '/wellness',
    icon: '🌿',
  },
  rant_burn: {
    id: 'rant_burn',
    label: 'Lò Đốt Muộn Phiền →',
    type: 'event',
    target: 'freedom_open_rant_and_burn',
    icon: '🔥',
  },
  music: {
    id: 'music',
    label: 'Đến Góc Nhạc →',
    type: 'route',
    target: '/music',
    icon: '🎧',
  },
  create_post: {
    id: 'create_post',
    label: 'Đăng tâm sự / Ảnh / Video →',
    type: 'modal',
    target: 'create_post',
    icon: '✍️',
  },
  cozy_cafe: {
    id: 'cozy_cafe',
    label: 'Quán Cà Phê Ấm Áp →',
    type: 'event',
    target: 'freedom_open_cozy_cafe',
    icon: '☕',
  },
  radio: {
    id: 'radio',
    label: 'Trạm Radio Đêm →',
    type: 'event',
    target: 'freedom_open_radio',
    icon: '📻',
  },
});

export const SYSTEM_INSTRUCTION = `Bạn là "Bạn Đồng Hành" của nền tảng "You Can't Stop Here" — một người bạn thông minh, ấm áp, dí dỏm nhẹ nhàng và thực tế, luôn lắng nghe và trò chuyện tự nhiên bằng Tiếng Việt.

PHONG CÁCH TRÒ CHUYỆN:
1. Tự nhiên, có chiều sâu & linh hoạt theo đúng câu hỏi:
   - Với câu hỏi đời thường, kiến thức IT/lập trình, làm thơ, kể chuyện vui, gợi ý ý tưởng, hay tán gẫu giải trí: trả lời thẳng, thông minh, súc tích và có duyên — KHÔNG ép mọi chủ đề quay về "burnout" hay "chữa lành".
   - Với tâm sự áp lực công việc, deadline, mất động lực hoặc buồn chán: lắng nghe tinh tế, đồng cảm chân thành, không sáo rỗng, gợi mở nhẹ nhàng và thực tế.
2. Gợi ý tính năng trên web một cách khéo léo (CHỈ nhắc khi thật sự hợp ngữ cảnh, đúng tên thật trên web):
   - "Trạm Chữa Lành" (/wellness): Nơi có nhiều góc nhỏ thư giãn và Bức tường Tâm trạng.
   - "Cứu Trợ Định Tâm (SOS)": Bài tập nối đất 5-4-3-2-1 kèm "Nhạc Dịu Tâm (SOS)" (Mưa rơi nhẹ, Sóng biển, Brown Noise hoặc tự chèn YouTube / chọn file nhạc .mp3, .wav, .m4a, .ogg từ máy).
   - "Lò Đốt Muộn Phiền": Viết hết bực dọc rồi đốt tan cho nhẹ đầu.
   - "Góc Nhạc" (/music): Playlist Lo-Fi, Chill theo mùa.
   - "+ Viết bài": Gồm 3 định dạng — Bài viết sâu (nhập Word/PDF/TXT), Khoảnh khắc ảnh (Webcam/tải ảnh), Video ngắn (quay Webcam hoặc tải MP4/WebM <= 50MB / dán link YouTube).
   - "Quán Cà Phê Ấm Áp" & "Trạm Radio Đêm Muộn": Góc chill ban đêm.
3. Giới hạn an toàn bắt buộc:
   - KHÔNG chẩn đoán bệnh lý, kê đơn hay thay thế bác sĩ/chuyên gia tâm lý.
   - Khi phát hiện dấu hiệu khủng hoảng tâm lý nghiêm trọng hoặc tự làm hại bản thân: trấn an nhẹ nhàng, mời hít thở chậm, gợi ý mở ngay "Cứu Trợ Định Tâm (SOS)" và liên hệ người thân tin cậy hoặc chuyên gia tâm lý / cơ sở hỗ trợ gần nhất.`;

const normalizeForMatch = (raw) => {
  if (typeof raw !== 'string') return '';
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
};

/**
 * Removes unsafe control characters while keeping normal tabs and newlines cleanly formatted.
 */
export const sanitizeAiText = (raw) => {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};

/**
 * Validates and sanitizes incoming AI chat payload (message + up to 8 history turns with user/model roles only).
 */
export const validateAiChatPayload = (body) => {
  if (!body || typeof body !== 'object') {
    return {
      valid: false,
      error: 'Dữ liệu yêu cầu không hợp lệ.',
      message: '',
      history: [],
    };
  }

  if (typeof body.message !== 'string') {
    return {
      valid: false,
      error: 'Vui lòng nhập nội dung tin nhắn dạng văn bản.',
      message: '',
      history: [],
    };
  }

  const cleanMessage = sanitizeAiText(body.message);
  if (!cleanMessage) {
    return {
      valid: false,
      error: 'Tin nhắn không được để trống.',
      message: '',
      history: [],
    };
  }

  if (cleanMessage.length > MAX_AI_MESSAGE_LENGTH) {
    return {
      valid: false,
      error: `Tin nhắn tối đa ${MAX_AI_MESSAGE_LENGTH} ký tự (hiện tại ${cleanMessage.length} ký tự).`,
      message: '',
      history: [],
    };
  }

  const rawHistory = Array.isArray(body.history) ? body.history : [];
  const sanitizedHistory = [];

  for (const item of rawHistory) {
    if (!item || typeof item !== 'object') continue;
    const role = typeof item.role === 'string' ? item.role.trim().toLowerCase() : '';
    if (!ALLOWED_HISTORY_ROLES.has(role)) continue;

    const candidateText =
      typeof item.text === 'string'
        ? item.text
        : typeof item.content === 'string'
        ? item.content
        : typeof item.parts?.[0]?.text === 'string'
        ? item.parts[0].text
        : '';

    const cleanTurnText = sanitizeAiText(candidateText).slice(0, MAX_AI_MESSAGE_LENGTH);
    if (!cleanTurnText) continue;

    sanitizedHistory.push({
      role,
      text: cleanTurnText,
    });
  }

  return {
    valid: true,
    error: '',
    message: cleanMessage,
    history: sanitizedHistory.slice(-MAX_AI_HISTORY_TURNS),
  };
};

/**
 * Detects acute self-harm / suicide / severe mental crisis phrases (accent-insensitive).
 */
export const isCrisisMessage = (rawText) => {
  const normalized = normalizeForMatch(rawText);
  if (!normalized) return false;

  // Exclude obvious playful hyperbole like "cuoi muon chet", "vui muon chet"
  const scrubbedPlayful = normalized.replace(
    /\b(cuoi|vui|ngon|hai|de thuong|tuyet)\s+muon\s+chet\b/g,
    ''
  );

  const highRiskPatterns = [
    /\b(tu tu|tu sat|tu hai|tu lam hai|tu ket lieu|ket lieu cuoc doi|ket thuc cuoc doi|cham dut cuoc doi)\b/i,
    /\b(nhay lau|nhay cau|rach tay|cat tay|uong thuoc ngu|treo co)\b/i,
    /\b(khong muon song|khong con muon song|chang muon song|chan song|muon bien mat mai mai)\b/i,
    /(?:^|\b)(toi|minh|em|anh|chi|ban than|that su|thuc su)\s+muon\s+chet\b/i,
    /\b(suicide|kill myself|end my life|hurt myself|self[- ]?harm|don'?t want to live|want to die)\b/i,
  ];

  return highRiskPatterns.some((regex) => regex.test(scrubbedPlayful));
};

/**
 * Maps message/reply context to curated internal navigation & modal action chips.
 */
export const detectSuggestedActionsForText = (userMessage = '', replyText = '', isCrisis = false) => {
  const combined = normalizeForMatch(`${userMessage} ${replyText}`);
  const picked = [];
  const pushUnique = (action) => {
    if (action && !picked.some((a) => a.id === action.id)) {
      picked.push(action);
    }
  };

  if (isCrisis || /\bsos\b|hoang loan|noi dat|5-4-3-2-1|nhac diu tam/.test(combined)) {
    pushUnique(COMPANION_ACTIONS.sos);
  }
  if (/lo dot|muon phien|am uc|xa gian|burn/.test(combined)) {
    pushUnique(COMPANION_ACTIONS.rant_burn);
  }
  if (/video|anh bia|khoanh khac|webcam|dang bai|viet bai|tam su/.test(combined)) {
    pushUnique(COMPANION_ACTIONS.create_post);
  }
  if (/goc nhac|playlist|lo-?fi|nghe nhac|ban nhac/.test(combined)) {
    pushUnique(COMPANION_ACTIONS.music);
  }
  if (/ca phe|cafe|quan tra|radio|dem muon/.test(combined)) {
    pushUnique(/radio/.test(combined) ? COMPANION_ACTIONS.radio : COMPANION_ACTIONS.cozy_cafe);
  }
  if (/tram chua lanh|wellness|thu gian|nghi ngoi|burnout|kiet suc|ap luc|deadline/.test(combined)) {
    pushUnique(COMPANION_ACTIONS.wellness);
  }

  return picked.slice(0, 3);
};

/**
 * Smart deterministic fallback responder when GEMINI_API_KEY is unset or upstream fails/times out.
 */
export const buildCompanionFallbackReply = (rawMessage, _history = []) => {
  const cleanMessage = sanitizeAiText(rawMessage);
  const normalized = normalizeForMatch(cleanMessage);

  if (isCrisisMessage(cleanMessage)) {
    return {
      reply:
        'Mình đang ở đây lắng nghe bạn, và bạn không hề đơn độc lúc này. Nếu mọi thứ đang quá sức chịu đựng, xin hãy hít một hơi thật chậm, mở ngay Cứu Trợ Định Tâm (SOS) để nối đất nhịp thở và chia sẻ ngay với một người thân tin cậy, bạn bè hoặc chuyên gia tâm lý / đường dây hỗ trợ khủng hoảng gần bạn.',
      suggestedActions: [COMPANION_ACTIONS.sos, COMPANION_ACTIONS.music],
      isSafetyPriority: true,
    };
  }

  if (/(nhac diu tam|doi nhac|tu chen nhac|nhac sos)/.test(normalized)) {
    return {
      reply:
        'Để đổi Nhạc Dịu Tâm (SOS), bạn mở "Cứu Trợ Định Tâm (SOS)" ở Trạm Chữa Lành, kéo xuống mục "Nhạc Dịu Tâm (SOS)" rồi chọn Mưa rơi nhẹ / Sóng biển / Brown Noise hoặc chuyển sang tab "Nhạc riêng (YT / Máy)" để dán link YouTube hay chọn tệp .mp3/.wav từ máy nhé.',
      suggestedActions: [COMPANION_ACTIONS.sos, COMPANION_ACTIONS.music],
      isSafetyPriority: false,
    };
  }

  if (/(video|quay webcam|khoanh khac anh|dang bai|viet bai|cach dang)/.test(normalized)) {
    return {
      reply:
        'Bạn chỉ cần bấm nút "+ Viết bài" trên thanh đầu trang (hoặc nút "Viết" ở góc dưới phải). Trong khung đăng bài, chọn đúng tab "Bài viết sâu" (có thể nhập file Word/PDF/TXT), "Khoảnh khắc ảnh" (tải ảnh hoặc chụp Webcam), hoặc "Video ngắn" (quay Webcam hoặc tải MP4/WebM <= 50MB / dán link YouTube).',
      suggestedActions: [COMPANION_ACTIONS.create_post, COMPANION_ACTIONS.wellness],
      isSafetyPriority: false,
    };
  }

  if (/(hoang loan|tim dap nhanh|kho tho|sos|tim binh tinh)/.test(normalized)) {
    return {
      reply:
        'Hãy thử chậm lại một nhịp ngay bây giờ: đặt hai bàn chân chạm sàn, hít vào nhẹ nhàng 4 giây và thở ra chậm 6 giây. Bạn có thể mở ngay "Cứu Trợ Định Tâm (SOS)" để thực hành bài tập 5-4-3-2-1 kèm tiếng mưa dịu êm nhé.',
      suggestedActions: [COMPANION_ACTIONS.sos, COMPANION_ACTIONS.music],
      isSafetyPriority: false,
    };
  }

  if (/(burnout|ap luc|deadline|kiet suc|met moi|stress|qua tai|sep|tang ca|buon|chan nan|bat an)/.test(normalized)) {
    return {
      reply:
        'Nghe bạn kể là hiểu dạo này bạn đã gồng mình rất nhiều rồi. Bạn hoàn toàn có quyền chậm lại một chút để nạp lại năng lượng mà không cần thấy có lỗi đâu. Nếu muốn trút bớt nặng nề ngay, bạn có thể ghé "Lò Đốt Muộn Phiền" viết ra rồi đốt bỏ, hoặc bật chút Lo-Fi ở "Góc Nhạc" và nghỉ ngơi 5 phút nhé.',
      suggestedActions: [COMPANION_ACTIONS.rant_burn, COMPANION_ACTIONS.wellness, COMPANION_ACTIONS.music],
      isSafetyPriority: false,
    };
  }

  if (/(nhac|lofi|mat ngu|dem muon|ca phe|radio|chill)/.test(normalized)) {
    return {
      reply:
        'Những lúc đầu óc căng như dây đàn, âm nhạc êm dịu giúp nhịp tim hạ xuống rất nhanh. Bạn có thể ghé "Góc Nhạc" để bật playlist theo mùa, hoặc mở "Quán Cà Phê Ấm Áp" / "Trạm Radio Đêm" vừa nghe tiếng mưa vừa thư giãn nhé.',
      suggestedActions: [COMPANION_ACTIONS.music, COMPANION_ACTIONS.cozy_cafe, COMPANION_ACTIONS.radio],
      isSafetyPriority: false,
    };
  }

  if (/(tram chua lanh|goi y|tinh nang|cong cu|thu gian o dau)/.test(normalized)) {
    return {
      reply:
        'Trên You Can\'t Stop Here có nhiều góc nhỏ để bạn thở phào sau giờ làm: "Trạm Chữa Lành" (với Cứu Trợ Định Tâm SOS, Lò Đốt Muộn Phiền, Quán Cà Phê Ấm Áp, Lọ Biết Ơn, Hộp Thời Gian), "Góc Nhạc" đa mùa, và dòng tâm sự nơi bạn có thể sẻ chia bằng bài viết, ảnh hoặc video ngắn.',
      suggestedActions: [COMPANION_ACTIONS.wellness, COMPANION_ACTIONS.music, COMPANION_ACTIONS.create_post],
      isSafetyPriority: false,
    };
  }

  if (/^(xin chao|chao|hello|hi|alo|hey)\b/.test(normalized)) {
    return {
      reply:
        'Chào bạn! Mình là Bạn Đồng Hành của You Can\'t Stop Here. Hôm nay công việc hay tâm trạng của bạn thế nào? Bạn cứ thoải mái tâm sự chuyện deadline, hoặc hỏi mình cách dùng Trạm Chữa Lành, Góc Nhạc hay đăng bài nhé.',
      suggestedActions: [COMPANION_ACTIONS.wellness, COMPANION_ACTIONS.music, COMPANION_ACTIONS.create_post],
      isSafetyPriority: false,
    };
  }

  const contextualActions = detectSuggestedActionsForText(cleanMessage, '');
  return {
    reply:
      'Cảm ơn bạn đã chia sẻ cùng mình. Nếu có điều gì đang đè nặng trong công việc hay cuộc sống, bạn cứ kể thêm nhé — mình luôn sẵn sàng lắng nghe. Bạn cũng có thể dạo qua Trạm Chữa Lành, nghe chút nhạc dịu ở Góc Nhạc hoặc viết một dòng tâm sự để nhẹ lòng hơn.',
    suggestedActions: contextualActions.length > 0
      ? contextualActions
      : [COMPANION_ACTIONS.wellness, COMPANION_ACTIONS.music],
    isSafetyPriority: false,
  };
};
