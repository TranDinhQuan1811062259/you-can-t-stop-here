import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { useGoogleLogin } from '@react-oauth/google';
import { useAuth } from '../../context/AuthContext';
import { playClickSound } from '../../utils/soundEffects';
import { detectAuthIdentifier, isValidEmailInput } from '../../utils/auth-identifier';

const HAS_GOOGLE_CLIENT_ID = Boolean((import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim());
const RESEND_COOLDOWN_SECONDS = 60;

const GoogleIconSvg = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" style={{ flexShrink: 0 }}>
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-8.97z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
    />
  </svg>
);

const GoogleCustomAuthButton = ({ disabled, onAccessToken, onError }) => {
  const [popupOpening, setPopupOpening] = useState(false);

  const startGoogleOAuth = useGoogleLogin({
    scope: 'openid profile email',
    prompt: 'select_account',
    onSuccess: async (tokenResponse) => {
      try {
        if (!tokenResponse?.access_token) {
          onError('Không nhận được mã xác thực từ Google. Vui lòng thử lại.');
          return;
        }
        await onAccessToken(tokenResponse.access_token);
      } finally {
        setPopupOpening(false);
      }
    },
    onError: () => {
      setPopupOpening(false);
      onError('Không thể kết nối Google lúc này. Vui lòng thử lại.');
    },
    onNonOAuthError: () => {
      setPopupOpening(false);
    },
  });

  const isBusy = disabled || popupOpening;

  return (
    <button
      type="button"
      className="auth-google-custom-btn"
      disabled={isBusy}
      onClick={() => {
        if (isBusy) return;
        if (playClickSound) playClickSound();
        setPopupOpening(true);
        startGoogleOAuth();
      }}
    >
      <GoogleIconSvg />
      <span>{isBusy ? 'Đang kết nối Google...' : 'Tiếp tục với Google'}</span>
    </button>
  );
};

export const AuthModal = () => {
  const {
    isAuthModalOpen,
    setIsAuthModalOpen,
    authMode,
    setAuthMode,
    login,
    loginWithPin,
    verifyTwoFactor,
    register,
    verifyRegisterOtp,
    resendOtp,
    forgotPassword,
    resetPassword,
    recoveryLookup,
    submitRecoveryRequest,
    loginWithGoogle,
  } = useAuth();

  // Mode: 'login' | 'register'
  // Login method: 'password' | 'pin'
  const [loginMethod, setLoginMethod] = useState('password');

  // Sub-views:
  // null | 'register-otp' | 'login-2fa' | 'forgot-request' | 'forgot-reset' | 'recovery-questions' | 'recovery-done'
  const [subStep, setSubStep] = useState(null);

  // Shared inputs
  const [identifier, setIdentifier] = useState('');
  const [registerEmail, setRegisterEmail] = useState('');
  const [needsPhoneEmailField, setNeedsPhoneEmailField] = useState(false);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [showPin, setShowPin] = useState(false);

  const [name, setName] = useState('');
  const [jobTitle, setJobTitle] = useState('');

  // OTP / 2FA / Reset Password state
  const [otpCode, setOtpCode] = useState('');
  const [otpDeliveryTarget, setOtpDeliveryTarget] = useState('');
  const [otpDeliveryChannel, setOtpDeliveryChannel] = useState('email');
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);

  // Smart Recovery (Security Questions + Admin Queue)
  const [recoveryMeta, setRecoveryMeta] = useState({
    hasEmail: true,
    maskedEmail: '',
    hasSecurityQuestions: false,
    questions: [],
  });
  const [recoveryAnswers, setRecoveryAnswers] = useState([]);
  const [recoveryNote, setRecoveryNote] = useState('');
  const [recoveryContactEmail, setRecoveryContactEmail] = useState('');
  const [recoveryResult, setRecoveryResult] = useState(null);

  // Status / Feedback
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showColdStartHint, setShowColdStartHint] = useState(false);

  const location = useLocation();
  const prevPathnameRef = useRef(location.pathname);
  const coldStartTimerRef = useRef(null);

  const clearColdStartTimer = useCallback(() => {
    if (coldStartTimerRef.current) {
      clearTimeout(coldStartTimerRef.current);
      coldStartTimerRef.current = null;
    }
    setShowColdStartHint(false);
  }, []);

  const beginRequestTracking = useCallback(() => {
    clearColdStartTimer();
    setIsSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('');
    coldStartTimerRef.current = setTimeout(() => {
      setShowColdStartHint(true);
    }, 3000);
  }, [clearColdStartTimer]);

  const endRequestTracking = useCallback(() => {
    clearColdStartTimer();
    setIsSubmitting(false);
  }, [clearColdStartTimer]);

  useEffect(() => {
    return () => {
      clearColdStartTimer();
    };
  }, [clearColdStartTimer]);

  useEffect(() => {
    if (otpCooldown <= 0) return undefined;
    const timer = setInterval(() => {
      setOtpCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [otpCooldown]);

  useEffect(() => {
    if (!isAuthModalOpen) {
      clearColdStartTimer();
      return;
    }
    setErrorMsg('');
    setSuccessMsg('');
    setSubStep(null);
    setOtpCode('');
    setPinInput('');
    setRecoveryResult(null);
  }, [isAuthModalOpen, clearColdStartTimer]);

  useEffect(() => {
    if (prevPathnameRef.current !== location.pathname) {
      prevPathnameRef.current = location.pathname;
      if (isAuthModalOpen) {
        setIsAuthModalOpen(false);
      }
    }
  }, [location.pathname, isAuthModalOpen, setIsAuthModalOpen]);

  useEffect(() => {
    if (!isAuthModalOpen) return undefined;
    const handleEsc = (e) => {
      if (e.key === 'Escape' && !isSubmitting) {
        setIsAuthModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isAuthModalOpen, isSubmitting, setIsAuthModalOpen]);

  const switchMainMode = (nextMode) => {
    if (isSubmitting) return;
    if (playClickSound) playClickSound();
    setAuthMode(nextMode);
    setSubStep(null);
    setErrorMsg('');
    setSuccessMsg('');
    setOtpCode('');
    setNeedsPhoneEmailField(false);
  };

  const switchLoginMethod = (nextMethod) => {
    if (isSubmitting) return;
    if (playClickSound) playClickSound();
    setLoginMethod(nextMethod);
    setSubStep(null);
    setErrorMsg('');
    setSuccessMsg('');
    setOtpCode('');
  };

  const parsedRegIdentifier = detectAuthIdentifier(identifier);
  const showRegActivationEmail =
    authMode === 'register' &&
    (parsedRegIdentifier.looksLikePhone || parsedRegIdentifier.type === 'phone' || needsPhoneEmailField);

  // ========================================================
  // 1. ĐĂNG KÝ BƯỚC 1 & 2 (OTP KÍCH HOẠT TÀI KHOẢN)
  // ========================================================
  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    const cleanName = name.trim();
    const cleanIdentifier = identifier.trim();
    const cleanJobTitle = jobTitle.trim();
    const cleanOptEmail = registerEmail.trim().toLowerCase();

    if (cleanName.length < 2) {
      setErrorMsg('Vui lòng nhập họ và tên hiển thị (ít nhất 2 ký tự).');
      return;
    }

    const parsed = detectAuthIdentifier(cleanIdentifier);
    if (!parsed.valid) {
      setErrorMsg(
        parsed.looksLikePhone
          ? 'Số điện thoại Việt Nam phải gồm 10 chữ số hợp lệ (ví dụ: 0901234567 hoặc +84901234567).'
          : 'Vui lòng nhập địa chỉ Email hoặc Số điện thoại Việt Nam hợp lệ.'
      );
      return;
    }

    if (parsed.type === 'phone' && cleanOptEmail && !isValidEmailInput(cleanOptEmail)) {
      setErrorMsg('Email nhận mã OTP liên kết chưa đúng định dạng.');
      return;
    }

    if (!password || password.length < 6) {
      setErrorMsg('Mật khẩu phải có ít nhất 6 ký tự.');
      return;
    }

    if (playClickSound) playClickSound();
    beginRequestTracking();

    try {
      const payload = {
        name: cleanName,
        identifier: parsed.normalized,
        password,
        jobTitle: cleanJobTitle,
        ...(parsed.type === 'phone' && cleanOptEmail ? { email: cleanOptEmail } : {}),
      };

      const res = await register(payload);
      const data = res?.data;

      if (data?.requiresOtp) {
        setIdentifier(data.identifier || parsed.normalized);
        setOtpDeliveryTarget(data.deliveryTarget || cleanOptEmail || parsed.normalized);
        setOtpDeliveryChannel(data.deliveryChannel || 'email');
        setOtpCooldown(data.resendCooldownSeconds || RESEND_COOLDOWN_SECONDS);
        setOtpCode('');
        setSubStep('register-otp');
        setSuccessMsg(
          res?.message || `Mã OTP kích hoạt tài khoản đã được gửi đến ${data.deliveryTarget || 'Email của bạn'}.`
        );
      } else if (data?.token) {
        setSuccessMsg('Đăng ký và đăng nhập thành công!');
      }
    } catch (err) {
      const errData = err?.response?.data;
      if (errData?.errors?.needEmailForPhoneRegister) {
        setNeedsPhoneEmailField(true);
      }
      if (err?.response?.status === 429 && errData?.errors?.requiresOtp) {
        setOtpDeliveryTarget(errData.errors.deliveryTarget || cleanOptEmail || parsed.normalized);
        setOtpCooldown(errData.errors.retryAfterSeconds || RESEND_COOLDOWN_SECONDS);
        setSubStep('register-otp');
      }
      setErrorMsg(errData?.message || err?.message || 'Đăng ký thất bại, vui lòng thử lại.');
    } finally {
      endRequestTracking();
    }
  };

  const handleVerifyRegisterOtp = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    const cleanOtp = otpCode.replace(/\s+/g, '').trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setErrorMsg('Vui lòng nhập đầy đủ 6 chữ số mã OTP kích hoạt.');
      return;
    }

    if (playClickSound) playClickSound();
    beginRequestTracking();

    try {
      await verifyRegisterOtp({
        identifier: identifier.trim(),
        otp: cleanOtp,
      });
    } catch (err) {
      setErrorMsg(
        err?.response?.data?.message || err?.message || 'Mã xác thực OTP không chính xác hoặc đã hết hạn.'
      );
    } finally {
      endRequestTracking();
    }
  };

  // ========================================================
  // 2. ĐĂNG NHẬP LỚP 1: MẬT KHẨU HOẶC MÃ PIN 6 SỐ -> NHÁNH 2FA
  // ========================================================
  const handleFirstFactorResponse = (res, fallbackIdentifier) => {
    const data = res?.data;
    if (data?.require2FA) {
      setIdentifier(data.identifier || fallbackIdentifier);
      setOtpDeliveryTarget(data.maskedEmail || fallbackIdentifier);
      setOtpDeliveryChannel('email');
      setOtpCooldown(data.resendCooldownSeconds ?? RESEND_COOLDOWN_SECONDS);
      setOtpCode('');
      setSubStep('login-2fa');
      setSuccessMsg(
        res?.message ||
          `Bảo mật 2 lớp đang bật. Vui lòng nhập mã OTP 6 số đã gửi đến ${data.maskedEmail || 'Email của bạn'}.`
      );
    }
  };

  const handleFirstFactorError = (err, normalizedIdentifier) => {
    const errData = err?.response?.data;
    if (errData?.errors?.requireVerification) {
      const targetId = errData.errors.identifier || normalizedIdentifier;
      setIdentifier(targetId);
      setAuthMode('register');
      setSubStep('register-otp');
      setOtpDeliveryTarget(errData.errors.deliveryTarget || targetId);
      setOtpDeliveryChannel(errData.errors.deliveryChannel || 'email');
      setOtpCooldown(errData.errors.retryAfterSeconds || 0);
      setOtpCode('');
      setSuccessMsg(errData.message || 'Vui lòng nhập mã OTP 6 số để kích hoạt tài khoản.');
      return;
    }
    setErrorMsg(errData?.message || err?.message || 'Thông tin đăng nhập không chính xác.');
  };

  const handlePasswordLogin = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    const cleanIdentifier = identifier.trim();
    if (!cleanIdentifier || !password) {
      setErrorMsg('Vui lòng nhập đầy đủ Email/Số điện thoại và mật khẩu.');
      return;
    }

    const parsed = detectAuthIdentifier(cleanIdentifier);
    if (!parsed.valid) {
      setErrorMsg('Định dạng Email hoặc Số điện thoại không hợp lệ.');
      return;
    }

    if (playClickSound) playClickSound();
    beginRequestTracking();

    try {
      const res = await login({
        identifier: parsed.normalized,
        password,
      });
      handleFirstFactorResponse(res, parsed.normalized);
    } catch (err) {
      handleFirstFactorError(err, parsed.normalized);
    } finally {
      endRequestTracking();
    }
  };

  const handlePinLogin = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    const cleanIdentifier = identifier.trim();
    const cleanPin = pinInput.trim();

    if (!cleanIdentifier) {
      setErrorMsg('Vui lòng nhập Email hoặc Số điện thoại của tài khoản.');
      return;
    }

    const parsed = detectAuthIdentifier(cleanIdentifier);
    if (!parsed.valid) {
      setErrorMsg('Định dạng Email hoặc Số điện thoại không hợp lệ.');
      return;
    }

    if (!/^\d{6}$/.test(cleanPin)) {
      setErrorMsg('Mã PIN phải gồm đúng 6 chữ số.');
      return;
    }

    if (playClickSound) playClickSound();
    beginRequestTracking();

    try {
      const res = await loginWithPin({
        identifier: parsed.normalized,
        pin: cleanPin,
      });
      handleFirstFactorResponse(res, parsed.normalized);
    } catch (err) {
      handleFirstFactorError(err, parsed.normalized);
    } finally {
      endRequestTracking();
    }
  };

  const handleVerifyTwoFactor = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    const cleanOtp = otpCode.replace(/\s+/g, '').trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setErrorMsg('Vui lòng nhập đầy đủ 6 chữ số mã OTP xác thực 2FA.');
      return;
    }

    if (playClickSound) playClickSound();
    beginRequestTracking();

    try {
      await verifyTwoFactor({
        identifier: identifier.trim(),
        otp: cleanOtp,
      });
    } catch (err) {
      setErrorMsg(err?.response?.data?.message || err?.message || 'Mã OTP bảo mật 2 lớp không chính xác.');
    } finally {
      endRequestTracking();
    }
  };

  // ========================================================
  // 3. QUÊN MẬT KHẨU: NHÁNH A (EMAIL OTP) & NHÁNH B (CÂU HỎI BẢO MẬT / ADMIN)
  // ========================================================
  const handleForgotPasswordRequest = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    const parsed = detectAuthIdentifier(identifier.trim());
    if (!parsed.valid) {
      setErrorMsg('Vui lòng nhập Email hoặc Số điện thoại của tài khoản cần đặt lại mật khẩu.');
      return;
    }

    if (playClickSound) playClickSound();
    beginRequestTracking();

    try {
      const res = await forgotPassword({ identifier: parsed.normalized });
      const data = res?.data;
      setIdentifier(data?.identifier || parsed.normalized);
      setOtpDeliveryTarget(data?.deliveryTarget || parsed.normalized);
      setOtpDeliveryChannel(data?.deliveryChannel || 'email');
      setOtpCooldown(data?.resendCooldownSeconds || RESEND_COOLDOWN_SECONDS);
      setOtpCode('');
      setNewPassword('');
      setConfirmNewPassword('');
      setSubStep('forgot-reset');
      setSuccessMsg(res?.message || `Mã OTP khôi phục đã được gửi đến ${data?.deliveryTarget || parsed.normalized}.`);
    } catch (err) {
      setErrorMsg(err?.response?.data?.message || err?.message || 'Không thể gửi yêu cầu khôi phục mật khẩu.');
    } finally {
      endRequestTracking();
    }
  };

  const handleStartSmartRecovery = async () => {
    if (isSubmitting) return;

    const parsed = detectAuthIdentifier(identifier.trim());
    if (!parsed.valid) {
      setErrorMsg('Vui lòng nhập Email hoặc Số điện thoại của tài khoản trước khi tiếp tục.');
      return;
    }

    if (playClickSound) playClickSound();
    beginRequestTracking();

    try {
      const res = await recoveryLookup(parsed.normalized);
      const data = res?.data || {};
      const qList = Array.isArray(data.questions) ? data.questions : [];
      setIdentifier(data.identifier || parsed.normalized);
      setRecoveryMeta({
        hasEmail: Boolean(data.hasEmail),
        maskedEmail: data.maskedEmail || '',
        hasSecurityQuestions: Boolean(data.hasSecurityQuestions && qList.length > 0),
        questions: qList,
      });
      setRecoveryAnswers(qList.map(() => ''));
      setRecoveryNote('');
      setRecoveryContactEmail('');
      setSubStep('recovery-questions');
    } catch (err) {
      setErrorMsg(
        err?.response?.data?.message || err?.message || 'Không tìm thấy tài khoản phù hợp để khôi phục.'
      );
    } finally {
      endRequestTracking();
    }
  };

  const handleSubmitSmartRecovery = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    const cleanAnswers = recoveryAnswers.map((a) => String(a || '').trim());
    const cleanNote = recoveryNote.trim();
    const cleanContactEmail = recoveryContactEmail.trim().toLowerCase();

    if (recoveryMeta.hasSecurityQuestions) {
      if (cleanAnswers.some((a) => !a)) {
        setErrorMsg('Vui lòng nhập câu trả lời cho các câu hỏi bảo mật.');
        return;
      }
    } else if (cleanNote.length < 5) {
      setErrorMsg('Vui lòng mô tả ngắn thông tin xác minh để Quản trị viên hỗ trợ kiểm tra.');
      return;
    }

    if (!recoveryMeta.hasEmail && cleanContactEmail && !isValidEmailInput(cleanContactEmail)) {
      setErrorMsg('Email liên hệ nhận phản hồi không đúng định dạng.');
      return;
    }

    if (playClickSound) playClickSound();
    beginRequestTracking();

    try {
      const res = await submitRecoveryRequest({
        identifier: identifier.trim(),
        answers: recoveryMeta.hasSecurityQuestions ? cleanAnswers : [],
        note: cleanNote,
        ...(cleanContactEmail ? { contactEmail: cleanContactEmail } : {}),
      });
      const data = res?.data || {};
      setRecoveryResult({
        outcome: data.outcome || 'pending',
        maskedEmail: data.maskedEmail || recoveryMeta.maskedEmail,
        message: res?.message || 'Yêu cầu khôi phục đã được ghi nhận.',
      });
      setSubStep('recovery-done');
    } catch (err) {
      setErrorMsg(err?.response?.data?.message || err?.message || 'Không thể gửi yêu cầu khôi phục lúc này.');
    } finally {
      endRequestTracking();
    }
  };

  const handleResetPasswordSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    const cleanOtp = otpCode.replace(/\s+/g, '').trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setErrorMsg('Vui lòng nhập đủ 6 chữ số mã OTP.');
      return;
    }
    if (!newPassword || newPassword.length < 6) {
      setErrorMsg('Mật khẩu mới phải có ít nhất 6 ký tự.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setErrorMsg('Xác nhận mật khẩu mới chưa khớp.');
      return;
    }

    if (playClickSound) playClickSound();
    beginRequestTracking();

    try {
      const res = await resetPassword({
        identifier: identifier.trim(),
        otp: cleanOtp,
        newPassword,
      });
      setSubStep(null);
      setAuthMode('login');
      setLoginMethod('password');
      setPassword('');
      setOtpCode('');
      setNewPassword('');
      setConfirmNewPassword('');
      setSuccessMsg(res?.message || 'Đặt lại mật khẩu thành công! Vui lòng đăng nhập bằng mật khẩu mới.');
    } catch (err) {
      setErrorMsg(err?.response?.data?.message || err?.message || 'Không thể đặt lại mật khẩu.');
    } finally {
      endRequestTracking();
    }
  };

  // ========================================================
  // 4. GỬI LẠI OTP & GOOGLE SIGN-IN
  // ========================================================
  const handleResendOtp = async (purpose) => {
    if (otpCooldown > 0 || isSubmitting) return;
    if (playClickSound) playClickSound();
    beginRequestTracking();

    try {
      const res = await resendOtp({
        identifier: identifier.trim(),
        purpose,
      });
      const data = res?.data;
      setOtpCooldown(data?.resendCooldownSeconds || RESEND_COOLDOWN_SECONDS);
      if (data?.deliveryTarget) setOtpDeliveryTarget(data.deliveryTarget);
      if (data?.deliveryChannel) setOtpDeliveryChannel(data.deliveryChannel);
      setOtpCode('');
      setSuccessMsg(res?.message || 'Đã gửi lại mã OTP 6 số mới.');
    } catch (err) {
      const retrySec = err?.response?.data?.errors?.retryAfterSeconds;
      if (retrySec) setOtpCooldown(retrySec);
      setErrorMsg(err?.response?.data?.message || err?.message || 'Không thể gửi lại mã OTP.');
    } finally {
      endRequestTracking();
    }
  };

  const handleGoogleAccessToken = async (accessToken) => {
    if (!accessToken || isSubmitting) return;
    beginRequestTracking();
    try {
      await loginWithGoogle({ access_token: accessToken });
    } catch (err) {
      setErrorMsg(err?.response?.data?.message || err?.message || 'Đăng nhập bằng Google thất bại.');
    } finally {
      endRequestTracking();
    }
  };

  if (!isAuthModalOpen) return null;

  const isInSubFlow = Boolean(subStep);

  const renderColdStartNotice = () =>
    showColdStartHint &&
    isSubmitting && (
      <div className="auth-cold-start-banner" role="status">
        <span className="auth-cold-start-dot" aria-hidden="true" />
        <span>Máy chủ Render đang khởi động sau thời gian nghỉ, vui lòng đợi thêm giây lát...</span>
      </div>
    );

  const renderOtpStepHeader = (badgeText, title, description) => (
    <div className="auth-otp-header-card">
      <div className="auth-otp-badge">{badgeText}</div>
      <h3 className="auth-otp-title">{title}</h3>
      <p className="auth-otp-desc">
        {description}{' '}
        <strong className="auth-otp-target">{otpDeliveryTarget || identifier}</strong>
      </p>
    </div>
  );

  return createPortal(
    <div
      className="modal-backdrop auth-modal-backdrop"
      onClick={() => {
        if (!isSubmitting) setIsAuthModalOpen(false);
      }}
    >
      <div
        className="modal-box auth-modal-box"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-heading"
      >
        {/* Header */}
        <div className="auth-modal-header">
          <div className="auth-modal-title-group">
            <h2 id="auth-modal-heading" className="auth-modal-title">
              {subStep === 'forgot-request' ||
              subStep === 'forgot-reset' ||
              subStep === 'recovery-questions' ||
              subStep === 'recovery-done'
                ? 'Khôi phục mật khẩu'
                : subStep === 'register-otp'
                ? 'Kích hoạt tài khoản'
                : subStep === 'login-2fa'
                ? 'Xác thực 2 lớp (2FA)'
                : authMode === 'login'
                ? 'Chào mừng trở lại'
                : 'Tạo tài khoản mới'}
            </h2>
            <p className="auth-modal-subtitle">
              {subStep
                ? 'Xác thực bảo mật trực tiếp qua cơ sở dữ liệu MongoDB.'
                : authMode === 'login'
                ? 'Đăng nhập nhanh bằng Mật khẩu hoặc Mã PIN 6 số tự đặt.'
                : 'Đăng ký nhanh bằng Email hoặc Số điện thoại và xác thực OTP để bắt đầu.'}
            </p>
          </div>
          <button
            type="button"
            className="auth-modal-close-btn"
            aria-label="Đóng cửa sổ"
            disabled={isSubmitting}
            onClick={() => {
              if (playClickSound) playClickSound();
              setIsAuthModalOpen(false);
            }}
          >
            ✕
          </button>
        </div>

        {/* Segmented Control chính: Đăng nhập | Đăng ký */}
        {!isInSubFlow && (
          <div className="auth-segmented-control" role="tablist" aria-label="Chế độ tài khoản">
            <button
              type="button"
              role="tab"
              aria-selected={authMode === 'login'}
              className={`auth-segmented-tab ${authMode === 'login' ? 'active' : ''}`}
              onClick={() => switchMainMode('login')}
            >
              Đăng nhập
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={authMode === 'register'}
              className={`auth-segmented-tab ${authMode === 'register' ? 'active' : ''}`}
              onClick={() => switchMainMode('register')}
            >
              Đăng ký
            </button>
          </div>
        )}

        {/* Alerts */}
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

        {/* ================= BƯỚC 2FA (SAU KHI QUA LỚP 1 MẬT KHẨU HOẶC PIN) ================= */}
        {subStep === 'login-2fa' && (
          <form noValidate onSubmit={handleVerifyTwoFactor} className="auth-form">
            {renderOtpStepHeader(
              '🛡️ BẢO MẬT 2 LỚP (EMAIL OTP)',
              'Nhập mã xác thực 2FA',
              'Mã OTP gồm 6 chữ số (hiệu lực 5 phút) đã được gửi tới Email'
            )}

            <div className="form-group">
              <label htmlFor="auth-2fa-otp">Mã OTP bảo mật 2 lớp (6 chữ số)</label>
              <input
                id="auth-2fa-otp"
                type="text"
                inputMode="numeric"
                maxLength={6}
                autoComplete="one-time-code"
                className="auth-otp-input"
                placeholder="••••••"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                disabled={isSubmitting}
              />
            </div>

            {renderColdStartNotice()}

            <button type="submit" className="auth-submit-btn" disabled={isSubmitting}>
              {isSubmitting ? 'Đang xác thực 2FA...' : 'Xác nhận OTP & Đăng nhập'}
            </button>

            <div className="auth-otp-actions-row">
              <button
                type="button"
                className="auth-link-btn"
                disabled={otpCooldown > 0 || isSubmitting}
                onClick={() => handleResendOtp('login_2fa')}
              >
                {otpCooldown > 0 ? `Gửi lại mã (${otpCooldown}s)` : 'Gửi lại mã OTP'}
              </button>
              <button
                type="button"
                className="auth-link-btn"
                disabled={isSubmitting}
                onClick={() => {
                  setSubStep(null);
                  setOtpCode('');
                  setErrorMsg('');
                  setSuccessMsg('');
                }}
              >
                ← Quay lại đăng nhập
              </button>
            </div>
          </form>
        )}

        {/* ================= QUÊN MẬT KHẨU BƯỚC 1 ================= */}
        {subStep === 'forgot-request' && (
          <form noValidate onSubmit={handleForgotPasswordRequest} className="auth-form">
            <div className="form-group">
              <label htmlFor="auth-forgot-identifier">Email hoặc Số điện thoại đã đăng ký</label>
              <input
                id="auth-forgot-identifier"
                type="text"
                autoComplete="username"
                placeholder="tenban@gmail.com hoặc 0901234567"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                disabled={isSubmitting}
              />
            </div>

            {renderColdStartNotice()}

            <button type="submit" className="auth-submit-btn" disabled={isSubmitting}>
              {isSubmitting ? 'Đang gửi mã OTP...' : 'Nhận mã OTP qua Email / SĐT'}
            </button>

            <button
              type="button"
              className="auth-secondary-btn"
              disabled={isSubmitting}
              onClick={handleStartSmartRecovery}
            >
              🛡️ Mất quyền Email / Dùng Câu hỏi bảo mật hoặc Admin duyệt
            </button>

            <button
              type="button"
              className="auth-back-btn"
              disabled={isSubmitting}
              onClick={() => {
                setSubStep(null);
                setErrorMsg('');
                setSuccessMsg('');
              }}
            >
              ← Quay lại đăng nhập
            </button>
          </form>
        )}

        {/* ================= KHÔI PHỤC BẰNG CÂU HỎI BẢO MẬT / ADMIN ================= */}
        {subStep === 'recovery-questions' && (
          <form noValidate onSubmit={handleSubmitSmartRecovery} className="auth-form">
            <div className="auth-otp-header-card">
              <div className="auth-otp-badge">
                {recoveryMeta.hasSecurityQuestions ? '🔐 CÂU HỎI BẢO MẬT' : '🛡️ YÊU CẦU ADMIN XÁC MINH'}
              </div>
              <h3 className="auth-otp-title">
                {recoveryMeta.hasSecurityQuestions
                  ? 'Trả lời câu hỏi bảo mật để tự duyệt nhanh'
                  : 'Gửi yêu cầu khôi phục cho Quản trị viên'}
              </h3>
              <p className="auth-otp-desc">
                {recoveryMeta.hasSecurityQuestions
                  ? 'Khớp 100% đáp án sẽ tự động cấp mật khẩu tạm gửi ngay về Email gốc của bạn.'
                  : 'Tài khoản này chưa cài câu hỏi bảo mật. Quản trị viên sẽ kiểm tra và gửi câu hỏi xác minh hoặc mật khẩu tạm.'}
              </p>
            </div>

            {recoveryMeta.hasSecurityQuestions &&
              recoveryMeta.questions.map((qText, idx) => (
                <div className="form-group" key={idx}>
                  <label htmlFor={`auth-sec-ans-${idx}`}>
                    Câu {idx + 1}: {qText}
                  </label>
                  <input
                    id={`auth-sec-ans-${idx}`}
                    type="text"
                    placeholder="Nhập câu trả lời của bạn (không phân biệt hoa/thường)"
                    value={recoveryAnswers[idx] || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      setRecoveryAnswers((prev) => prev.map((item, i) => (i === idx ? val : item)));
                    }}
                    disabled={isSubmitting}
                  />
                </div>
              ))}

            {!recoveryMeta.hasEmail && (
              <div className="form-group">
                <label htmlFor="auth-recovery-contact-email">Email liên hệ nhận phản hồi từ Admin</label>
                <input
                  id="auth-recovery-contact-email"
                  type="email"
                  placeholder="tenban@gmail.com"
                  value={recoveryContactEmail}
                  onChange={(e) => setRecoveryContactEmail(e.target.value)}
                  disabled={isSubmitting}
                />
              </div>
            )}

            <div className="form-group">
              <label htmlFor="auth-recovery-note">
                {recoveryMeta.hasSecurityQuestions
                  ? 'Ghi chú thêm cho Admin (phòng trường hợp không khớp)'
                  : 'Thông tin xác minh / Lời nhắn gửi Quản trị viên'}
              </label>
              <textarea
                id="auth-recovery-note"
                rows={3}
                maxLength={1000}
                placeholder="Ví dụ: Ngày tạo tài khoản, tên hiển thị, bài viết gần nhất hoặc lý do mất mật khẩu..."
                value={recoveryNote}
                onChange={(e) => setRecoveryNote(e.target.value)}
                disabled={isSubmitting}
              />
            </div>

            {renderColdStartNotice()}

            <button type="submit" className="auth-submit-btn" disabled={isSubmitting}>
              {isSubmitting
                ? 'Đang kiểm tra & xử lý...'
                : recoveryMeta.hasSecurityQuestions
                ? 'Xác minh & Cấp lại mật khẩu'
                : 'Gửi yêu cầu tới Quản trị viên'}
            </button>

            <button
              type="button"
              className="auth-back-btn"
              disabled={isSubmitting}
              onClick={() => {
                setSubStep('forgot-request');
                setErrorMsg('');
              }}
            >
              ← Quay lại bước trước
            </button>
          </form>
        )}

        {/* ================= KẾT QUẢ KHÔI PHỤC THÔNG MINH ================= */}
        {subStep === 'recovery-done' && recoveryResult && (
          <div className="auth-form">
            <div className="auth-otp-header-card">
              <div className="auth-otp-badge">
                {recoveryResult.outcome === 'auto_resolved' ? '✅ TỰ ĐỘNG PHÊ DUYỆT' : '⏳ CHỜ QUẢN TRỊ VIÊN'}
              </div>
              <h3 className="auth-otp-title">
                {recoveryResult.outcome === 'auto_resolved'
                  ? 'Đã gửi mật khẩu tạm tới Email!'
                  : 'Đã tiếp nhận yêu cầu khôi phục'}
              </h3>
              <p className="auth-otp-desc">{recoveryResult.message}</p>
            </div>

            <button
              type="button"
              className="auth-submit-btn"
              onClick={() => {
                setSubStep(null);
                setAuthMode('login');
                setLoginMethod('password');
                setPassword('');
                setErrorMsg('');
                setSuccessMsg('');
              }}
            >
              Quay lại Đăng nhập
            </button>
          </div>
        )}

        {/* ================= QUÊN MẬT KHẨU BƯỚC 2 (OTP) ================= */}
        {subStep === 'forgot-reset' && (
          <form noValidate onSubmit={handleResetPasswordSubmit} className="auth-form">
            {renderOtpStepHeader(
              otpDeliveryChannel === 'sms' ? '📱 SMS OTP' : '📧 Email OTP',
              'Nhập mã OTP & Mật khẩu mới',
              'Mã khôi phục gồm 6 chữ số có hiệu lực 5 phút đã gửi tới'
            )}

            <div className="form-group">
              <label htmlFor="auth-reset-otp">Mã OTP (6 chữ số)</label>
              <input
                id="auth-reset-otp"
                type="text"
                inputMode="numeric"
                maxLength={6}
                autoComplete="one-time-code"
                className="auth-otp-input"
                placeholder="••••••"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                disabled={isSubmitting}
              />
            </div>

            <div className="form-group">
              <label htmlFor="auth-new-password">Mật khẩu mới (tối thiểu 6 ký tự)</label>
              <div className="auth-password-wrap">
                <input
                  id="auth-new-password"
                  type={showNewPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="Nhập mật khẩu mới"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  disabled={isSubmitting}
                />
                <button
                  type="button"
                  className="auth-eye-btn"
                  aria-label={showNewPassword ? 'Ẩn mật khẩu mới' : 'Hiện mật khẩu mới'}
                  onClick={() => setShowNewPassword((v) => !v)}
                >
                  {showNewPassword ? 'Ẩn' : 'Hiện'}
                </button>
              </div>
            </div>

            <div className="form-group">
              <label htmlFor="auth-confirm-new-password">Xác nhận mật khẩu mới</label>
              <input
                id="auth-confirm-new-password"
                type={showNewPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="Nhập lại mật khẩu mới"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                disabled={isSubmitting}
              />
            </div>

            {renderColdStartNotice()}

            <button type="submit" className="auth-submit-btn" disabled={isSubmitting}>
              {isSubmitting ? 'Đang cập nhật mật khẩu...' : 'Xác nhận đặt lại mật khẩu'}
            </button>

            <div className="auth-otp-actions-row">
              <button
                type="button"
                className="auth-link-btn"
                disabled={otpCooldown > 0 || isSubmitting}
                onClick={() => handleResendOtp('reset_password')}
              >
                {otpCooldown > 0 ? `Gửi lại mã sau ${otpCooldown}s` : 'Gửi lại mã OTP'}
              </button>
              <button
                type="button"
                className="auth-link-btn"
                disabled={isSubmitting}
                onClick={() => {
                  setSubStep('forgot-request');
                  setErrorMsg('');
                }}
              >
                Đổi Email / SĐT
              </button>
            </div>
          </form>
        )}

        {/* ================= ĐĂNG KÝ BƯỚC 2: XÁC THỰC OTP KÍCH HOẠT ================= */}
        {subStep === 'register-otp' && (
          <form noValidate onSubmit={handleVerifyRegisterOtp} className="auth-form">
            {renderOtpStepHeader(
              otpDeliveryChannel === 'sms' ? '📱 SMS OTP' : '📧 Email OTP',
              'Nhập mã OTP kích hoạt tài khoản',
              'Mã kích hoạt gồm 6 chữ số (hiệu lực 5 phút) đã gửi tới'
            )}

            <div className="form-group">
              <label htmlFor="auth-register-otp">Mã xác thực OTP (6 chữ số)</label>
              <input
                id="auth-register-otp"
                type="text"
                inputMode="numeric"
                maxLength={6}
                autoComplete="one-time-code"
                className="auth-otp-input"
                placeholder="••••••"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                disabled={isSubmitting}
              />
            </div>

            {renderColdStartNotice()}

            <button type="submit" className="auth-submit-btn" disabled={isSubmitting}>
              {isSubmitting ? 'Đang kích hoạt tài khoản...' : 'Xác nhận OTP & Kích hoạt'}
            </button>

            <div className="auth-otp-actions-row">
              <button
                type="button"
                className="auth-link-btn"
                disabled={otpCooldown > 0 || isSubmitting}
                onClick={() => handleResendOtp('register')}
              >
                {otpCooldown > 0 ? `Gửi lại mã (${otpCooldown}s)` : 'Gửi lại mã kích hoạt'}
              </button>
              <button
                type="button"
                className="auth-link-btn"
                disabled={isSubmitting}
                onClick={() => {
                  setSubStep(null);
                  setErrorMsg('');
                  setSuccessMsg('');
                }}
              >
                ← Quay lại sửa thông tin
              </button>
            </div>
          </form>
        )}

        {/* ================= MÀN HÌNH CHÍNH: ĐĂNG NHẬP (MẬT KHẨU | MÃ PIN) ================= */}
        {!isInSubFlow && authMode === 'login' && (
          <>
            <div className="auth-method-tabs" role="tablist" aria-label="Phương thức đăng nhập">
              <button
                type="button"
                role="tab"
                aria-selected={loginMethod === 'password'}
                className={`auth-method-pill ${loginMethod === 'password' ? 'active' : ''}`}
                onClick={() => switchLoginMethod('password')}
              >
                Mật khẩu
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={loginMethod === 'pin'}
                className={`auth-method-pill ${loginMethod === 'pin' ? 'active' : ''}`}
                onClick={() => switchLoginMethod('pin')}
              >
                Mã PIN
              </button>
            </div>

            {/* Tab 1: Đăng nhập Mật khẩu */}
            {loginMethod === 'password' && (
              <form noValidate onSubmit={handlePasswordLogin} className="auth-form">
                <div className="form-group">
                  <label htmlFor="auth-login-identifier">Email hoặc Số điện thoại</label>
                  <input
                    id="auth-login-identifier"
                    type="text"
                    autoComplete="username"
                    placeholder="tenban@gmail.com hoặc 0901234567"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    disabled={isSubmitting}
                  />
                </div>

                <div className="form-group">
                  <div className="auth-label-row">
                    <label htmlFor="auth-login-password">Mật khẩu</label>
                    <button
                      type="button"
                      className="auth-link-btn"
                      disabled={isSubmitting}
                      onClick={() => {
                        setSubStep('forgot-request');
                        setErrorMsg('');
                        setSuccessMsg('');
                      }}
                    >
                      Quên mật khẩu?
                    </button>
                  </div>
                  <div className="auth-password-wrap">
                    <input
                      id="auth-login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      placeholder="Nhập mật khẩu của bạn"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      disabled={isSubmitting}
                    />
                    <button
                      type="button"
                      className="auth-eye-btn"
                      aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      onClick={() => setShowPassword((v) => !v)}
                    >
                      {showPassword ? 'Ẩn' : 'Hiện'}
                    </button>
                  </div>
                </div>

                {renderColdStartNotice()}

                <button type="submit" className="auth-submit-btn" disabled={isSubmitting}>
                  {isSubmitting ? 'Đang đăng nhập...' : 'Đăng nhập'}
                </button>
              </form>
            )}

            {/* Tab 2: Đăng nhập Mã PIN 6 số nhanh */}
            {loginMethod === 'pin' && (
              <form noValidate onSubmit={handlePinLogin} className="auth-form">
                <div className="form-group">
                  <label htmlFor="auth-pin-identifier">Email hoặc Số điện thoại đã đăng ký</label>
                  <input
                    id="auth-pin-identifier"
                    type="text"
                    autoComplete="username"
                    placeholder="tenban@gmail.com hoặc 0901234567"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    disabled={isSubmitting}
                  />
                </div>

                <div className="form-group">
                  <div className="auth-label-row">
                    <label htmlFor="auth-pin-code">Mã PIN 6 số</label>
                    <button
                      type="button"
                      className="auth-link-btn"
                      disabled={isSubmitting}
                      onClick={() => switchLoginMethod('password')}
                    >
                      Dùng mật khẩu?
                    </button>
                  </div>
                  <div className="auth-password-wrap">
                    <input
                      id="auth-pin-code"
                      type={showPin ? 'text' : 'password'}
                      inputMode="numeric"
                      maxLength={6}
                      autoComplete="off"
                      className="auth-otp-input"
                      placeholder="••••••"
                      value={pinInput}
                      onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      disabled={isSubmitting}
                    />
                    <button
                      type="button"
                      className="auth-eye-btn"
                      aria-label={showPin ? 'Ẩn Mã PIN' : 'Hiện Mã PIN'}
                      onClick={() => setShowPin((v) => !v)}
                    >
                      {showPin ? 'Ẩn' : 'Hiện'}
                    </button>
                  </div>
                  <small className="auth-field-hint">
                    Nhập Mã PIN 6 số bạn đã thiết lập trong phần Hồ sơ cá nhân (sai 5 lần tạm khóa 15 phút).
                  </small>
                </div>

                {renderColdStartNotice()}

                <button type="submit" className="auth-submit-btn" disabled={isSubmitting}>
                  {isSubmitting ? 'Đang xác thực PIN...' : 'Đăng nhập bằng Mã PIN'}
                </button>
              </form>
            )}
          </>
        )}

        {/* ================= MÀN HÌNH CHÍNH: ĐĂNG KÝ BƯỚC 1 ================= */}
        {!isInSubFlow && authMode === 'register' && (
          <form noValidate onSubmit={handleRegisterSubmit} className="auth-form">
            <div className="form-group">
              <label htmlFor="auth-reg-name">Họ và tên hiển thị</label>
              <input
                id="auth-reg-name"
                type="text"
                autoComplete="name"
                placeholder="Ví dụ: Minh Anh"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={isSubmitting}
              />
            </div>

            <div className="form-group">
              <label htmlFor="auth-reg-identifier">Email hoặc Số điện thoại (VN)</label>
              <input
                id="auth-reg-identifier"
                type="text"
                autoComplete="username"
                placeholder="tenban@gmail.com hoặc 0901234567"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                disabled={isSubmitting}
              />
              {parsedRegIdentifier.type === 'phone' && parsedRegIdentifier.valid && (
                <small className="auth-field-hint is-success">
                  ✓ Đã nhận diện SĐT chuẩn hóa: {parsedRegIdentifier.normalized}
                </small>
              )}
            </div>

            {showRegActivationEmail && (
              <div className="form-group">
                <label htmlFor="auth-reg-activation-email">
                  Email nhận OTP kích hoạt & khôi phục
                </label>
                <input
                  id="auth-reg-activation-email"
                  type="email"
                  autoComplete="email"
                  placeholder="tenban@gmail.com"
                  value={registerEmail}
                  onChange={(e) => setRegisterEmail(e.target.value)}
                  disabled={isSubmitting}
                />
                <small className="auth-field-hint">
                  Dùng để nhận mã OTP 6 số kích hoạt ngay nếu cổng SMS viễn thông chưa bật.
                </small>
              </div>
            )}

            <div className="form-group">
              <label htmlFor="auth-reg-job">Nghề nghiệp / Lĩnh vực (tùy chọn)</label>
              <input
                id="auth-reg-job"
                type="text"
                placeholder="Ví dụ: Kỹ sư phần mềm, Thiết kế, Sinh viên..."
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
                disabled={isSubmitting}
              />
            </div>

            <div className="form-group">
              <label htmlFor="auth-reg-password">Mật khẩu (tối thiểu 6 ký tự)</label>
              <div className="auth-password-wrap">
                <input
                  id="auth-reg-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="Nhập mật khẩu bảo mật"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={isSubmitting}
                />
                <button
                  type="button"
                  className="auth-eye-btn"
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {showPassword ? 'Ẩn' : 'Hiện'}
                </button>
              </div>
            </div>

            {renderColdStartNotice()}

            <button type="submit" className="auth-submit-btn" disabled={isSubmitting}>
              {isSubmitting ? 'Đang gửi mã OTP kích hoạt...' : 'Đăng ký & Nhận mã OTP'}
            </button>
          </form>
        )}

        {/* ================= GOOGLE LOGIN FOOTER ================= */}
        {!isInSubFlow && (
          <div className="auth-google-section">
            <div className="auth-divider">
              <span>Hoặc tiếp tục với</span>
            </div>

            {HAS_GOOGLE_CLIENT_ID ? (
              <div className="auth-google-btn-wrap">
                <GoogleCustomAuthButton
                  disabled={isSubmitting}
                  onAccessToken={handleGoogleAccessToken}
                  onError={(msg) => setErrorMsg(msg)}
                />
              </div>
            ) : (
              <a
                href={`${(import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/+$/, '')}/auth/oauth/google`}
                className="auth-google-custom-btn"
              >
                <GoogleIconSvg />
                <span>Tiếp tục với Google</span>
              </a>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
