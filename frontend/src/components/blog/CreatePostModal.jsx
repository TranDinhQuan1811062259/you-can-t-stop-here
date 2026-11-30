import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { postService } from '../../services/postService';
import { categoryService } from '../../services/categoryService';
import { uploadService } from '../../services/uploadService';
import { RichVisualEditor } from './RichVisualEditor';
import { MediaCameraCaptureModal } from './MediaCameraCaptureModal';
import { formatPostContent } from '../../utils/contentFormatter';
import { maskSensitiveText, analyzeContentSafety } from '../../utils/sensitiveFilter';
import { PostAtmosphereSelector } from './PostAtmosphereSelector';
import { PersonalMusicFormInput } from './PersonalMusicFormInput';
import { SmartHashtagInput } from './SmartHashtagInput';
import { VideoSubtitlesInput } from './VideoSubtitlesInput';
import { AsmrKeyboardToggle } from '../common/AsmrKeyboardToggle';
import { PostSubmitAtmosphereOverlay } from './PostSubmitAtmosphereOverlay';
import { getActiveSeason } from '../../utils/seasonUtils';
import { eventService } from '../../services/eventService';
import { compressImageFile } from '../../utils/imageCompressor';
import { useNetworkStatus } from '../../hooks/useNetworkStatus';
import {
  isSafePreviewMediaUrl,
  sanitizeSafePreviewMediaUrl,
  isVideoMediaUrl,
} from '../../utils/safe-url';

const DEFAULT_FALLBACK_CATEGORIES = [
  { _id: 'cat_work_life', name: 'Công Sở & Sự Nghiệp', icon: '💼', slug: 'cong-so' },
  { _id: 'cat_emotion', name: 'Tâm Sự & Cảm Xúc', icon: '🌧️', slug: 'tam-su' },
  { _id: 'cat_healing', name: 'Chữa Lành & Bình Yên', icon: '🌿', slug: 'chua-lanh' },
  { _id: 'cat_life', name: 'Cuộc Sống Thường Nhật', icon: '☕', slug: 'cuoc-song' },
];

export const CreatePostModal = ({ isOpen, onClose, onPostCreated }) => {
  const [categories, setCategories] = useState(DEFAULT_FALLBACK_CATEGORIES);
  const [formData, setFormData] = useState({
    title: '',
    summary: '',
    content: '',
    category: DEFAULT_FALLBACK_CATEGORIES[0]._id,
    coverImage: '',
    tags: '',
    subtitleVtt: '',
    showReactionCount: true,
    allowComments: true,
    visibility: 'public',
    audioMood: 'auto',
    voiceGender: 'female',
    voiceRegion: 'north',
    personalMusic: {
      enabled: false,
      url: '',
      provider: '',
      title: '',
      artist: '',
    },
    atmosphere: {
      theme: 'default',
      soundEnabled: true,
      bgPreset: 'default',
      customColor: '',
      customBgGradient: '',
      particleEffect: 'none',
    },
  });

  const [activeTab, setActiveTab] = useState('edit'); // 'edit' hoặc 'preview'
  const [postFormat, setPostFormat] = useState('article'); // 'article' | 'photo' | 'video'
  const [videoUrlInput, setVideoUrlInput] = useState('');
  const [subtitleValid, setSubtitleValid] = useState(true);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [compressingCover, setCompressingCover] = useState(false);
  const [isCoverCameraOpen, setIsCoverCameraOpen] = useState(false);
  const [cameraInitialTab, setCameraInitialTab] = useState('photo');
  const [localMediaPreview, setLocalMediaPreview] = useState({ type: '', url: '' });
  const [importingDoc, setImportingDoc] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [hasRestoredDraft, setHasRestoredDraft] = useState(false);

  const location = useLocation();
  const prevPathnameRef = useRef(location.pathname);
  const localMediaPreviewRef = useRef('');
  const pendingUploadFileRef = useRef({ type: '', file: null });
  const videoFileInputRef = useRef(null);

  const { isOnline, isOffline } = useNetworkStatus();
  const DRAFT_STORAGE_KEY = 'freedom_post_draft_v1';
  const OFFLINE_QUEUE_KEY = 'freedom_offline_post_queue_v1';

  // Quản lý tạo thể loại bài viết mới trực tiếp
  const [isCreatingCategory, setIsCreatingCategory] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatIcon, setNewCatIcon] = useState('🌍');
  const [newCatDesc, setNewCatDesc] = useState('');
  const [creatingCatLoading, setCreatingCatLoading] = useState(false);

  // States cho Hiệu ứng đăng bài theo Sự kiện & 4 Mùa
  const [submitEffect, setSubmitEffect] = useState(null);
  const [activeSeason, setActiveSeasonState] = useState(() => getActiveSeason());
  const [activeEvent, setActiveEvent] = useState(null);
  const submitButtonRef = useRef(null);

  const docFileInputRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setActiveSeasonState(getActiveSeason());
      eventService
        .getActiveEvent()
        .then((res) => setActiveEvent(res?.data || null))
        .catch(() => setActiveEvent(null));

      categoryService
        .getCategories()
        .then((res) => {
          const list = Array.isArray(res?.data)
            ? res.data
            : Array.isArray(res)
            ? res
            : [];
          const validList = list.length > 0 ? list : DEFAULT_FALLBACK_CATEGORIES;
          setCategories(validList);
          setFormData((prev) => ({
            ...prev,
            category: prev.category || validList[0]._id,
          }));
        })
        .catch((err) => {
          console.warn('Lỗi lấy danh mục:', err);
          setCategories(DEFAULT_FALLBACK_CATEGORIES);
          setFormData((prev) => ({
            ...prev,
            category: prev.category || DEFAULT_FALLBACK_CATEGORIES[0]._id,
          }));
        });
    }
  }, [isOpen]);

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
    setErrorMsg('');
  };

  const handleContentChange = (newHtml) => {
    setFormData((prev) => ({ ...prev, content: newHtml }));
    setErrorMsg('');
  };

  // Tạo thể loại bài viết mới trực tiếp
  const handleCreateNewCategory = async (e) => {
    e?.preventDefault();
    e?.stopPropagation();
    if (!newCatName.trim()) return;

    try {
      setCreatingCatLoading(true);
      const res = await categoryService.createCategory({
        name: newCatName.trim(),
        icon: newCatIcon || '🌍',
        description: newCatDesc.trim(),
      });

      const created = res?.data?.data || res?.data || res;
      if (created && (created._id || created.name)) {
        setCategories((prev) => {
          const exists = prev.some((c) => c._id === created._id || c.slug === created.slug);
          return exists ? prev : [...prev, created];
        });
        setFormData((prev) => ({ ...prev, category: created._id }));
        setIsCreatingCategory(false);
        setNewCatName('');
        setNewCatDesc('');
        window.dispatchEvent(
          new CustomEvent('freedom_category_created', { detail: { category: created } })
        );
      }
    } catch (err) {
      console.error('Lỗi khi tạo thể loại:', err);
      alert('Không thể tạo thể loại: ' + (err.response?.data?.message || err.message));
    } finally {
      setCreatingCatLoading(false);
    }
  };

  // ==========================================
  // TỰ ĐỘNG KHÔI PHỤC VÀ LƯU BẢN NHÁP (DRAFT)
  // ==========================================
  useEffect(() => {
    // Lắng nghe sự kiện khôi phục từ hàng đợi ngoại tuyến khi có mạng trở lại
    const handleOpenFromQueue = (e) => {
      const q = e.detail?.queuedPost;
      if (q) {
        setFormData((prev) => ({
          ...prev,
          title: q.title || '',
          summary: q.summary || '',
          content: q.content || '',
          category: q.category || prev.category,
          tags: q.tags || '',
          subtitleVtt: q.subtitleVtt || '',
          coverImage: q.coverImage || '',
          showReactionCount: q.showReactionCount !== false,
          allowComments: q.allowComments !== false,
          audioMood: q.audioMood || 'auto',
          voiceGender: q.voiceGender || 'female',
          voiceRegion: q.voiceRegion || 'north',
          personalMusic: q.personalMusic || prev.personalMusic,
          atmosphere: q.atmosphere || prev.atmosphere,
        }));
        if (q.postFormat) setPostFormat(q.postFormat);
        if (q.videoUrlInput) setVideoUrlInput(q.videoUrlInput);
        setInfoMsg('✓ Đã nạp bài viết từ hàng đợi ngoại tuyến. Bạn có thể kiểm tra và đăng bài ngay!');
      }
    };

    window.addEventListener('freedom_open_create_post_from_queue', handleOpenFromQueue);
    return () => {
      window.removeEventListener('freedom_open_create_post_from_queue', handleOpenFromQueue);
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    try {
      const rawDraft = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (rawDraft) {
        const draft = JSON.parse(rawDraft);
        if (draft && (draft.title || draft.content || draft.summary || draft.videoUrlInput || draft.subtitleVtt)) {
          setFormData((prev) => ({
            ...prev,
            title: draft.title || prev.title,
            summary: draft.summary || prev.summary,
            content: draft.content || prev.content,
            category: draft.category || prev.category,
            tags: draft.tags || prev.tags,
            subtitleVtt: draft.subtitleVtt || prev.subtitleVtt,
          }));
          if (draft.postFormat) setPostFormat(draft.postFormat);
          if (draft.videoUrlInput) setVideoUrlInput(draft.videoUrlInput);
          setHasRestoredDraft(true);
        }
      }
    } catch (e) {
      console.warn('Không thể khôi phục bản nháp bài viết:', e);
    }
  }, [isOpen]);

  // Debounce 600ms tự động lưu bản nháp vào localStorage (không lưu base64 ảnh)
  useEffect(() => {
    if (!isOpen) return;

    const timer = setTimeout(() => {
      try {
        const hasContent =
          (formData.title && formData.title.trim()) ||
          (formData.summary && formData.summary.trim()) ||
          (formData.content && formData.content.trim()) ||
          (formData.tags && formData.tags.trim()) ||
          (formData.subtitleVtt && formData.subtitleVtt.trim()) ||
          (videoUrlInput && videoUrlInput.trim());

        if (hasContent) {
          const draftPayload = {
            title: formData.title || '',
            summary: formData.summary || '',
            content: formData.content || '',
            category: formData.category || '',
            tags: formData.tags || '',
            subtitleVtt: formData.subtitleVtt || '',
            postFormat,
            videoUrlInput,
            savedAt: Date.now(),
          };
          localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draftPayload));
        }
      } catch (err) {
        console.warn('Lỗi tự động lưu bản nháp:', err);
      }
    }, 600);

    return () => clearTimeout(timer);
  }, [isOpen, formData.title, formData.summary, formData.content, formData.category, formData.tags, formData.subtitleVtt, postFormat, videoUrlInput]);

  const revokeLocalPreview = useCallback(() => {
    if (localMediaPreviewRef.current && localMediaPreviewRef.current.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(localMediaPreviewRef.current);
      } catch (_) {}
    }
    localMediaPreviewRef.current = '';
  }, []);

  const setLocalPreview = useCallback(
    (type, nextUrl) => {
      revokeLocalPreview();
      if (nextUrl) {
        localMediaPreviewRef.current = nextUrl;
        setLocalMediaPreview({ type, url: nextUrl });
      } else {
        setLocalMediaPreview({ type: '', url: '' });
      }
    },
    [revokeLocalPreview]
  );

  // Tự động đóng modal khi chuyển route (ví dụ sang /music) & dọn dẹp preview URL
  useEffect(() => {
    if (location.pathname !== prevPathnameRef.current) {
      prevPathnameRef.current = location.pathname;
      if (isOpen) {
        setIsCoverCameraOpen(false);
        pendingUploadFileRef.current = { type: '', file: null };
        revokeLocalPreview();
        if (onClose) onClose();
      }
    }
  }, [location.pathname, isOpen, onClose, revokeLocalPreview]);

  useEffect(() => {
    if (!isOpen) {
      setIsCoverCameraOpen(false);
      pendingUploadFileRef.current = { type: '', file: null };
      revokeLocalPreview();
    }
    return () => {
      pendingUploadFileRef.current = { type: '', file: null };
      revokeLocalPreview();
    };
  }, [isOpen, revokeLocalPreview]);

  if (!isOpen) return null;

  const handleClearDraft = () => {
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch (_) {}
    setFormData((prev) => ({
      ...prev,
      title: '',
      summary: '',
      content: '',
      tags: '',
      subtitleVtt: '',
      coverImage: '',
    }));
    setVideoUrlInput('');
    pendingUploadFileRef.current = { type: '', file: null };
    setLocalPreview('', '');
    setHasRestoredDraft(false);
    setInfoMsg('✓ Đã xóa bản nháp thành công. Bạn có thể bắt đầu bài viết mới.');
  };

  // ==========================================
  // XỬ LÝ ẢNH & VIDEO NGẮN (NÉN & UPLOAD THẲNG CLOUDINARY)
  // ==========================================
  const uploadSelectedImageFile = async (rawFile, successLabel = 'ảnh') => {
    if (!rawFile) return;
    setErrorMsg('');
    setInfoMsg('⚡ Đang tối ưu và tải ảnh lên Cloudinary...');
    setUploadingCover(true);
    setCompressingCover(true);

    let fileForUpload = rawFile;
    try {
      const compressedFile = await compressImageFile(rawFile, {
        maxWidth: 1600,
        maxHeight: 1600,
        maxSizeBytes: 800 * 1024,
        initialQuality: 0.82,
        minQuality: 0.65,
      });
      fileForUpload = compressedFile;

      const originalSizeKB = Math.round(rawFile.size / 1024);
      const newSizeKB = Math.round(compressedFile.size / 1024);
      const compressionNote =
        originalSizeKB > newSizeKB ? ` (${originalSizeKB}KB ➔ ${newSizeKB}KB)` : '';

      pendingUploadFileRef.current = { type: 'image', file: fileForUpload };
      try {
        const previewObjUrl = URL.createObjectURL(fileForUpload);
        setLocalPreview('image', previewObjUrl);
      } catch (_) {}
      setCompressingCover(false);

      const uploadResult = await uploadService.uploadMedia(fileForUpload);
      const remoteUrl = uploadResult?.secure_url || uploadResult?.url || '';
      if (!remoteUrl) {
        throw new Error('Máy chủ không trả về đường dẫn ảnh hợp lệ.');
      }

      pendingUploadFileRef.current = { type: '', file: null };
      setFormData((prev) => ({ ...prev, coverImage: remoteUrl }));
      setLocalPreview('', '');
      setInfoMsg(`✓ Đã tối ưu${compressionNote} và tải ${successLabel} lên đám mây thành công!`);
    } catch (err) {
      pendingUploadFileRef.current = { type: 'image', file: fileForUpload };
      setErrorMsg(
        err?.response?.data?.message ||
          err?.message ||
          'Chưa thể tải ảnh lên đám mây ngay lúc này — hệ thống sẽ thử tải lại khi bạn bấm Đăng bài.'
      );
      setInfoMsg('');
    } finally {
      setCompressingCover(false);
      setUploadingCover(false);
    }
  };

  const uploadSelectedVideoFile = async (rawVideoFile, successLabel = 'video') => {
    if (!rawVideoFile) return;
    if (rawVideoFile.size > 50 * 1024 * 1024) {
      setErrorMsg('Dung lượng video tối đa 50MB. Vui lòng quay đoạn ngắn hơn hoặc dùng link YouTube/MP4.');
      return;
    }

    setErrorMsg('');
    setInfoMsg('🎬 Đang tải thước phim ngắn lên Cloudinary...');
    setUploadingCover(true);
    pendingUploadFileRef.current = { type: 'video', file: rawVideoFile };

    try {
      try {
        const previewObjUrl = URL.createObjectURL(rawVideoFile);
        setLocalPreview('video', previewObjUrl);
      } catch (_) {}

      const uploadResult = await uploadService.uploadMedia(rawVideoFile);
      const remoteUrl = uploadResult?.secure_url || uploadResult?.url || '';
      if (!remoteUrl) {
        throw new Error('Máy chủ không trả về đường dẫn video hợp lệ.');
      }

      pendingUploadFileRef.current = { type: '', file: null };
      setVideoUrlInput(remoteUrl);
      setLocalPreview('', '');
      setInfoMsg(`✓ Đã tải ${successLabel} lên Cloudinary thành công!`);
    } catch (err) {
      setErrorMsg(
        err?.response?.data?.message ||
          err?.message ||
          'Chưa thể tải video lên Cloudinary ngay — hệ thống sẽ tự động tải lên khi bạn bấm Đăng bài.'
      );
      setInfoMsg('');
    } finally {
      setUploadingCover(false);
    }
  };

  const handleCoverImageChange = async (e) => {
    const rawFile = e.target.files?.[0];
    e.target.value = '';
    if (!rawFile) return;
    await uploadSelectedImageFile(rawFile, 'ảnh bìa');
  };

  const handleVideoFileChange = async (e) => {
    const rawFile = e.target.files?.[0];
    e.target.value = '';
    if (!rawFile) return;
    await uploadSelectedVideoFile(rawFile, 'video ngắn');
  };

  const handleRemoveCover = () => {
    setFormData((prev) => ({ ...prev, coverImage: '' }));
    pendingUploadFileRef.current = { type: '', file: null };
    setLocalPreview('', '');
    setInfoMsg('');
  };

  const handleRemoveVideo = () => {
    setVideoUrlInput('');
    pendingUploadFileRef.current = { type: '', file: null };
    setLocalPreview('', '');
    setInfoMsg('');
  };

  const handleCoverCameraCaptured = async (media) => {
    setIsCoverCameraOpen(false);
    if (!media) return;

    if (media.type === 'video') {
      setPostFormat('video');
      let videoFile = media.file;
      if (!videoFile && media.dataUrl) {
        try {
          const blob = await fetch(media.dataUrl).then((r) => r.blob());
          videoFile = new File([blob], `webcam-video-${Date.now()}.webm`, {
            type: blob.type || 'video/webm',
          });
        } catch (_) {}
      }
      if (videoFile) {
        await uploadSelectedVideoFile(videoFile, 'video quay từ Webcam');
      } else {
        setErrorMsg('Không đọc được dữ liệu video từ Webcam. Vui lòng thử quay lại.');
      }
      return;
    }

    let imageFile = media.file;
    if (!imageFile && media.dataUrl) {
      try {
        const blob = await fetch(media.dataUrl).then((r) => r.blob());
        imageFile = new File([blob], `webcam-photo-${Date.now()}.jpg`, {
          type: blob.type || 'image/jpeg',
        });
      } catch (_) {}
    }
    if (imageFile) {
      await uploadSelectedImageFile(imageFile, 'ảnh chụp từ Webcam');
    } else {
      setErrorMsg('Không đọc được ảnh chụp từ Webcam. Vui lòng thử lại.');
    }
  };

  // ==========================================
  // NHẬP TỪ FILE WORD / PDF / TXT
  // ==========================================
  // Kiểm tra chuỗi văn bản trích xuất có phải ngôn ngữ người đọc được không,
  // triệt tiêu 100% tình trạng rác nhị phân (mojibake) từ file nén PDF/ZIP.
  const isReadableHumanText = (text) => {
    if (!text || typeof text !== 'string') return false;
    const trimmed = text.trim();
    if (trimmed.length < 5) return false;

    // Đếm số lượng ký tự Unicode chữ cái & số
    const letters = trimmed.match(/[\p{L}\p{N}]/gu) || [];
    const letterRatio = letters.length / trimmed.length;

    // Đếm các ký tự rác binary / toán học lạ thường thấy trong mojibake
    const garbageChars = trimmed.match(/[\uFFFD\u0000-\u0008\u000E-\u001F≡≈≠≤≥±√∫~^\\|`{}]/g) || [];
    const garbageRatio = garbageChars.length / trimmed.length;

    if (letterRatio < 0.35 || garbageRatio > 0.08) {
      return false;
    }

    const words = trimmed.split(/\s+/).filter((w) => w.length >= 2);
    if (words.length < 2 && trimmed.length > 50) {
      return false;
    }

    return true;
  };

  // Trích xuất DOCX trực tiếp trên trình duyệt bằng DecompressionStream (Chuẩn PKZIP Native)
  const extractClientSideDocx = async (buffer) => {
    try {
      const u8 = new Uint8Array(buffer);
      const view = new DataView(buffer);
      let offset = 0;
      let docXml = '';

      while (offset < u8.length - 30) {
        if (view.getUint32(offset, true) === 0x04034b50) {
          const compMethod = view.getUint16(offset + 8, true);
          const compSize = view.getUint32(offset + 18, true);
          const nameLen = view.getUint16(offset + 26, true);
          const extraLen = view.getUint16(offset + 28, true);
          const nameBytes = u8.subarray(offset + 30, offset + 30 + nameLen);
          const name = new TextDecoder().decode(nameBytes);
          const dataStart = offset + 30 + nameLen + extraLen;

          if (name === 'word/document.xml') {
            const compressed = u8.subarray(dataStart, dataStart + compSize);
            if (compMethod === 8 && typeof DecompressionStream !== 'undefined') {
              const ds = new DecompressionStream('deflate-raw');
              const writer = ds.writable.getWriter();
              writer.write(compressed);
              writer.close();
              docXml = await new Response(ds.readable).text();
            } else if (compMethod === 0) {
              docXml = new TextDecoder().decode(compressed);
            }
            break;
          }
          offset = dataStart + (compSize > 0 ? compSize : 1);
        } else {
          offset++;
        }
      }

      if (docXml) {
        const pRegex = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
        const tRegex = /(?:<w:t\b[^>]*>([\s\S]*?)<\/w:t>)|(?:<w:br\/>)|(?:<w:tab\/>)/g;
        const paragraphs = [];
        let pm;
        while ((pm = pRegex.exec(docXml)) !== null) {
          let pText = '';
          let tm;
          while ((tm = tRegex.exec(pm[1])) !== null) {
            if (tm[1] !== undefined) {
              pText += tm[1]
                .replace(/&amp;/g, '&')
                .replace(/&lt;/g, '<')
                .replace(/&gt;/g, '>')
                .replace(/&quot;/g, '"')
                .replace(/&apos;/g, "'");
            } else if (tm[0] === '<w:br/>') {
              pText += '\n';
            } else if (tm[0] === '<w:tab/>') {
              pText += '    ';
            }
          }
          if (pText.trim()) paragraphs.push(pText.trim());
        }
        return paragraphs.join('\n\n');
      }
    } catch (err) {
      console.warn('Client-side docx decompression failed:', err);
    }
    return '';
  };

  // Trích xuất PDF trực tiếp trên trình duyệt bằng DecompressionStream (Giải nén luồng FlateDecode)
  const extractClientSidePdf = async (buffer) => {
    try {
      const u8 = new Uint8Array(buffer);
      const rawStr = new TextDecoder('latin1').decode(u8);
      const textPieces = [];

      const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
      let match;
      while ((match = streamRegex.exec(rawStr)) !== null) {
        const streamBytes = new Uint8Array(match[1].length);
        for (let i = 0; i < match[1].length; i++) streamBytes[i] = match[1].charCodeAt(i);

        let decompressed = '';
        if (typeof DecompressionStream !== 'undefined') {
          try {
            const ds = new DecompressionStream('deflate');
            const writer = ds.writable.getWriter();
            writer.write(streamBytes);
            writer.close();
            decompressed = await new Response(ds.readable).text();
          } catch (_) {
            try {
              const dsRaw = new DecompressionStream('deflate-raw');
              const writer = dsRaw.writable.getWriter();
              writer.write(streamBytes);
              writer.close();
              decompressed = await new Response(dsRaw.readable).text();
            } catch (_) {
              decompressed = match[1];
            }
          }
        } else {
          decompressed = match[1];
        }

        if (decompressed) {
          // (Text) Tj
          const tjRegex = /\(([\s\S]*?)\)\s*(?:Tj|'|")/g;
          let m;
          while ((m = tjRegex.exec(decompressed)) !== null) {
            const t = m[1].replace(/\\([0-7]{1,3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)))
                          .replace(/\\[nrtbf\\()]/g, ' ')
                          .trim();
            if (t.length > 1) textPieces.push(t);
          }
          // <HEX> Tj
          const hexRegex = /<([0-9a-fA-F]+)>\s*(?:Tj|'|")/g;
          while ((m = hexRegex.exec(decompressed)) !== null) {
            const hex = m[1].replace(/\s+/g, '');
            if (hex.length >= 4 && hex.length % 2 === 0) {
              const b = new Uint8Array(hex.length / 2);
              for (let i = 0; i < hex.length; i += 2) b[i / 2] = parseInt(hex.substring(i, i + 2), 16);
              try {
                if (b[0] === 0xFE && b[1] === 0xFF) {
                  const s = new TextDecoder('utf-16be').decode(b.subarray(2));
                  if (s.trim()) textPieces.push(s.trim());
                }
              } catch (_) {}
            }
          }
        }
      }

      if (textPieces.length > 0) {
        return textPieces.join(' ');
      }
    } catch (err) {
      console.warn('Client-side pdf decompression failed:', err);
    }
    return '';
  };

  const extractClientSideText = async (file) => {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = async (e) => {
        try {
          const buffer = e.target?.result;
          if (!buffer) return resolve('');
          const ext = file.name.split('.').pop().toLowerCase();

          if (ext === 'docx') {
            const docxText = await extractClientSideDocx(buffer);
            if (docxText && isReadableHumanText(docxText)) return resolve(docxText);
          } else if (ext === 'pdf') {
            const pdfText = await extractClientSidePdf(buffer);
            if (pdfText && isReadableHumanText(pdfText)) return resolve(pdfText);
          } else if (ext === 'txt' || ext === 'md') {
            const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
            if (isReadableHumanText(utf8)) return resolve(utf8);
          }
          resolve('');
        } catch (_) {
          resolve('');
        }
      };
      reader.onerror = () => resolve('');
      reader.readAsArrayBuffer(file);
    });
  };

  const applyImportedText = (fullText, fileName) => {
    const paragraphs = fullText
      .split(/\r?\n+/)
      .map((p) => p.trim())
      .filter(Boolean);

    let title = '';
    let summary = '';

    if (paragraphs.length > 0 && paragraphs[0].length <= 120) {
      title = paragraphs[0].replace(/^[#\*\-_\s]+/, '').trim();
    } else {
      title = fileName.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ');
    }

    if (paragraphs.length > 1) {
      summary = paragraphs[1].slice(0, 180);
    } else {
      summary = title;
    }

    const htmlContent = paragraphs.map((p) => `<p>${p}</p>`).join('');

    setFormData((prev) => ({
      ...prev,
      title: prev.title || title,
      summary: prev.summary || summary,
      content: prev.content ? `${prev.content}<p><br/></p>${htmlContent}` : htmlContent,
    }));
    setActiveTab('edit');
    setInfoMsg(`✓ Đã nhập và hiển thị toàn bộ nội dung từ "${fileName}"!`);
  };

  const handleDocFileSelect = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImportingDoc(true);
    setErrorMsg('');
    setInfoMsg('');

    try {
      const ext = file.name.split('.').pop().toLowerCase();

      if (ext === 'txt' || ext === 'md') {
        const textReader = new FileReader();
        textReader.onload = (event) => {
          const text = event.target?.result || '';
          applyImportedText(text, file.name);
          setImportingDoc(false);
        };
        textReader.readAsText(file, 'utf-8');
        return;
      }

      let docData = null;
      try {
        const result = await uploadService.uploadDocument(file);
        docData = result?.data || result;
      } catch (uploadErr) {
        console.warn('Backend uploadDocument failed, using client-side extraction:', uploadErr);
      }

      if (
        docData &&
        (docData.content || docData.htmlContent || docData.title) &&
        isReadableHumanText(docData.content || docData.htmlContent || docData.summary || '')
      ) {
        const extractedText = docData.content || '';
        const formattedHtml =
          docData.htmlContent ||
          (extractedText
            ? extractedText
                .split(/\r?\n+/)
                .map((p) => p.trim())
                .filter(Boolean)
                .map((p) => `<p>${p}</p>`)
                .join('')
            : '');

        const fileBaseName = file.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ');

        setFormData((prev) => ({
          ...prev,
          title: prev.title || docData.title || fileBaseName,
          summary: prev.summary || docData.summary || fileBaseName,
          content: prev.content ? `${prev.content}<p><br/></p>${formattedHtml}` : formattedHtml,
        }));
        setActiveTab('edit');
        setInfoMsg(
          `✓ Đã trích xuất & hiển thị toàn bộ nội dung từ "${file.name}" (${docData.wordCount || 0} từ)!`
        );
      } else {
        // Fallback sang trích xuất trực tiếp trên client nếu backend không đọc được
        const clientText = await extractClientSideText(file);
        if (clientText && isReadableHumanText(clientText)) {
          applyImportedText(clientText, file.name);
          setInfoMsg(`✓ Đã trích xuất & hiển thị toàn bộ nội dung từ "${file.name}"!`);
        } else {
          setErrorMsg(
            `Không thể tự động đọc nội dung từ file "${file.name}". File có thể là ảnh scan chưa có lớp text (OCR), định dạng Word đời cũ (.doc) hoặc file được bảo vệ bằng mật khẩu. Bạn vui lòng mở file, nhấn Ctrl+A, Copy (Ctrl+C) và Paste (Ctrl+V) vào ô soạn thảo bên dưới nhé!`
          );
        }
      }
    } catch (err) {
      setErrorMsg(err.message || 'Không thể trích xuất file văn bản. Vui lòng kiểm tra lại định dạng file!');
    } finally {
      setImportingDoc(false);
      if (docFileInputRef.current) {
        docFileInputRef.current.value = '';
      }
    }
  };

  // ==========================================
  // SUBMIT
  // ==========================================
  const handleSubmit = async (e) => {
    e.preventDefault();

    if (uploadingCover) {
      setErrorMsg('Vui lòng chờ quá trình tải ảnh/video lên máy chủ hoàn tất trước khi đăng bài.');
      return;
    }

    let currentCategory = formData.category;
    if (!currentCategory) {
      if (categories && categories.length > 0) {
        currentCategory = categories[0]._id;
      } else {
        currentCategory = DEFAULT_FALLBACK_CATEGORIES[0]._id;
      }
      setFormData((prev) => ({ ...prev, category: currentCategory }));
    }

    let finalTitle = formData.title?.trim() || '';
    let finalSummary = formData.summary?.trim() || '';
    let finalContent = formData.content?.trim() || '';
    let finalCover =
      localMediaPreview.type === 'image' && localMediaPreview.url && !formData.coverImage
        ? localMediaPreview.url
        : formData.coverImage?.trim() || '';
    const rawVideoCandidate =
      postFormat === 'video'
        ? (videoUrlInput.trim() ||
            (localMediaPreview.type === 'video' && localMediaPreview.url ? localMediaPreview.url : '') ||
            finalCover)
        : '';

    const activeMediaCandidate = postFormat === 'video' ? rawVideoCandidate : finalCover;
    if (activeMediaCandidate && !isSafePreviewMediaUrl(activeMediaCandidate)) {
      setErrorMsg(
        'Đường dẫn media không hợp lệ hoặc không an toàn (chỉ cho phép HTTPS, tệp ảnh/video tải lên hoặc link YouTube).'
      );
      return;
    }

    let finalMediaUrls = [];

    // Validation riêng theo từng định dạng bài viết
    if (postFormat === 'photo') {
      if (!finalContent) {
        setErrorMsg('Vui lòng nhập cảm xúc hoặc dòng trạng thái cho khoảnh khắc ảnh!');
        return;
      }
      if (finalContent.length > 300) {
        setErrorMsg(`Khoảnh khắc ảnh tối đa 300 ký tự (Hiện tại: ${finalContent.length} ký tự)!`);
        return;
      }
      if (!finalCover) {
        setErrorMsg('Khoảnh khắc ảnh bắt buộc phải có ít nhất 1 hình ảnh!');
        return;
      }
      finalMediaUrls = [finalCover];
      if (!finalTitle) {
        finalTitle = finalContent.slice(0, 40) + (finalContent.length > 40 ? '...' : '');
      }
      if (!finalSummary) {
        finalSummary = finalContent.slice(0, 100);
      }
    } else if (postFormat === 'video') {
      if (!finalContent) {
        setErrorMsg('Vui lòng nhập chú thích cho thước phim ngắn!');
        return;
      }
      if (finalContent.length > 250) {
        setErrorMsg(`Chú thích video ngắn tối đa 250 ký tự (Hiện tại: ${finalContent.length} ký tự)!`);
        return;
      }
      if (!rawVideoCandidate) {
        setErrorMsg('Thước phim ngắn bắt buộc phải có đường dẫn Video hoặc quay/tải Video từ thiết bị!');
        return;
      }
      if (!subtitleValid) {
        setErrorMsg('Phụ đề Video hiện chưa hợp lệ hoặc vượt quá giới hạn 50KB. Vui lòng kiểm tra lại!');
        return;
      }
      finalCover = rawVideoCandidate;
      finalMediaUrls = [rawVideoCandidate];
      if (!finalTitle) {
        finalTitle = finalContent.slice(0, 40) + (finalContent.length > 40 ? '...' : '');
      }
      if (!finalSummary) {
        finalSummary = finalContent.slice(0, 100);
      }
    } else {
      // Bài viết sâu
      if (!finalTitle || !finalSummary || !finalContent) {
        setErrorMsg('Vui lòng điền đầy đủ tiêu đề, tóm tắt và nội dung bài viết.');
        return;
      }
      if (finalCover) {
        finalMediaUrls = [finalCover];
      }
    }

    // 🛡️ BẢO VỆ KHI NGOẠI TUYẾN (OFFLINE RESILIENCE)
    if (isOffline) {
      try {
        const offlineSafeMedia =
          finalCover && !finalCover.startsWith('data:') && !finalCover.startsWith('blob:')
            ? finalCover
            : '';
        const offlineQueueItem = {
          postType: postFormat,
          type: postFormat,
          mediaUrls: offlineSafeMedia ? [offlineSafeMedia] : [],
          imageUrl: postFormat !== 'video' ? offlineSafeMedia : '',
          videoUrl: postFormat === 'video' ? offlineSafeMedia : '',
          caption: postFormat !== 'article' ? finalContent : '',
          title: finalTitle,
          summary: finalSummary,
          content: finalContent,
          category: currentCategory,
          coverImage: offlineSafeMedia || undefined,
          tags: formData.tags || '',
          subtitleVtt: postFormat === 'video' ? formData.subtitleVtt || '' : '',
          videoUrlInput:
            videoUrlInput && !videoUrlInput.startsWith('data:') && !videoUrlInput.startsWith('blob:')
              ? videoUrlInput
              : '',
          showReactionCount: formData.showReactionCount,
          allowComments: formData.allowComments,
          audioMood: formData.audioMood || 'auto',
          voiceGender: formData.voiceGender || 'female',
          voiceRegion: formData.voiceRegion || 'north',
          personalMusic: formData.personalMusic,
          atmosphere: formData.atmosphere,
          pendingSync: true,
          savedAt: Date.now(),
        };
        localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(offlineQueueItem));
        window.dispatchEvent(new Event('freedom_offline_queue_updated'));
        setInfoMsg('✓ Bạn đang ngoại tuyến. Bài viết đã được lưu an toàn vào hàng đợi thiết bị! Khi có mạng trở lại, hệ thống sẽ nhắc bạn gửi bài ngay.');
        setTimeout(() => {
          onClose();
        }, 1800);
      } catch (err) {
        setErrorMsg('Không thể lưu vào bộ nhớ máy: ' + err.message);
      }
      return;
    }

    setLoading(true);
    setErrorMsg('');

    try {
      // Nếu người dùng đang giữ tệp preview cục bộ (blob: / data: từ Webcam hoặc chọn file) -> tự động đẩy lên Cloudinary trước khi lưu MongoDB
      const pendingUpload = pendingUploadFileRef.current;
      const needsCloudUpload =
        (pendingUpload?.file && (pendingUpload.mediaType === postFormat || postFormat !== 'video')) ||
        finalCover.startsWith('blob:') ||
        finalCover.startsWith('data:');

      if (needsCloudUpload && (postFormat !== 'video' || !rawVideoCandidate || rawVideoCandidate.startsWith('blob:') || rawVideoCandidate.startsWith('data:') || pendingUpload?.mediaType === 'video')) {
        let uploadCandidate = pendingUpload?.file || null;
        if (!uploadCandidate && (finalCover.startsWith('blob:') || finalCover.startsWith('data:'))) {
          const blob = await fetch(finalCover).then((r) => r.blob());
          const isVid = postFormat === 'video' || blob.type.startsWith('video/');
          uploadCandidate = new File(
            [blob],
            `media-${Date.now()}.${isVid ? 'webm' : 'jpg'}`,
            { type: blob.type || (isVid ? 'video/webm' : 'image/jpeg') }
          );
        }

        if (uploadCandidate) {
          const isVideoTarget = postFormat === 'video' || uploadCandidate.type?.startsWith('video/');
          const preparedFile = isVideoTarget
            ? uploadCandidate
            : await compressImageFile(uploadCandidate, {
                maxWidth: 1600,
                maxHeight: 1600,
                maxSizeBytes: 800 * 1024,
                initialQuality: 0.82,
                minQuality: 0.65,
              });
          const uploadRes = await uploadService.uploadMedia(preparedFile);
          const remoteUrl = uploadRes?.secure_url || uploadRes?.url;
          if (!remoteUrl) {
            throw new Error('Không nhận được đường dẫn Cloudinary sau khi tải media lên.');
          }
          finalCover = remoteUrl;
          finalMediaUrls = [remoteUrl];
          pendingUploadFileRef.current = null;
          revokeLocalMediaPreview();
          if (isVideoTarget) {
            setVideoUrlInput(remoteUrl);
          } else {
            setFormData((prev) => ({ ...prev, coverImage: remoteUrl }));
          }
        }
      }

      if (
        finalCover &&
        (finalCover.startsWith('blob:') ||
          finalCover.startsWith('data:video') ||
          (finalCover.startsWith('data:') && finalCover.length > 100000))
      ) {
        setErrorMsg('Ảnh/Video chưa được tải lên máy chủ đám mây (Cloudinary). Vui lòng thử tải lại tệp trước khi đăng!');
        setLoading(false);
        return;
      }

      // Tự động chèn dấu chấm vào từ ngữ nhạy cảm (ví dụ Die -> D.I.E, chết -> c.h.ế.t)
      const cleanTitle = maskSensitiveText(finalTitle);
      const cleanSummary = maskSensitiveText(finalSummary);
      const cleanContent = maskSensitiveText(finalContent);
      const cleanTags = formData.tags
        ? formData.tags.split(',').map((t) => maskSensitiveText(t.trim().replace(/^#/, ''))).filter(Boolean)
        : [];

      const res = await postService.createPost({
        postType: postFormat,
        type: postFormat,
        imageUrl: postFormat !== 'video' ? finalCover : '',
        videoUrl: postFormat === 'video' ? finalCover : '',
        caption: postFormat !== 'article' ? cleanContent : '',
        subtitleVtt: postFormat === 'video' ? formData.subtitleVtt || '' : '',
        mediaUrls: finalMediaUrls,
        title: cleanTitle,
        summary: cleanSummary,
        content: cleanContent,
        category: currentCategory,
        coverImage: finalCover || undefined,
        tags: cleanTags,
        showReactionCount: formData.showReactionCount,
        allowComments: formData.allowComments,
        audioMood: formData.audioMood || 'auto',
        voiceGender: formData.voiceGender || 'female',
        voiceRegion: formData.voiceRegion || 'north',
        personalMusic: formData.personalMusic,
        atmosphere: formData.atmosphere,
      });

      // Kích hoạt hiệu ứng Đăng Bài theo Sự Kiện (hoặc Mùa Màng)
      const btnRect = submitButtonRef.current?.getBoundingClientRect() || null;
      setSubmitEffect({
        buttonRect: btnRect,
        createdData: res?.data || res,
      });
    } catch (err) {
      setErrorMsg(
        err?.response?.data?.message || err?.message || 'Không thể đăng bài lúc này. Vui lòng thử lại!'
      );
      setLoading(false);
    }
  };

  const activePhotoPreviewSrc = sanitizeSafePreviewMediaUrl(
    localMediaPreview.type === 'image' && localMediaPreview.url
      ? localMediaPreview.url
      : formData.coverImage,
    ''
  );

  const activeVideoPreviewSrc = sanitizeSafePreviewMediaUrl(
    localMediaPreview.type === 'video' && localMediaPreview.url
      ? localMediaPreview.url
      : videoUrlInput.trim(),
    ''
  );

  const modalContent = (
    <div className="modal-backdrop app-modal-backdrop-top create-post-backdrop" onClick={onClose}>
      <div
        className="modal-box create-post-modal-box"
        onClick={(e) => e.stopPropagation()}
      >
        <button className="modal-close-btn" onClick={onClose}>
          <i className="fa-solid fa-xmark"></i>
        </button>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px', flexWrap: 'wrap', gap: '8px' }}>
          <h3 className="modal-heading" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span className="healing-icon-pill healing-icon-sage" style={{ width: '30px', height: '30px', fontSize: '0.85rem' }}>
              <i className="fa-solid fa-feather-pointed"></i>
            </span>
            <span>Trút Bầu Tâm Sự</span>
          </h3>
          <div style={{ marginRight: '36px' }}>
            <AsmrKeyboardToggle variant="pill" />
          </div>
        </div>
        <p className="modal-subtitle">
          Không gian lắng nghe những trăn trở trong công việc. Bạn có thể chèn video YouTube, hình ảnh và icon cảm xúc để bài viết sinh động hơn.
        </p>

        {errorMsg && <div className="modal-error">{errorMsg}</div>}
        {infoMsg && (
          <div
            style={{
              background: '#ecfdf5',
              borderLeft: '4px solid #10b981',
              color: '#065f46',
              padding: '10px 14px',
              borderRadius: '4px',
              fontSize: '0.86rem',
              marginBottom: '14px',
              fontWeight: 500,
            }}
          >
            {infoMsg}
          </div>
        )}

        {/* Cảnh báo trạng thái ngoại tuyến (Offline Network Guard) */}
        {isOffline && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              background: '#fff7ed',
              border: '1px solid #fed7aa',
              borderRadius: '10px',
              padding: '10px 14px',
              marginBottom: '14px',
              fontSize: '0.84rem',
              color: '#c2410c',
            }}
          >
            <span style={{ fontSize: '1.25rem' }}>📡</span>
            <div>
              <strong>Bạn đang ngoại tuyến:</strong> Nội dung đã được khóa an toàn trên máy, có thể nhấn <em>"Lưu chờ đăng khi có mạng"</em> để lưu vào hàng đợi chờ có mạng.
            </div>
          </div>
        )}

        {/* Thanh Nhập nội dung từ file */}
        <div className="doc-import-bar">
          <div className="doc-import-info">
            <span style={{ fontSize: '1.25rem' }}>📄</span>
            <span>
              <strong>Bạn đã viết sẵn bài tâm sự?</strong> Nhập nhanh từ file Word (.docx), PDF hoặc TXT.
            </span>
          </div>
          <button
            type="button"
            className="doc-import-btn"
            disabled={importingDoc}
            onClick={() => docFileInputRef.current?.click()}
          >
            {importingDoc ? '⏳ Đang đọc file...' : '📂 Chọn file Word/PDF/TXT'}
          </button>
          <input
            type="file"
            ref={docFileInputRef}
            accept=".docx,.doc,.pdf,.txt,.md,.rtf"
            style={{ display: 'none' }}
            onChange={handleDocFileSelect}
          />
        </div>

        {/* Cảnh báo kiểm duyệt an toàn thời gian thực */}
        {(() => {
          const safety = analyzeContentSafety(formData.title, formData.summary, formData.content, formData.tags ? formData.tags.split(',') : []);
          if (!safety.isFlagged) return null;
          return (
            <div
              style={{
                background: '#fffbeb',
                border: '1px solid #fde68a',
                borderRadius: '8px',
                padding: '10px 14px',
                marginBottom: '14px',
                color: '#92400e',
                fontSize: '0.84rem',
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
              }}
            >
              <span style={{ fontSize: '1.25rem' }}>🛡️</span>
              <div>
                <strong>Lưu ý an toàn:</strong> Nội dung có chứa từ ngữ nhạy cảm ({safety.foundWords.join(', ')}). Hệ thống sẽ tự động chèn dấu chấm (D.I.E, c.h.ế.t...) và gắn cờ để Admin kiểm duyệt nhằm bảo vệ website không bị vi phạm.
              </div>
            </div>
          );
        })()}

        {/* Banner thông báo đã khôi phục bản nháp tự động */}
        {hasRestoredDraft && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              background: '#eff6ff',
              border: '1px solid #bfdbfe',
              borderRadius: '10px',
              padding: '9px 14px',
              marginBottom: '14px',
              fontSize: '0.84rem',
              color: '#1e40af',
              boxShadow: '0 1px 3px rgba(30, 64, 175, 0.05)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '1.05rem' }}>📋</span>
              <span>
                <strong>Đã khôi phục bản nháp:</strong> Hệ thống tự động phục hồi nội dung bạn đang viết dở.
              </span>
            </div>
            <button
              type="button"
              onClick={handleClearDraft}
              style={{
                background: '#fee2e2',
                border: '1px solid #fecaca',
                color: '#b91c1c',
                padding: '4px 10px',
                borderRadius: '6px',
                fontSize: '0.78rem',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                transition: 'all 0.15s ease',
              }}
              title="Xóa bản nháp này để viết bài hoàn toàn mới"
            >
              ✕ Xóa nháp
            </button>
          </div>
        )}

        {/* Thanh chọn 3 định dạng bài đăng: Bài viết sâu | Khoảnh khắc ảnh | Video ngắn */}
        <div className="create-post-format-bar">
          <button
            type="button"
            className={`create-format-btn is-article ${postFormat === 'article' ? 'active' : ''}`}
            onClick={() => {
              setPostFormat('article');
              setErrorMsg('');
            }}
          >
            <span>📝</span>
            <span className="format-text-full">Bài Viết Sâu</span>
            <span className="format-text-short">Bài Viết</span>
          </button>

          <button
            type="button"
            className={`create-format-btn is-photo ${postFormat === 'photo' ? 'active' : ''}`}
            onClick={() => {
              setPostFormat('photo');
              setErrorMsg('');
            }}
          >
            <span>📸</span>
            <span className="format-text-full">Khoảnh Khắc Ảnh (≤300)</span>
            <span className="format-text-short">Ảnh (≤300)</span>
          </button>

          <button
            type="button"
            className={`create-format-btn is-video ${postFormat === 'video' ? 'active' : ''}`}
            onClick={() => {
              setPostFormat('video');
              setErrorMsg('');
            }}
          >
            <span>🎬</span>
            <span className="format-text-full">Video Ngắn (≤250)</span>
            <span className="format-text-short">Video (≤250)</span>
          </button>
        </div>

        <form noValidate onSubmit={handleSubmit} className="modal-form">
          {/* Tiêu đề: chỉ bắt buộc khi là Bài viết sâu */}
          {postFormat === 'article' && (
            <div className="form-group">
              <label>Tiêu đề bài viết / cảm nghĩ *</label>
              <input
                type="text"
                name="title"
                placeholder="Ví dụ: Hôm nay mình đã vượt qua ngày thứ 21 áp lực liên miên..."
                value={formData.title}
                onChange={handleChange}
                required
              />
            </div>
          )}

          <div className="form-group category-select-group">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
              <label style={{ margin: 0, fontWeight: 700 }}>Chuyên mục / Thể loại bài viết *</label>
              <button
                type="button"
                className="page-btn"
                onClick={() => setIsCreatingCategory(!isCreatingCategory)}
                style={{
                  fontSize: '0.8rem',
                  padding: '3px 10px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  background: isCreatingCategory ? 'rgba(220, 38, 38, 0.12)' : 'rgba(13, 148, 136, 0.12)',
                  borderColor: isCreatingCategory ? 'rgba(248, 113, 113, 0.5)' : 'rgba(45, 212, 191, 0.5)',
                  color: isCreatingCategory ? '#ef4444' : '#0d9488',
                  fontWeight: 700,
                  cursor: 'pointer',
                  borderRadius: '8px',
                }}
              >
                {isCreatingCategory ? '✕ Đóng' : '✨ + Tạo thể loại mới'}
              </button>
            </div>

            <select
              name="category"
              className="modal-theme-select"
              value={formData.category}
              onChange={handleChange}
              required
            >
              {categories.map((c) => (
                <option key={c._id} value={c._id}>
                  {(c.icon ? `${c.icon} ` : '🏷️ ') + c.name}
                </option>
              ))}
            </select>

            {/* Khung tạo thể loại mới trượt ra tiện lợi */}
            {isCreatingCategory && (
              <div className="new-category-inline-creator modal-surface-box">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                  <span style={{ fontSize: '1.1rem' }}>🌍</span>
                  <span className="modal-accent-title" style={{ fontSize: '0.86rem', fontWeight: 700 }}>
                    Tạo thể loại bài viết mới (Thời sự, Thế giới, Chiến sự, Cuộc sống...)
                  </span>
                </div>

                <div style={{ display: 'flex', gap: '8px', marginBottom: '10px', flexWrap: 'wrap' }}>
                  <input
                    type="text"
                    placeholder="Nhập tên thể loại (VD: Chiến sự Trung Đông, Tình hình Quốc tế...)"
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleCreateNewCategory();
                      }
                    }}
                    style={{
                      flex: '1 1 200px',
                      minWidth: 0,
                      padding: '8px 12px',
                      borderRadius: '8px',
                      fontSize: '0.86rem',
                    }}
                  />
                  <button
                    type="button"
                    onClick={handleCreateNewCategory}
                    disabled={!newCatName.trim() || creatingCatLoading}
                    style={{
                      padding: '8px 16px',
                      background: 'linear-gradient(135deg, #0d9488 0%, #047857 100%)',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '8px',
                      fontWeight: 700,
                      fontSize: '0.84rem',
                      cursor: !newCatName.trim() || creatingCatLoading ? 'not-allowed' : 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {creatingCatLoading ? 'Đang tạo...' : 'Lưu & Chọn luôn ➔'}
                  </button>
                </div>

                {/* Khay chọn Icon nhanh */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <span className="modal-muted-text" style={{ fontSize: '0.74rem', fontWeight: 600 }}>Biểu tượng:</span>
                  {['🌍', '🕊️', '💣', '📰', '🌐', '🛡️', '⚖️', '🏛️', '💬', '☕', '🌱', '✨', '🔥', '💼'].map((ic) => (
                    <button
                      key={ic}
                      type="button"
                      className={`modal-emoji-chip ${newCatIcon === ic ? 'is-selected' : ''}`}
                      onClick={() => setNewCatIcon(ic)}
                      title={`Chọn ${ic}`}
                    >
                      {ic}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Đường dẫn hoặc Quay/Tải Video ngắn khi chọn định dạng Video */}
          {postFormat === 'video' && (
            <div className="form-group">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
                <label style={{ margin: 0, fontWeight: 700 }}>
                  Thước phim ngắn (Quay Webcam, Tải Video hoặc Dán Link) *
                </label>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="page-btn"
                    onClick={() => {
                      setCameraInitialTab('video');
                      setIsCoverCameraOpen(true);
                    }}
                    disabled={uploadingCover}
                    style={{
                      fontSize: '0.8rem',
                      padding: '5px 11px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      background: 'rgba(234, 88, 12, 0.14)',
                      borderColor: 'rgba(249, 115, 22, 0.5)',
                      color: '#f97316',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    🎥 Quay Video từ Webcam
                  </button>
                  <button
                    type="button"
                    className="page-btn"
                    onClick={() => videoFileInputRef.current?.click()}
                    disabled={uploadingCover}
                    style={{
                      fontSize: '0.8rem',
                      padding: '5px 11px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    📂 Chọn Video từ máy
                  </button>
                  <input
                    ref={videoFileInputRef}
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime,video/*"
                    style={{ display: 'none' }}
                    onChange={handleVideoFileChange}
                  />
                </div>
              </div>

              <input
                type="url"
                placeholder="Ví dụ: https://www.youtube.com/watch?v=... hoặc https://res.cloudinary.com/.../video.mp4"
                value={videoUrlInput}
                onChange={(e) => {
                  setVideoUrlInput(e.target.value);
                  setErrorMsg('');
                }}
                required
                style={{
                  width: '100%',
                  padding: '10px 14px',
                  borderRadius: '10px',
                  border: '1.5px solid #ea580c',
                  fontSize: '0.9rem',
                  boxSizing: 'border-box',
                }}
              />
              <span className="modal-muted-text" style={{ fontSize: '0.76rem', marginTop: '4px', display: 'block' }}>
                Hỗ trợ quay trực tiếp từ Webcam, tải video MP4/WebM lên Cloudinary (≤ 50MB) hoặc dán link YouTube.
              </span>

              {uploadingCover && (
                <div style={{ marginTop: '8px', fontSize: '0.84rem', color: '#f97316', fontWeight: 700 }}>
                  ☁️ Đang tải thước phim ngắn lên Cloudinary...
                </div>
              )}

              {activeVideoPreviewSrc && !activeVideoPreviewSrc.includes('youtube.com') && !activeVideoPreviewSrc.includes('youtu.be') && (
                <div className="cover-preview-box" style={{ marginTop: '10px', background: '#000' }}>
                  <video
                    key={activeVideoPreviewSrc}
                    src={activeVideoPreviewSrc}
                    controls
                    playsInline
                    preload="metadata"
                    style={{ width: '100%', maxHeight: '260px', display: 'block', borderRadius: '8px' }}
                  />
                  <button
                    type="button"
                    className="cover-remove-btn"
                    title="Xóa video"
                    onClick={handleRemoveVideo}
                  >
                    ✕
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Ảnh bìa bài viết hoặc ảnh khoảnh khắc */}
          {postFormat !== 'video' && (
            <div className="form-group">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', flexWrap: 'wrap', gap: '8px' }}>
                <label style={{ margin: 0, fontWeight: 700 }}>
                  {postFormat === 'photo' ? 'Hình ảnh khoảnh khắc (Bắt buộc) 📸' : 'Ảnh bìa bài viết (Hỗ trợ JPG/PNG, GIF & Chụp trực tiếp 🎬)'}
                </label>
                <button
                  type="button"
                  className="page-btn"
                  onClick={() => {
                    setCameraInitialTab('photo');
                    setIsCoverCameraOpen(true);
                  }}
                  disabled={uploadingCover}
                  style={{
                    fontSize: '0.8rem',
                    padding: '4px 10px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '5px',
                    background: 'rgba(16, 185, 129, 0.14)',
                    borderColor: 'rgba(52, 211, 153, 0.5)',
                    color: '#10b981',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  📸 Chụp từ Camera/Webcam
                </button>
              </div>
              <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', maxWidth: '100%', minWidth: 0 }}>
                <input
                  type="file"
                  accept="image/*,.gif"
                  onChange={handleCoverImageChange}
                  disabled={uploadingCover}
                  style={{ fontSize: '0.85rem', maxWidth: '100%', minWidth: 0, flex: '1 1 180px' }}
                />
                <span className="modal-muted-text" style={{ fontSize: '0.8rem' }}>hoặc dán link ảnh/GIF:</span>
                <input
                  type="url"
                  placeholder="https://.../photo.jpg"
                  value={formData.coverImage?.startsWith('http') || formData.coverImage?.startsWith('/uploads/') ? formData.coverImage : ''}
                  onChange={(e) => setFormData((prev) => ({ ...prev, coverImage: e.target.value }))}
                  style={{ flex: '1 1 180px', minWidth: 0, maxWidth: '100%', fontSize: '0.85rem', padding: '6px 10px', borderRadius: '6px', boxSizing: 'border-box' }}
                />
                {(uploadingCover || compressingCover) && (
                  <span style={{ fontSize: '0.85rem', color: 'var(--primary-hover)', fontWeight: 600 }}>
                    ☁️ Đang tối ưu & tải lên Cloudinary...
                  </span>
                )}
              </div>

              {activePhotoPreviewSrc && (
                <div className="cover-preview-box">
                  {isVideoMediaUrl(activePhotoPreviewSrc) ? (
                    <video
                      key={activePhotoPreviewSrc}
                      src={activePhotoPreviewSrc}
                      controls
                      playsInline
                      preload="metadata"
                      style={{ width: '100%', maxHeight: '260px', display: 'block', borderRadius: '8px', background: '#000' }}
                    />
                  ) : (
                    <img
                      src={activePhotoPreviewSrc}
                      alt="Ảnh khoảnh khắc đã chọn"
                      className="cover-preview-img"
                    />
                  )}
                  <button
                    type="button"
                    className="cover-remove-btn"
                    title="Xóa media"
                    onClick={handleRemoveCover}
                  >
                    ✕
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Đoạn tóm tắt: chỉ hiển thị cho Bài viết sâu */}
          {postFormat === 'article' && (
            <div className="form-group">
              <label>Đoạn tóm tắt ngắn (1-2 câu hiển thị ở trang chủ) *</label>
              <input
                type="text"
                name="summary"
                placeholder="Tóm tắt ngắn gọn cảm xúc cốt lõi của bạn..."
                value={formData.summary}
                onChange={handleChange}
                required
              />
            </div>
          )}

          {/* Khu vực soạn thảo nội dung theo định dạng */}
          {postFormat === 'photo' ? (
            <div className="form-group">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', flexWrap: 'wrap', gap: '6px' }}>
                <label style={{ margin: 0, fontWeight: 700 }}>Dòng trạng thái / Cảm nghĩ khoảnh khắc *</label>
                <span
                  style={{
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    color: formData.content.length > 280 ? '#ef4444' : formData.content.length > 240 ? '#f59e0b' : '#0d9488',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {formData.content.length} / 300 ký tự
                </span>
              </div>
              <textarea
                name="content"
                rows={4}
                maxLength={300}
                placeholder="Viết một vài dòng ngắn về khoảnh khắc này (tối đa 300 ký tự)..."
                value={formData.content}
                onChange={handleChange}
                required
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  borderRadius: '10px',
                  border: formData.content.length > 280 ? '1.5px solid #ef4444' : '1.5px solid #cbd5e1',
                  fontSize: '0.92rem',
                  lineHeight: 1.5,
                  boxSizing: 'border-box',
                  outline: 'none',
                }}
              />
            </div>
          ) : postFormat === 'video' ? (
            <div className="form-group">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', flexWrap: 'wrap', gap: '6px' }}>
                <label style={{ margin: 0, fontWeight: 700 }}>Chú thích thước phim ngắn *</label>
                <span
                  style={{
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    color: formData.content.length > 230 ? '#ef4444' : formData.content.length > 200 ? '#f59e0b' : '#ea580c',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {formData.content.length} / 250 ký tự
                </span>
              </div>
              <textarea
                name="content"
                rows={3}
                maxLength={250}
                placeholder="Dòng thông điệp hoặc cảm nghĩ về thước phim này (tối đa 250 ký tự)..."
                value={formData.content}
                onChange={handleChange}
                required
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  borderRadius: '10px',
                  border: formData.content.length > 230 ? '1.5px solid #ef4444' : '1.5px solid #cbd5e1',
                  fontSize: '0.92rem',
                  lineHeight: 1.5,
                  boxSizing: 'border-box',
                  outline: 'none',
                }}
              />
            </div>
          ) : (
            <div className="form-group">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <label style={{ margin: 0 }}>Nội dung bài viết (Trực quan & Hỗ trợ Ctrl+Z) *</label>
                
                <div style={{ display: 'flex', gap: '4px' }}>
                  <button
                    type="button"
                    className={`toolbar-btn ${activeTab === 'edit' ? 'active' : ''}`}
                    onClick={() => setActiveTab('edit')}
                  >
                    ✍️ Soạn thảo trực quan
                  </button>
                  <button
                    type="button"
                    className={`toolbar-btn ${activeTab === 'preview' ? 'active' : ''}`}
                    onClick={() => setActiveTab('preview')}
                  >
                    👁️ Xem trước
                  </button>
                </div>
              </div>

              {activeTab === 'edit' ? (
                <RichVisualEditor
                  value={formData.content}
                  onChange={handleContentChange}
                  placeholder="Hãy thoải mái viết ra những gì bạn đang trăn trở. Chèn hình ảnh, video YouTube và icon cảm xúc để bộc lộ trọn vẹn cảm xúc của bạn..."
                />
              ) : (
                <div
                  className="preview-pane"
                  dangerouslySetInnerHTML={{
                    __html: formatPostContent(formData.content || '<em>(Chưa có nội dung để xem trước)</em>'),
                  }}
                />
              )}
            </div>
          )}

          <SmartHashtagInput
            value={formData.tags}
            postFormat={postFormat}
            onChange={(nextTags) => {
              setFormData((prev) => ({ ...prev, tags: nextTags }));
              setErrorMsg('');
            }}
          />

          {postFormat === 'video' ? (
            <VideoSubtitlesInput
              value={formData.subtitleVtt}
              onChange={(nextVtt) => {
                setFormData((prev) => ({ ...prev, subtitleVtt: nextVtt }));
                setErrorMsg('');
              }}
              onValidityChange={(isValid) => setSubtitleValid(isValid)}
            />
          ) : (
            <div className="form-group modal-surface-box modal-ai-voice-card" style={{ marginTop: '14px', width: '100%', maxWidth: '100%', minWidth: 0, boxSizing: 'border-box', marginLeft: 0, marginRight: 0 }}>
              <label className="modal-indigo-title" style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '6px', fontSize: '0.95rem' }}>
                <span>🎧</span>
                <span>Bản đọc truyền cảm & Giọng đọc tâm sự (Tiếng Việt)</span>
              </label>
              <p className="modal-muted-text" style={{ margin: '0 0 12px', fontSize: '0.8rem' }}>
                Bạn có thể chọn giọng đọc Nam hoặc Nữ, ngữ điệu vùng miền (Bắc / Trung / Nam) và cảm xúc mặc định khi người nghe bấm nút "Nghe đọc".
              </p>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: '12px', marginBottom: '10px', width: '100%', maxWidth: '100%', minWidth: 0, boxSizing: 'border-box' }}>
                {/* Chọn Giới Tính Giọng Đọc */}
                <div style={{ minWidth: 0, maxWidth: '100%' }}>
                  <label style={{ fontSize: '0.8rem', fontWeight: 600, display: 'block', marginBottom: '4px' }}>
                    👤 Giới tính giọng đọc:
                  </label>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      type="button"
                      className={`modal-choice-btn ${formData.voiceGender === 'female' ? 'is-selected' : ''}`}
                      onClick={() => setFormData((prev) => ({ ...prev, voiceGender: 'female' }))}
                    >
                      <span>👩</span>
                      <span>Giọng Nữ</span>
                    </button>
                    <button
                      type="button"
                      className={`modal-choice-btn ${formData.voiceGender === 'male' ? 'is-selected' : ''}`}
                      onClick={() => setFormData((prev) => ({ ...prev, voiceGender: 'male' }))}
                    >
                      <span>👨</span>
                      <span>Giọng Nam</span>
                    </button>
                  </div>
                </div>

                {/* Chọn Ngôn Ngữ Vùng Miền */}
                <div style={{ minWidth: 0, maxWidth: '100%' }}>
                  <label style={{ fontSize: '0.8rem', fontWeight: 600, display: 'block', marginBottom: '4px' }}>
                    📍 Vùng miền đặc trưng:
                  </label>
                  <select
                    name="voiceRegion"
                    className="modal-theme-select"
                    value={formData.voiceRegion || 'north'}
                    onChange={handleChange}
                  >
                    <option value="north">🏛️ Miền Bắc (Hà Nội - Chuẩn thanh lịch, đĩnh đạc)</option>
                    <option value="central">🏖️ Miền Trung (Huế & Đà Nẵng - Da diết, sâu lắng)</option>
                    <option value="south">🌴 Miền Nam (Sài Gòn - Ngọt ngào, phóng khoáng)</option>
                  </select>
                </div>
              </div>

              {/* Chọn Cảm Xúc Bài Viết */}
              <div style={{ minWidth: 0, maxWidth: '100%' }}>
                <label style={{ fontSize: '0.8rem', fontWeight: 600, display: 'block', marginBottom: '4px' }}>
                  🎭 Tâm trạng ngữ điệu:
                </label>
                <select
                  name="audioMood"
                  className="modal-theme-select"
                  value={formData.audioMood || 'auto'}
                  onChange={handleChange}
                >
                  <option value="auto">✨ Tự động theo tâm trạng (Thấu hiểu cảm xúc câu chuyện)</option>
                  <option value="melancholic">🌧️ Trầm buồn, sâu lắng & vỗ về (Tâm sự đêm muộn, burnout, áp lực)</option>
                  <option value="uplifting">☀️ Vui tươi, tích cực & hứng khởi (Small wins, khởi sắc, truyền cảm hứng)</option>
                  <option value="child">🎈 Hồn nhiên, trong trẻo (Giọng đọc trẻ em đáng yêu)</option>
                  <option value="podcast">🎙️ Podcast truyền cảm (Chuẩn phát thanh viên Storyteller)</option>
                  <option value="custom_voice">🎙️ Giọng đọc cá nhân chính chủ (Dùng giọng thu âm của bạn)</option>
                </select>
              </div>
            </div>
          )}

          {/* 🎵 Đính Kèm Nhạc Cá Nhân (Spotify / SoundCloud / YouTube / Zing MP3) */}
          <PersonalMusicFormInput
            value={formData.personalMusic}
            onChange={(val) => setFormData((prev) => ({ ...prev, personalMusic: val }))}
          />

          {/* Chế độ hiển thị bài viết (Công khai hoặc Chỉ bạn bè) */}
          <div className="form-group modal-surface-box" style={{ marginTop: '14px' }}>
            <label style={{ fontWeight: 700, marginBottom: '8px', display: 'block' }}>
              🔒 Chế độ hiển thị bài viết
            </label>
            <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.88rem' }}>
                <input
                  type="radio"
                  name="visibility"
                  value="public"
                  checked={formData.visibility === 'public'}
                  onChange={() => setFormData({ ...formData, visibility: 'public' })}
                />
                <span>🌐 <strong>Công khai</strong> (Tất cả mọi người đều đọc được)</span>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.88rem' }}>
                <input
                  type="radio"
                  name="visibility"
                  value="friends"
                  checked={formData.visibility === 'friends'}
                  onChange={() => setFormData({ ...formData, visibility: 'friends' })}
                />
                <span>👥 <strong>Chỉ bạn bè</strong> (Chỉ bạn bè đã kết bạn mới xem được)</span>
              </label>
            </div>
          </div>

          <div className="form-group modal-surface-box" style={{ marginTop: '14px' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', fontWeight: 600, marginBottom: 0 }}>
              <input
                type="checkbox"
                checked={formData.showReactionCount}
                onChange={(e) => setFormData({ ...formData, showReactionCount: e.target.checked })}
                style={{ width: '18px', height: '18px', accentColor: 'var(--primary-color)', cursor: 'pointer' }}
              />
              <span>👁️ Cho phép hiển thị số lượng bày tỏ cảm xúc trên bài viết</span>
            </label>
            <p className="modal-muted-text" style={{ margin: '4px 0 0 28px', fontSize: '0.82rem' }}>
              Nếu bỏ chọn, bài viết chỉ hiển thị các biểu tượng cảm xúc (Đồng Cảm 🫂, Stop 🛑, Yêu thích ❤️, Cố Lên 💪) mà không hiển thị con số cụ thể.
            </p>

            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', fontWeight: 600, marginBottom: 0, marginTop: '12px' }}>
              <input
                type="checkbox"
                checked={formData.allowComments}
                onChange={(e) => setFormData({ ...formData, allowComments: e.target.checked })}
                style={{ width: '18px', height: '18px', accentColor: 'var(--primary-color)', cursor: 'pointer' }}
              />
              <span>💬 Cho phép mọi người gửi bình luận & động viên dưới bài viết</span>
            </label>
            <p className="modal-muted-text" style={{ margin: '4px 0 0 28px', fontSize: '0.82rem' }}>
              {formData.allowComments
                ? 'Đang bật: Người đọc có thể gửi lời chia sẻ, bình luận và động viên bạn.'
                : 'Đang tắt: Khóa tính năng bình luận, không ai có thể bình luận dưới bài viết này (bạn có thể mở lại bất cứ lúc nào).'}
            </p>
          </div>

          {/* Cài đặt Không Gian Cảm Xúc & Background Đặc Trưng */}
          <PostAtmosphereSelector
            atmosphere={formData.atmosphere}
            onChange={(newAtmosphere) => setFormData((prev) => ({ ...prev, atmosphere: newAtmosphere }))}
          />

          <div style={{ display: 'flex', gap: '12px', marginTop: '16px' }}>
            <button
              type="button"
              className="page-btn"
              style={{ flex: 1 }}
              onClick={onClose}
            >
              Hủy
            </button>
            <button
              ref={submitButtonRef}
              type="submit"
              className="modal-submit-btn"
              style={{
                flex: 2,
                margin: 0,
                background: isOffline ? 'linear-gradient(135deg, #f97316 0%, #ea580c 100%)' : undefined,
              }}
              disabled={loading || uploadingCover || importingDoc}
            >
              {loading
                ? 'Đang gửi...'
                : uploadingCover
                ? 'Đang tải media...'
                : isOffline
                ? '💾 Lưu Chờ Đăng Khi Có Mạng'
                : 'Đăng Tâm Sự Ngay'}
            </button>
          </div>
        </form>
      </div>

      {/* Modal Camera / Webcam chụp ảnh hoặc quay video trực tiếp */}
      {isCoverCameraOpen && (
        <MediaCameraCaptureModal
          isOpen={isCoverCameraOpen}
          initialTab={cameraInitialTab}
          onClose={() => setIsCoverCameraOpen(false)}
          onMediaCaptured={handleCoverCameraCaptured}
        />
      )}

      {/* Hiệu ứng Đăng Bài Viết hoành tráng theo Sự kiện Lễ Hội & 4 Mùa Thời Tiết */}
      {submitEffect && (
        <PostSubmitAtmosphereOverlay
          activeSeason={activeSeason}
          activeEvent={activeEvent}
          buttonRect={submitEffect.buttonRect}
          onComplete={() => {
            try {
              localStorage.removeItem(DRAFT_STORAGE_KEY);
              localStorage.removeItem(OFFLINE_QUEUE_KEY);
              window.dispatchEvent(new Event('freedom_offline_queue_updated'));
            } catch (_) {}
            pendingUploadFileRef.current = null;
            revokeLocalMediaPreview();
            setHasRestoredDraft(false);
            window.dispatchEvent(new Event('post_updated'));
            if (onPostCreated) {
              onPostCreated(submitEffect.createdData);
            }
            setLoading(false);
            setSubmitEffect(null);
            onClose();
          }}
        />
      )}
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
};
