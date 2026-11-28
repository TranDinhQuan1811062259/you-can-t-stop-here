import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { uploadToCloudinary } from '../config/cloudinary.js';
import { sendSuccess, sendError } from '../utils/apiResponse.js';
import { parseDocument } from '../utils/documentParser.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsDir = path.join(__dirname, '../../uploads');

// Đảm bảo thư mục lưu trữ uploads cục bộ luôn sẵn sàng
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

/**
 * Kiểm tra xem Cloudinary có được cấu hình hợp lệ hay chưa
 */
const isCloudinaryConfigured = () => {
  const name = process.env.CLOUDINARY_CLOUD_NAME;
  const key = process.env.CLOUDINARY_API_KEY;
  const secret = process.env.CLOUDINARY_API_SECRET;
  return Boolean(
    name &&
    key &&
    secret &&
    name !== 'your_cloud_name' &&
    key !== 'your_api_key' &&
    secret !== 'your_api_secret'
  );
};

/**
 * Lưu file buffer xuống ổ đĩa cục bộ (Lưu cả vào backend/uploads và frontend/public/uploads)
 */
const saveFileLocally = (buffer, originalName = 'image.png') => {
  const cleanName = originalName.replace(/[^a-zA-Z0-9.-]/g, '_');
  const fileName = `${Date.now()}-${cleanName}`;
  const filePath = path.join(uploadsDir, fileName);
  fs.writeFileSync(filePath, buffer);

  // Đồng thời lưu vào frontend/public/uploads để trình duyệt luôn xem được vĩnh viễn dù backend đang tắt
  try {
    const frontendUploadsDir = path.resolve(__dirname, '../../../frontend/public/uploads');
    if (!fs.existsSync(frontendUploadsDir)) {
      fs.mkdirSync(frontendUploadsDir, { recursive: true });
    }
    fs.writeFileSync(path.join(frontendUploadsDir, fileName), buffer);
  } catch (err) {
    console.warn('Lưu thư mục frontend/public/uploads:', err.message);
  }

  return `/uploads/${fileName}`;
};

/**
 * Tải ảnh hoặc video ngắn lên Cloudinary (resource_type: 'auto') hoặc Lưu trữ Cục bộ
 */
export const uploadImage = async (req, res) => {
  try {
    let fileBuffer = null;
    let originalName = 'upload.png';
    let detectedType = 'image';

    // 1. Nhận file từ FormData (Multer)
    if (req.file) {
      const mime = String(req.file.mimetype || '').toLowerCase();
      const isSafeImage = mime.startsWith('image/') && !mime.includes('svg');
      const isSafeVideo = mime.startsWith('video/');
      if (mime && !isSafeImage && !isSafeVideo) {
        return sendError(res, {
          message: 'Chỉ hỗ trợ tải lên tệp ảnh (JPG, PNG, WEBP, GIF) hoặc video (MP4, WebM, MOV).',
          status: 400,
        });
      }
      fileBuffer = req.file.buffer;
      originalName = req.file.originalname || 'upload.png';
      if (isSafeVideo) {
        detectedType = 'video';
      }
    } else if (req.body?.image || req.body?.media) {
      // 2. Nhận file từ Base64 trong JSON body (fallback an toàn)
      const rawPayload = String(req.body.media || req.body.image || '');
      const videoMatch = rawPayload.match(/^data:(video\/[\w.+-]+);base64,/i);
      const base64Data = rawPayload.replace(/^data:(image|video)\/[\w.+-]+(?:;[^;,]+)*;base64,/i, '');
      fileBuffer = Buffer.from(base64Data, 'base64');
      if (videoMatch) {
        detectedType = 'video';
        originalName = req.body.fileName || 'video.webm';
      } else {
        originalName = req.body.fileName || 'image.png';
      }
    }

    if (!fileBuffer || fileBuffer.length === 0) {
      return sendError(res, {
        message: 'Vui lòng chọn một file ảnh hoặc video để tải lên',
        status: 400,
      });
    }

    // 3. Nếu đã cấu hình Cloudinary thật, tải lên Cloudinary (auto hỗ trợ image & video)
    if (isCloudinaryConfigured()) {
      try {
        const result = await uploadToCloudinary(fileBuffer, 'you_cant_stop_here/posts');
        return sendSuccess(res, {
          message:
            result.resource_type === 'video' || detectedType === 'video'
              ? 'Tải video lên Cloudinary thành công'
              : 'Tải ảnh lên Cloudinary thành công',
          data: result,
        });
      } catch (cloudErr) {
        console.warn('Lỗi Cloudinary, tự động lưu cục bộ:', cloudErr.message);
      }
    }

    // 4. Nếu chưa cấu hình Cloudinary hoặc Cloudinary lỗi, lưu trực tiếp vào uploads cục bộ
    const localUrl = saveFileLocally(fileBuffer, originalName);

    return sendSuccess(res, {
      message:
        detectedType === 'video'
          ? 'Đã lưu trữ video thành công trên máy chủ'
          : 'Đã lưu trữ ảnh thành công trên máy chủ',
      data: {
        url: localUrl,
        secure_url: localUrl,
        public_id: localUrl,
        resource_type: detectedType,
        format: path.extname(originalName).replace('.', ''),
        isLocal: true,
      },
    });
  } catch (error) {
    console.error('Lỗi upload media:', error);
    return sendError(res, {
      message: error.message || 'Lỗi khi tải tệp đa phương tiện lên',
      status: 500,
    });
  }
};

export const uploadMedia = uploadImage;

/**
 * Phân tích và trích xuất nội dung từ file văn bản (Word .docx, PDF, .txt, .md)
 */
export const parseUploadedDocument = async (req, res) => {
  try {
    if (!req.file) {
      return sendError(res, {
        message: 'Vui lòng chọn file văn bản (.docx, .pdf, .txt) để nhập nội dung',
        status: 400,
      });
    }

    const parsedData = await parseDocument(req.file.buffer, req.file.originalname);

    return sendSuccess(res, {
      message: `Đã trích xuất nội dung từ file "${req.file.originalname}" thành công`,
      data: parsedData,
    });
  } catch (error) {
    console.error('Lỗi parse document:', error);
    return sendError(res, {
      message: error.message || 'Không thể trích xuất nội dung từ file văn bản này.',
      status: 500,
    });
  }
};
