import React, { useState, useRef, useEffect } from 'react';
import { analyzeRecordedVoiceAudio, aiVoicePlayer } from '../../utils/aiVoiceEngine';
import { useAuth } from '../../context/AuthContext';
import { authService } from '../../services/authService';
import { playClickSound } from '../../utils/soundEffects';

export const VoiceCloningModal = ({ isOpen, onClose, onVoiceSaved }) => {
  const { user, updateUserProfile } = useAuth();

  const [step, setStep] = useState('ready'); // 'ready' | 'recording' | 'analyzing' | 'completed'
  const [recordDuration, setRecordDuration] = useState(0);
  const [audioUrl, setAudioUrl] = useState(null);
  const [clonedProfile, setClonedProfile] = useState(null);
  const [isTestingSpeech, setIsTestingSpeech] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [sampleStorageNote, setSampleStorageNote] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const timerRef = useRef(null);
  const audioBlobRef = useRef(null);
  const temporaryBlobUrlRef = useRef(null);
  const sampleDataUrlRef = useRef('');

  const revokeTemporaryBlobUrl = () => {
    if (temporaryBlobUrlRef.current && temporaryBlobUrlRef.current.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(temporaryBlobUrlRef.current);
      } catch (_) {}
    }
    temporaryBlobUrlRef.current = null;
  };

  useEffect(() => {
    if (!isOpen) {
      revokeTemporaryBlobUrl();
      sampleDataUrlRef.current = '';
      setStep('ready');
      setRecordDuration(0);
      setAudioUrl(null);
      setClonedProfile(null);
      setErrorMsg('');
      setSampleStorageNote('');
      if (timerRef.current) clearInterval(timerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
        mediaRecorderRef.current.stop();
      }
      aiVoicePlayer.stop();
    }
    return () => {
      revokeTemporaryBlobUrl();
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
        try {
          mediaRecorderRef.current.stop();
        } catch (_) {}
      }
      aiVoicePlayer.stop();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  // Bắt đầu thu âm
  const handleStartRecording = async () => {
    playClickSound();
    setErrorMsg('');
    audioChunksRef.current = [];

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setErrorMsg('Trình duyệt của bạn chưa cấp quyền hoặc không hỗ trợ Micro thu âm.');
        return;
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          audioChunksRef.current.push(e.data);
        }
      };

      mediaRecorder.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        audioBlobRef.current = audioBlob;
        revokeTemporaryBlobUrl();

        // Không lưu blob: URL tạm thời vào localStorage hay gửi server (tránh ERR_FILE_NOT_FOUND sau F5).
        // Nếu bản thu < 1.5MB, chuyển sang Data URL bền vững; ngược lại chỉ phát thử trong phiên hiện tại.
        const MAX_PERSISTENT_AUDIO_BYTES = 1.5 * 1024 * 1024;
        if (audioBlob.size < MAX_PERSISTENT_AUDIO_BYTES && typeof FileReader !== 'undefined') {
          try {
            const dataUrl = await new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
              reader.onerror = () => reject(new Error('FileReader error'));
              reader.readAsDataURL(audioBlob);
            });
            sampleDataUrlRef.current = dataUrl;
            setAudioUrl(dataUrl);
            setSampleStorageNote('');
          } catch (_) {
            const tempUrl = URL.createObjectURL(audioBlob);
            temporaryBlobUrlRef.current = tempUrl;
            sampleDataUrlRef.current = '';
            setAudioUrl(tempUrl);
            setSampleStorageNote('Không thể mã hóa bản thu để lưu lâu dài; mẫu audio gốc chỉ phát lại trong phiên hiện tại.');
          }
        } else {
          const tempUrl = URL.createObjectURL(audioBlob);
          temporaryBlobUrlRef.current = tempUrl;
          sampleDataUrlRef.current = '';
          setAudioUrl(tempUrl);
          setSampleStorageNote('Mẫu ghi âm vượt quá 1.5MB nên chỉ nghe lại trong phiên này (không lưu URL tạm để tránh lỗi sau khi F5); thông số giọng nói A.I vẫn được lưu bền vững.');
        }

        // Tắt micro stream
        stream.getTracks().forEach((track) => track.stop());

        // Chuyển sang bước A.I Phân tích giọng nói
        setStep('analyzing');
        try {
          const profile = await analyzeRecordedVoiceAudio(audioBlob);
          setClonedProfile(profile);
          setStep('completed');
        } catch (err) {
          console.warn('Analysis error:', err);
          // Fallback kết quả
          setClonedProfile({
            pitch: 1.05,
            rate: 1.0,
            f0: 175,
            timbre: 'Tự nhiên & truyền cảm',
            duration: recordDuration,
            name: 'Giọng đọc cá nhân chính chủ',
            analyzedAt: new Date().toISOString(),
          });
          setStep('completed');
        }
      };

      mediaRecorder.start(250);
      setStep('recording');
      setRecordDuration(0);

      timerRef.current = setInterval(() => {
        setRecordDuration((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      console.warn('Microphone access denied:', err);
      setErrorMsg('Không thể truy cập Microphone. Vui lòng cấp quyền Micro trên thanh địa chỉ trình duyệt để thu âm.');
    }
  };

  // Dừng thu âm
  const handleStopRecording = () => {
    playClickSound();
    if (timerRef.current) clearInterval(timerRef.current);
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
  };

  // Nghe thử giọng A.I đã học từ bản thu
  const handleTestClonedVoice = () => {
    playClickSound();
    if (!clonedProfile) return;

    if (isTestingSpeech) {
      aiVoicePlayer.stop();
      setIsTestingSpeech(false);
      return;
    }

    setIsTestingSpeech(true);
    const testText = 'Xin chào, đây là bản thử giọng đọc của bạn. Giờ đây bạn có thể lắng nghe các bài viết tâm sự bằng chính chất giọng ấm áp này!';

    aiVoicePlayer.play({
      text: testText,
      moodId: 'custom_voice',
      customVoiceProfile: clonedProfile,
      onProgress: () => {},
      onStateChange: (state) => {
        if (state === 'idle') setIsTestingSpeech(false);
      },
    });
  };

  // Lưu hồ sơ giọng nói vào tài khoản
  const handleSaveProfile = async () => {
    playClickSound();
    if (!clonedProfile) return;
    setIsSaving(true);

    try {
      const safeSampleAudioUrl =
        sampleDataUrlRef.current && sampleDataUrlRef.current.startsWith('data:audio/')
          ? sampleDataUrlRef.current
          : '';

      const voiceData = {
        enabled: true,
        voiceName: clonedProfile.name || 'Giọng đọc cá nhân chính chủ',
        sampleAudioUrl: safeSampleAudioUrl,
        pitch: clonedProfile.pitch,
        rate: clonedProfile.rate,
        timbre: clonedProfile.timbre,
        recordedAt: new Date().toISOString(),
      };

      // Cập nhật lên server nếu đã đăng nhập
      if (user) {
        await authService.updateProfile({ customVoiceProfile: voiceData }).catch(() => {});
        updateUserProfile({ customVoiceProfile: voiceData });
      }

      // Lưu offline
      try {
        localStorage.setItem('freedom_custom_voice_profile', JSON.stringify(voiceData));
      } catch (e) {}

      if (onVoiceSaved) onVoiceSaved(voiceData);
      onClose();
    } catch (err) {
      console.warn('Lưu voice profile thất bại:', err);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="modal-backdrop app-modal-backdrop-top" onClick={onClose} style={{ zIndex: 200010 }}>
      <div
        className="modal-box voice-cloning-modal"
        style={{ maxWidth: '520px', borderRadius: '18px', padding: '24px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <button className="modal-close-btn" onClick={onClose} title="Đóng">
          ✕
        </button>

        {/* Header Modal */}
        <div style={{ textAlign: 'center', marginBottom: '20px' }}>
          <div
            style={{
              width: '56px',
              height: '56px',
              margin: '0 auto 12px',
              background: 'linear-gradient(135deg, #8b5cf6, #6366f1)',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '1.75rem',
              color: '#ffffff',
              boxShadow: '0 8px 24px rgba(99, 102, 241, 0.35)',
            }}
          >
            🎙️
          </div>
          <h3 style={{ margin: '0 0 6px', fontSize: '1.25rem', color: 'var(--text-color, #0f172a)' }}>
            Phòng Thu Âm Giọng Đọc Cá Nhân
          </h3>
          <p style={{ margin: 0, fontSize: '0.84rem', color: '#64748b', lineHeight: 1.5 }}>
            Chỉ cần đọc một đoạn ngắn 5-10 giây, hệ thống sẽ lưu âm sắc & cao độ để bạn có thể lắng nghe các bài viết tâm sự bằng chính giọng đọc của mình!
          </p>
        </div>

        {errorMsg && (
          <div className="alert-message error" style={{ margin: '0 0 16px', fontSize: '0.84rem' }}>
            <span>⚠️</span> {errorMsg}
          </div>
        )}

        {/* Đoạn văn mẫu gợi ý đọc */}
        <div
          style={{
            background: 'rgba(99, 102, 241, 0.06)',
            border: '1.5px dashed #818cf8',
            borderRadius: '12px',
            padding: '14px 16px',
            marginBottom: '20px',
            textAlign: 'center',
          }}
        >
          <span style={{ fontSize: '0.74rem', textTransform: 'uppercase', letterSpacing: '0.8px', color: '#6366f1', fontWeight: 700, display: 'block', marginBottom: '6px' }}>
            📜 Đoạn văn bản mẫu để bạn đọc vào Micro:
          </span>
          <p style={{ margin: 0, fontStyle: 'italic', fontSize: '0.96rem', color: '#1e293b', fontWeight: 500, lineHeight: 1.6 }}>
            "Cuộc sống đôi khi có những lúc mỏi mệt, nhưng chỉ cần bạn không bỏ cuộc, ngày mai ánh mặt trời vẫn sẽ rạng rỡ."
          </p>
        </div>

        {/* ========================================================
            BƯỚC 1: SẴN SÀNG HOẶC ĐANG THU ÂM
           ======================================================== */}
        {(step === 'ready' || step === 'recording') && (
          <div style={{ textAlign: 'center', padding: '10px 0' }}>
            <div style={{ position: 'relative', display: 'inline-block', margin: '10px 0 16px' }}>
              <button
                type="button"
                className={`voice-record-btn ${step === 'recording' ? 'is-recording' : ''}`}
                onClick={step === 'recording' ? handleStopRecording : handleStartRecording}
                style={{
                  width: '84px',
                  height: '84px',
                  borderRadius: '50%',
                  background: step === 'recording' ? '#ef4444' : 'linear-gradient(135deg, #6366f1, #8b5cf6)',
                  color: '#ffffff',
                  border: '4px solid #ffffff',
                  boxShadow: step === 'recording'
                    ? '0 0 0 8px rgba(239, 68, 68, 0.3), 0 10px 25px rgba(239, 68, 68, 0.4)'
                    : '0 0 0 6px rgba(99, 102, 241, 0.25), 0 10px 25px rgba(99, 102, 241, 0.4)',
                  fontSize: '2rem',
                  cursor: 'pointer',
                  transition: 'all 0.25s ease',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {step === 'recording' ? '⏹' : '🎤'}
              </button>
            </div>

            <div>
              {step === 'recording' ? (
                <>
                  <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#ef4444', fontFamily: 'monospace' }}>
                    00:{recordDuration < 10 ? `0${recordDuration}` : recordDuration}
                  </div>
                  <p style={{ margin: '6px 0 0', fontSize: '0.84rem', color: '#64748b' }}>
                    Đang lắng nghe... Hãy đọc to và rõ ràng đoạn văn mẫu ở trên. Bấm lại để dừng.
                  </p>
                </>
              ) : (
                <p style={{ margin: 0, fontSize: '0.85rem', color: '#64748b' }}>
                  Bấm nút Micro để bắt đầu thu âm (khuyến nghị đọc từ 5 - 10 giây)
                </p>
              )}
            </div>
          </div>
        )}

        {/* ========================================================
            BƯỚC 2: ĐANG PHÂN TÍCH ÂM VỰC & ĐỘ ẤM ÁP
           ======================================================== */}
        {step === 'analyzing' && (
          <div style={{ textAlign: 'center', padding: '30px 0' }}>
            <div className="voice-dna-spinner" style={{ fontSize: '2.5rem', marginBottom: '16px', animation: 'spin 1.5s linear infinite' }}>
              🎙️
            </div>
            <h4 style={{ margin: '0 0 8px', fontSize: '1.1rem', color: '#0f172a' }}>
              Đang Trích Xuất & Cân Chỉnh Giọng Đọc...
            </h4>
            <div style={{ fontSize: '0.82rem', color: '#6366f1', display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span>• Đang đo tần số âm cơ bản (Pitch & Timbre)...</span>
              <span>• Đang phân tích âm sắc, nhịp điệu và độ ấm áp...</span>
              <span>• Đang lưu trữ cấu hình giọng đọc cá nhân hóa...</span>
            </div>
          </div>
        )}

        {/* ========================================================
            BƯỚC 3: PHÂN TÍCH HOÀN TẤT & NGHE THỬ
           ======================================================== */}
        {step === 'completed' && clonedProfile && (
          <div>
            <div
              style={{
                background: '#f8fafc',
                borderRadius: '14px',
                padding: '16px',
                border: '1px solid #e2e8f0',
                marginBottom: '18px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                <span style={{ fontWeight: 700, fontSize: '0.88rem', color: '#0f172a' }}>
                  📊 Kết quả phân tích âm sắc giọng đọc:
                </span>
                <span style={{ fontSize: '0.72rem', background: '#dcfce7', color: '#15803d', padding: '2px 8px', borderRadius: '999px', fontWeight: 600 }}>
                  ✓ Đã ghi nhận
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', fontSize: '0.82rem' }}>
                <div style={{ background: '#ffffff', padding: '8px 10px', borderRadius: '8px', border: '1px solid #f1f5f9' }}>
                  <span style={{ color: '#64748b', display: 'block', fontSize: '0.72rem' }}>Cao độ trung bình (F0):</span>
                  <strong style={{ color: '#6366f1', fontSize: '1rem' }}>{clonedProfile.f0} Hz</strong>
                </div>

                <div style={{ background: '#ffffff', padding: '8px 10px', borderRadius: '8px', border: '1px solid #f1f5f9' }}>
                  <span style={{ color: '#64748b', display: 'block', fontSize: '0.72rem' }}>Nhịp độ (Tempo):</span>
                  <strong style={{ color: '#0d9488', fontSize: '1rem' }}>{clonedProfile.rate}x tự nhiên</strong>
                </div>

                <div style={{ gridColumn: 'span 2', background: '#ffffff', padding: '8px 10px', borderRadius: '8px', border: '1px solid #f1f5f9' }}>
                  <span style={{ color: '#64748b', display: 'block', fontSize: '0.72rem' }}>Âm sắc nhận diện (Timbre):</span>
                  <strong style={{ color: '#0f172a' }}>{clonedProfile.timbre}</strong>
                </div>
              </div>

              {/* Nghe lại bản gốc */}
              {audioUrl && (
                <div style={{ marginTop: '12px' }}>
                  <span style={{ fontSize: '0.74rem', color: '#64748b', display: 'block', marginBottom: '4px' }}>
                    Bản thu âm gốc của bạn:
                  </span>
                  <audio controls src={audioUrl} style={{ width: '100%', height: '36px' }} />
                  {sampleStorageNote && (
                    <p style={{ margin: '6px 0 0', fontSize: '0.75rem', color: '#b45309', lineHeight: 1.45 }}>
                      ℹ️ {sampleStorageNote}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Nút nghe thử bản A.I nói bằng giọng vừa học */}
            <div style={{ display: 'flex', gap: '10px', marginBottom: '14px' }}>
              <button
                type="button"
                onClick={handleTestClonedVoice}
                style={{
                  flex: 1,
                  padding: '11px',
                  background: isTestingSpeech ? '#f59e0b' : '#ede9fe',
                  color: isTestingSpeech ? '#ffffff' : '#6d28d9',
                  border: 'none',
                  borderRadius: '10px',
                  fontWeight: 700,
                  fontSize: '0.88rem',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  transition: 'all 0.2s',
                }}
              >
                <span>{isTestingSpeech ? '⏹ Dừng thử' : '🔊 Nghe thử giọng đọc này'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  revokeTemporaryBlobUrl();
                  sampleDataUrlRef.current = '';
                  setSampleStorageNote('');
                  setStep('ready');
                  setAudioUrl(null);
                  setClonedProfile(null);
                }}
                style={{
                  padding: '11px 16px',
                  background: '#f1f5f9',
                  color: '#475569',
                  border: '1px solid #cbd5e1',
                  borderRadius: '10px',
                  fontWeight: 600,
                  fontSize: '0.84rem',
                  cursor: 'pointer',
                }}
              >
                🔄 Thu lại
              </button>
            </div>

            {/* Nút Lưu Hồ Sơ Giọng Nói */}
            <button
              type="button"
              onClick={handleSaveProfile}
              disabled={isSaving}
              style={{
                width: '100%',
                padding: '12px',
                background: 'var(--primary-color, #0d9488)',
                color: '#ffffff',
                border: 'none',
                borderRadius: '10px',
                fontWeight: 700,
                fontSize: '0.96rem',
                cursor: isSaving ? 'not-allowed' : 'pointer',
                boxShadow: '0 4px 14px rgba(13, 148, 136, 0.25)',
              }}
            >
              {isSaving ? 'Đang lưu...' : '✓ Lưu & Áp Dụng Giọng Đọc Này'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

