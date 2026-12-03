import express from 'express';
import { chatWithCompanion } from '../controllers/aiController.js';
import { optionalProtect } from '../middlewares/authMiddleware.js';
import { aiChatLimiter } from '../middlewares/rateLimiter.js';

const router = express.Router();

// Hỗ trợ cả người dùng đã đăng nhập và khách ghé thăm, bảo vệ chống spam quota bằng rate limiter riêng
router.post('/chat', optionalProtect, aiChatLimiter, chatWithCompanion);

export default router;
