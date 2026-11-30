import React, { useState, useEffect, useRef, useCallback } from 'react';
import { playClickSound, playSingingBowlSound, playWarmthSound } from '../../utils/soundEffects';
import { useAuth } from '../../context/AuthContext';
import { useMusic, pauseSystemMusic } from '../../context/MusicContext';
import { authService } from '../../services/authService';
import { extractStrictYouTubeId, buildYouTubeNocookieEmbedUrl } from '../../utils/youtube-url';
import { SOS_SOUND_PRESETS, SosCalmingAudioEngine } from '../../utils/sos-calming-audio';

const ALLOWED_LOCAL_AUDIO_MIMES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/aac',
  'audio/ogg',
]);

const ALLOWED_LOCAL_AUDIO_EXT_REGEX = /\.(mp3|wav|m4a|ogg)$/i;

const GROUNDING_STEPS = [
  {
    step: 5,
    title: '👀 5 Thứ bạn nhìn thấy quanh mình lúc này',
    description: 'Chậm rãi đảo mắt quanh phòng và bấm chọn 5 đồ vật thật bạn đang nhìn thấy:',
    items: ['💻 Màn hình máy tính', '☕ Chiếc cốc uống nước', '🖐️ Đôi bàn tay của bạn', '🪟 Khung cửa sổ / Bầu trời', '🌿 Một chậu cây hoặc vật thể gần bạn'],
  },
  {
    step: 4,
    title: '✋ 4 Thứ bạn có thể chạm và cảm nhận xúc giác',
    description: 'Tập trung vào cơ thể và cảm nhận sự tiếp xúc vật lý xung quanh:',
    items: ['🪵 Mặt bàn làm việc mát rượi', '🪑 Chiếc ghế đang nâng đỡ lưng bạn', '👕 Lớp vải áo mềm mại trên vai', '👣 Đôi bàn chân vững chãi chạm sàn'],
  },
  {
    step: 3,
    title: '👂 3 Âm thanh bạn đang nghe thấy',
    description: 'Lắng nghe những rung động âm thanh thật dịu êm xung quanh:',
    items: ['🌬️ Tiếng quạt gió hoặc máy tính', '🫁 Tiếng hơi thở êm dịu của chính bạn', '🚗 Tiếng xe cộ hoặc gió thoảng xa xa'],
  },
  {
    step: 2,
    title: '👃 2 Mùi hương bạn ngửi thấy',
    description: 'Hít một hơi thật sâu qua cánh mũi và cảm nhận:',
    items: ['☕ Thoang thoảng mùi nước ấm / cà phê', '🌿 Mùi không khí trong lành của căn phòng'],
  },
  {
    step: 1,
    title: '💖 1 Điều tốt đẹp bạn biết ơn lúc này',
    description: 'Đặt tay lên ngực và gửi một lời cảm ơn đến chính bạn:',
    items: ['✨ Bạn vẫn đang thở, và bạn vừa dũng cảm vượt qua khoảnh khắc hoảng loạn nhất!'],
  },
];

export const EmergencyCalmModal = ({ isOpen, onClose }) => {
  const { user, isAuthenticated, updateUserProfile } = useAuth();
  const music = useMusic();

  const [currentStepIdx, setCurrentStepIdx] = useState(0);
  const [checkedItems, setCheckedItems] = useState({});
  const [isCompleted, setIsCompleted] = useState(false);

  // Nhạc Dịu Tâm (SOS) — KHÔNG autoplay khi mở modal
  const [musicTab, setMusicTab] = useState('ambient'); // 'ambient' | 'custom'
  const [activePreset, setActivePreset] = useState('');
  const [volume, setVolume] = useState(0.55);
  const [youtubeInput, setYoutubeInput] = useState('');
  const [activeYoutubeId, setActiveYoutubeId] = useState('');
  const [showYoutubeIframe, setShowYoutubeIframe] = useState(false);
  const [savingYoutubeUrl, setSavingYoutubeUrl] = useState(false);
  const [localAudioUrl, setLocalAudioUrl] = useState('');
  const [localAudioName, setLocalAudioName] = useState('');
  const [audioError, setAudioError] = useState('');
  const [audioNotice, setAudioNotice] = useState('');

  const calmingEngineRef = useRef(null);
  const localAudioRef = useRef(null);
  const localAudioUrlRef = useRef('');
  const localFileInputRef = useRef(null);

  const revokeLocalAudioUrl = useCallback(() => {
    if (localAudioRef.current) {
      try {
        localAudioRef.current.pause();
        localAudioRef.current.removeAttribute('src');
        localAudioRef.current.load();
      } catch (_) {}
    }
    if (localAudioUrlRef.current && localAudioUrlRef.current.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(localAudioUrlRef.current);
      } catch (_) {}
    }
    localAudioUrlRef.current = '';
    setLocalAudioUrl('');
    setLocalAudioName('');
  }, []);

  const stopAllSosAudio = useCallback(() => {
    if (calmingEngineRef.current) {
      calmingEngineRef.current.dispose();
      calmingEngineRef.current = null;
    }
    setActivePreset('');
    revokeLocalAudioUrl();
    setShowYoutubeIframe(false);
  }, [revokeLocalAudioUrl]);

  const pauseBackgroundMusic = useCallback(() => {
    try {
      pauseSystemMusic();
      music?.pause?.();
    } catch (_) {}
  }, [music]);

  const handleClose = useCallback(() => {
    stopAllSosAudio();
    if (onClose) onClose();
  }, [onClose, stopAllSosAudio]);

  // Kích hoạt chuông chánh niệm khi mở modal (KHÔNG autoplay nhạc dịu tâm); dọn dẹp tài nguyên khi đóng
  useEffect(() => {
    if (isOpen) {
      playSingingBowlSound();
      setCurrentStepIdx(0);
      setCheckedItems({});
      setIsCompleted(false);
      setAudioError('');
      setAudioNotice('');
      setShowYoutubeIframe(false);

      const savedUrl = typeof user?.sosCalmingMusicUrl === 'string' ? user.sosCalmingMusicUrl.trim() : '';
      const savedYtId = extractStrictYouTubeId(savedUrl);
      setYoutubeInput(savedYtId ? savedUrl : '');
      setActiveYoutubeId(savedYtId || '');
    } else {
      stopAllSosAudio();
    }
  }, [isOpen, user?.sosCalmingMusicUrl, stopAllSosAudio]);

  // Dọn dẹp triệt để Web Audio Context và ObjectURL khi component unmount
  useEffect(() => {
    return () => {
      if (calmingEngineRef.current) {
        calmingEngineRef.current.dispose();
        calmingEngineRef.current = null;
      }
      if (localAudioUrlRef.current && localAudioUrlRef.current.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(localAudioUrlRef.current);
        } catch (_) {}
        localAudioUrlRef.current = '';
      }
    };
  }, []);

  const handleTogglePreset = async (presetId) => {
    playClickSound();
    setAudioError('');
    setAudioNotice('');

    if (activePreset === presetId) {
      if (calmingEngineRef.current) {
        calmingEngineRef.current.stop();
      }
      setActivePreset('');
      return;
    }

    // Dừng mọi nguồn âm thanh xung đột & nhạc nền hệ thống trước khi phát
    revokeLocalAudioUrl();
    setShowYoutubeIframe(false);
    pauseBackgroundMusic();

    try {
      if (!calmingEngineRef.current) {
        calmingEngineRef.current = new SosCalmingAudioEngine();
      }
      await calmingEngineRef.current.play(presetId, volume);
      setActivePreset(presetId);
    } catch (err) {
      console.warn('[EmergencyCalmModal] Audio play failed:', err);
      setActivePreset('');
      setAudioError('Trình duyệt đang tạm chặn phát âm thanh — vui lòng chạm lại nút vừa chọn để nghe.');
    }
  };

  const handleVolumeChange = (e) => {
    const nextVol = Math.max(0, Math.min(1, Number(e.target.value)));
    setVolume(nextVol);
    if (calmingEngineRef.current) {
      calmingEngineRef.current.setVolume(nextVol);
    }
    if (localAudioRef.current) {
      localAudioRef.current.volume = nextVol;
    }
  };

  const handleApplyYoutube = async (e) => {
    e.preventDefault();
    playClickSound();
    setAudioError('');
    setAudioNotice('');

    const trimmed = youtubeInput.trim();
    if (!trimmed) {
      setAudioError('Vui lòng dán đường dẫn YouTube hợp lệ (youtube.com, youtu.be hoặc Shorts).');
      return;
    }

    const ytId = extractStrictYouTubeId(trimmed);
    if (!ytId) {
      setAudioError(
        'Link YouTube không hợp lệ hoặc không an toàn. Chỉ hỗ trợ youtube.com/watch?v=..., youtu.be/... và youtube.com/shorts/...'
      );
      return;
    }

    if (calmingEngineRef.current) {
      calmingEngineRef.current.stop();
    }
    setActivePreset('');
    revokeLocalAudioUrl();
    pauseBackgroundMusic();

    const canonicalUrl = `https://www.youtube.com/watch?v=${ytId}`;
    setYoutubeInput(canonicalUrl);
    setActiveYoutubeId(ytId);
    setShowYoutubeIframe(true);

    if (isAuthenticated) {
      setSavingYoutubeUrl(true);
      try {
        const res = await authService.updateProfile({ sosCalmingMusicUrl: canonicalUrl });
        if (res?.data) {
          updateUserProfile(res.data);
        }
        setAudioNotice('✓ Đã mở trình phát YouTube và lưu link vào tài khoản của bạn.');
      } catch (err) {
        setAudioNotice(
          err?.response?.data?.message ||
            'Đã mở trình phát YouTube cho phiên này (chưa thể lưu vào máy chủ lúc này).'
        );
      } finally {
        setSavingYoutubeUrl(false);
      }
    } else {
      setAudioNotice('Đang dùng tạm trong phiên SOS hiện tại (đăng nhập để lưu vào tài khoản).');
    }
  };

  const handleClearYoutube = async () => {
    playClickSound();
    setAudioError('');
    setAudioNotice('');
    setShowYoutubeIframe(false);
    setActiveYoutubeId('');
    setYoutubeInput('');

    if (isAuthenticated && user?.sosCalmingMusicUrl) {
      setSavingYoutubeUrl(true);
      try {
        const res = await authService.updateProfile({ sosCalmingMusicUrl: '' });
        if (res?.data) {
          updateUserProfile(res.data);
        }
      } catch (_) {} finally {
        setSavingYoutubeUrl(false);
      }
    }
  };

  const handlePickLocalAudio = async (e) => {
    const file = e.target.files?.[0];
    if (e.target) {
      e.target.value = '';
    }
    if (!file) return;

    setAudioError('');
    setAudioNotice('');

    const baseMime = String(file.type || '').split(';')[0].trim().toLowerCase();
    const isMimeAllowed = baseMime ? ALLOWED_LOCAL_AUDIO_MIMES.has(baseMime) : false;
    const isExtAllowed = ALLOWED_LOCAL_AUDIO_EXT_REGEX.test(String(file.name || '').trim());

    if (!isMimeAllowed && !isExtAllowed) {
      setAudioError('Chỉ hỗ trợ file nhạc .mp3, .wav, .m4a hoặc .ogg từ máy của bạn.');
      return;
    }

    if (calmingEngineRef.current) {
      calmingEngineRef.current.stop();
    }
    setActivePreset('');
    setShowYoutubeIframe(false);
    revokeLocalAudioUrl();
    pauseBackgroundMusic();

    try {
      const nextUrl = URL.createObjectURL(file);
      localAudioUrlRef.current = nextUrl;
      setLocalAudioUrl(nextUrl);
      setLocalAudioName(file.name || 'Tệp âm thanh của bạn');
      setAudioNotice('✓ Đã nạp tệp nhạc từ máy — bấm Play để nghe với âm lượng dịu nhẹ.');
    } catch (err) {
      setAudioError('Không thể đọc tệp nhạc từ thiết bị: ' + (err?.message || 'lỗi không xác định'));
    }
  };

  if (!isOpen) return null;

  const currentStepData = GROUNDING_STEPS[currentStepIdx];
  const stepRequiredCount = currentStepData.items.length;
  const stepCheckedCount = (checkedItems[currentStepIdx] || []).length;
  const isStepDone = stepCheckedCount >= stepRequiredCount;

  const handleToggleItem = (idx) => {
    playClickSound();
    const currentList = checkedItems[currentStepIdx] || [];
    const nextList = currentList.includes(idx)
      ? currentList.filter((i) => i !== idx)
      : [...currentList, idx];

    setCheckedItems({ ...checkedItems, [currentStepIdx]: nextList });
  };

  const handleNextStep = () => {
    if (!isStepDone) return;
    playSingingBowlSound();
    if (currentStepIdx < GROUNDING_STEPS.length - 1) {
      setCurrentStepIdx((prev) => prev + 1);
    } else {
      setIsCompleted(true);
      playWarmthSound();
    }
  };

  const activeYoutubeEmbedUrl = activeYoutubeId
    ? buildYouTubeNocookieEmbedUrl(activeYoutubeId)
    : '';

  return (
    <div
      className="modal-backdrop emergency-calm-backdrop"
      onClick={handleClose}
      style={{
        zIndex: 100000,
        position: 'fixed',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        background: 'radial-gradient(circle at 50% 50%, rgba(4, 30, 36, 0.94) 0%, rgba(15, 23, 42, 0.98) 100%)',
        backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)',
      }}
    >
      <div
        className="emergency-calm-box"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '95%',
          maxWidth: '560px',
          background: 'linear-gradient(160deg, #081720 0%, #040e14 100%)',
          border: '1.5px solid rgba(45, 212, 191, 0.45)',
          borderRadius: '26px',
          padding: '28px 24px',
          color: '#ffffff',
          boxShadow: '0 30px 80px rgba(0,0,0,0.9), 0 0 40px rgba(13, 148, 136, 0.35)',
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          boxSizing: 'border-box',
          animation: 'fadeInUp 0.3s ease',
        }}
      >
        {/* Nút thoát */}
        <button
          type="button"
          onClick={handleClose}
          aria-label="Đóng Trạm Cứu Trợ Định Tâm"
          style={{
            position: 'absolute',
            top: '16px',
            right: '16px',
            background: 'rgba(255, 255, 255, 0.12)',
            border: '1px solid rgba(255, 255, 255, 0.2)',
            borderRadius: '50%',
            width: '32px',
            height: '32px',
            color: '#e2e8f0',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '0.9rem',
            transition: 'background 0.15s ease',
          }}
          onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(255, 255, 255, 0.25)'}
          onMouseLeave={(e) => e.currentTarget.style.background = 'rgba(255, 255, 255, 0.12)'}
        >
          ✕
        </button>

        {!isCompleted ? (
          <>
            {/* Huy hiệu SOS & Cứu trợ */}
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '6px 16px',
                background: 'linear-gradient(135deg, rgba(239, 68, 68, 0.25) 0%, rgba(185, 28, 28, 0.35) 100%)',
                border: '1.5px solid #ef4444',
                borderRadius: '999px',
                color: '#fecaca',
                fontSize: '0.82rem',
                fontWeight: 900,
                letterSpacing: '0.5px',
                marginBottom: '16px',
                boxShadow: '0 4px 14px rgba(239, 68, 68, 0.3)',
              }}
            >
              <span>🆘 TRẠM CỨU TRỢ KHẨN CẤP</span>
              <span>•</span>
              <span>ĐỊNH TÂM 5-4-3-2-1</span>
            </div>

            {/* Vòng hào quang phập phồng điều hòa nhịp tim */}
            <div
              style={{
                width: '100px',
                height: '100px',
                borderRadius: '50%',
                background: 'radial-gradient(circle, rgba(45, 212, 191, 0.35) 0%, transparent 70%)',
                border: '2px solid rgba(45, 212, 191, 0.8)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                margin: '0 auto 16px',
                boxShadow: '0 0 30px rgba(45, 212, 191, 0.45)',
                animation: 'calmPulseGlow 3.5s ease-in-out infinite',
              }}
            >
              <span style={{ fontSize: '2.5rem', filter: 'drop-shadow(0 2px 8px rgba(0,0,0,0.4))' }}>🧘</span>
            </div>

            <h3 style={{ margin: '0 0 6px', fontSize: '1.3rem', color: '#5eead4', fontWeight: 900, textShadow: '0 2px 10px rgba(45, 212, 191, 0.3)' }}>
              {currentStepData.title}
            </h3>

            <p style={{ margin: '0 0 16px', fontSize: '0.88rem', color: '#e2e8f0', lineHeight: 1.5, fontWeight: 500 }}>
              {currentStepData.description}
            </p>

            {/* Thanh tiến độ số lượng cần chọn */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px', fontSize: '0.78rem', color: '#94a3b8' }}>
              <span>Đã xác nhận:</span>
              <strong style={{ color: isStepDone ? '#2dd4bf' : '#fbbf24', fontSize: '0.9rem' }}>
                {stepCheckedCount} / {stepRequiredCount}
              </strong>
            </div>

            {/* Danh sách các giác quan cần xác nhận (Độ tương phản cao, thẻ nổi bật) */}
            <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '9px', marginBottom: '22px' }}>
              {currentStepData.items.map((item, idx) => {
                const isChecked = (checkedItems[currentStepIdx] || []).includes(idx);
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleToggleItem(idx)}
                    style={{
                      width: '100%',
                      padding: '12px 16px',
                      borderRadius: '14px',
                      background: isChecked
                        ? 'linear-gradient(135deg, rgba(13, 148, 136, 0.35) 0%, rgba(20, 184, 166, 0.45) 100%)'
                        : 'rgba(255, 255, 255, 0.08)',
                      border: isChecked ? '2px solid #2dd4bf' : '1.5px solid rgba(255, 255, 255, 0.2)',
                      color: isChecked ? '#ffffff' : '#f8fafc',
                      fontSize: '0.9rem',
                      fontWeight: isChecked ? 800 : 600,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      textAlign: 'left',
                      boxShadow: isChecked
                        ? '0 4px 16px rgba(13, 148, 136, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.2)'
                        : '0 2px 6px rgba(0, 0, 0, 0.25)',
                      transition: 'all 0.18s cubic-bezier(0.16, 1, 0.3, 1)',
                    }}
                    onMouseEnter={(e) => {
                      if (!isChecked) {
                        e.currentTarget.style.background = 'rgba(255, 255, 255, 0.15)';
                        e.currentTarget.style.borderColor = 'rgba(45, 212, 191, 0.6)';
                        e.currentTarget.style.transform = 'translateY(-2px)';
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (!isChecked) {
                        e.currentTarget.style.background = 'rgba(255, 255, 255, 0.08)';
                        e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.2)';
                        e.currentTarget.style.transform = 'translateY(0)';
                      }
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <span style={{ fontSize: '1.25rem', flexShrink: 0 }}>{item.split(' ')[0]}</span>
                      <span style={{ color: isChecked ? '#a7f3d0' : '#ffffff', fontWeight: isChecked ? 800 : 600 }}>
                        {item.split(' ').slice(1).join(' ')}
                      </span>
                    </span>
                    <span
                      style={{
                        width: '26px',
                        height: '26px',
                        borderRadius: '50%',
                        background: isChecked ? '#2dd4bf' : 'rgba(255, 255, 255, 0.12)',
                        color: isChecked ? '#042f2e' : 'transparent',
                        border: isChecked ? 'none' : '1.5px solid rgba(255, 255, 255, 0.3)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '0.85rem',
                        fontWeight: 900,
                        boxShadow: isChecked ? '0 2px 8px rgba(45, 212, 191, 0.6)' : 'none',
                        flexShrink: 0,
                      }}
                    >
                      ✓
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Nút Chuyển Bước Tiếp Theo (Rõ ràng trạng thái chưa đủ mục vs đã xong) */}
            <button
              type="button"
              disabled={!isStepDone}
              onClick={handleNextStep}
              style={{
                width: '100%',
                padding: '14px 20px',
                borderRadius: '14px',
                border: isStepDone ? '1.5px solid #2dd4bf' : '1.5px dashed rgba(255, 255, 255, 0.25)',
                background: isStepDone
                  ? 'linear-gradient(135deg, #0d9488, #10b981)'
                  : 'rgba(255, 255, 255, 0.08)',
                color: isStepDone ? '#ffffff' : '#94a3b8',
                fontSize: '0.94rem',
                fontWeight: 800,
                cursor: isStepDone ? 'pointer' : 'not-allowed',
                boxShadow: isStepDone ? '0 6px 25px rgba(13, 148, 136, 0.55)' : 'none',
                opacity: isStepDone ? 1 : 0.7,
                transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
              }}
            >
              {isStepDone ? (
                currentStepIdx < GROUNDING_STEPS.length - 1 ? (
                  <>
                    <span>Tiếp Tục Bước {currentStepIdx + 2} / 5</span>
                    <span>➔</span>
                  </>
                ) : (
                  <span>✓ Hoàn Thành Tái Định Tâm 🎉</span>
                )
              ) : (
                <span>
                  👆 Vui lòng chọn đủ {stepRequiredCount - stepCheckedCount} mục còn lại để tiếp tục
                </span>
              )}
            </button>
          </>
        ) : (
          /* Màn hình sau khi hoàn thành 5 bước định tâm */
          <div style={{ padding: '20px 10px', animation: 'fadeInUp 0.3s ease' }}>
            <div style={{ fontSize: '3.5rem', marginBottom: '10px' }}>🌟🌸</div>
            <h3 style={{ margin: '0 0 8px', fontSize: '1.4rem', color: '#5eead4', fontWeight: 900 }}>
              Cơn Bão Đã Đi Qua Rồi!
            </h3>
            <p style={{ margin: '0 0 20px', fontSize: '0.94rem', color: '#e2e8f0', lineHeight: 1.6, fontWeight: 500 }}>
              Bạn đang ở một nơi an toàn. Nhịp tim của bạn đã chậm lại và cơ thể đã trở về với hiện tại. Hãy nhớ rằng không có deadline hay áp lực nào quan trọng hơn bình an và tính mạng của bạn.
            </p>

            <button
              type="button"
              onClick={handleClose}
              style={{
                padding: '12px 28px',
                borderRadius: '12px',
                border: 'none',
                background: 'linear-gradient(135deg, #0d9488, #059669)',
                color: '#ffffff',
                fontSize: '0.92rem',
                fontWeight: 800,
                cursor: 'pointer',
                boxShadow: '0 8px 24px rgba(13, 148, 136, 0.4)',
              }}
            >
              Tôi Đã Bình Tĩnh Hơn Rất Nhiều ✨
            </button>
          </div>
        )}

        {/* Trình phát Nhạc Dịu Tâm (SOS) — KHÔNG tự động phát khi mở modal */}
        <section className="sos-calming-music-panel" aria-label="Nhạc Dịu Tâm SOS">
          <div className="sos-calming-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '1.1rem' }}>🎵</span>
              <div>
                <div style={{ fontSize: '0.88rem', fontWeight: 800, color: '#5eead4' }}>
                  Nhạc Dịu Tâm (SOS)
                </div>
                <div style={{ fontSize: '0.74rem', color: '#94a3b8' }}>
                  Chạm chọn âm thanh êm dịu hoặc tự chèn YouTube / tệp nhạc từ máy
                </div>
              </div>
            </div>

            <div className="sos-calming-mode-tabs">
              <button
                type="button"
                className={`sos-calming-tab-btn ${musicTab === 'ambient' ? 'is-active' : ''}`}
                onClick={() => {
                  playClickSound();
                  setMusicTab('ambient');
                }}
              >
                🌿 Âm thanh dịu êm
              </button>
              <button
                type="button"
                className={`sos-calming-tab-btn ${musicTab === 'custom' ? 'is-active' : ''}`}
                onClick={() => {
                  playClickSound();
                  setMusicTab('custom');
                }}
              >
                🔗 Nhạc riêng (YT / Máy)
              </button>
            </div>
          </div>

          {musicTab === 'ambient' ? (
            <>
              <div className="sos-calming-presets-grid">
                {SOS_SOUND_PRESETS.map((preset) => {
                  const isPlaying = activePreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      className={`sos-calming-preset-btn ${isPlaying ? 'is-playing' : ''}`}
                      onClick={() => handleTogglePreset(preset.id)}
                      title={preset.hint}
                    >
                      <span style={{ fontSize: '1.15rem' }}>{preset.icon}</span>
                      <span>{isPlaying ? `⏸ Đang phát ${preset.label}` : preset.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="sos-calming-volume-row">
                <label htmlFor="sos-volume-range" style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                  🔊 Âm lượng: {Math.round(volume * 100)}%
                </label>
                <input
                  id="sos-volume-range"
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={volume}
                  onChange={handleVolumeChange}
                  aria-label="Điều chỉnh âm lượng Nhạc Dịu Tâm"
                />
                {activePreset && (
                  <button
                    type="button"
                    className="sos-calming-action-btn"
                    onClick={() => handleTogglePreset(activePreset)}
                  >
                    ⏹ Tắt
                  </button>
                )}
              </div>
            </>
          ) : (
            <div>
              <form noValidate onSubmit={handleApplyYoutube} className="sos-calming-yt-row">
                <input
                  type="url"
                  className="sos-calming-yt-input"
                  value={youtubeInput}
                  onChange={(e) => {
                    setYoutubeInput(e.target.value);
                    if (audioError) setAudioError('');
                  }}
                  placeholder="Dán link YouTube (youtube.com/watch?v=... hoặc youtu.be/...)"
                  aria-label="Link YouTube Nhạc Dịu Tâm"
                  disabled={savingYoutubeUrl}
                />
                <button
                  type="submit"
                  className="sos-calming-action-btn"
                  disabled={savingYoutubeUrl}
                >
                  {savingYoutubeUrl ? 'Đang lưu...' : '▶ Áp dụng'}
                </button>
                {activeYoutubeId && (
                  <button
                    type="button"
                    className="sos-calming-action-btn"
                    onClick={handleClearYoutube}
                    disabled={savingYoutubeUrl}
                    style={{ borderColor: 'rgba(248, 113, 113, 0.5)', background: 'rgba(127, 29, 29, 0.35)' }}
                    title="Xóa liên kết YouTube SOS"
                  >
                    ✕ Xóa
                  </button>
                )}
              </form>

              {activeYoutubeEmbedUrl && !showYoutubeIframe && (
                <div style={{ marginTop: '8px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                  <span style={{ fontSize: '0.78rem', color: '#99f6e4' }}>
                    ✨ Có sẵn bài YouTube SOS bạn đã lưu ({activeYoutubeId})
                  </span>
                  <button
                    type="button"
                    className="sos-calming-action-btn"
                    onClick={() => {
                      playClickSound();
                      if (calmingEngineRef.current) calmingEngineRef.current.stop();
                      setActivePreset('');
                      revokeLocalAudioUrl();
                      pauseBackgroundMusic();
                      setShowYoutubeIframe(true);
                    }}
                  >
                    ▶ Mở trình phát YouTube
                  </button>
                </div>
              )}

              {activeYoutubeEmbedUrl && showYoutubeIframe && (
                <div style={{ marginTop: '10px', borderRadius: '10px', overflow: 'hidden', background: '#000' }}>
                  <iframe
                    src={activeYoutubeEmbedUrl}
                    title="Trình phát YouTube Nhạc Dịu Tâm SOS"
                    style={{ width: '100%', height: '165px', border: 'none', display: 'block' }}
                    allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                </div>
              )}

              <div className="sos-calming-file-row">
                <button
                  type="button"
                  className="sos-calming-action-btn"
                  onClick={() => localFileInputRef.current?.click()}
                >
                  📂 Chọn file nhạc từ máy (.mp3, .wav, .m4a, .ogg)
                </button>
                <input
                  ref={localFileInputRef}
                  type="file"
                  accept=".mp3,.wav,.m4a,.ogg,audio/mpeg,audio/wav,audio/mp4,audio/x-m4a,audio/ogg"
                  style={{ display: 'none' }}
                  onChange={handlePickLocalAudio}
                />
                {localAudioUrl && (
                  <button
                    type="button"
                    className="sos-calming-tab-btn"
                    onClick={() => {
                      playClickSound();
                      revokeLocalAudioUrl();
                      setAudioNotice('');
                    }}
                  >
                    ✕ Gỡ tệp
                  </button>
                )}
              </div>

              {localAudioUrl && (
                <div style={{ marginTop: '8px' }}>
                  <div style={{ fontSize: '0.76rem', color: '#a7f3d0', marginBottom: '4px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    🎧 {localAudioName}
                  </div>
                  <audio
                    ref={localAudioRef}
                    src={localAudioUrl}
                    controls
                    playsInline
                    onLoadedMetadata={(e) => {
                      e.currentTarget.volume = volume;
                    }}
                    onPlay={(e) => {
                      e.currentTarget.volume = volume;
                      if (calmingEngineRef.current) calmingEngineRef.current.stop();
                      setActivePreset('');
                      setShowYoutubeIframe(false);
                      pauseBackgroundMusic();
                    }}
                    onError={() => {
                      revokeLocalAudioUrl();
                      setAudioNotice('');
                      setAudioError('Không thể phát tệp âm thanh này. Vui lòng thử tệp .mp3, .wav, .m4a hoặc .ogg khác.');
                    }}
                    style={{ width: '100%', height: '38px' }}
                  />
                </div>
              )}
            </div>
          )}

          {audioError && <div className="sos-calming-error">{audioError}</div>}
          {!audioError && audioNotice && <div className="sos-calming-note">{audioNotice}</div>}
        </section>
      </div>
    </div>
  );
};
