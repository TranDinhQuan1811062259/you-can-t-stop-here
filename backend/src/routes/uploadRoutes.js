import express from 'express';
import multer from 'multer';
import { uploadImage, uploadMedia, parseUploadedDocument } from '../controllers/uploadController.js';
import { protect, optionalProtect } from '../middlewares/authMiddleware.js';
import {
  normalizeMimeType,
  isAllowedMediaMime,
  hasBlockedMediaExtension,
} from '../utils/media-mime.js';

const router = express.Router();

const uploadSingleMediaFile = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // Tối đa 50MB cho ảnh & video ngắn webcam
  fileFilter: (_req, file, cb) => {
    if (hasBlockedMediaExtension(file?.originalname)) {
      const err = new Error('Định dạng tệp không được phép tải lên vì lý do an toàn.');
      err.statusCode = 400;
      return cb(err, false);
    }

    const baseMime = normalizeMimeType(file?.mimetype);
    if (!isAllowedMediaMime(baseMime, 'both')) {
      const err = new Error(
        `Định dạng tệp "${baseMime || 'không xác định'}" không được hỗ trợ. Chỉ chấp nhận ảnh (JPG, PNG, WEBP, GIF) hoặc video (MP4, WebM, MOV, MKV).`
      );
      err.statusCode = 400;
      return cb(err, false);
    }

    return cb(null, true);
  },
}).single('file');

const uploadSingleDocumentFile = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // Tối đa 50MB cho tài liệu Word/PDF/TXT
}).single('file');

// Middleware xử lý upload media multipart trực tiếp vào RAM (memoryStorage) trước khi đẩy stream lên Cloudinary
const multerMediaMiddleware = (req, res, next) => {
  uploadSingleMediaFile(req, res, (err) => {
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

// Middleware xử lý upload tài liệu cho /document
const multerDocumentMiddleware = (req, res, next) => {
  uploadSingleDocumentFile(req, res, (err) => {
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
router.post('/', protect, multerMediaMiddleware, uploadImage);
router.post('/media', protect, multerMediaMiddleware, uploadMedia);

// Endpoint trích xuất nội dung từ file Word (.docx), PDF (.pdf), Text (.txt)
router.post('/document', optionalProtect, multerDocumentMiddleware, parseUploadedDocument);

export default router;
