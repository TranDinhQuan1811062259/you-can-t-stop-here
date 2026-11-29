import { uploadToCloudinary, isCloudinaryConfigured } from '../config/cloudinary.js';
import { sendSuccess, sendError } from '../utils/apiResponse.js';
import { parseDocument } from '../utils/documentParser.js';

/**
 * Tải ảnh hoặc video ngắn 100% lên Cloudinary (resource_type: 'auto'), tuyệt đối không fallback lưu ổ cứng cục bộ /uploads/...
 */
export const uploadImage = async (req, res) => {
  try {
    if (!isCloudinaryConfigured()) {
      return sendError(res, {
        message:
          'Máy chủ chưa cấu hình biến môi trường Cloudinary (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET). Không thể lưu trữ ảnh hoặc video.',
        status: 500,
      });
    }

    let fileBuffer = null;
    let detectedType = 'image';

    // 1. Nhận file từ FormData (Multer memoryStorage)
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
      if (isSafeVideo) {
        detectedType = 'video';
      }
    } else if (req.body?.image || req.body?.media) {
      // 2. Nhận file từ Base64 trong JSON body (fallback payload dạng chuỗi)
      const rawPayload = String(req.body.media || req.body.image || '').trim();
      const videoMatch = rawPayload.match(/^data:(video\/[\w.+-]+)(?:;[^;,]+)*;base64,/i);
      const imageMatch = rawPayload.match(/^data:(image\/[\w.+-]+)(?:;[^;,]+)*;base64,/i);
      if (rawPayload.startsWith('data:') && !videoMatch && !imageMatch) {
        return sendError(res, {
          message: 'Định dạng Base64 media không được hỗ trợ.',
          status: 400,
        });
      }
      if (imageMatch && imageMatch[1].toLowerCase().includes('svg')) {
        return sendError(res, {
          message: 'Không hỗ trợ tải lên ảnh SVG vì lý do an toàn.',
          status: 400,
        });
      }
      const base64Data = rawPayload.replace(/^data:(image|video)\/[\w.+-]+(?:;[^;,]+)*;base64,/i, '');
      fileBuffer = Buffer.from(base64Data, 'base64');
      if (videoMatch) {
        detectedType = 'video';
      }
    }

    if (!fileBuffer || fileBuffer.length === 0) {
      return sendError(res, {
        message: 'Vui lòng chọn một file ảnh hoặc video để tải lên',
        status: 400,
      });
    }

    // 3. Đẩy stream trực tiếp lên Cloudinary (auto hỗ trợ image & video) và trả về HTTPS secure_url
    const result = await uploadToCloudinary(fileBuffer, 'you_cant_stop_here/posts');

    return sendSuccess(res, {
      message:
        result.resource_type === 'video' || detectedType === 'video'
          ? 'Tải video lên Cloudinary thành công'
          : 'Tải ảnh lên Cloudinary thành công',
      data: result,
    });
  } catch (error) {
    console.error('Lỗi upload media lên Cloudinary:', error);
    return sendError(res, {
      message: error.message || 'Không thể tải ảnh/video lên Cloudinary. Vui lòng thử lại.',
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
