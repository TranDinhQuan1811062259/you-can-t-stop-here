import apiClient from './apiClient';

export const aiService = {
  /**
   * Gửi tin nhắn tới AI Bot Đồng Hành (Backend Gemini API + Safety Guard + Graceful Fallback)
   * @param {{ message: string, history?: Array<{ role: 'user'|'model', text: string }> }} payload
   */
  chatWithCompanion: async ({ message, history = [] }) => {
    const cleanMessage = String(message || '').trim();
    const safeHistory = Array.isArray(history)
      ? history
          .filter(
            (turn) =>
              turn &&
              (turn.role === 'user' || turn.role === 'model') &&
              typeof turn.text === 'string' &&
              turn.text.trim().length > 0
          )
          .slice(-8)
          .map((turn) => ({
            role: turn.role,
            text: turn.text.trim().slice(0, 800),
          }))
      : [];

    const response = await apiClient.post(
      '/ai/chat',
      {
        message: cleanMessage,
        history: safeHistory,
      },
      {
        timeout: 20000,
      }
    );

    return response?.data || response;
  },
};
