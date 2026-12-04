import express from 'express';
import { getActiveStories, createStory, updateStory, deleteStory, replyToStory } from '../controllers/storyController.js';
import { protect, optionalProtect } from '../middlewares/authMiddleware.js';

const router = express.Router();

router.get('/', optionalProtect, getActiveStories);
router.post('/', protect, createStory);
router.post('/:id/reply', protect, replyToStory);
router.put('/:id', protect, updateStory);
router.delete('/:id', protect, deleteStory);

export default router;
