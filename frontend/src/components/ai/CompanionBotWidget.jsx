import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { aiService } from '../../services/aiService';
import { playClickSound } from '../../utils/soundEffects';

const MAX_MESSAGE_LENGTH = 800;

const QUICK_PROMPT_CHIPS = [
  { id: 'burnout', label: 'Mình đang bị burnout...' },
  { id: 'video', label: 'Hướng dẫn đăng video ngắn' },
  { id: 'relax', label: 'Gợi ý góc thư giãn trên web' },
  { id: 'sos_music', label: 'Đổi nhạc dịu tâm ở đâu?' },
];

const INITIAL_WELCOME_MESSAGE = {
  id: 'welcome-1',
  role: 'model',
  text: 'Chào bạn! Mình là Bạn Đồng Hành của You Can\'t Stop Here. Hôm nay bạn có đang chịu nhiều áp lực deadline hay cần tìm góc thư giãn trên web không?',
  suggestedActions: [],
  isSafetyPriority: false,
};

export const CompanionBotWidget = ({
  onOpenCreatePost,
  hasChatDock = false,
  isAiPlayerActive = false,
}) => {
  const navigate = useNavigate();
  const { isAuthenticated, openLoginModal } = useAuth();

  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState([INITIAL_WELCOME_MESSAGE]);
  const [inputText, setInputText] = useState('');
  const [inputError, setInputError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [serviceMode, setServiceMode] = useState('online'); // 'online' | 'gemini' | 'fallback'

  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);
  const panelRef = useRef(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Phát sự kiện trạng thái AI Bot cho IdleMistVeil và điều phối khung chat bạn bè
  useEffect(() => {
    try {
      window.dispatchEvent(
        new CustomEvent('freedom_ai_bot_state_changed', { detail: { open: isOpen } })
      );
    } catch (_) {}
  }, [isOpen]);

  // Thu gọn AI Bot khi khung chat bạn bè mở lên để tránh che nhau
  useEffect(() => {
    const handleForceClose = () => {
      setIsOpen(false);
    };
    window.addEventListener('freedom_close_ai_bot', handleForceClose);
    return () => {
      window.removeEventListener('freedom_close_ai_bot', handleForceClose);
    };
  }, []);

  // Cuộn mượt xuống tin nhắn mới nhất
  useEffect(() => {
    if (!isOpen) return;
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [isOpen, messages, isLoading]);

  // Đóng nhanh bằng phím Escape
  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  const handleToggleOpen = () => {
    playClickSound();
    setIsOpen((prev) => {
      const next = !prev;
      if (next) {
        try {
          window.dispatchEvent(new CustomEvent('freedom_close_assistive_chat'));
        } catch (_) {}
      }
      return next;
    });
  };

  const handleResetConversation = () => {
    if (isLoading) return;
    playClickSound();
    setMessages([{ ...INITIAL_WELCOME_MESSAGE, id: `welcome-${Date.now()}` }]);
    setInputText('');
    setInputError('');
  };

  const sendMessageText = useCallback(
    async (rawText) => {
      const trimmed = String(rawText || '').trim();
      if (!trimmed) {
        setInputError('Vui lòng nhập nội dung tâm sự hoặc câu hỏi trước khi gửi.');
        return;
      }
      if (trimmed.length > MAX_MESSAGE_LENGTH) {
        setInputError(`Tin nhắn tối đa ${MAX_MESSAGE_LENGTH} ký tự (hiện tại ${trimmed.length}).`);
        return;
      }
      if (isLoading) return;

      setInputError('');
      const userTurn = {
        id: `user-${Date.now()}`,
        role: 'user',
        text: trimmed,
        suggestedActions: [],
      };

      const historyPayload = messages
        .filter((m) => m.id !== INITIAL_WELCOME_MESSAGE.id && !String(m.id).startsWith('welcome-'))
        .slice(-8)
        .map((m) => ({
          role: m.role === 'user' ? 'user' : 'model',
          text: m.text,
        }));

      setMessages((prev) => [...prev, userTurn]);
      setInputText('');
      setIsLoading(true);

      try {
        const result = await aiService.chatWithCompanion({
          message: trimmed,
          history: historyPayload,
        });
        if (!isMountedRef.current) return;

        const replyText =
          typeof result?.reply === 'string' && result.reply.trim()
            ? result.reply.trim()
            : 'Mình đang ở đây lắng nghe bạn. Bạn có thể chia sẻ thêm một chút hoặc mở Trạm Chữa Lành nhé.';

        const suggestedActions = Array.isArray(result?.suggestedActions)
          ? result.suggestedActions
          : [];

        if (result?.mode === 'gemini' || result?.mode === 'fallback') {
          setServiceMode(result.mode);
        }

        setMessages((prev) => [
          ...prev,
          {
            id: `model-${Date.now()}`,
            role: 'model',
            text: replyText,
            suggestedActions,
            isSafetyPriority: Boolean(result?.isSafetyPriority),
          },
        ]);
      } catch (err) {
        if (!isMountedRef.current) return;
        setServiceMode('fallback');
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: 'model',
            text:
              err?.message ||
              'Kết nối tạm thời hơi chậm. Bạn có thể thử gửi lại sau vài giây hoặc mở ngay Trạm SOS để thư giãn hít thở nhé.',
            suggestedActions: [
              {
                id: 'sos',
                label: 'Mở Trạm SOS →',
                type: 'event',
                target: 'freedom_open_sos_calm',
                icon: '🆘',
              },
              {
                id: 'wellness',
                label: 'Mở Trạm Chữa Lành →',
                type: 'route',
                target: '/wellness',
                icon: '🌿',
              },
            ],
            isSafetyPriority: false,
          },
        ]);
      } finally {
        if (isMountedRef.current) {
          setIsLoading(false);
          if (inputRef.current) {
            inputRef.current.focus();
          }
        }
      }
    },
    [isLoading, messages]
  );

  const handleSubmit = (e) => {
    e.preventDefault();
    sendMessageText(inputText);
  };

  const handleExecuteAction = (action) => {
    if (!action) return;
    playClickSound();

    const isNarrowScreen =
      typeof window !== 'undefined' &&
      (document.documentElement?.clientWidth || window.innerWidth) <= 640;

    if (action.type === 'modal' && action.target === 'create_post') {
      if (isNarrowScreen) setIsOpen(false);
      if (!isAuthenticated) {
        openLoginModal();
      } else if (onOpenCreatePost) {
        onOpenCreatePost();
      } else {
        window.dispatchEvent(new CustomEvent('freedom_open_create_post'));
      }
      return;
    }

    if (action.type === 'event' && action.target) {
      if (isNarrowScreen) setIsOpen(false);
      window.dispatchEvent(new CustomEvent(action.target));
      return;
    }

    if (action.type === 'route' && action.target) {
      if (isNarrowScreen) setIsOpen(false);
      navigate(action.target);
    }
  };

  const hasUserMessages = messages.some((m) => m.role === 'user');
  const launcherBottomOffset =
    (hasChatDock ? 84 : 24) + (isAiPlayerActive ? 92 : 0);

  return (
    <>
      {/* Nút kích hoạt AI Bot Đồng Hành ở góc dưới phải, chống đè tuyệt đối */}
      <button
        type="button"
        onClick={handleToggleOpen}
        className={`companion-bot-launcher ${isOpen ? 'is-open' : ''} ${
          hasChatDock ? 'above-chat-dock' : ''
        }`}
        style={{
          bottom: `${launcherBottomOffset}px`,
        }}
        aria-label={isOpen ? 'Thu gọn Bạn Đồng Hành AI' : 'Mở Bạn Đồng Hành AI'}
        aria-expanded={isOpen}
        title="Trò chuyện cùng Bạn Đồng Hành AI"
      >
        <span className="companion-bot-launcher-orb" aria-hidden="true">
          {isOpen ? '✕' : '🤖'}
        </span>
        <span className="companion-bot-launcher-label">
          {isOpen ? 'Thu gọn AI' : 'Bạn Đồng Hành'}
        </span>
        <span className="companion-bot-launcher-short" aria-hidden="true">
          {isOpen ? 'Đóng' : 'AI'}
        </span>
      </button>

      {/* Khung Chat Nổi 3D Glassmorphism */}
      {isOpen && (
        <section
          ref={panelRef}
          className={`companion-bot-panel ${hasChatDock ? 'above-chat-dock' : ''}`}
          style={{
            bottom: `${launcherBottomOffset + 54}px`,
          }}
          role="dialog"
          aria-modal="false"
          aria-label="Bạn Đồng Hành AI"
        >
          <header className="companion-bot-header">
            <div className="companion-bot-identity">
              <div className="companion-bot-avatar" aria-hidden="true">
                🌿
              </div>
              <div style={{ minWidth: 0 }}>
                <div className="companion-bot-title-row">
                  <h4>Bạn Đồng Hành AI</h4>
                  <span
                    className={`companion-bot-status ${
                      serviceMode === 'fallback' ? 'is-fallback' : 'is-online'
                    }`}
                  >
                    <span className="status-dot" aria-hidden="true" />
                    {serviceMode === 'fallback' ? 'Dự phòng' : 'Trực tuyến'}
                  </span>
                </div>
                <p className="companion-bot-subtitle">
                  Lắng nghe áp lực &amp; dẫn lối góc bình yên
                </p>
              </div>
            </div>

            <div className="companion-bot-header-actions">
              <button
                type="button"
                className="companion-bot-icon-btn"
                onClick={handleResetConversation}
                disabled={isLoading}
                title="Làm mới cuộc trò chuyện"
                aria-label="Làm mới cuộc trò chuyện"
              >
                <i className="fa-solid fa-rotate-right" aria-hidden="true" />
              </button>
              <button
                type="button"
                className="companion-bot-icon-btn"
                onClick={() => {
                  playClickSound();
                  setIsOpen(false);
                }}
                title="Thu gọn"
                aria-label="Thu gọn khung chat AI"
              >
                <i className="fa-solid fa-minus" aria-hidden="true" />
              </button>
            </div>
          </header>

          <div className="companion-bot-messages" role="log" aria-live="polite">
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`companion-bot-msg-row ${isUser ? 'is-user' : 'is-model'}`}
                >
                  <div
                    className={`companion-bot-bubble ${
                      msg.isSafetyPriority ? 'is-safety-priority' : ''
                    }`}
                  >
                    <div className="companion-bot-msg-text">{msg.text}</div>

                    {!isUser && Array.isArray(msg.suggestedActions) && msg.suggestedActions.length > 0 && (
                      <div className="companion-bot-actions-row">
                        {msg.suggestedActions.map((act) => (
                          <button
                            key={act.id}
                            type="button"
                            className={`companion-bot-action-chip ${
                              act.id === 'sos' ? 'is-sos' : ''
                            }`}
                            onClick={() => handleExecuteAction(act)}
                          >
                            {act.icon && <span aria-hidden="true">{act.icon}</span>}
                            <span>{act.label}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {!hasUserMessages && !isLoading && (
              <div className="companion-bot-quick-chips" aria-label="Câu hỏi gợi ý nhanh">
                {QUICK_PROMPT_CHIPS.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    className="companion-bot-quick-chip"
                    onClick={() => {
                      playClickSound();
                      sendMessageText(chip.label);
                    }}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            )}

            {isLoading && (
              <div className="companion-bot-msg-row is-model">
                <div className="companion-bot-bubble is-typing" aria-label="AI đang nhập câu trả lời">
                  <span className="typing-dot" />
                  <span className="typing-dot" />
                  <span className="typing-dot" />
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {inputError && (
            <div className="companion-bot-error-bar" role="alert">
              {inputError}
            </div>
          )}

          <form noValidate onSubmit={handleSubmit} className="companion-bot-input-bar">
            <input
              ref={inputRef}
              type="text"
              className="companion-bot-input"
              placeholder="Tâm sự điều làm bạn mệt hoặc hỏi tính năng..."
              value={inputText}
              maxLength={MAX_MESSAGE_LENGTH + 20}
              onChange={(e) => {
                setInputText(e.target.value);
                if (inputError) setInputError('');
              }}
              disabled={isLoading}
              aria-label="Nhập tin nhắn cho Bạn Đồng Hành AI"
            />
            <button
              type="submit"
              className="companion-bot-send-btn"
              disabled={isLoading || !inputText.trim()}
              aria-label="Gửi tin nhắn"
              title="Gửi"
            >
              {isLoading ? (
                <i className="fa-solid fa-spinner fa-spin" aria-hidden="true" />
              ) : (
                <i className="fa-solid fa-paper-plane" aria-hidden="true" />
              )}
            </button>
          </form>
        </section>
      )}
    </>
  );
};

export default CompanionBotWidget;
