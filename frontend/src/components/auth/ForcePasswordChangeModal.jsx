import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../../context/AuthContext';
import { playClickSound } from '../../utils/soundEffects';

export const ForcePasswordChangeModal = () => {
  const { user, isAuthenticated, changePassword } = useAuth();
  const [dismissed, setDismissed] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  if (!isAuthenticated || !user?.mustChangePassword || dismissed) {
    return null;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (!currentPassword) {
      setErrorMsg('Vui lòng nhập mật khẩu tạm bạn vừa dùng để đăng nhập.');
      return;
    }
    if (!newPassword || newPassword.length < 6) {
      setErrorMsg('Mật khẩu mới phải có ít nhất 6 ký tự.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('Xác nhận mật khẩu mới chưa khớp.');
      return;
    }
    if (newPassword === currentPassword) {
      setErrorMsg('Mật khẩu mới cần khác mật khẩu tạm thời.');
      return;
    }

    if (playClickSound) playClickSound();
    setIsSubmitting(true);
    setErrorMsg('');

    try {
      const res = await changePassword({ currentPassword, newPassword });
      setSuccessMsg(res?.message || 'Đổi mật khẩu mới thành công!');
    } catch (err) {
      setErrorMsg(
        err?.response?.data?.message || err?.message || 'Không thể đổi mật khẩu lúc này.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div className="modal-backdrop auth-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="force-pw-title">
      <div className="modal-box auth-modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="auth-modal-header">
          <div className="auth-modal-title-group">
            <h2 id="force-pw-title" className="auth-modal-title">
              Đổi mật khẩu mới ngay
            </h2>
            <p className="auth-modal-subtitle">
              Bạn vừa đăng nhập bằng mật khẩu tạm khôi phục tài khoản. Hãy đặt mật khẩu mới để bảo mật tài khoản.
            </p>
          </div>
          <button
            type="button"
            className="auth-modal-close-btn"
            aria-label="Đóng nhắc nhở đổi mật khẩu"
            disabled={isSubmitting}
            onClick={() => setDismissed(true)}
          >
            ✕
          </button>
        </div>

        {errorMsg && (
          <div className="alert-message error" role="alert">
            <span>⚠️ {errorMsg}</span>
          </div>
        )}
        {successMsg && (
          <div className="alert-message success" role="status">
            <span>✓ {successMsg}</span>
          </div>
        )}

        <form noValidate onSubmit={handleSubmit} className="auth-form">
          <div className="form-group">
            <label htmlFor="force-current-pw">Mật khẩu tạm thời (vừa đăng nhập)</label>
            <input
              id="force-current-pw"
              type={showPasswords ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="Nhập mật khẩu tạm từ Email"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              disabled={isSubmitting}
            />
          </div>

          <div className="form-group">
            <div className="auth-label-row">
              <label htmlFor="force-new-pw">Mật khẩu mới (tối thiểu 6 ký tự)</label>
              <button
                type="button"
                className="auth-link-btn"
                onClick={() => setShowPasswords((v) => !v)}
              >
                {showPasswords ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              </button>
            </div>
            <input
              id="force-new-pw"
              type={showPasswords ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="Nhập mật khẩu mới"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              disabled={isSubmitting}
            />
          </div>

          <div className="form-group">
            <label htmlFor="force-confirm-pw">Xác nhận mật khẩu mới</label>
            <input
              id="force-confirm-pw"
              type={showPasswords ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="Nhập lại mật khẩu mới"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={isSubmitting}
            />
          </div>

          <button type="submit" className="auth-submit-btn" disabled={isSubmitting}>
            {isSubmitting ? 'Đang cập nhật mật khẩu...' : 'Cập nhật mật khẩu mới'}
          </button>

          <button
            type="button"
            className="auth-back-btn"
            disabled={isSubmitting}
            onClick={() => setDismissed(true)}
          >
            Nhắc tôi sau
          </button>
        </form>
      </div>
    </div>,
    document.body
  );
};
