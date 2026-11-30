import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { postService } from '../../services/postService';
import { categoryService } from '../../services/categoryService';
import { uploadService } from '../../services/uploadService';
import { RichVisualEditor } from './RichVisualEditor';
import { MediaCameraCaptureModal } from './MediaCameraCaptureModal';
import { formatPostContent, extractYouTubeId } from '../../utils/contentFormatter';
import { maskSensitiveText, analyzeContentSafety } from '../../utils/sensitiveFilter';
import { PostAtmosphereSelector } from './PostAtmosphereSelector';
import { PersonalMusicFormInput } from './PersonalMusicFormInput';
import { SmartHashtagInput } from './SmartHashtagInput';
import { VideoSubtitlesInput } from './VideoSubtitlesInput';
import { AsmrKeyboardToggle } from '../common/AsmrKeyboardToggle';
import { compressImageFile } from '../../utils/imageCompressor';
import {
  isSafePreviewMediaUrl,
  sanitizeSafePreviewMediaUrl,
  isVideoMediaUrl,
} from '../../utils/safe-url';
import {
  IMAGE_INPUT_ACCEPT,
  VIDEO_INPUT_ACCEPT,
  BOTH_MEDIA_INPUT_ACCEPT,
  resolveValidatedMediaFile,
  getCleanVideoMimeAndExt,
} from '../../utils/media-mime';

export const EditPostModal = ({ isOpen, onClose, post, onPostUpdated }) => {
  const location = useLocation();
  const [categories, setCategories] = useState([]);
  const [formData, setFormData] = useState({
    title: '',
    author: '',
    authorJob: '',
    summary: '',
    content: '',
    category: '',
    coverImage: '',
    tags: '',
    subtitleVtt: '',
    views: 1,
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

  const [activeTab, setActiveTab] = useState('edit');
  const [uploadingCover, setUploadingCover] = useState(false);
  const [isCoverCameraOpen, setIsCoverCameraOpen] = useState(false);
  const [cameraInitialTab, setCameraInitialTab] = useState('photo');
  const [pendingMedia, setPendingMedia] = useState({ file: null, previewUrl: '', mediaType: '' });
  const [subtitleValid, setSubtitleValid] = useState(true);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const pendingPreviewUrlRef = useRef('');
  const lastPathnameRef = useRef(location.pathname);
  const coverFileInputRef = useRef(null);
  const videoFileInputRef = useRef(null);

  // Quản lý tạo thể loại bài viết mới trực tiếp
  const [isCreatingCategory, setIsCreatingCategory] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatIcon, setNewCatIcon] = useState('🌍');
  const [newCatDesc, setNewCatDesc] = useState('');
  const [creatingCatLoading, setCreatingCatLoading] = useState(false);

  const revokePendingMedia = useCallback(() => {
    if (pendingPreviewUrlRef.current && pendingPreviewUrlRef.current.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(pendingPreviewUrlRef.current);
      } catch (_) {}
    }
    pendingPreviewUrlRef.current = '';
    setPendingMedia({ file: null, previewUrl: '', mediaType: '' });
  }, []);

  useEffect(() => {
    return () => {
      if (pendingPreviewUrlRef.current && pendingPreviewUrlRef.current.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(pendingPreviewUrlRef.current);
        } catch (_) {}
      }
      pendingPreviewUrlRef.current = '';
    };
  }, []);

  useEffect(() => {
    if (isOpen) {
      categoryService
        .getCategories()
        .then((res) => setCategories(res.data || []))
        .catch((err) => console.warn('Lỗi lấy danh mục:', err));

      if (post) {
        const postType = post.postType || post.type || 'article';
        const initialMedia =
          postType === 'video'
            ? (post.videoUrl || post.mediaUrls?.[0] || post.coverImage || '')
            : (post.imageUrl || post.mediaUrls?.[0] || post.coverImage || '');

        revokePendingMedia();
        setCameraInitialTab(postType === 'video' ? 'video' : 'photo');
        setFormData({
          title: post.title || '',
          author: post.author || post.user?.name || '',
          authorJob: post.authorJob || post.user?.jobTitle || '',
          summary: post.summary || '',
          content: post.content || post.caption || '',
          category: post.category?._id || post.category || '',
          coverImage: initialMedia,
          tags: Array.isArray(post.tags) ? post.tags.join(', ') : (post.tags || ''),
          subtitleVtt: typeof post.subtitleVtt === 'string' ? post.subtitleVtt : '',
          views: post.views !== undefined ? post.views : 1,
          showReactionCount: post.showReactionCount !== false,
          allowComments: post.allowComments !== false,
          visibility: post.visibility || 'public',
          audioMood: post.audioMood || 'auto',
          voiceGender: post.voiceGender || 'female',
          voiceRegion: post.voiceRegion || 'north',
          personalMusic: post.personalMusic || {
            enabled: false,
            url: '',
            provider: '',
            title: '',
            artist: '',
          },
          atmosphere: post.atmosphere || {
            theme: 'default',
            soundEnabled: true,
            bgPreset: 'default',
            customColor: '',
            customBgGradient: '',
            particleEffect: 'none',
          },
        });
        setErrorMsg('');
      }
    } else {
      setIsCoverCameraOpen(false);
      revokePendingMedia();
    }
  }, [isOpen, post, revokePendingMedia]);

  const handleModalClose = useCallback(() => {
    setIsCoverCameraOpen(false);
    revokePendingMedia();
    if (onClose) onClose();
  }, [onClose, revokePendingMedia]);

  // Tự động đóng modal khi chuyển trang để không giữ overlay/object URL treo
  useEffect(() => {
    if (lastPathnameRef.current !== location.pathname) {
      lastPathnameRef.current = location.pathname;
      if (isOpen) {
        handleModalClose();
      }
    }
  }, [location.pathname, isOpen, handleModalClose]);

  // Khóa cuộn trang nền và hỗ trợ đóng modal bằng phím Escape
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !isCoverCameraOpen) {
        handleModalClose();
      }
    };

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, isCoverCameraOpen, handleModalClose]);

  if (!isOpen || !post) return null;

  const postFormat = post?.postType || post?.type || 'article';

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

      const created = res.data?.data;
      if (created) {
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
      setErrorMsg('Không thể tạo thể loại: ' + (err.response?.data?.message || err.message));
    } finally {
      setCreatingCatLoading(false);
    }
  };

  const uploadFileAndSetMedia = async (rawFile, explicitType = '') => {
    if (!rawFile) return;

    const expectedMode =
      postFormat === 'photo' ? 'photo' : postFormat === 'video' ? 'video' : 'both';
    const mimeCheck = resolveValidatedMediaFile(rawFile, expectedMode);
    if (!mimeCheck.valid) {
      setErrorMsg(mimeCheck.reason);
      return;
    }

    const detectedType = explicitType || mimeCheck.mediaType;
    if (expectedMode === 'photo' && detectedType !== 'image') {
      setErrorMsg('Bài viết Ảnh chỉ chấp nhận tệp ảnh (JPG, PNG, WEBP, GIF).');
      return;
    }
    if (expectedMode === 'video' && detectedType !== 'video') {
      setErrorMsg('Bài viết Video ngắn chỉ chấp nhận tệp video (.mp4, .webm, .mov).');
      return;
    }

    let preparedRawFile = rawFile;
    if (detectedType === 'video' && (String(rawFile.type || '').includes(';') || !(rawFile instanceof File))) {
      const { mimeType: cleanMime, ext } = getCleanVideoMimeAndExt(mimeCheck.cleanMime || rawFile.type);
      preparedRawFile = new File(
        [rawFile],
        rawFile instanceof File && rawFile.name ? rawFile.name : `webcam-video-${Date.now()}.${ext}`,
        { type: cleanMime, lastModified: Date.now() }
      );
    }

    if (detectedType === 'video' && preparedRawFile.size > 50 * 1024 * 1024) {
      setErrorMsg('Video vượt quá giới hạn 50MB. Vui lòng chọn video ngắn hoặc nhẹ hơn.');
      return;
    }

    revokePendingMedia();
    const localObjectUrl = URL.createObjectURL(preparedRawFile);
    pendingPreviewUrlRef.current = localObjectUrl;
    setPendingMedia({ file: preparedRawFile, previewUrl: localObjectUrl, mediaType: detectedType });
    setFormData((prev) => ({ ...prev, coverImage: localObjectUrl }));
    setErrorMsg('');
    setUploadingCover(true);

    try {
      const targetFile =
        detectedType === 'image'
          ? await compressImageFile(preparedRawFile, {
              maxWidth: 1600,
              maxHeight: 1600,
              maxSizeBytes: 800 * 1024,
              initialQuality: 0.82,
              minQuality: 0.65,
            })
          : preparedRawFile;

      const result = await uploadService.uploadMedia(targetFile);
      const remoteUrl = result?.secure_url || result?.url;
      if (!remoteUrl) {
        throw new Error('Không nhận được đường dẫn media từ máy chủ Cloudinary.');
      }

      setFormData((prev) => ({ ...prev, coverImage: remoteUrl }));
      revokePendingMedia();
    } catch (err) {
      console.warn('Tải media lên Cloudinary tạm thất bại (giữ preview cục bộ để thử lại khi lưu):', err);
      setErrorMsg(
        err?.response?.data?.message ||
          err?.message ||
          'Chưa tải được media lên đám mây ngay lúc này; bản xem trước vẫn được giữ và sẽ tự động tải lại khi bạn nhấn Lưu.'
      );
    } finally {
      setUploadingCover(false);
    }
  };

  const handleCoverImageChange = async (e) => {
    const rawFile = e.target.files?.[0];
    if (e.target) {
      e.target.value = '';
    }
    if (!rawFile) return;
    await uploadFileAndSetMedia(rawFile);
  };

  const handleVideoFileChange = async (e) => {
    const rawFile = e.target.files?.[0];
    if (e.target) {
      e.target.value = '';
    }
    if (!rawFile) return;
    await uploadFileAndSetMedia(rawFile, 'video');
  };

  const handleRemoveCover = () => {
    revokePendingMedia();
    setFormData((prev) => ({ ...prev, coverImage: '' }));
    if (coverFileInputRef.current) coverFileInputRef.current.value = '';
    if (videoFileInputRef.current) videoFileInputRef.current.value = '';
    setErrorMsg('');
  };

  const handleCoverCameraCaptured = async (media) => {
    setIsCoverCameraOpen(false);
    if (!media) return;

    if (postFormat === 'photo' && media.type === 'video') {
      setErrorMsg('Bài viết Ảnh chỉ hỗ trợ chụp hoặc tải lên tệp ảnh.');
      return;
    }
    if (postFormat === 'video' && media.type !== 'video') {
      setErrorMsg('Bài viết Video ngắn chỉ hỗ trợ quay hoặc tải lên video.');
      return;
    }

    let file = media.file;
    if (!file && media.dataUrl) {
      try {
        const blob = await fetch(media.dataUrl).then((r) => r.blob());
        const isVid = media.type === 'video' || blob.type?.startsWith('video/');
        if (isVid) {
          const { mimeType: cleanMime, ext } = getCleanVideoMimeAndExt(blob.type);
          file = new File([blob], `webcam-video-${Date.now()}.${ext}`, { type: cleanMime });
        } else {
          file = new File([blob], `webcam-photo-${Date.now()}.jpg`, {
            type: blob.type || 'image/jpeg',
          });
        }
      } catch (_) {}
    }

    if (!file) {
      setErrorMsg('Không đọc được dữ liệu vừa quay/chụp từ Camera.');
      return;
    }

    await uploadFileAndSetMedia(file, media.type || '');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (uploadingCover) {
      setErrorMsg('Vui lòng chờ quá trình tải ảnh/video lên máy chủ hoàn tất trước khi lưu.');
      return;
    }

    let finalTitle = formData.title.trim();
    let finalSummary = formData.summary.trim();
    let finalContent = formData.content?.trim() || '';
    let resolvedMedia = (pendingMedia.previewUrl || formData.coverImage || '').trim();

    if (resolvedMedia && !isSafePreviewMediaUrl(resolvedMedia)) {
      setErrorMsg(
        'Đường dẫn media không hợp lệ hoặc không an toàn (chỉ hỗ trợ HTTPS, ảnh/video tải lên hoặc link YouTube).'
      );
      return;
    }

    // Validation chặt chẽ theo định dạng bài viết
    if (postFormat === 'photo') {
      if (!finalContent) {
        setErrorMsg('Vui lòng nhập cảm xúc hoặc dòng trạng thái cho khoảnh khắc ảnh!');
        return;
      }
      if (finalContent.length > 300) {
        setErrorMsg(`Khoảnh khắc ảnh tối đa 300 ký tự (Hiện tại: ${finalContent.length} ký tự)!`);
        return;
      }
      if (!resolvedMedia) {
        setErrorMsg('Khoảnh khắc ảnh bắt buộc phải có ít nhất 1 hình ảnh!');
        return;
      }
      if (!finalTitle) {
        finalTitle = finalContent.slice(0, 40) + (finalContent.length > 40 ? '...' : '');
      }
      if (!finalSummary) {
        finalSummary = finalContent.slice(0, 100);
      }
    } else if (postFormat === 'video') {
      if (!finalContent) {
        setErrorMsg('Vui lòng nhập chú thích cho video ngắn!');
        return;
      }
      if (finalContent.length > 250) {
        setErrorMsg(`Chú thích video ngắn tối đa 250 ký tự (Hiện tại: ${finalContent.length} ký tự)!`);
        return;
      }
      if (!resolvedMedia) {
        setErrorMsg('Video ngắn bắt buộc phải có đường dẫn video hoặc video quay/tải từ thiết bị!');
        return;
      }
      if (!subtitleValid) {
        setErrorMsg('Phụ đề Video hiện chưa hợp lệ hoặc vượt quá giới hạn 50KB. Vui lòng kiểm tra lại!');
        return;
      }
      if (!finalTitle) {
        finalTitle = finalContent.slice(0, 40) + (finalContent.length > 40 ? '...' : '');
      }
      if (!finalSummary) {
        finalSummary = finalContent.slice(0, 100);
      }
    } else {
      if (!finalTitle || !finalSummary || !finalContent) {
        setErrorMsg('Vui lòng điền đầy đủ Tiêu đề, Tóm tắt và Nội dung bài viết.');
        return;
      }
    }

    setLoading(true);
    setErrorMsg('');

    try {
      // Tự động tải lên Cloudinary nếu vẫn đang giữ preview cục bộ (blob: / data:)
      if (
        pendingMedia.file ||
        resolvedMedia.startsWith('blob:') ||
        resolvedMedia.startsWith('data:')
      ) {
        let uploadCandidate = pendingMedia.file;
        if (!uploadCandidate && resolvedMedia) {
          const blob = await fetch(resolvedMedia).then((r) => r.blob());
          const isVid = postFormat === 'video' || blob.type?.startsWith('video/');
          uploadCandidate = new File(
            [blob],
            `media-${Date.now()}.${isVid ? 'webm' : 'jpg'}`,
            { type: blob.type || (isVid ? 'video/webm' : 'image/jpeg') }
          );
        }

        if (uploadCandidate) {
          const isVideoTarget =
            postFormat === 'video' || uploadCandidate.type?.startsWith('video/');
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
          resolvedMedia = remoteUrl;
          setFormData((prev) => ({ ...prev, coverImage: remoteUrl }));
          revokePendingMedia();
        }
      }

      if (
        resolvedMedia &&
        (resolvedMedia.startsWith('blob:') ||
          resolvedMedia.startsWith('data:video') ||
          (resolvedMedia.startsWith('data:') && resolvedMedia.length > 100000))
      ) {
        setErrorMsg('Ảnh/Video chưa được tải lên máy chủ đám mây (Cloudinary). Vui lòng thử lại!');
        setLoading(false);
        return;
      }

      const cleanTitle = maskSensitiveText(finalTitle);
      const cleanSummary = maskSensitiveText(finalSummary);
      const cleanContent = maskSensitiveText(finalContent);
      const cleanTags = formData.tags
        ? formData.tags.split(',').map((t) => maskSensitiveText(t.trim().replace(/^#/, ''))).filter(Boolean)
        : [];

      const nextMediaUrls =
        postFormat === 'video'
          ? (resolvedMedia ? [resolvedMedia] : [])
          : postFormat === 'photo' && Array.isArray(post?.mediaUrls) && post.mediaUrls.length > 1
          ? (resolvedMedia
              ? [resolvedMedia, ...post.mediaUrls.slice(1).filter(Boolean)]
              : [])
          : resolvedMedia
          ? [resolvedMedia]
          : [];

      const payload = {
        postType: postFormat,
        type: postFormat,
        imageUrl: postFormat !== 'video' ? resolvedMedia : '',
        videoUrl: postFormat === 'video' ? resolvedMedia : '',
        caption: postFormat !== 'article' ? cleanContent : '',
        subtitleVtt: postFormat === 'video' ? formData.subtitleVtt || '' : '',
        mediaUrls: nextMediaUrls,
        title: cleanTitle,
        author: formData.author.trim(),
        authorJob: formData.authorJob.trim(),
        summary: cleanSummary,
        content: cleanContent,
        category: formData.category || undefined,
        coverImage: resolvedMedia || '',
        tags: cleanTags,
        views: parseInt(formData.views, 10) || 1,
        visibility: formData.visibility || 'public',
        showReactionCount: formData.showReactionCount,
        allowComments: formData.allowComments,
        audioMood: formData.audioMood || 'auto',
        voiceGender: formData.voiceGender || 'female',
        voiceRegion: formData.voiceRegion || 'north',
        personalMusic: formData.personalMusic,
        atmosphere: formData.atmosphere,
      };

      const res = await postService.updatePost(post._id || post.slug, payload);
      const updatedPost = res?.data?.post || res?.data?.data || res?.post || res?.data || res;
      if (onPostUpdated && updatedPost && typeof updatedPost === 'object') {
        onPostUpdated(updatedPost);
      }
      window.dispatchEvent(new Event('post_updated'));
      handleModalClose();
    } catch (err) {
      setErrorMsg(
        err?.response?.data?.message ||
          err.message ||
          'Không thể cập nhật bài viết lúc này. Vui lòng thử lại!'
      );
    } finally {
      setLoading(false);
    }
  };

  const safePreviewUrl = sanitizeSafePreviewMediaUrl(
    pendingMedia.previewUrl || formData.coverImage,
    ''
  );
  const previewYouTubeId = extractYouTubeId(safePreviewUrl);
  const previewIsVideo =
    postFormat === 'video' ||
    pendingMedia.mediaType === 'video' ||
    isVideoMediaUrl(safePreviewUrl);

  const modalContent = (
    <div
      className="modal-backdrop app-modal-backdrop-top edit-post-modal-backdrop"
      onClick={handleModalClose}
      style={{ zIndex: 100000 }}
    >
      <div
        className="modal-box edit-post-modal-box"
        style={{
          maxWidth: '860px',
          width: '95%',
          position: 'relative',
          zIndex: 100001,
          boxShadow: '0 25px 60px rgba(0, 0, 0, 0.45)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          className="modal-close-btn"
          onClick={handleModalClose}
          type="button"
          title="Đóng cửa sổ chỉnh sửa (Esc hoặc click ra ngoài)"
        >
          <i className="fa-solid fa-xmark"></i>
        </button>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px', flexWrap: 'wrap', gap: '8px' }}>
          <h3 className="modal-heading" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span className="healing-icon-pill healing-icon-amber" style={{ width: '30px', height: '30px', fontSize: '0.85rem' }}>
              <i className="fa-solid fa-pen-to-square"></i>
            </span>
            <span>Chỉnh Sửa {postFormat === 'photo' ? 'Khoảnh Khắc Ảnh' : postFormat === 'video' ? 'Video Ngắn' : 'Bài Viết'}</span>
            {postFormat === 'photo' && (
              <span style={{ fontSize: '0.72rem', background: 'linear-gradient(135deg, #a855f7, #ec4899)', color: '#fff', padding: '2px 8px', borderRadius: '999px', fontWeight: 700 }}>
                📸 Ảnh (≤300 ký tự)
              </span>
            )}
            {postFormat === 'video' && (
              <span style={{ fontSize: '0.72rem', background: 'linear-gradient(135deg, #ef4444, #f97316)', color: '#fff', padding: '2px 8px', borderRadius: '999px', fontWeight: 700 }}>
                🎬 Video (≤250 ký tự)
              </span>
            )}
          </h3>
          <div style={{ marginRight: '36px' }}>
            <AsmrKeyboardToggle variant="pill" />
          </div>
        </div>
        <p className="modal-subtitle">
          Cập nhật thông tin tác giả, tiêu đề, nội dung trực quan (WYSIWYG) và lượt đọc thực tế của bài viết.
        </p>

        {errorMsg && <div className="modal-error">{errorMsg}</div>}

        {/* Cảnh báo kiểm duyệt an toàn thời gian thực */}
        {(() => {
          const safety = analyzeContentSafety(formData.title, formData.summary, formData.content, formData.tags ? formData.tags.split(',') : []);
          if (!safety.isFlagged) return null;
          return (
            <div className="modal-safety-warning-box">
              <span style={{ fontSize: '1.25rem' }}>🛡️</span>
              <div>
                <strong>Lưu ý an toàn:</strong> Phát hiện yếu tố nhạy cảm / chính trị ({safety.foundWords.join(', ')}). Khi lưu, từ ngữ sẽ tự động được chèn dấu chấm (D.I.E, c.h.ế.t...) và bài viết sẽ chuyển qua chế độ Admin kiểm duyệt để bảo vệ an toàn cho website.
              </div>
            </div>
          );
        })()}

        <form noValidate onSubmit={handleSubmit} className="modal-form">
          <div className="form-group">
            <label>Tiêu đề bài viết *</label>
            <input
              type="text"
              name="title"
              value={formData.title}
              onChange={handleChange}
              required
            />
          </div>

          {/* Hàng thông tin tác giả hiển thị */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: '14px' }}>
            <div className="form-group">
              <label>Tác giả bài viết *</label>
              <input
                type="text"
                name="author"
                placeholder="Ví dụ: Tên tác giả"
                value={formData.author}
                onChange={handleChange}
                required
              />
            </div>
            <div className="form-group">
              <label>Chức danh / Nghề nghiệp tác giả</label>
              <input
                type="text"
                name="authorJob"
                placeholder="Ví dụ: Tác giả, Kỹ sư phần mềm..."
                value={formData.authorJob}
                onChange={handleChange}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: '14px', alignItems: 'flex-start' }}>
            <div className="form-group category-select-group">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <label style={{ margin: 0, fontWeight: 700 }}>Chuyên mục / Thể loại *</label>
                <button
                  type="button"
                  className="page-btn"
                  onClick={() => setIsCreatingCategory(!isCreatingCategory)}
                  style={{
                    fontSize: '0.78rem',
                    padding: '2px 8px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    background: isCreatingCategory ? 'rgba(220, 38, 38, 0.12)' : 'rgba(13, 148, 136, 0.12)',
                    borderColor: isCreatingCategory ? 'rgba(248, 113, 113, 0.5)' : 'rgba(45, 212, 191, 0.5)',
                    color: isCreatingCategory ? '#ef4444' : '#0d9488',
                    fontWeight: 700,
                    cursor: 'pointer',
                    borderRadius: '6px',
                  }}
                >
                  {isCreatingCategory ? '✕ Đóng' : '✨ + Thể loại mới'}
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
                <div
                  className="new-category-inline-creator modal-surface-box"
                  style={{
                    marginTop: '10px',
                    padding: '12px 14px',
                    borderStyle: 'dashed',
                    borderColor: '#0d9488',
                    animation: 'fadeIn 0.25s ease',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px' }}>
                    <span style={{ fontSize: '1rem' }}>🌍</span>
                    <span className="modal-accent-title" style={{ fontSize: '0.84rem', fontWeight: 700 }}>
                      Thêm thể loại mới (Thế giới, Chiến sự, Xã hội...)
                    </span>
                  </div>

                  <div style={{ display: 'flex', gap: '6px', marginBottom: '8px' }}>
                    <input
                      type="text"
                      placeholder="Tên thể loại mới..."
                      value={newCatName}
                      onChange={(e) => setNewCatName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleCreateNewCategory();
                        }
                      }}
                      style={{
                        flex: 1,
                        padding: '7px 10px',
                        borderRadius: '6px',
                        fontSize: '0.84rem',
                      }}
                    />
                    <button
                      type="button"
                      onClick={handleCreateNewCategory}
                      disabled={!newCatName.trim() || creatingCatLoading}
                      style={{
                        padding: '7px 12px',
                        background: 'linear-gradient(135deg, #0d9488 0%, #047857 100%)',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '6px',
                        fontWeight: 700,
                        fontSize: '0.8rem',
                        cursor: !newCatName.trim() || creatingCatLoading ? 'not-allowed' : 'pointer',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {creatingCatLoading ? '...' : 'Lưu & Chọn'}
                    </button>
                  </div>

                  {/* Khay chọn Icon nhanh */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                    <span className="modal-muted-text" style={{ fontSize: '0.72rem', fontWeight: 600 }}>Biểu tượng:</span>
                    {['🌍', '🕊️', '💣', '📰', '🌐', '🛡️', '⚖️', '🏛️', '💬', '☕', '🌱', '✨', '🔥'].map((ic) => (
                      <button
                        key={ic}
                        type="button"
                        className={`modal-emoji-chip ${newCatIcon === ic ? 'is-selected' : ''}`}
                        onClick={() => setNewCatIcon(ic)}
                        style={{ width: '26px', height: '26px', fontSize: '0.9rem' }}
                      >
                        {ic}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="form-group">
              <label>Lượt đọc thực tế</label>
              <input
                type="number"
                name="views"
                min="0"
                value={formData.views}
                onChange={handleChange}
                title="Lượt đọc thực tế trong cơ sở dữ liệu"
              />
            </div>
          </div>

          {/* Ảnh bìa / Video ngắn & Quay Webcam */}
          <div className="form-group">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', flexWrap: 'wrap', gap: '8px' }}>
              <label style={{ margin: 0, fontWeight: 700 }}>
                {postFormat === 'video'
                  ? 'Thước phim ngắn (Quay Webcam, Tải Video hoặc Dán Link)'
                  : postFormat === 'photo'
                  ? 'Hình ảnh khoảnh khắc'
                  : 'Ảnh bìa bài viết (Ảnh / Video ngắn)'}
              </label>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {postFormat === 'video' ? (
                  <>
                    <button
                      type="button"
                      className="page-btn"
                      onClick={() => {
                        setCameraInitialTab('video');
                        setIsCoverCameraOpen(true);
                      }}
                      disabled={uploadingCover || loading}
                      style={{
                        fontSize: '0.8rem',
                        padding: '4px 10px',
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
                      disabled={uploadingCover || loading}
                      style={{
                        fontSize: '0.8rem',
                        padding: '4px 10px',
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
                      accept={VIDEO_INPUT_ACCEPT}
                      style={{ display: 'none' }}
                      onChange={handleVideoFileChange}
                    />
                  </>
                ) : (
                  <button
                    type="button"
                    className="page-btn"
                    onClick={() => {
                      setCameraInitialTab('photo');
                      setIsCoverCameraOpen(true);
                    }}
                    disabled={uploadingCover || loading}
                    style={{
                      fontSize: '0.8rem',
                      padding: '4px 10px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      background: 'rgba(16, 185, 129, 0.14)',
                      borderColor: 'rgba(52, 211, 153, 0.5)',
                      color: '#10b981',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {postFormat === 'photo' ? '📸 Chụp Ảnh từ Webcam' : '📸 Chụp / Quay từ Webcam'}
                  </button>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', maxWidth: '100%', minWidth: 0 }}>
              {postFormat === 'video' ? (
                <input
                  type="url"
                  name="coverImage"
                  placeholder="https://www.youtube.com/watch?v=... hoặc https://res.cloudinary.com/.../video.mp4"
                  value={
                    formData.coverImage?.startsWith('blob:')
                      ? ''
                      : formData.coverImage
                  }
                  onChange={handleChange}
                  disabled={uploadingCover || loading}
                  style={{ flex: '1 1 240px', minWidth: 0, maxWidth: '100%', fontSize: '0.86rem', boxSizing: 'border-box' }}
                />
              ) : (
                <>
                  <input
                    ref={coverFileInputRef}
                    type="file"
                    accept={postFormat === 'photo' ? IMAGE_INPUT_ACCEPT : BOTH_MEDIA_INPUT_ACCEPT}
                    onChange={handleCoverImageChange}
                    disabled={uploadingCover || loading}
                    style={{ fontSize: '0.85rem', maxWidth: '100%', minWidth: 0, flex: '1 1 180px' }}
                  />
                  <span className="modal-muted-text" style={{ fontSize: '0.8rem' }}>
                    {postFormat === 'photo' ? 'hoặc dán link ảnh/GIF:' : 'hoặc dán link ảnh/video:'}
                  </span>
                  <input
                    type="url"
                    name="coverImage"
                    placeholder="https://.../media.jpg"
                    value={
                      formData.coverImage?.startsWith('blob:') || formData.coverImage?.startsWith('data:')
                        ? ''
                        : formData.coverImage
                    }
                    onChange={handleChange}
                    disabled={uploadingCover || loading}
                    style={{ flex: '1 1 180px', minWidth: 0, maxWidth: '100%', fontSize: '0.85rem', boxSizing: 'border-box' }}
                  />
                </>
              )}
              {uploadingCover && (
                <span style={{ fontSize: '0.85rem', color: 'var(--primary-hover)', fontWeight: 600 }}>
                  ☁️ Đang tải media lên Cloudinary...
                </span>
              )}
            </div>

            {safePreviewUrl && (
              <div className="cover-preview-box" style={{ marginTop: '10px', background: previewIsVideo ? '#000' : undefined }}>
                {previewYouTubeId ? (
                  <iframe
                    src={`https://www.youtube.com/embed/${previewYouTubeId}`}
                    title="Xem trước YouTube"
                    style={{ width: '100%', height: '240px', border: 'none', borderRadius: '8px', display: 'block' }}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                ) : previewIsVideo ? (
                  <video
                    key={safePreviewUrl}
                    src={safePreviewUrl}
                    controls
                    playsInline
                    preload="metadata"
                    style={{ width: '100%', maxHeight: '260px', display: 'block', borderRadius: '8px', background: '#000' }}
                  />
                ) : (
                  <img
                    src={safePreviewUrl}
                    alt="Xem trước media bài viết"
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

          {/* Đoạn tóm tắt (chỉ bắt buộc cho Bài viết sâu) */}
          {postFormat !== 'photo' && postFormat !== 'video' ? (
            <div className="form-group">
              <label>Đoạn tóm tắt ngắn *</label>
              <input
                type="text"
                name="summary"
                value={formData.summary}
                onChange={handleChange}
                required
              />
            </div>
          ) : null}

          {/* Khu vực soạn thảo: Textarea có bộ đếm ký tự cho Photo/Video; RichVisualEditor cho Article */}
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
                placeholder="Cập nhật dòng trạng thái khoảnh khắc ảnh (tối đa 300 ký tự)..."
                value={formData.content}
                onChange={handleChange}
                required
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  borderRadius: '10px',
                  border: formData.content.length > 280 ? '1.5px solid #ef4444' : '1px solid #cbd5e1',
                  fontSize: '0.94rem',
                  lineHeight: '1.5',
                  boxSizing: 'border-box',
                  fontFamily: 'inherit',
                  resize: 'vertical',
                }}
              />
            </div>
          ) : postFormat === 'video' ? (
            <div className="form-group">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', flexWrap: 'wrap', gap: '6px' }}>
                <label style={{ margin: 0, fontWeight: 700 }}>Chú thích video ngắn *</label>
                <span
                  style={{
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    color: formData.content.length > 230 ? '#ef4444' : formData.content.length > 200 ? '#f59e0b' : '#0d9488',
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
                placeholder="Cập nhật chú thích cho thước phim / video ngắn (tối đa 250 ký tự)..."
                value={formData.content}
                onChange={handleChange}
                required
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  borderRadius: '10px',
                  border: formData.content.length > 230 ? '1.5px solid #ef4444' : '1px solid #cbd5e1',
                  fontSize: '0.94rem',
                  lineHeight: '1.5',
                  boxSizing: 'border-box',
                  fontFamily: 'inherit',
                  resize: 'vertical',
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
                  placeholder="Nội dung bài viết tâm sự..."
                />
              ) : (
                <div
                  className="preview-pane"
                  dangerouslySetInnerHTML={{
                    __html: formatPostContent(formData.content || '<em>(Chưa có nội dung)</em>'),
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
            <div className="form-group modal-surface-box" style={{ marginTop: '14px', padding: '14px 16px' }}>
              <label className="modal-indigo-title" style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '6px', fontSize: '0.95rem' }}>
                <span>🎧</span>
                <span>Cài đặt Giọng đọc A.I Tiếng Việt & Ngữ điệu vùng miền</span>
              </label>
              <p className="modal-muted-text" style={{ margin: '0 0 12px', fontSize: '0.8rem' }}>
                Bạn có thể cập nhật giọng đọc Nam hoặc Nữ, ngữ điệu vùng miền (Bắc / Trung / Nam) và tâm trạng mặc định cho bài viết.
              </p>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', marginBottom: '10px' }}>
                {/* Chọn Giới Tính Giọng Đọc */}
                <div>
                  <label className="modal-section-heading" style={{ fontSize: '0.8rem', fontWeight: 600, display: 'block', marginBottom: '4px' }}>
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
                <div>
                  <label className="modal-section-heading" style={{ fontSize: '0.8rem', fontWeight: 600, display: 'block', marginBottom: '4px' }}>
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
              <div>
                <label className="modal-section-heading" style={{ fontSize: '0.8rem', fontWeight: 600, display: 'block', marginBottom: '4px' }}>
                  🎭 Tâm trạng ngữ điệu:
                </label>
                <select
                  name="audioMood"
                  className="modal-theme-select"
                  value={formData.audioMood || 'auto'}
                  onChange={handleChange}
                >
                  <option value="auto">✨ Tự động theo tâm trạng (A.I tự phân tích cảm xúc từ ngữ)</option>
                  <option value="melancholic">🌧️ Trầm buồn, sâu lắng & vỗ về (Tâm sự đêm muộn, burnout, áp lực)</option>
                  <option value="uplifting">☀️ Vui tươi, tích cực & hứng khởi (Small wins, khởi sắc, truyền cảm hứng)</option>
                  <option value="child">🎈 Hồn nhiên, trong trẻo (Giọng đọc trẻ em đáng yêu)</option>
                  <option value="podcast">🎙️ Podcast truyền cảm (Chuẩn phát thanh viên Storyteller)</option>
                  <option value="custom_voice">🧬 Giọng A.I nhân bản chính chủ (Dùng giọng thu âm của bạn)</option>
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
          <div className="form-group modal-surface-box" style={{ marginTop: '14px', padding: '12px 14px' }}>
            <label className="modal-section-heading" style={{ fontWeight: 700, marginBottom: '8px', display: 'block' }}>
              🔒 Chế độ hiển thị bài viết
            </label>
            <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
              <label className="modal-section-heading" style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.88rem' }}>
                <input
                  type="radio"
                  name="edit-visibility"
                  value="public"
                  checked={formData.visibility === 'public'}
                  onChange={() => setFormData({ ...formData, visibility: 'public' })}
                />
                <span>🌐 <strong>Công khai</strong> (Tất cả mọi người đều đọc được)</span>
              </label>

              <label className="modal-section-heading" style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.88rem' }}>
                <input
                  type="radio"
                  name="edit-visibility"
                  value="friends"
                  checked={formData.visibility === 'friends'}
                  onChange={() => setFormData({ ...formData, visibility: 'friends' })}
                />
                <span>👥 <strong>Chỉ bạn bè</strong> (Chỉ bạn bè đã kết bạn mới xem được)</span>
              </label>
            </div>
          </div>

          <div className="form-group modal-surface-box" style={{ marginTop: '14px', padding: '12px 14px' }}>
            <label className="modal-section-heading" style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', fontWeight: 600, marginBottom: 0 }}>
              <input
                type="checkbox"
                checked={formData.showReactionCount}
                onChange={(e) => setFormData({ ...formData, showReactionCount: e.target.checked })}
                style={{ width: '18px', height: '18px', accentColor: 'var(--primary-color)', cursor: 'pointer' }}
              />
              <span>👁️ Cho phép hiển thị số lượng bày tỏ cảm xúc trên bài viết</span>
            </label>
            <p className="modal-muted-text" style={{ margin: '4px 0 0 28px', fontSize: '0.82rem' }}>
              Nếu bỏ chọn, người đọc chỉ thấy các biểu tượng cảm xúc (Đồng Cảm 🫂, Stop 🛑, Yêu thích ❤️, Cố Lên 💪) mà không thấy con số cụ thể.
            </p>

            <label className="modal-section-heading" style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', fontWeight: 600, marginBottom: 0, marginTop: '12px' }}>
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

          <div style={{ display: 'flex', gap: '12px', marginTop: '16px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="page-btn"
              style={{ flex: 1, minWidth: '100px' }}
              onClick={handleModalClose}
              disabled={loading}
            >
              Hủy
            </button>
            <button
              type="submit"
              className="modal-submit-btn"
              style={{ flex: 2, minWidth: '180px', margin: 0 }}
              disabled={loading || uploadingCover}
            >
              {loading
                ? 'Đang lưu...'
                : uploadingCover
                ? 'Đang tải media...'
                : 'Lưu Thay Đổi Bài Viết'}
            </button>
          </div>
        </form>
      </div>

      {/* Modal Camera / Webcam chụp ảnh hoặc quay video trực tiếp */}
      {isCoverCameraOpen && (
        <MediaCameraCaptureModal
          isOpen={isCoverCameraOpen}
          initialTab={cameraInitialTab}
          allowedMode={postFormat === 'photo' ? 'photo' : postFormat === 'video' ? 'video' : 'both'}
          onClose={() => setIsCoverCameraOpen(false)}
          onMediaCaptured={handleCoverCameraCaptured}
        />
      )}
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
};
