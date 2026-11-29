import express from 'express';
import {
  register,
  verifyRegisterOtp,
  resendOtp,
  login,
  sendLoginOtp,
  verifyLoginOtp,
  forgotPassword,
  resetPassword,
  googleLogin,
  socialLogin,
  getMe,
  updateProfile,
  getUserProfile,
  verifyOtpAndLogin,
  initiateOAuth,
  handleOAuthCallback,
  generateQrSession,
  checkQrSessionStatus,
  verifyQrSession,
  simulateQrSessionScan,
  refreshToken,
  logout,
  logoutAll,
  updateSecurityQuestions,
  changePassword,
  setAccountPassword,
  recoveryLookup,
  submitRecoveryRequest,
  getRecoveryVerifyDetails,
  submitRecoveryVerifyAnswers,
  setQuickPin,
  toggleTwoFactor,
  loginWithPin,
  verifyTwoFactorOtp,
} from '../controllers/authController.js';
import { protect, optionalProtect } from '../middlewares/authMiddleware.js';
import {
  authLimiter,
  otpSendLimiter,
  otpTargetCooldownLimiter,
  socialOtpSendLimiter,
  recoveryRequestLimiter,
} from '../middlewares/rateLimiter.js';

const router = express.Router();

// OAuth 2.0 chuyển hướng trực tiếp qua nền tảng thực tế (Google, Facebook, GitHub,...)
router.get('/oauth/:provider', initiateOAuth);
router.get('/oauth/:provider/callback', handleOAuthCallback);

// Hệ thống Đăng nhập bằng mã QR tự sinh (QR Code Login)
router.get('/qr/generate', generateQrSession);
router.get('/qr/status/:sessionId', checkQrSessionStatus);
router.post('/qr/verify', protect, verifyQrSession);
// Endpoint mô phỏng quét QR dành riêng cho môi trường development/testing (Áp dụng Fail-Closed)
router.post('/qr/simulate', (req, res, next) => {
  const isDevOrTest = process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test';
  if (!isDevOrTest) {
    return res.status(403).json({
      success: false,
      message: 'Tính năng mô phỏng quét mã QR (QR Simulate) chỉ được phép hoạt động trên môi trường development hoặc test.',
    });
  }
  next();
}, simulateQrSessionScan);

// Xác thực & Tài khoản (Bảo vệ bởi Rate Limiting & Cooldown chống Brute-force & Spam)
router.post('/register', otpTargetCooldownLimiter, otpSendLimiter, register);
router.post('/verify-register-otp', authLimiter, verifyRegisterOtp);
router.post('/resend-otp', otpTargetCooldownLimiter, otpSendLimiter, resendOtp);
router.post('/login', authLimiter, login);
router.post('/login-pin', authLimiter, loginWithPin);
router.post('/verify-2fa', authLimiter, verifyTwoFactorOtp);
router.post('/send-login-otp', otpTargetCooldownLimiter, otpSendLimiter, sendLoginOtp);
router.post('/verify-login-otp', authLimiter, verifyLoginOtp);
router.post('/forgot-password', otpTargetCooldownLimiter, otpSendLimiter, forgotPassword);
router.post('/reset-password', authLimiter, resetPassword);
router.post('/recovery-lookup', recoveryRequestLimiter, recoveryLookup);
router.post('/recovery-request', recoveryRequestLimiter, submitRecoveryRequest);
router.get('/recovery-verify/:token', authLimiter, getRecoveryVerifyDetails);
router.post('/recovery-verify/:token', recoveryRequestLimiter, submitRecoveryVerifyAnswers);
router.post('/google', authLimiter, googleLogin);
router.post('/refresh-token', authLimiter, refreshToken);
router.post('/logout', authLimiter, optionalProtect, logout);
router.post('/logout-all', authLimiter, protect, logoutAll);
router.post('/send-otp', otpTargetCooldownLimiter, otpSendLimiter, sendLoginOtp);
router.post('/verify-otp', authLimiter, verifyOtpAndLogin);
router.post('/social-login', authLimiter, socialOtpSendLimiter, otpTargetCooldownLimiter, socialLogin);
router.get('/me', protect, getMe);
router.put('/profile', protect, authLimiter, updateProfile);
router.put('/security-questions', protect, authLimiter, updateSecurityQuestions);
router.put('/pin', protect, authLimiter, setQuickPin);
router.put('/2fa', protect, authLimiter, toggleTwoFactor);
router.post('/set-password', protect, authLimiter, setAccountPassword);
router.post('/change-password', protect, authLimiter, changePassword);
router.get('/user/:id', optionalProtect, getUserProfile);

export default router;
