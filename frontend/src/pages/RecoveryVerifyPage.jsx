import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { authService } from '../services/authService';
import { playClickSound } from '../utils/soundEffects';

export const RecoveryVerifyPage = () => {
  const { token } = useParams();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [details, setDetails] = useState(null);
  const [answers, setAnswers] = useState([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submittedSuccess, setSubmittedSuccess] = useState('');

  useEffect(() => {
    let cancelled = false;
    const fetchDetails = async () => {
      setLoading(true);
      setLoadError('');
      try {
        const res = await authService.getRecoveryVerifyDetails(token);
        if (cancelled) return;
        const data = res?.data;
        const qList = Array.isArray(data?.questions) ? data.questions : [];
        setDetails(data);
        setAnswers(qList.map(() => ''));
      } catch (err) {
        if (cancelled) return;
        setLoadError(
          err?.response?.data?.message ||
            err?.message ||
            'Liên kết xác minh khôi phục không hợp lệ hoặc đã hết hạn.'
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    fetchDetails();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const handleAnswerChange = (idx, value) => {
    setAnswers((prev) => prev.map((item, i) => (i === idx ? value : item)));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    const cleanAnswers = answers.map((a) => String(a || '').trim());
    if (cleanAnswers.some((a) => !a)) {
      setSubmitError('Vui lòng nhập đầy đủ câu trả lời cho tất cả câu hỏi xác minh.');
      return;
    }

    if (playClickSound) playClickSound();
    setIsSubmitting(true);
    setSubmitError('');

    try {
      const res = await authService.submitRecoveryVerifyAnswers(token, cleanAnswers);
      setSubmittedSuccess(
        res?.message ||
          'Đã gửi câu trả lời xác minh tới Quản trị viên! Vui lòng theo dõi Email để nhận phản hồi.'
      );
    } catch (err) {
      setSubmitError(
        err?.response?.data?.message || err?.message || 'Không thể gửi câu trả lời lúc này.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="recovery-verify-page">
      <div className="recovery-verify-card">
        <div className="recovery-verify-badge">🛡️ XÁC MINH KHÔI PHỤC TÀI KHOẢN</div>
        <h1 className="recovery-verify-title">Trả lời câu hỏi xác minh</h1>
        <p className="recovery-verify-subtitle">
          Liên kết xác minh một lần từ Quản trị viên{' '}
          {details?.maskedEmail ? `dành cho ${details.maskedEmail}` : ''}.
        </p>

        {loading ? (
          <div className="recovery-verify-state">
            <p>Đang kiểm tra liên kết xác minh trên máy chủ...</p>
          </div>
        ) : loadError ? (
          <div className="alert-message error" role="alert">
            <span>⚠️ {loadError}</span>
          </div>
        ) : submittedSuccess ? (
          <div className="recovery-verify-done">
            <div className="alert-message success" role="status">
              <span>✓ {submittedSuccess}</span>
            </div>
            <Link to="/" className="auth-submit-btn recovery-home-link">
              Về trang chủ
            </Link>
          </div>
        ) : (
          <form noValidate onSubmit={handleSubmit} className="auth-form">
            {submitError && (
              <div className="alert-message error" role="alert">
                <span>⚠️ {submitError}</span>
              </div>
            )}

            {(details?.questions || []).map((qText, idx) => (
              <div className="form-group" key={idx}>
                <label htmlFor={`recovery-q-${idx}`}>
                  Câu {idx + 1}: {qText}
                </label>
                <textarea
                  id={`recovery-q-${idx}`}
                  rows={3}
                  maxLength={500}
                  placeholder="Nhập câu trả lời trung thực và chi tiết nhất..."
                  value={answers[idx] || ''}
                  onChange={(e) => handleAnswerChange(idx, e.target.value)}
                  disabled={isSubmitting}
                />
              </div>
            ))}

            <button type="submit" className="auth-submit-btn" disabled={isSubmitting}>
              {isSubmitting ? 'Đang gửi câu trả lời...' : 'Gửi câu trả lời xác minh'}
            </button>
          </form>
        )}

        {!submittedSuccess && (
          <div className="recovery-verify-footer">
            <Link to="/" className="auth-link-btn">
              ← Quay về Trang chủ
            </Link>
          </div>
        )}
      </div>
    </div>
  );
};

export default RecoveryVerifyPage;
