import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { authService } from '../../services/authService';
import { uploadService } from '../../services/uploadService';
import { compressImageFile } from '../../utils/imageCompressor';
import { playClickSound } from '../../utils/soundEffects';
import { sanitizeSafeMediaUrl, isSafeMediaUrl } from '../../utils/safe-url';

const DEFAULT_EMPTY_AVATAR =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%2394a3b8'%3E%3Cpath fill-rule='evenodd' d='M12 2.25c-5.385 0-9.75 4.365-9.75 9.75s4.365 9.75 9.75 9.75 9.75-4.365 9.75-9.75S17.385 2.25 12 2.25zM12 7.5a3 3 0 100 6 3 3 0 000-6zm-6.75 10.5a7.48 7.48 0 0113.5 0 8.22 8.22 0 01-13.5 0z' clip-rule='evenodd'/%3E%3C/svg%3E";

export const GoogleOnboardingModal = () => {
  const {
    user,
    isAuthenticated,
    googleOnboardingData,
    dismissGoogleOnboarding,
    updateUserProfile,
  } = useAuth();
  const location = useLocation();
  const prevPathnameRef = useRef(location.pathname);
  const fileInputRef = useRef(null);

  const [displayName, setDisplayName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const isOpen = Boolean(isAuthenticated && googleOnboardingData);

  // Điền sẵn tên & avatar từ Google khi popup mở
  useEffect(() => {
    if (isOpen) {
      setDisplayName(googleOnboardingData?.suggestedName || user?.name || '');
      setAvatarUrl(googleOnboardingData?.suggestedAvatar || user?.avatar || '');
      setErrorMsg('');
    }
  }, [isOpen, googleOnboardingData, user?.name, user?.avatar]);

  // Tự đóng popup khi người dùng chuyển route
  useEffect(() => {
    if (prevPathnameRef.current !== location.pathname) {
      prevPathnameRef.current = location.pathname;
      if (isOpen) {
        dismissGoogleOnboarding();
      }
    }
  }, [location.pathname, isOpen, dismissGoogleOnboarding]);

  // Khóa cuộn body & hỗ trợ phím Escape
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !isSubmitting) {
        dismissGoogleOnboarding();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, isSubmitting, dismissGoogleOnboarding]);

  if (!isOpen) return null;

  const previewAvatar = sanitizeSafeMediaUrl(avatarUrl, DEFAULT_EMPTY_AVATAR, {
    allowRelative: true,
    allowDataImage: true,
  });

  const handleAvatarUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type?.startsWith('image/')) {
      setErrorMsg('Vui lòng chọn tệp hình ảnh hợp lệ (JPG, PNG, WEBP).');
      return;
    }

    setErrorMsg('');
    setIsUploadingAvatar(true);
    try {
      const compressed = await compressImageFile(file, {
        maxWidth: 640,
        maxHeight: 640,
        maxSizeBytes: 800 * 1024,
        initialQuality: 0.85,
        minQuality: 0.5,
      });
      const uploadRes = await uploadService.uploadImage(compressed, file.name);
      const uploadedUrl = uploadRes?.secure_url || uploadRes?.url || uploadRes?.data?.secure_url || uploadRes?.data?.url || '';
      if (!uploadedUrl || !isSafeMediaUrl(uploadedUrl)) {
        throw new Error('Không nhận được liên kết ảnh hợp lệ từ máy chủ.');
      }
      setAvatarUrl(uploadedUrl);
    } catch (err) {
      setErrorMsg(err?.response?.data?.message || err?.message || 'Tải ảnh đại diện thất bại.');
    } finally {
      setIsUploadingAvatar(false);
      if (e.target) e.target.value = '';
    }
  };

  const handleSkip = () => {
    if (isSubmitting) return;
    if (playClickSound) playClickSound();
    dismissGoogleOnboarding();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting || isUploadingAvatar) return;

    const cleanName = displayName.trim();
    const cleanAvatar = avatarUrl.trim();

    if (cleanName.length < 2 || cleanName.length > 60) {
      setErrorMsg('Tên hiển thị cần có từ 2 đến 60 ký tự.');
      return;
    }

    if (cleanAvatar && !isSafeMediaUrl(cleanAvatar, { allowRelative: true, allowDataImage: true })) {
      setErrorMsg('Đường dẫn ảnh đại diện không hợp lệ (chỉ hỗ trợ HTTP/HTTPS).');
      return;
    }

    if (playClickSound) playClickSound();
    setIsSubmitting(true);
    setErrorMsg('');

    try {
      const res = await authService.updateProfile({
        name: cleanName,
        avatar: cleanAvatar,
      });
      const updatedUser = res?.data || { name: cleanName, avatar: cleanAvatar };
      updateUserProfile(updatedUser);
      dismissGoogleOnboarding();
    } catch (err) {
      setErrorMsg(err?.response?.data?.message || err?.message || 'Không thể lưu hồ sơ lúc này.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="modal-backdrop app-modal-backdrop-top"
      role="dialog"
      aria-modal="true"
      aria-labelledby="google-onboarding-title"
      onClick={handleSkip}
    >
      <div
        className="modal-box edit-profile-modal-box google-onboarding-modal-box"
        style={{ maxWidth: '470px', width: '100%' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', marginBottom: '16px' }}>
          <div style={{ minWidth: 0 }}>
            <span className="modal-status-pill is-active" style={{ display: 'inline-block', marginBottom: '8px' }}>
              ✨ Chào mừng thành viên mới
            </span>
            <h2 id="google-onboarding-title" className="modal-section-heading" style={{ margin: 0, fontSize: '1.22rem', fontWeight: 800 }}>
              Thiết lập nhanh hồ sơ của bạn
            </h2>
            <p className="modal-muted-text" style={{ margin: '6px 0 0', fontSize: '0.84rem', lineHeight: 1.5 }}>
              Chúng mình đã lấy sẵn tên & ảnh từ Google. Bạn có thể đổi nhanh biệt danh hoặc bỏ qua để dùng ngay.
            </p>
          </div>
          <button
            type="button"
            className="modal-close-btn"
            aria-label="Đóng gợi ý thiết lập"
            disabled={isSubmitting}
            onClick={handleSkip}
            style={{ flexShrink: 0 }}
          >
            ✕
          </button>
        </div>

        {errorMsg && (
          <div className="alert-message error" role="alert" style={{ marginBottom: '14px' }}>
            <span>⚠️ {errorMsg}</span>
          </div>
        )}

        <form noValidate onSubmit={handleSubmit}>
          <div
            className="modal-surface-box"
            style={{
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: '14px',
              padding: '16px',
              marginBottom: '16px',
              display: 'flex',
              alignItems: 'center',
              gap: '14px',
              flexWrap: 'wrap',
            }}
          >
            <img
              src={previewAvatar}
              alt={displayName || 'Avatar Google'}
              style={{
                width: '68px',
                height: '68px',
                borderRadius: '50%',
                objectFit: 'cover',
                border: '2px solid var(--primary-color)',
                flexShrink: 0,
              }}
              onError={(e) => {
                if (e.currentTarget.src !== DEFAULT_EMPTY_AVATAR) {
                  e.currentTarget.src = DEFAULT_EMPTY_AVATAR;
                }
              }}
            />
            <div style={{ flex: '1 1 200px', minWidth: 0 }}>
              <div className="modal-section-heading" style={{ fontWeight: 700, fontSize: '0.9rem', overflowWrap: 'anywhere' }}>
                {displayName.trim() || 'Thành viên cộng đồng'}
              </div>
              <div className="modal-muted-text" style={{ fontSize: '0.78rem', marginTop: '2px', overflowWrap: 'anywhere' }}>
                {googleOnboardingData?.email || user?.email || ''}
              </div>
              <div style={{ marginTop: '8px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="toolbar-btn"
                  disabled={isUploadingAvatar || isSubmitting}
                  onClick={() => fileInputRef.current?.click()}
                  style={{ fontSize: '0.78rem', padding: '5px 10px' }}
                >
                  {isUploadingAvatar ? '⏳ Đang tải ảnh...' : '📷 Đổi ảnh đại diện'}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={handleAvatarUpload}
                />
              </div>
            </div>
          </div>

          <div className="form-group" style={{ marginBottom: '14px' }}>
            <label htmlFor="google-onboarding-name" className="modal-section-heading" style={{ fontWeight: 700, fontSize: '0.86rem', display: 'block', marginBottom: '6px' }}>
              Tên hiển thị / Biệt danh *
            </label>
            <input
              id="google-onboarding-name"
              type="text"
              maxLength={60}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Ví dụ: Anthony, Mây Lang Thang..."
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                fontSize: '0.92rem',
                boxSizing: 'border-box',
              }}
            />
          </div>

          <div className="form-group" style={{ marginBottom: '18px' }}>
            <label htmlFor="google-onboarding-avatar-url" className="modal-section-heading" style={{ fontWeight: 600, fontSize: '0.82rem', display: 'block', marginBottom: '6px' }}>
              Đường dẫn Avatar (tùy chọn)
            </label>
            <input
              id="google-onboarding-avatar-url"
              type="url"
              value={avatarUrl}
              onChange={(e) => setAvatarUrl(e.target.value)}
              placeholder="Giữ nguyên ảnh Google hoặc dán link ảnh HTTPS..."
              style={{
                width: '100%',
                padding: '8px 12px',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                fontSize: '0.84rem',
                boxSizing: 'border-box',
              }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="page-btn"
              disabled={isSubmitting}
              onClick={handleSkip}
              style={{ flex: '1 1 160px', margin: 0, padding: '10px 14px', fontSize: '0.86rem' }}
            >
              Bỏ qua (Dùng mặc định)
            </button>
            <button
              type="submit"
              className="modal-submit-btn"
              disabled={isSubmitting || isUploadingAvatar}
              style={{ flex: '1 1 170px', margin: 0, padding: '10px 16px', fontSize: '0.88rem' }}
            >
              {isSubmitting ? '⏳ Đang lưu...' : '✓ Lưu & Bắt đầu'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
