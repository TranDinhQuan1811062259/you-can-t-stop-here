import express from 'express';
import {
  getPosts,
  getPostBySlug,
  getPostById,
  createPost,
  updatePost,
  deletePost,
  getRecentPosts,
  cheerPost,
  reactToPost,
  sharePost,
  toggleReactionVisibility,
  toggleAllowComments,
  moderatePost,
  getHashtags,
  addHashtag,
  repostPost,
} from '../controllers/postController.js';
import { protect, optionalProtect } from '../middlewares/authMiddleware.js';

const router = express.Router();

// Danh sách hashtags gợi ý
router.get('/hashtags/list', getHashtags);
router.post('/hashtags/register', protect, addHashtag);

// Công khai có kiểm tra quyền tùy chọn (chống lộ bài viết Chỉ bạn bè)
router.get('/', optionalProtect, getPosts);
router.get('/recent', optionalProtect, getRecentPosts);
router.get('/slug/:slug', optionalProtect, getPostBySlug);
router.get('/:id', optionalProtect, getPostById);
router.post('/:id/cheer', cheerPost);
router.post('/:id/share', sharePost);
router.post('/:id/repost', protect, repostPost);

// Tương tác yêu cầu đăng nhập
router.post('/:id/react', protect, reactToPost);
router.patch('/:id/reaction-visibility', protect, toggleReactionVisibility);
router.patch('/:id/toggle-comments', protect, toggleAllowComments);

// Đăng & Quản lý bài viết / tâm sự (Hỗ trợ cả Thành viên đăng nhập và Ẩn danh)
router.post('/', optionalProtect, createPost);
router.put('/:id', protect, updatePost);
router.delete('/:id', protect, deletePost);
router.patch('/:id/moderate', protect, moderatePost);

export default router;
