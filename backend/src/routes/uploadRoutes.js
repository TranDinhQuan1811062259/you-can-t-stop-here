import express from 'express';
import multer from 'multer';
import { uploadImage, uploadMedia, parseUploadedDocument } from '../controllers/uploadController.js';
import { protect, optionalProtect } from '../middlewares/authMiddleware.js';

const router = express.Router();

const uploadSingleFile = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // Tối đa 50MB cho ảnh, video ngắn webcam & tài liệu
}).single('file');

// Middleware xử lý upload multipart trực tiếp vào RAM (memoryStorage) trước khi đẩy stream lên Cloudinary
const multerMiddleware = (req, res, next) => {
  uploadSingleFile(req, res, (err) => {
    if (err) {
      const message =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'Tệp tải lên vượt quá giới hạn tối đa 50MB.'
          : err.message || 'Lỗi xử lý tệp tải lên.';
      return res.status(400).json({ success: false, message });
    }
    return next();
  });
};

// Endpoint tải ảnh/video 100% lên Cloudinary (bảo vệ bởi protect)
router.post('/', protect, multerMiddleware, uploadImage);
router.post('/media', protect, multerMiddleware, uploadMedia);

// Endpoint trích xuất nội dung từ file Word (.docx), PDF (.pdf), Text (.txt)
router.post('/document', optionalProtect, multerMiddleware, parseUploadedDocument);

export default router;
