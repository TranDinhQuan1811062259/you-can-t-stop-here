import express from 'express';
import postRoutes from './postRoutes.js';
import categoryRoutes from './categoryRoutes.js';
import authRoutes from './authRoutes.js';
import commentRoutes from './commentRoutes.js';
import uploadRoutes from './uploadRoutes.js';
import chatRoutes from './chatRoutes.js';
import newsletterRoutes from './newsletterRoutes.js';
import musicRoutes from './musicRoutes.js';
import eventRoutes from './eventRoutes.js';
import storyRoutes from './storyRoutes.js';
import timeCapsuleRoutes from './timeCapsuleRoutes.js';
import ttsRoutes from './ttsRoutes.js';
import notificationRoutes from './notificationRoutes.js';
import userRoutes from './userRoutes.js';
import adminRoutes from './adminRoutes.js';
import aiRoutes from './aiRoutes.js';

const router = express.Router();

router.use('/auth', authRoutes);
router.use('/admin', adminRoutes);
router.use('/ai', aiRoutes);
router.use('/user', userRoutes);
router.use('/posts', postRoutes);
router.use('/categories', categoryRoutes);
router.use('/comments', commentRoutes);
router.use('/upload', uploadRoutes);
router.use('/chat', chatRoutes);
router.use('/notifications', notificationRoutes);
router.use('/newsletter', newsletterRoutes);
router.use('/music', musicRoutes);
router.use('/events', eventRoutes);
router.use('/stories', storyRoutes);
router.use('/time-capsules', timeCapsuleRoutes);
router.use('/tts', ttsRoutes);

// Health check endpoint siêu nhẹ để đánh thức server
router.get('/health', (req, res) => {
  res.json({
    ok: true,
    name: "You Can't Stop Here API",
    status: 'OK',
    uptime: process.uptime(),
    timestamp: Date.now(),
  });
});

export default router;
