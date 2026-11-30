import apiClient from './apiClient';
import {
  normalizeMimeType,
  isAllowedMediaMime,
  getCleanVideoMimeAndExt,
} from '../utils/media-mime';

export const uploadService = {
  /**
   * Tải ảnh hoặc video lên máy chủ Cloudinary (resource_type: 'auto', bắt buộc trả về URL HTTPS)
   * @param {File|Blob} file File ảnh/video
   * @param {string} [fileName] Tên file dự phòng nếu truyền Blob
   */
  uploadMedia: async (file, fileName) => {
    let uploadCandidate = file;
    if (typeof Blob !== 'undefined' && file instanceof Blob) {
      const rawMime = String(file.type || '');
      const baseMime = normalizeMimeType(rawMime);
      if (baseMime && !isAllowedMediaMime(baseMime, 'both')) {
        throw new Error(
          `Định dạng tệp "${baseMime}" không được hỗ trợ. Chỉ chấp nhận ảnh (JPG, PNG, WEBP, GIF) hoặc video (MP4, WebM, MOV, MKV).`
        );
      }

      if (isAllowedMediaMime(baseMime, 'video') && (rawMime.includes(';') || !(file instanceof File))) {
        const { mimeType: cleanMime, ext } = getCleanVideoMimeAndExt(rawMime);
        const safeName =
          fileName ||
          (file instanceof File && file.name ? file.name : `webcam-video-${Date.now()}.${ext}`);
        uploadCandidate = new File([file], safeName, {
          type: cleanMime,
          lastModified: Date.now(),
        });
      }
    }

    const formData = new FormData();
    if (fileName && !(uploadCandidate instanceof File)) {
      formData.append('file', uploadCandidate, fileName);
    } else {
      formData.append('file', uploadCandidate);
    }

    // Không set thủ công Content-Type để Axios và trình duyệt tự động tạo multipart boundary
    const response = await apiClient.post('/upload', formData, {
      timeout: 120000, // 120s cho file video ngắn hoặc Cloudinary upload
      headers: {
        'Content-Type': undefined,
      },
    });

    const payload = response?.data?.url || response?.data?.secure_url ? response.data : response;
    const remoteUrl = String(payload?.secure_url || payload?.url || '').trim();
    if (!remoteUrl || (!remoteUrl.startsWith('https://') && !remoteUrl.startsWith('http://'))) {
      throw new Error('Máy chủ không trả về đường dẫn Cloudinary HTTPS hợp lệ.');
    }

    return {
      ...payload,
      url: remoteUrl,
      secure_url: payload?.secure_url || remoteUrl,
    };
  },

  /**
   * Tải ảnh lên máy chủ (Cloudinary hoặc lưu trữ cục bộ)
   * @param {File} file File ảnh được chọn từ input[type="file"]
   */
  uploadImage: async (file) => {
    return uploadService.uploadMedia(file);
  },

  /**
   * Tải và trích xuất nội dung từ file văn bản (Word .docx, PDF .pdf, .txt, .md)
   * @param {File} file File tài liệu
   */
  uploadDocument: async (file) => {
    const formData = new FormData();
    formData.append('file', file);

    const response = await apiClient.post('/upload/document', formData, {
      headers: {
        'Content-Type': undefined,
      },
    });

    return response?.data || response; // Trả về { title, summary, content, htmlContent, wordCount, fileName }
  },
};
