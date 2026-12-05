import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useChat } from '../../context/ChatContext';
import { useAuth } from '../../context/AuthContext';
import { chatService } from '../../services/chatService';
import { formatDate } from '../../utils/formatDate';
import { LoadingSpinner } from '../common/LoadingSpinner';
import { playClickSound } from '../../utils/soundEffects';
import {
  getFabPos,
  saveFabPos,
  resolveAntiCollision,
  ensureInBounds,
  snapToNearestEdge,
} from '../../utils/floatingButtonManager';
import { maskSensitiveText } from '../../utils/sensitiveFilter';
import {
  isMessageFromCurrentUser,
  getStrangerConversationState,
} from '../../utils/chat-message-helpers';

const DEFAULT_EMPTY_AVATAR = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%2394a3b8'%3E%3Cpath fill-rule='evenodd' d='M12 2.25c-5.385 0-9.75 4.365-9.75 9.75s4.365 9.75 9.75 9.75 9.75-4.365 9.75-9.75S17.385 2.25 12 2.25zM12 7.5a3 3 0 100 6 3 3 0 000-6zm-6.75 10.5a7.48 7.48 0 0113.5 0 8.22 8.22 0 01-13.5 0z' clip-rule='evenodd'/%3E%3C/svg%3E";
const getSafeAvatar = (av) => (av && !av.includes('man.jpg') && !av.includes('google_avatar')) ? av : DEFAULT_EMPTY_AVATAR;

const STATUS_OPTIONS = [
  { id: 'online', label: 'Đang onl', icon: '🟢', color: '#10b981', desc: 'Trực tuyến & Sẵn sàng trò chuyện' },
  { id: 'busy', label: 'Đang bận / Treo máy', icon: '🟡', color: '#f59e0b', desc: 'Đang bận việc hoặc treo máy' },
  { id: 'offline', label: 'Đang off', icon: '⚪', color: '#94a3b8', desc: 'Ngoại tuyến / Tạm ẩn' },
];

export const AssistiveChatWidget = ({
  isCompanionOpen = false,
  onToggleCompanion,
  onCloseCompanion,
  isAiPlayerActive = false,
} = {}) => {
  const {
    isWidgetOpen,
    toggleWidget,
    closeWidget,
    activeTab,
    setActiveTab,
    sortBy,
    setSortBy,
    activeConversation,
    setActiveConversation,
    openChatWithUser,
    closeChat,
    unreadCount,
    fetchUnread,
    allowStrangerNotifications,
    toggleStrangerNotifications,
    friendsList,
    fetchFriends,
    handleAddFriend,
    handleRemoveFriend,
    myChatStatus,
    changeMyStatus,
    sseStatus,
  } = useChat();

  const { user, isAuthenticated, openLoginModal } = useAuth();

  // Danh sách hội thoại & tin nhắn
  const [conversations, setConversations] = useState([]);
  const [friends, setFriends] = useState([]);
  const [loadingList, setLoadingList] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);

  // Trạng thái trong phòng chat (active conversation)
  const [messages, setMessages] = useState([]);
  const [inputContent, setInputContent] = useState('');
  const [sending, setSending] = useState(false);
  const [convStatus, setConvStatus] = useState('accepted');
  const [isStranger, setIsStranger] = useState(false);
  const [isFriendState, setIsFriendState] = useState(false);

  const messagesEndRef = useRef(null);
  const statusMenuRef = useRef(null);
  const btnRef = useRef(null);
  const popupRef = useRef(null);

  // Vị trí nút nổi AssistiveTouch có thể kéo thả di dời tự do & chống va chạm
  const [btnPos, setBtnPos] = useState(() => {
    const raw = getFabPos('chat');
    return resolveAntiCollision('chat', raw, true);
  });

  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef({ mouseX: 0, mouseY: 0, btnX: 0, btnY: 0 });
  const hasMovedRef = useRef(false);

  // Giữ vị trí trong màn hình khi thay đổi kích thước cửa sổ (có chống bão sự kiện Debounce)
  useEffect(() => {
    let resizeTimer = null;
    const handleResize = () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        setBtnPos((prev) => {
          const bounded = ensureInBounds('chat', prev);
          const resolved = resolveAntiCollision('chat', bounded, true);
          saveFabPos('chat', resolved, false);
          return resolved;
        });
      }, 150);
    };
    window.addEventListener('resize', handleResize);
    return () => {
      clearTimeout(resizeTimer);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  // Lắng nghe sự kiện khi các nút khác (Viết tâm sự, Mascot lễ hội, Thanh Cài đặt App) di chuyển để tự động né tránh nếu bị đè
  useEffect(() => {
    const handleOtherMoved = (e) => {
      if (e.detail?.type !== 'chat') {
        setBtnPos((curr) => {
          const safe = resolveAntiCollision('chat', curr, true);
          if (safe.x !== curr.x || safe.y !== curr.y) {
            saveFabPos('chat', safe, false);
            return safe;
          }
          return curr;
        });
      }
    };
    window.addEventListener('freedom_fab_pos_changed', handleOtherMoved);
    return () => window.removeEventListener('freedom_fab_pos_changed', handleOtherMoved);
  }, []);

  // Kéo thả nút AssistiveTouch (Hỗ trợ cả Chuột và Cảm ứng điện thoại/máy tính bảng)
  const handleStartDrag = (clientX, clientY) => {
    dragStartRef.current = {
      mouseX: clientX,
      mouseY: clientY,
      btnX: btnPos.x,
      btnY: btnPos.y,
    };
    hasMovedRef.current = false;
    setIsDragging(true);
  };

  const handleMouseDown = (e) => {
    if (e.button !== 0) return;
    handleStartDrag(e.clientX, e.clientY);
  };

  const handleTouchStart = (e) => {
    if (e.touches.length === 1) {
      handleStartDrag(e.touches[0].clientX, e.touches[0].clientY);
    }
  };

  useEffect(() => {
    if (!isDragging) return;

    const handleMouseMove = (e) => {
      const dx = e.clientX - dragStartRef.current.mouseX;
      const dy = e.clientY - dragStartRef.current.mouseY;

      if (Math.hypot(dx, dy) > 5) {
        hasMovedRef.current = true;
      }

      const nextX = dragStartRef.current.btnX + dx;
      const nextY = dragStartRef.current.btnY + dy;
      setBtnPos(ensureInBounds('chat', { x: nextX, y: nextY }));
    };

    const handleTouchMove = (e) => {
      if (e.touches.length === 1) {
        const dx = e.touches[0].clientX - dragStartRef.current.mouseX;
        const dy = e.touches[0].clientY - dragStartRef.current.mouseY;

        if (Math.hypot(dx, dy) > 5) {
          hasMovedRef.current = true;
        }

        const nextX = dragStartRef.current.btnX + dx;
        const nextY = dragStartRef.current.btnY + dy;
        setBtnPos(ensureInBounds('chat', { x: nextX, y: nextY }));
      }
    };

    const handleEndDrag = () => {
      setIsDragging(false);

      if (hasMovedRef.current) {
        // Tự động hít (snap) về góc mép gần nhất & kiểm tra chống va chạm với nút Viết tâm sự
        setBtnPos((current) => {
          const snapped = snapToNearestEdge('chat', current);
          saveFabPos('chat', snapped, true);
          return snapped;
        });
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleEndDrag);
    window.addEventListener('touchmove', handleTouchMove);
    window.addEventListener('touchend', handleEndDrag);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleEndDrag);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleEndDrag);
    };
  }, [isDragging]);

  // Click-outside: Đóng cửa sổ chat khi bấm ra ngoài bất kỳ đâu
  useEffect(() => {
    if (!isWidgetOpen) return;

    const handleOutsideClick = (e) => {
      if (
        popupRef.current &&
        !popupRef.current.contains(e.target) &&
        btnRef.current &&
        !btnRef.current.contains(e.target)
      ) {
        closeWidget();
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick);

    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
    };
  }, [isWidgetOpen, closeWidget]);

  useEffect(() => {
    const handleForceCloseChat = () => {
      closeWidget();
    };
    window.addEventListener('freedom_close_assistive_chat', handleForceCloseChat);
    return () => {
      window.removeEventListener('freedom_close_assistive_chat', handleForceCloseChat);
    };
  }, [closeWidget]);

  useEffect(() => {
    if (isWidgetOpen) {
      try {
        window.dispatchEvent(new CustomEvent('freedom_close_ai_bot'));
      } catch (_) {}
    }
  }, [isWidgetOpen]);

  // Đóng chat popup sạch nếu người dùng đăng xuất
  useEffect(() => {
    if (!isAuthenticated && isWidgetOpen) {
      closeWidget();
    }
  }, [isAuthenticated, isWidgetOpen, closeWidget]);

  // Lấy dữ liệu hội thoại & danh bạ
  const fetchConversationsData = () => {
    setLoadingList(true);
    chatService
      .getConversations({ sortBy, q: searchQuery })
      .then((res) => {
        setConversations(res.data || []);
      })
      .catch((err) => console.warn('Lỗi lấy hội thoại:', err))
      .finally(() => setLoadingList(false));
  };

  const fetchFriendsData = () => {
    setLoadingList(true);
    chatService
      .getFriends({ sortBy, q: searchQuery })
      .then((res) => {
        setFriends(res.data || []);
      })
      .catch((err) => console.warn('Lỗi lấy bạn bè:', err))
      .finally(() => setLoadingList(false));
  };

  useEffect(() => {
    if (!isAuthenticated) return;
    if (isWidgetOpen && !activeConversation) {
      if (activeTab === 'messages') {
        fetchConversationsData();
      } else {
        fetchFriendsData();
      }
    }
  }, [isAuthenticated, isWidgetOpen, activeTab, sortBy, searchQuery, activeConversation]);

  // Lấy tin nhắn trong activeConversation
  const fetchActiveMessages = () => {
    if (!activeConversation?._id) return;
    chatService
      .getMessages(activeConversation._id)
      .then((res) => {
        if (res.data) {
          setMessages(res.data.messages || []);
          if (res.data.conversation) {
            setConvStatus(res.data.conversation.status || 'accepted');
            setIsStranger(Boolean(res.data.conversation.isStranger));
          }
          fetchUnread();
        }
      })
      .catch((err) => console.warn('Lỗi tin nhắn:', err));
  };

  const activeConvRef = useRef(activeConversation);
  activeConvRef.current = activeConversation;
  const isWidgetOpenRef = useRef(isWidgetOpen);
  isWidgetOpenRef.current = isWidgetOpen;
  const userRef = useRef(user);
  userRef.current = user;
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const conversationsRef = useRef(conversations);
  conversationsRef.current = conversations;

  // Khi mở một cuộc trò chuyện cụ thể: nạp tin nhắn ban đầu & đồng bộ lại khi SSE khôi phục kết nối
  useEffect(() => {
    if (!isAuthenticated || !activeConversation) return;
    setConvStatus(activeConversation.status || 'accepted');
    setIsStranger(Boolean(activeConversation.isStranger));
    setIsFriendState(Boolean(activeConversation.otherUser?.isFriend));
    fetchActiveMessages();

    const handleSseReconnect = () => {
      fetchActiveMessages();
    };
    window.addEventListener('freedom_chat_sse_reconnected', handleSseReconnect);
    return () => {
      window.removeEventListener('freedom_chat_sse_reconnected', handleSseReconnect);
    };
  }, [isAuthenticated, activeConversation]);

  // Fallback polling nhẹ 15s CHỈ CHẠY khi SSE đang mất kết nối hoặc bị chặn
  useEffect(() => {
    if (!isAuthenticated || !activeConversation || sseStatus === 'connected') return;

    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchActiveMessages();
    }, 15000);

    return () => clearInterval(timer);
  }, [isAuthenticated, activeConversation, sseStatus]);

  // Lắng nghe tin nhắn mới realtime từ SSE (cập nhật ngay khung chat & danh sách hội thoại)
  useEffect(() => {
    if (!isAuthenticated) return;

    const handleSseMessage = (e) => {
      const payload = e?.detail;
      const incomingMsg = payload?.message;
      if (!incomingMsg) return;

      const myId = String(userRef.current?._id || userRef.current?.id || '').trim();
      const senderId = String(payload.senderId || incomingMsg.sender?._id || '').trim();
      const receiverId = String(payload.receiverId || incomingMsg.receiver?._id || '').trim();
      const convId = String(payload.conversationId || incomingMsg.conversation || '').trim();

      const currentConv = activeConvRef.current;
      const activeOtherId = String(currentConv?.otherUser?._id || currentConv?.otherUser?.id || '').trim();
      const matchesOpenRoom = Boolean(
        currentConv &&
          (String(currentConv._id || '') === convId ||
            (activeOtherId &&
              ((senderId === activeOtherId && receiverId === myId) ||
                (senderId === myId && receiverId === activeOtherId))))
      );

      if (matchesOpenRoom) {
        setMessages((prev) => {
          if (incomingMsg._id && prev.some((m) => String(m._id) === String(incomingMsg._id))) {
            return prev;
          }
          return [...prev, incomingMsg];
        });
        if (payload.conversationStatus) {
          setConvStatus(payload.conversationStatus);
        }
        if (payload.isStranger !== undefined) {
          setIsStranger(Boolean(payload.isStranger));
        }
        if (senderId && senderId !== myId && isWidgetOpenRef.current && currentConv?._id) {
          chatService
            .getMessages(currentConv._id)
            .then(() => fetchUnread())
            .catch(() => {});
        }
      }

      const matchesConversationItem = (c) => {
        const cid = String(c._id || '');
        const oid = String(c.otherUser?._id || c.otherUser?.id || '');
        return (
          (convId && cid === convId) ||
          (oid && ((oid === senderId && receiverId === myId) || (senderId === myId && oid === receiverId)))
        );
      };

      const existsInList = (conversationsRef.current || []).some(matchesConversationItem);
      if (existsInList) {
        setConversations((prev) => {
          const idx = prev.findIndex(matchesConversationItem);
          if (idx === -1) return prev;
          const target = prev[idx];
          const isViewingTarget = Boolean(
            isWidgetOpenRef.current &&
              currentConv &&
              String(currentConv._id || '') === String(target._id || '')
          );
          const updatedConv = {
            ...target,
            lastMessage: {
              _id: incomingMsg._id,
              content: incomingMsg.content,
              sender: incomingMsg.sender,
              createdAt: incomingMsg.createdAt,
            },
            updatedAt: incomingMsg.createdAt,
            status: payload.conversationStatus || target.status,
            isStranger:
              payload.isStranger !== undefined ? Boolean(payload.isStranger) : target.isStranger,
            unreadCount:
              senderId !== myId && !isViewingTarget
                ? (target.unreadCount || 0) + 1
                : isViewingTarget
                ? 0
                : target.unreadCount || 0,
          };
          const rest = prev.filter((_, i) => i !== idx);
          return [updatedConv, ...rest];
        });
      } else if (isWidgetOpenRef.current && !currentConv && activeTabRef.current === 'messages') {
        chatService
          .getConversations({ sortBy, q: searchQuery })
          .then((res) => {
            if (res?.data) setConversations(res.data);
          })
          .catch(() => {});
      }
    };

    window.addEventListener('freedom_chat_sse_message', handleSseMessage);
    return () => {
      window.removeEventListener('freedom_chat_sse_message', handleSseMessage);
    };
  }, [isAuthenticated, fetchUnread, sortBy, searchQuery]);

  // Tự động cuộn xuống tin nhắn mới nhất
  useEffect(() => {
    if (!isAuthenticated) return;
    if (activeConversation && messages.length > 0) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [isAuthenticated, messages, activeConversation]);

  // Đóng menu trạng thái khi bấm ra ngoài
  useEffect(() => {
    if (!isAuthenticated) return;
    const handleOutsideClick = (e) => {
      if (statusMenuRef.current && !statusMenuRef.current.contains(e.target)) {
        setStatusMenuOpen(false);
      }
    };
    if (statusMenuOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isAuthenticated, statusMenuOpen]);

  // Chỉ hiển thị khi đã đăng nhập
  if (!isAuthenticated) return null;

  const { showReceiverBanner, showSenderPendingHint } = getStrangerConversationState({
    messages,
    currentUser: user,
    otherUser: activeConversation?.otherUser,
    isFriend: isFriendState || Boolean(activeConversation?.otherUser?.isFriend),
    isStranger,
    convStatus,
  });

  // Gửi tin nhắn
  const handleSendMessage = async (e) => {
    e?.preventDefault();
    if (!inputContent.trim() || sending || !activeConversation) return;

    // Tự động làm sạch & chèn dấu chấm vào từ ngữ nhạy cảm
    const contentToSend = maskSensitiveText(inputContent.trim());
    const shouldAutoAcceptOnReply = showReceiverBanner;
    setInputContent('');
    setSending(true);

    try {
      const receiverId = activeConversation.otherUser?._id || activeConversation.otherUser?.id;
      const res = await chatService.sendMessage({
        conversationId: activeConversation._id,
        receiverId,
        content: contentToSend,
      });

      if (res?.data) {
        setMessages((prev) => {
          if (prev.some((m) => m._id === res.data._id)) return prev;
          return [...prev, res.data];
        });
        if (shouldAutoAcceptOnReply) {
          setConvStatus('accepted');
          setIsStranger(false);
          chatService.acceptConversation(activeConversation._id).catch(() => {});
        }
        fetchUnread();
      }
    } catch (err) {
      alert(err.message || 'Không thể gửi tin nhắn lúc này. Vui lòng thử lại!');
    } finally {
      setSending(false);
    }
  };

  // Chấp nhận trò chuyện từ người lạ
  const handleAccept = async () => {
    if (!activeConversation) return;
    try {
      await chatService.acceptConversation(activeConversation._id);
      setConvStatus('accepted');
      setIsStranger(false);
      setConversations((prev) =>
        prev.map((c) =>
          c._id === activeConversation._id ? { ...c, status: 'accepted', isStranger: false } : c
        )
      );
      fetchUnread();
    } catch (err) {
      alert('Lỗi chấp nhận cuộc trò chuyện');
    }
  };

  // Bỏ qua / ẩn yêu cầu trò chuyện từ người lạ
  const handleDecline = async () => {
    if (!activeConversation) {
      closeChat();
      return;
    }
    try {
      await chatService.declineConversation(activeConversation._id);
      setConvStatus('rejected');
      setConversations((prev) =>
        prev.map((c) =>
          c._id === activeConversation._id ? { ...c, status: 'rejected' } : c
        )
      );
      fetchUnread();
    } catch (_) {
      // Vẫn đóng phòng chat an toàn nếu gặp sự cố mạng
    } finally {
      closeChat();
    }
  };

  // Kết bạn trong lúc chat
  const handleAddFriendInChat = async () => {
    if (!activeConversation?.otherUser?._id) return;
    try {
      await handleAddFriend(activeConversation.otherUser._id);
      setIsFriendState(true);
      setIsStranger(false);
      setConvStatus('accepted');
    } catch (err) {
      alert(err.message || 'Lỗi kết bạn');
    }
  };

  const currentStatusObj = STATUS_OPTIONS.find((s) => s.id === myChatStatus) || STATUS_OPTIONS[0];

  const getStatusBadge = (status) => {
    if (status === 'busy') return { icon: '🟡', label: 'Đang bận / Treo máy', color: '#f59e0b', className: 'status-busy' };
    if (status === 'offline') return { icon: '⚪', label: 'Đang off', color: '#94a3b8', className: 'status-offline' };
    return { icon: '🟢', label: 'Đang onl', color: '#10b981', className: 'status-online' };
  };

  const screenW = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const screenH = typeof window !== 'undefined' ? window.innerHeight : 800;
  const isMobile = screenW < 520;
  const isLeft = btnPos.x < screenW / 2;
  const isTop = btnPos.y < screenH / 2;

  // Tính toán vị trí cửa sổ chat: Z-index 10010 nằm trên dock 9995 nhưng dưới IdleMistVeil (10020) và UpdateToast (10045)
  const effectiveBtnY = isAiPlayerActive
    ? Math.max(16, Math.min(btnPos.y, screenH - 178))
    : btnPos.y;
  const dockWidth = btnRef.current?.offsetWidth || (screenW <= 480 ? 148 : 214);

  const popupStyle = {
    position: 'fixed',
    zIndex: 10010,
    width: isMobile ? 'calc(100vw - 24px)' : '375px',
    maxHeight: isMobile ? 'calc(100dvh - 90px)' : 'calc(100vh - 100px)',
  };

  if (isMobile) {
    popupStyle.left = '12px';
    popupStyle.right = '12px';
    popupStyle.bottom = isAiPlayerActive ? '176px' : '78px';
    popupStyle.top = 'auto';
  } else {
    if (isLeft) {
      const targetLeft = btnPos.x + dockWidth + 14;
      if (targetLeft + 380 > screenW) {
        popupStyle.left = `${Math.max(16, screenW - 390)}px`;
        popupStyle.right = 'auto';
      } else {
        popupStyle.left = `${targetLeft}px`;
        popupStyle.right = 'auto';
      }
    } else {
      const targetRight = screenW - btnPos.x + 14;
      if (targetRight + 380 > screenW) {
        popupStyle.right = `${Math.max(16, screenW - 390)}px`;
        popupStyle.left = 'auto';
      } else {
        popupStyle.right = `${targetRight}px`;
        popupStyle.left = 'auto';
      }
    }

    if (isTop) {
      popupStyle.top = `${Math.min(Math.max(70, effectiveBtnY), Math.max(70, screenH - 560))}px`;
      popupStyle.bottom = 'auto';
    } else {
      popupStyle.bottom = `${Math.min(Math.max(20, screenH - effectiveBtnY - 48), Math.max(20, screenH - 560))}px`;
      popupStyle.top = 'auto';
    }
  }

  const screenWidth = typeof document !== 'undefined' && document.documentElement.clientWidth
    ? document.documentElement.clientWidth
    : (typeof window !== 'undefined' ? window.innerWidth : 1200);
  const isRightSide = btnPos.x > screenWidth / 2;

  return (
    <>
      {/* ======================================================== */}
      {/* 1. THANH SPLIT-PILL HỢP NHẤT GÓC PHẢI DƯỚI (BẠN ĐỒNG HÀNH | TIN NHẮN) */}
      {/* ======================================================== */}
      <div
        ref={btnRef}
        className={`assistive-chat-touch-btn has-unified-split-dock ${
          isAuthenticated && isWidgetOpen ? 'has-chat-open' : ''
        } ${isCompanionOpen ? 'has-ai-open' : ''} ${isDragging ? 'is-dragging' : ''}`}
        style={{
          position: 'fixed',
          left: isDragging ? `${btnPos.x}px` : (!isRightSide ? '24px' : 'auto'),
          right: isDragging ? 'auto' : (isRightSide ? (screenWidth <= 640 ? '12px' : '32px') : 'auto'),
          top: `${effectiveBtnY}px`,
          bottom: 'auto',
          cursor: isDragging ? 'grabbing' : 'default',
          transition: isDragging
            ? 'none'
            : 'left 0.28s cubic-bezier(0.2, 0.8, 0.2, 1), top 0.28s cubic-bezier(0.2, 0.8, 0.2, 1), transform 0.2s, box-shadow 0.2s',
          touchAction: 'none',
        }}
        onMouseDown={handleMouseDown}
        onTouchStart={handleTouchStart}
        role="group"
        aria-label="Trợ lý Bạn Đồng Hành và Tin nhắn"
      >
        <div className="unified-dock-row">
          <button
            type="button"
            className={`unified-dock-half unified-dock-companion-btn ${isCompanionOpen ? 'is-active' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              if (hasMovedRef.current) {
                hasMovedRef.current = false;
                return;
              }
              playClickSound();
              if (!isCompanionOpen && isWidgetOpen) {
                closeWidget();
              }
              onToggleCompanion?.();
            }}
            aria-expanded={isCompanionOpen}
            aria-label={isCompanionOpen ? 'Thu gọn Bạn Đồng Hành AI' : 'Mở Bạn Đồng Hành AI'}
            title="Trò chuyện cùng Bạn Đồng Hành AI"
          >
            <span className="unified-dock-ai-orb" aria-hidden="true">
              {isCompanionOpen ? <i className="fa-solid fa-xmark"></i> : '🤖'}
            </span>
            <span className="unified-dock-companion-label">
              {isCompanionOpen ? 'Thu gọn AI' : 'Bạn Đồng Hành'}
            </span>
            <span className="unified-dock-companion-short" aria-hidden="true">
              {isCompanionOpen ? 'Đóng' : 'Trợ lý AI'}
            </span>
          </button>

          <span className="unified-dock-divider" aria-hidden="true" />

          <button
            type="button"
            className={`unified-dock-half unified-dock-chat-btn ${
              isAuthenticated && isWidgetOpen ? 'is-active' : ''
            }`}
            onClick={(e) => {
              e.stopPropagation();
              if (hasMovedRef.current) {
                hasMovedRef.current = false;
                return;
              }
              playClickSound();
              onCloseCompanion?.();
              if (!isAuthenticated) {
                openLoginModal?.();
                return;
              }
              toggleWidget();
            }}
            aria-expanded={isAuthenticated && isWidgetOpen}
            aria-label={
              !isAuthenticated
                ? 'Đăng nhập để mở Tin nhắn'
                : isWidgetOpen
                ? 'Đóng cửa sổ Tin nhắn'
                : 'Mở Tin nhắn Freedom'
            }
            title={
              !isAuthenticated
                ? 'Đăng nhập để nhắn tin với bạn bè'
                : isWidgetOpen
                ? 'Đóng cửa sổ tin nhắn'
                : 'Nhắn tin Freedom (Giữ thanh để kéo di dời)'
            }
          >
            <span className="unified-dock-chat-icon-wrap">
              <i
                className={`fa-solid ${
                  isAuthenticated && isWidgetOpen ? 'fa-xmark' : 'fa-comment-dots'
                }`}
                aria-hidden="true"
              ></i>
              {isAuthenticated && !isWidgetOpen && (
                <span
                  className="assistive-my-status-dot"
                  style={{ backgroundColor: currentStatusObj.color }}
                  title={`Trạng thái của bạn: ${currentStatusObj.label}`}
                />
              )}
              {isAuthenticated && !isWidgetOpen && unreadCount > 0 && (
                <span className="assistive-unread-counter">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </span>
          </button>
        </div>
      </div>

      {/* ======================================================== */}
      {/* 2. CỬA SỔ POPUP MINI GỌN GÀNG (CHỈ HIỂN THỊ KHI ĐÃ ĐĂNG NHẬP) */}
      {/* ======================================================== */}
      {isAuthenticated && isWidgetOpen && (
        <div
          ref={popupRef}
          className="assistive-chat-popup-window"
          style={popupStyle}
          onClick={(e) => e.stopPropagation()}
        >
          {/* ========================================== */}
          {/* TRƯỜNG HỢP 1: ĐANG XEM DANH SÁCH TIN NHẮN / BẠN BÈ */}
          {/* ========================================== */}
          {!activeConversation ? (
            <div className="assistive-list-view">
              {/* Header Mini Popup */}
              <div className="assistive-popup-header">
                <div className="assistive-header-user-status" ref={statusMenuRef}>
                  <img
                    src={getSafeAvatar(user?.avatar)}
                    alt={user?.name}
                    className="assistive-header-my-avatar"
                  />
                  {/* Status Picker Pill */}
                  <button
                    type="button"
                    className="assistive-status-selector-pill"
                    onClick={() => setStatusMenuOpen(!statusMenuOpen)}
                    title="Bấm để đổi trạng thái hoạt động của bạn"
                  >
                    <span>{currentStatusObj.icon}</span>
                    <span className="status-pill-txt">{currentStatusObj.label}</span>
                    <span className="status-pill-arrow">▾</span>
                  </button>

                  {/* Status Dropdown Menu */}
                  {statusMenuOpen && (
                    <div className="assistive-status-dropdown-menu">
                      <div className="status-dropdown-title">Chọn trạng thái hiển thị:</div>
                      {STATUS_OPTIONS.map((st) => (
                        <div
                          key={st.id}
                          className={`status-option-item ${myChatStatus === st.id ? 'active' : ''}`}
                          onClick={() => {
                            changeMyStatus(st.id);
                            setStatusMenuOpen(false);
                          }}
                        >
                          <span className="status-opt-icon">{st.icon}</span>
                          <div>
                            <strong className="status-opt-name">{st.label}</strong>
                            <span className="status-opt-desc">{st.desc}</span>
                          </div>
                          {myChatStatus === st.id && <span className="status-opt-check">✓</span>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Right controls: Realtime status, Stranger notification toggle & Close */}
                <div className="assistive-header-controls">
                  <span
                    className={`assistive-realtime-pill ${
                      sseStatus === 'connected' ? 'is-online' : 'is-reconnecting'
                    }`}
                    title={
                      sseStatus === 'connected'
                        ? 'Kết nối chat thời gian thực (SSE)'
                        : 'Đang kết nối lại chat thời gian thực...'
                    }
                    aria-live="polite"
                  >
                    <span className="realtime-dot" aria-hidden="true" />
                    <span className="realtime-label">
                      {sseStatus === 'connected' ? 'Realtime' : 'Đang kết nối lại...'}
                    </span>
                  </span>
                  <button
                    type="button"
                    className={`assistive-stranger-notif-btn ${allowStrangerNotifications ? 'on' : 'off'}`}
                    onClick={toggleStrangerNotifications}
                    title={
                      allowStrangerNotifications
                        ? 'Đang nhận thông báo người lạ (Bấm để tắt)'
                        : 'Đã tắt thông báo người lạ (Bấm để bật)'
                    }
                  >
                    {allowStrangerNotifications ? '🔔 Bật' : '🔕 Tắt'}
                  </button>

                  <button
                    type="button"
                    className="assistive-popup-close-btn"
                    onClick={closeWidget}
                    title="Đóng cửa sổ chat"
                  >
                    ✕
                  </button>
                </div>
              </div>

              {/* Segmented Navigation Tabs */}
              <div className="assistive-nav-tabs">
                <button
                  type="button"
                  className={`assistive-tab-btn ${activeTab === 'messages' ? 'active' : ''}`}
                  onClick={() => setActiveTab('messages')}
                >
                  💬 Tin nhắn
                  {unreadCount > 0 && <span className="tab-unread-dot">{unreadCount}</span>}
                </button>
                <button
                  type="button"
                  className={`assistive-tab-btn ${activeTab === 'friends' ? 'active' : ''}`}
                  onClick={() => setActiveTab('friends')}
                >
                  👥 Bạn bè ({friendsList.length})
                </button>
              </div>

              {/* Search & Sort Filters */}
              <div className="assistive-filters-bar">
                <input
                  type="text"
                  className="assistive-search-input"
                  placeholder={activeTab === 'messages' ? 'Tìm tin nhắn...' : 'Tìm bạn bè theo tên...'}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />

                <select
                  className="assistive-sort-select"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  title="Sắp xếp danh sách"
                >
                  <option value="recent">🕒 Gần nhất</option>
                  <option value="alphabet">🔤 Tên A-Z</option>
                  <option value="frequency">💬 Nhiều tin</option>
                </select>
              </div>

              {/* Content List Area */}
              <div className="assistive-scrollable-body">
                {loadingList ? (
                  <div style={{ padding: '30px 0' }}>
                    <LoadingSpinner message="Đang tải..." />
                  </div>
                ) : activeTab === 'messages' ? (
                  /* TAB 1: DANH SÁCH CUỘC TRÒ CHUYỆN */
                  conversations.length === 0 ? (
                    <div className="assistive-empty-box">
                      <span>💌</span>
                      <p>Chưa có cuộc trò chuyện nào.</p>
                      <small>Nhắn tin với người khác từ bình luận hoặc danh bạ bạn bè nhé!</small>
                    </div>
                  ) : (
                    <div className="assistive-conv-list">
                      {conversations.map((c) => {
                        const other = c.otherUser || {};
                        const stBadge = getStatusBadge(other.chatStatus);
                        const myId = (user?._id || user?.id || '').toString();
                        const requestedById = (c.requestedBy?._id || c.requestedBy || '').toString();
                        const lastSenderId = (c.lastMessage?.sender?._id || c.lastMessage?.sender?.id || c.lastMessage?.sender || '').toString();
                        const iInitiated = Boolean(
                          (requestedById && requestedById === myId) ||
                          (lastSenderId && lastSenderId === myId)
                        );
                        const isIncomingStrangerRequest = Boolean(
                          !other.isFriend &&
                          c.isStranger &&
                          c.status === 'pending' &&
                          c.lastMessage &&
                          !iInitiated
                        );

                        return (
                          <div
                            key={c._id}
                            className={`assistive-conv-item ${c.unreadCount > 0 ? 'unread' : ''}`}
                            onClick={() => openChatWithUser(other)}
                          >
                            <div className="assistive-conv-avatar-box">
                              <img
                                src={getSafeAvatar(other.avatar)}
                                alt={other.name}
                                className="assistive-conv-avatar"
                              />
                              {/* Dấu chấm trạng thái của đối phương */}
                              <span
                                className={`assistive-status-dot-sub ${stBadge.className}`}
                                title={`${other.name}: ${stBadge.label}`}
                              />
                            </div>

                            <div className="assistive-conv-meta">
                              <div className="assistive-conv-title-row">
                                <strong className="assistive-conv-name">{other.name}</strong>
                                <span className="assistive-conv-time">
                                  {formatDate(c.lastMessage?.createdAt || c.updatedAt)}
                                </span>
                              </div>

                              <div className="assistive-conv-sub-row">
                                <span className="assistive-conv-snippet">
                                  {isIncomingStrangerRequest
                                    ? '⚠️ Tin nhắn chờ từ người lạ...'
                                    : c.lastMessage?.content || 'Bắt đầu cuộc trò chuyện...'}
                                </span>

                                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                  {other.isFriend ? (
                                    <span className="assistive-friend-tag">Bạn bè</span>
                                  ) : (
                                    <span className="assistive-stranger-tag">Người lạ</span>
                                  )}
                                  {c.unreadCount > 0 && (
                                    <span className="assistive-unread-pill">{c.unreadCount}</span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )
                ) : (
                  /* TAB 2: DANH BẠ BẠN BÈ */
                  friends.length === 0 ? (
                    <div className="assistive-empty-box">
                      <span>👥</span>
                      <p>Chưa có bạn bè trong danh bạ.</p>
                      <small>Bấm "Kết bạn" ở bài viết hoặc bình luận để thêm họ vào đây!</small>
                    </div>
                  ) : (
                    <div className="assistive-friends-list">
                      {friends.map((f) => {
                        const stBadge = getStatusBadge(f.chatStatus);

                        return (
                          <div key={f._id} className="assistive-friend-card">
                            <div className="assistive-friend-avatar-box">
                              <img
                                src={getSafeAvatar(f.avatar)}
                                alt={f.name}
                                className="assistive-friend-avatar"
                              />
                              <span
                                className={`assistive-status-dot-sub ${stBadge.className}`}
                                title={`${f.name}: ${stBadge.label}`}
                              />
                            </div>

                            <div className="assistive-friend-info">
                              <strong className="assistive-friend-name">{f.name}</strong>
                              <span className="assistive-friend-status-desc" style={{ color: stBadge.color }}>
                                {stBadge.icon} {stBadge.label}
                              </span>
                              <span className="assistive-friend-job">{f.jobTitle || 'Thành viên'}</span>
                            </div>

                            <div className="assistive-friend-actions">
                              <button
                                type="button"
                                className="assistive-chat-action-btn"
                                onClick={() => openChatWithUser(f)}
                                title="Nhắn tin ngay"
                              >
                                💬 Chat
                              </button>
                              <Link
                                to={`/profile/${f._id}`}
                                className="assistive-profile-action-btn"
                                onClick={closeWidget}
                                title="Xem trang cá nhân"
                              >
                                👤
                              </Link>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )
                )}
              </div>
            </div>
          ) : (
            /* ========================================== */
            /* TRƯỜNG HỢP 2: ĐANG TRONG PHÒNG CHAT CỤ THỂ */
            /* ========================================== */
            <div className="assistive-chat-room-view">
              {/* Header Phòng Chat */}
              <div className="assistive-room-header">
                <button
                  type="button"
                  className="assistive-back-btn"
                  onClick={closeChat}
                  title="Quay lại danh sách tin nhắn"
                >
                  <i className="fa-solid fa-arrow-left"></i>
                </button>

                <div className="assistive-room-user-meta">
                  <div className="assistive-room-avatar-box">
                    <img
                      src={getSafeAvatar(activeConversation.otherUser?.avatar)}
                      alt={activeConversation.otherUser?.name}
                      className="assistive-room-avatar"
                    />
                    <span
                      className={`assistive-status-dot-sub ${
                        getStatusBadge(activeConversation.otherUser?.chatStatus).className
                      }`}
                    />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <h4 className="assistive-room-user-name">
                      {activeConversation.otherUser?.name}
                    </h4>
                    <div className="assistive-room-status-row">
                      <span
                        className="assistive-room-status-txt"
                        style={{
                          color: getStatusBadge(activeConversation.otherUser?.chatStatus).color,
                        }}
                      >
                        {getStatusBadge(activeConversation.otherUser?.chatStatus).icon}{' '}
                        {getStatusBadge(activeConversation.otherUser?.chatStatus).label}
                      </span>
                      <span
                        className={`assistive-realtime-pill ${
                          sseStatus === 'connected' ? 'is-online' : 'is-reconnecting'
                        }`}
                        title={
                          sseStatus === 'connected'
                            ? 'Kết nối chat thời gian thực (SSE)'
                            : 'Đang kết nối lại chat thời gian thực...'
                        }
                      >
                        <span className="realtime-dot" aria-hidden="true" />
                        <span className="realtime-label">
                          {sseStatus === 'connected' ? 'Realtime' : 'Đang kết nối lại...'}
                        </span>
                      </span>
                    </div>
                  </div>
                </div>

                <div className="assistive-room-header-actions">
                  {!isFriendState && (
                    <button
                      type="button"
                      className="assistive-room-add-friend-btn"
                      onClick={handleAddFriendInChat}
                      title="Kết bạn để lưu vào danh bạ"
                    >
                      + Bạn
                    </button>
                  )}
                  <button
                    type="button"
                    className="assistive-popup-close-btn"
                    onClick={closeWidget}
                    title="Đóng chat"
                  >
                    ✕
                  </button>
                </div>
              </div>

              {/* Banner chấp nhận chỉ hiển thị cho NGƯỜI NHẬN khi thỏa mãn 3 điều kiện */}
              {showReceiverBanner && (
                <div className="assistive-stranger-banner">
                  <div className="assistive-stranger-banner-top">
                    <span className="assistive-stranger-badge">
                      <span className="badge-shield">🛡️</span> Tin nhắn người lạ
                    </span>
                    <span className="assistive-stranger-hint">Bảo vệ quyền riêng tư</span>
                  </div>
                  <p className="assistive-stranger-desc">
                    <span className="warning-animated-icon">⚠️</span>
                    <span>
                      <strong>{activeConversation.otherUser?.name || 'Người dùng'}</strong> chưa có trong danh bạ bạn bè. Bạn có muốn trò chuyện không?
                    </span>
                  </p>
                  <div className="assistive-stranger-actions">
                    <button
                      type="button"
                      className="assistive-accept-btn"
                      onClick={handleAccept}
                      title="Chấp nhận lời mời trò chuyện"
                    >
                      <span className="btn-icon">✓</span> Chấp nhận
                    </button>
                    <button
                      type="button"
                      className="assistive-decline-btn"
                      onClick={handleDecline}
                      title="Bỏ qua và đóng cuộc trò chuyện"
                    >
                      <span className="btn-icon">✕</span> Bỏ qua
                    </button>
                  </div>
                </div>
              )}

              {/* Vùng hiển thị bong bóng tin nhắn */}
              <div className="assistive-messages-stream">
                {messages.length === 0 ? (
                  <div className="assistive-no-messages">
                    <span>👋</span>
                    <p>Hãy gửi lời chào đầu tiên tới {activeConversation.otherUser?.name}!</p>
                  </div>
                ) : (
                  messages.map((m) => {
                    const isMe = isMessageFromCurrentUser(m, user, activeConversation?.otherUser);
                    const isPendingStrangerMsg = !isMe && showReceiverBanner;

                    return (
                      <div
                        key={m._id}
                        className={`assistive-message-row ${isMe ? 'my-msg' : 'other-msg'} ${
                          isPendingStrangerMsg ? 'stranger-pending-msg' : ''
                        }`}
                      >
                        {!isMe && (
                          <img
                            src={getSafeAvatar(m.sender?.avatar)}
                            alt={m.sender?.name}
                            className="assistive-msg-bubble-avatar"
                          />
                        )}
                        <div className="assistive-bubble-wrap">
                          {isPendingStrangerMsg && (
                            <span className="stranger-msg-intro-tag">
                              ✨ Tin nhắn làm quen mới
                            </span>
                          )}
                          <div className="assistive-msg-bubble">
                            <span className="assistive-msg-bubble-text">{m.content}</span>
                          </div>
                          <span className="assistive-msg-time">{formatDate(m.createdAt)}</span>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Ghi chú nhỏ phía trên ô nhập cho người chủ động nhắn tin trước */}
              {showSenderPendingHint && (
                <div className="stranger-sender-hint-bar">
                  <i className="fa-solid fa-paper-plane" aria-hidden="true"></i>
                  <span>
                    Tin nhắn sẽ được gửi vào mục Tin nhắn chờ của{' '}
                    <strong>{activeConversation.otherUser?.name || 'đối phương'}</strong>
                  </span>
                </div>
              )}

              {/* Footer Soạn & Gửi Tin Nhắn */}
              <form noValidate onSubmit={handleSendMessage} className="assistive-input-footer">
                <input
                  type="text"
                  className="assistive-msg-input"
                  placeholder="Nhập tin nhắn... (Enter gửi)"
                  value={inputContent}
                  onChange={(e) => setInputContent(e.target.value)}
                  disabled={sending}
                  autoFocus
                />
                <button
                  type="submit"
                  className="assistive-send-btn"
                  disabled={!inputContent.trim() || sending}
                  title="Gửi tin nhắn"
                >
                  {sending ? (
                    <i className="fa-solid fa-spinner fa-spin"></i>
                  ) : (
                    <i className="fa-solid fa-paper-plane"></i>
                  )}
                </button>
              </form>
            </div>
          )}
        </div>
      )}
    </>
  );
};

