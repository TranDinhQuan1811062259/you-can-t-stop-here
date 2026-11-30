import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { postService, getWarmCachedPostBySlug } from '../services/postService';
import { formatDate } from '../utils/formatDate';
import { LoadingSpinner } from '../components/common/LoadingSpinner';
import { ErrorMessage } from '../components/common/ErrorMessage';
import { CommentSection } from '../components/blog/CommentSection';
import { EditPostModal } from '../components/blog/EditPostModal';
import { AdminModerationModal } from '../components/admin/AdminModerationModal';
import { PostReactionsBar } from '../components/blog/PostReactionsBar';
import { AnonymousWarmthBox } from '../components/blog/AnonymousWarmthBox';
import { PeaceCandleBox } from '../components/blog/PeaceCandleBox';
import { CinemaReadingOverlay } from '../components/blog/CinemaReadingOverlay';
import { PostAudioPlayer } from '../components/blog/PostAudioPlayer';
import { UserPersonalMusicCard } from '../components/common/UserPersonalMusicCard';
import { PostAtmosphereSoundBar } from '../components/blog/PostAtmosphereSoundBar';
import { SubtitledVideoPlayer } from '../components/blog/SubtitledVideoPlayer';
import { ATMOSPHERE_THEMES, BACKGROUND_PRESETS } from '../utils/postAtmosphereEngine';
import { SharePostModal } from '../components/blog/SharePostModal';
import { IdleWeatherText } from '../components/common/IdleWeatherText';
import { formatPostContent, extractYouTubeId } from '../utils/contentFormatter';
import { useAuth } from '../context/AuthContext';
import { useChat } from '../context/ChatContext';
import { playClickSound } from '../utils/soundEffects';
import { getHighestBadge } from '../utils/badgeHelper';
import { ReadingProgressBar } from '../components/blog/ReadingProgressBar';
import { calculateReadingTime } from '../utils/readingTime';
import { prefetchUserProfile } from '../services/authService';
import { sanitizeSafeMediaUrl, sanitizeSafeHref, isVideoUrl } from '../utils/safe-url';

export const PostDetailPage = () => {
  const { slug } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { openChatWithUser, handleAddFriend, friendsList } = useChat();

  const warmHit = getWarmCachedPostBySlug(slug);
  const [post, setPost] = useState(() => warmHit?.data || null);
  const [recentPosts, setRecentPosts] = useState([]);
  const [loading, setLoading] = useState(() => !warmHit?.data);
  const [isSlowLoading, setIsSlowLoading] = useState(false);
  const [error, setError] = useState(null);
  const [cheers, setCheers] = useState(() => warmHit?.data?.cheersCount || warmHit?.data?.reactionsCount || 0);
  const [hasCheered, setHasCheered] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [isModerationOpen, setIsModerationOpen] = useState(false);
  const [adminDeleting, setAdminDeleting] = useState(false);
  const [adminApproving, setAdminApproving] = useState(false);
  const [isCinemaMode, setIsCinemaMode] = useState(false);
  const [isDeletingPost, setIsDeletingPost] = useState(false);
  const [failedRecentVideoIds, setFailedRecentVideoIds] = useState({});

  // 📖 Thanh tiến trình đọc bài viết (Reading Progress Bar)
  const [readingProgress, setReadingProgress] = useState(0);

  // 📋 Phản hồi sao chép liên kết nhanh (kèm ref dọn dẹp timer chống rò rỉ)
  const [copyToast, setCopyToast] = useState(false);
  const copyToastTimeoutRef = useRef(null);

  // ⚡ Warm-Cache prefetch hồ sơ tác giả bài viết (Debounce 120ms chống spam mobile)
  const hoverAuthorProfileTimerRef = useRef(null);

  const cancelAuthorProfilePrefetch = useCallback(() => {
    if (hoverAuthorProfileTimerRef.current) {
      clearTimeout(hoverAuthorProfileTimerRef.current);
      hoverAuthorProfileTimerRef.current = null;
    }
  }, []);

  const scheduleAuthorProfilePrefetch = useCallback((immediate = false) => {
    cancelAuthorProfilePrefetch();
    const targetId = post?.user?._id || post?.user || post?.user?.name;
    if (!targetId) return;

    if (immediate) {
      prefetchUserProfile(targetId);
      return;
    }

    hoverAuthorProfileTimerRef.current = setTimeout(() => {
      prefetchUserProfile(targetId);
      hoverAuthorProfileTimerRef.current = null;
    }, 120);
  }, [cancelAuthorProfilePrefetch, post]);

  useEffect(() => {
    return () => {
      cancelAuthorProfilePrefetch();
    };
  }, [cancelAuthorProfilePrefetch]);

  useEffect(() => {
    return () => {
      if (copyToastTimeoutRef.current) {
        clearTimeout(copyToastTimeoutRef.current);
      }
    };
  }, []);

  // Sao chép liên kết bài tâm sự (Hỗ trợ fallback an toàn cho In-App Webview)
  const handleCopyLink = async () => {
    playClickSound();
    const currentUrl = typeof window !== 'undefined' ? window.location.href : '';
    if (!currentUrl) return;

    let copied = false;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(currentUrl);
        copied = true;
      }
    } catch (_) {}

    if (!copied) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = currentUrl;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        copied = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch (_) {}
    }

    if (copied) {
      if (copyToastTimeoutRef.current) {
        clearTimeout(copyToastTimeoutRef.current);
      }
      setCopyToast(true);
      copyToastTimeoutRef.current = setTimeout(() => {
        setCopyToast(false);
      }, 2200);
    } else {
      window.prompt('Sao chép liên kết bài tâm sự để chia sẻ:', currentUrl);
    }
  };

  // Tính toán tiến trình cuộn đọc bài viết tối ưu hiệu năng (requestAnimationFrame + passive listener)
  useEffect(() => {
    setReadingProgress(0);
    setCopyToast(false);
    let ticking = false;
    let animId = null;

    const updateReadingProgress = () => {
      const scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
      const docHeight = document.documentElement.scrollHeight - window.innerHeight;
      const ratio = docHeight > 0 ? Math.min(1, Math.max(0, scrollTop / docHeight)) : 0;
      setReadingProgress(ratio);
      ticking = false;
    };

    const handleScroll = () => {
      if (!ticking) {
        animId = requestAnimationFrame(updateReadingProgress);
        ticking = true;
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    updateReadingProgress();

    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (animId) cancelAnimationFrame(animId);
      setReadingProgress(0);
      setCopyToast(false);
    };
  }, [slug]);

  // Xóa bài viết dành riêng cho chính chủ tác giả
  const handleAuthorDelete = async () => {
    const confirmed = window.confirm(
      `🗑️ XÁC NHẬN XÓA BÀI VIẾT:\n\nBạn có chắc chắn muốn xóa bài viết "${post.title}" của mình không?\n\nSau khi xóa, bài viết này sẽ bị gỡ bỏ hoàn toàn khỏi trang chủ và trang cá nhân của bạn.`
    );
    if (!confirmed) return;

    setIsDeletingPost(true);
    try {
      await postService.deletePost(post._id || post.slug);
      alert('✓ Đã xóa bài viết của bạn thành công!');
      window.dispatchEvent(new Event('post_updated'));
      navigate('/', { replace: true });
    } catch (err) {
      alert(`Lỗi khi xóa bài viết: ${err.message}`);
    } finally {
      setIsDeletingPost(false);
    }
  };

  const handleAdminDelete = async () => {
    const confirmed = window.confirm(
      `🚨 XÁC NHẬN XÓA NGANG BÀI VIẾT (ADMIN):\n\nBạn có chắc chắn muốn gỡ bỏ vĩnh viễn bài viết "${post.title}"?\n\nBài viết sẽ bị xóa ngay lập tức trên cả Database và ổ cứng.`
    );
    if (!confirmed) return;

    setAdminDeleting(true);
    try {
      await postService.deletePost(post._id || post.slug);
      alert('✓ Admin đã xóa ngang bài viết vi phạm thành công!');
      window.dispatchEvent(new Event('post_updated'));
      navigate('/', { replace: true });
    } catch (err) {
      alert(`Lỗi khi xóa bài: ${err.message}`);
    } finally {
      setAdminDeleting(false);
    }
  };

  const handleAdminApprove = async () => {
    setAdminApproving(true);
    try {
      await postService.moderatePost(post._id || post.slug, { action: 'approve' });
      setPost((prev) => ({ ...prev, isFlagged: false, moderationStatus: 'approved' }));
      alert('✓ Đã phê duyệt an toàn cho bài viết!');
      window.dispatchEvent(new Event('post_updated'));
    } catch (err) {
      alert(`Lỗi duyệt bài: ${err.message}`);
    } finally {
      setAdminApproving(false);
    }
  };

  const isMountedRef = useRef(true);
  const activeSlugRef = useRef(slug);
  activeSlugRef.current = slug;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const fetchPostDetail = useCallback((targetSlug, options = {}) => {
    const currentSlug = targetSlug || slug;
    const force = Boolean(options?.force);

    if (!force) {
      const warmEntry = getWarmCachedPostBySlug(currentSlug);
      if (warmEntry?.data) {
        if (!isMountedRef.current || activeSlugRef.current !== currentSlug) return;
        setPost(warmEntry.data);
        setCheers(warmEntry.data.cheersCount || warmEntry.data.reactionsCount || warmEntry.data.reactionCounts?.total || 0);
        setError(null);
        setLoading(false);
        return;
      }
    }

    postService
      .getPostBySlug(currentSlug, { force })
      .then((res) => {
        if (!isMountedRef.current || activeSlugRef.current !== currentSlug) return;
        setPost(res.data);
        setCheers(res.data.cheersCount || 0);
        setError(null);
      })
      .catch((err) => {
        if (!isMountedRef.current || activeSlugRef.current !== currentSlug) return;
        setError(err?.message || 'Không thể tải bài viết từ máy chủ. Vui lòng thử lại.');
      })
      .finally(() => {
        if (isMountedRef.current && activeSlugRef.current === currentSlug) {
          setLoading(false);
        }
      });
  }, [slug]);

  useEffect(() => {
    const warmEntry = getWarmCachedPostBySlug(slug);
    if (warmEntry?.data) {
      setPost(warmEntry.data);
      setCheers(warmEntry.data.cheersCount || warmEntry.data.reactionsCount || warmEntry.data.reactionCounts?.total || 0);
      setLoading(false);
      setError(null);
    } else {
      setLoading(true);
      setError(null);
    }
    setHasCheered(false);

    fetchPostDetail(slug);

    const currentSlug = slug;
    postService
      .getRecentPosts(4)
      .then((res) => {
        if (!isMountedRef.current || activeSlugRef.current !== currentSlug) return;
        setRecentPosts(Array.isArray(res?.data) ? res.data : []);
      })
      .catch(() => {
        if (!isMountedRef.current || activeSlugRef.current !== currentSlug) return;
        setRecentPosts([]);
      });

    window.scrollTo({ top: 0, behavior: 'smooth' });

    const handleRefresh = () => {
      if (isMountedRef.current) {
        fetchPostDetail(activeSlugRef.current, { force: true });
      }
    };

    window.addEventListener('profile_updated', handleRefresh);
    window.addEventListener('post_updated', handleRefresh);
    window.addEventListener('freedom_auth_changed', handleRefresh);

    return () => {
      window.removeEventListener('profile_updated', handleRefresh);
      window.removeEventListener('post_updated', handleRefresh);
      window.removeEventListener('freedom_auth_changed', handleRefresh);
    };
  }, [slug, fetchPostDetail]);

  // Theo dõi ngưỡng chờ > 3s khi đánh thức máy chủ Render (Cold Start)
  useEffect(() => {
    if (!loading) {
      setIsSlowLoading(false);
      return undefined;
    }
    const slowTimer = setTimeout(() => {
      setIsSlowLoading(true);
    }, 3000);
    return () => clearTimeout(slowTimer);
  }, [loading]);

  const handleCheer = async () => {
    if (hasCheered || !post) return;
    setCheers((prev) => prev + 1);
    setHasCheered(true);

    try {
      await postService.cheerPost(post._id);
    } catch (err) {
      console.warn('Lỗi cheer:', err);
    }
  };

  const handlePostUpdated = (updatedPost) => {
    if (!updatedPost || typeof updatedPost !== 'object') return;
    setPost((prev) => ({ ...(prev || {}), ...updatedPost }));
    if (updatedPost.cheersCount !== undefined) {
      setCheers(updatedPost.cheersCount || 0);
    }
    if (updatedPost.slug && updatedPost.slug !== slug) {
      navigate(`/post/${updatedPost.slug}`, { replace: true });
    }
  };

  const handleToggleAllowComments = async () => {
    if (!post) return;
    try {
      const res = await postService.toggleComments(post._id);
      const nextAllow = res.data?.allowComments;
      setPost((prev) => ({
        ...prev,
        allowComments: nextAllow,
      }));
    } catch (err) {
      alert(err.message || 'Lỗi khi cập nhật cài đặt bình luận!');
    }
  };

  if (loading) {
    return (
      <div className="container" style={{ padding: '80px 0', textAlign: 'center' }}>
        <LoadingSpinner message="Đang tải tâm sự..." />
        {isSlowLoading && (
          <div className="cold-start-hint" role="status" style={{ marginTop: '16px' }}>
            <span className="cold-start-hint-spinner" aria-hidden="true" />
            <span>Đang đánh thức máy chủ, vui lòng chờ trong giây lát...</span>
          </div>
        )}
      </div>
    );
  }

  if (error || !post) {
    return (
      <div className="container" style={{ padding: '80px 0', textAlign: 'center' }}>
        <ErrorMessage message={error || 'Tâm sự không tồn tại.'} />
        <div style={{ textAlign: 'center', marginTop: '24px', display: 'flex', justifyContent: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => {
              playClickSound();
              setLoading(true);
              setError(null);
              fetchPostDetail(slug, { force: true });
            }}
            className="post-copy-link-btn"
            style={{ padding: '8px 18px', borderRadius: '12px', fontSize: '0.9rem' }}
          >
            <i className="fa-solid fa-rotate-right" style={{ marginRight: '6px' }}></i>
            Thử tải lại
          </button>
          <Link
            to="/"
            className="back-home-btn"
          >
            <span>&larr;</span>
            <span>Về trang chủ</span>
          </Link>
        </div>
      </div>
    );
  }

  // Kiểm tra chính xác xem tài khoản đang đăng nhập có phải tác giả bài viết này không (Chỉ khớp ID chính chủ hoặc bài legacy không gắn user)
  const isCurrentUserAuthor = Boolean(
    user &&
    ((post.user && (post.user._id || post.user)?.toString() === user._id?.toString()) ||
      (!post.user && post.author && user.name && post.author.trim().toLowerCase() === user.name.trim().toLowerCase()))
  );

  // Giữ đúng tác giả của bài viết; nếu là chính chủ đang đăng nhập thì đồng bộ 100% tên & avatar hiện tại
  const DEFAULT_EMPTY_AVATAR = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%2394a3b8'%3E%3Cpath fill-rule='evenodd' d='M12 2.25c-5.385 0-9.75 4.365-9.75 9.75s4.365 9.75 9.75 9.75 9.75-4.365 9.75-9.75S17.385 2.25 12 2.25zM12 7.5a3 3 0 100 6 3 3 0 000-6zm-6.75 10.5a7.48 7.48 0 0113.5 0 8.22 8.22 0 01-13.5 0z' clip-rule='evenodd'/%3E%3C/svg%3E";
  const cleanAdminAvatar = '/uploads/1793903034671-886587470_122145020103357128_3735488146127846733_n.jpg';
  const rawAuthor = post.user?.name || post.author || (isCurrentUserAuthor ? user.name : '');
  const isInvalidAuthor =
    !rawAuthor ||
    typeof rawAuthor !== 'string' ||
    ['hình ảnh', 'hình anh', 'image', 'picture', 'photo', 'ảnh'].includes(rawAuthor.trim().toLowerCase());
  const authorName = isInvalidAuthor
    ? (isCurrentUserAuthor ? user?.name || 'Thành viên cộng đồng' : 'Thành viên ẩn danh')
    : rawAuthor.trim();
  const authorJob = post.authorJob || post.user?.jobTitle || (isCurrentUserAuthor ? user.jobTitle : 'Thành viên cộng đồng');

  // Lấy avatar tác giả bài viết đồng nhất 100%:
  const getAuthorAvatar = () => {
    // 1. Ưu tiên avatar riêng của tác giả bài viết
    const raw = post.authorAvatar || post.user?.avatar || (isCurrentUserAuthor ? user?.avatar : '');
    if (raw && !raw.includes('man.jpg') && !raw.includes('google_avatar')) {
      return raw;
    }

    // 2. Chỉ gắn avatar Admin nếu bài viết thực sự do tài khoản role admin đăng
    const isPostByAdmin =
      post.user?.role === 'admin' ||
      (isCurrentUserAuthor && user?.role === 'admin');

    if (isPostByAdmin) {
      return cleanAdminAvatar;
    }

    return DEFAULT_EMPTY_AVATAR;
  };

  const authorAvatar = getAuthorAvatar();
  const authorFrame = user?.customLayout?.frameStyle && isCurrentUserAuthor ? user.customLayout.frameStyle : (post.user?.customLayout?.frameStyle || 'none');
  const authorStreak = isCurrentUserAuthor ? (user?.streakCount || 0) : (post.user?.streakCount || post.authorStreakCount || 0);
  const authorHonorBadge = getHighestBadge(authorStreak);
  const authorBio = post.user?.bio || (isCurrentUserAuthor ? user?.bio : 'Thành viên chia sẻ tâm sự tại You Can\'t Stop Here.');
  const authorSocial = post.user?.socialLinks || post.authorSocialLinks || (isCurrentUserAuthor ? user?.socialLinks : {});
  const authorProfileUrl = `/profile/${post.user?._id || post.user || encodeURIComponent(authorName)}`;

  // Chỉ hiển thị nút Chỉnh sửa khi người dùng ĐÃ đăng nhập VÀ là tác giả hoặc quản trị viên (Admin)
  const canEdit = Boolean(user && (isCurrentUserAuthor || user?.role === 'admin'));
  const canAuthorDelete = Boolean(user && isCurrentUserAuthor);

  // Kiểm tra quyền xem nội dung Bạn Bè (Friends-only protection)
  const isFriend = friendsList.some(
    (f) => String(f._id) === String(post.user?._id || post.user) || f.name === authorName
  );
  const canViewFull =
    !post.visibility ||
    post.visibility === 'public' ||
    isCurrentUserAuthor ||
    isFriend ||
    user?.role === 'admin';

  const postAtmosphere = post.atmosphere || {
    theme: 'default',
    soundEnabled: true,
    bgPreset: 'default',
    customColor: '',
    customBgGradient: '',
    particleEffect: 'none',
  };
  const themeMeta = ATMOSPHERE_THEMES[postAtmosphere.theme] || ATMOSPHERE_THEMES.default;
  const bgPresetMeta = BACKGROUND_PRESETS.find((p) => p.id === postAtmosphere.bgPreset) || BACKGROUND_PRESETS[0];

  // Ánh xạ danh mục chuẩn để không bao giờ bị hiển thị thô ID dạng cat_work_life
  const FALLBACK_CATEGORIES_LOOKUP = {
    cat_work_life: { name: 'Công Sở & Sự Nghiệp', icon: '💼', slug: 'cong-so' },
    cat_emotion: { name: 'Tâm Sự & Cảm Xúc', icon: '🌧️', slug: 'tam-su' },
    cat_healing: { name: 'Chữa Lành & Bình Yên', icon: '🌿', slug: 'chua-lanh' },
    cat_life: { name: 'Cuộc Sống Thường Nhật', icon: '☕', slug: 'cuoc-song' },
  };

  const categoryData = (() => {
    const cat = post.category;
    if (cat && typeof cat === 'object' && cat.name && !String(cat.name).startsWith('cat_')) {
      return {
        name: cat.name,
        icon: cat.icon || '🌍',
        slug: cat.slug || '',
      };
    }
    const catId = typeof cat === 'string' ? cat : (cat?._id || cat?.name);
    if (catId && FALLBACK_CATEGORIES_LOOKUP[catId]) {
      return FALLBACK_CATEGORIES_LOOKUP[catId];
    }
    return { name: 'Tâm Sự & Cảm Xúc', icon: '🌿', slug: 'tam-su' };
  })();

  const isHexLight = (hex) => {
    if (!hex || typeof hex !== 'string') return false;
    const clean = hex.trim().replace('#', '');
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return false;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62;
  };

  let customArticleStyle = {};
  const isCustomBg = Boolean(
    postAtmosphere.bgPreset !== 'default' ||
    postAtmosphere.customColor ||
    postAtmosphere.customBgGradient
  );
  const isLightCustomBg = Boolean(
    isCustomBg &&
    (postAtmosphere.bgPreset === 'joy_sunset' ||
      postAtmosphere.bgPreset === 'pastel_dream' ||
      (postAtmosphere.bgPreset === 'custom' &&
        !postAtmosphere.customBgGradient &&
        isHexLight(postAtmosphere.customColor)))
  );
  const isDarkCustomBg = Boolean(isCustomBg && !isLightCustomBg);

  if (postAtmosphere.bgPreset === 'custom') {
    if (postAtmosphere.customBgGradient) {
      customArticleStyle.background = postAtmosphere.customBgGradient;
    } else if (postAtmosphere.customColor) {
      customArticleStyle.backgroundColor = postAtmosphere.customColor;
      customArticleStyle.color = isLightCustomBg ? '#0f172a' : '#f8fafc';
    }
  } else if (postAtmosphere.bgPreset !== 'default') {
    customArticleStyle.background = bgPresetMeta.previewBg;
    if (bgPresetMeta.textColor) {
      customArticleStyle.color = bgPresetMeta.textColor;
    }
  }
  if (postAtmosphere.theme !== 'default') {
    customArticleStyle.borderColor = `${themeMeta.accentColor}60`;
  }

  const readingTimeInfo = calculateReadingTime(post);

  return (
    <div className="post-detail-wrap">
      {/* 📖 Thanh tiến trình đọc bài viết 60fps (Reading Progress Bar) */}
      <ReadingProgressBar post={post} />

      {/* 📋 Toast thông báo sao chép liên kết */}
      {copyToast && (
        <div className="copy-link-toast-pill" role="status" aria-live="polite">
          <i className="fa-solid fa-circle-check" style={{ color: '#10b981', marginRight: '6px' }}></i>
          <span>✓ Đã sao chép liên kết bài tâm sự!</span>
        </div>
      )}

      <div className="container">
        {/* Breadcrumb chuẩn đồng bộ */}
        <div className="breadcrumb-nav" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            <Link to="/" style={{ color: 'var(--primary-color)' }}>Trang chủ</Link>
            <span style={{ margin: '0 8px' }}>/</span>
            <Link
              to={categoryData.slug ? `/?category=${categoryData.slug}` : '/'}
              style={{ color: 'var(--primary-color)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '5px' }}
            >
              <span>{categoryData.icon}</span>
              <span>{categoryData.name}</span>
            </Link>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            {/* Nút Sao Chép Liên Kết Bài Viết */}
            <button
              type="button"
              onClick={handleCopyLink}
              className="post-copy-link-btn"
              title="Sao chép liên kết bài tâm sự này để chia sẻ"
            >
              <i className="fa-regular fa-copy"></i>
              <span>Sao chép link</span>
            </button>

            {/* Nút Kích Hoạt Chế Độ Rạp Phim Chìm Đắm */}
            <button
              type="button"
              onClick={() => {
                playClickSound();
                setIsCinemaMode(true);
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 14px',
                borderRadius: '20px',
                background: 'linear-gradient(135deg, rgba(56, 189, 248, 0.15) 0%, rgba(99, 102, 241, 0.2) 100%)',
                border: '1px solid rgba(56, 189, 248, 0.4)',
                color: '#38bdf8',
                fontSize: '0.82rem',
                fontWeight: 700,
                cursor: 'pointer',
                boxShadow: '0 2px 10px rgba(56, 189, 248, 0.15)',
                transition: 'all 0.2s ease',
              }}
              title="Bật Chế Độ Rạp Phim Chìm Đắm (Không xao nhãng, tự cuộn, tùy chỉnh cỡ chữ)"
            >
              <span>🎬</span>
              <span>Đọc Chìm Đắm</span>
            </button>

            <Link to="/" className="hero-back-link">
              <i className="fa-solid fa-arrow-left" style={{ marginRight: '6px' }}></i>
              Xem tất cả các câu chuyện khác
            </Link>
          </div>
        </div>

        <div className="post-detail-layout">
          {/* Main Content Area */}
          <div>
            <article
              className={`post-main-content ${isCustomBg ? 'has-custom-atmosphere-bg' : ''} ${isLightCustomBg ? 'is-light-atmosphere-bg' : ''} atmosphere-theme-${postAtmosphere.theme || 'default'} ${postAtmosphere.particleEffect !== 'none' ? `has-particle-${postAtmosphere.particleEffect}` : ''}`}
              style={customArticleStyle}
            >
              {/* Particle Overlays Trực Quan */}
              {postAtmosphere.particleEffect === 'fog' && <div className="post-particle-fog-overlay" />}
              {postAtmosphere.particleEffect === 'rain' && <div className="post-particle-rain-overlay" />}
              {postAtmosphere.particleEffect === 'sparkles' && <div className="post-particle-sparkles-overlay" />}
              {postAtmosphere.particleEffect === 'heartbeat_pulse' && <div className="post-particle-pulse-border" />}
              {postAtmosphere.particleEffect === 'fireflies' && <div className="post-particle-fireflies-overlay" />}
              {/* Cảnh báo kiểm duyệt dành riêng cho bài nhạy cảm Chính Trị */}
              {post.isFlagged && (
                <div
                  className="post-admin-flag-alert"
                  style={{
                    background: '#fff1f2',
                    border: '2px solid #fecaca',
                    borderRadius: '12px',
                    padding: '14px 18px',
                    marginBottom: '20px',
                    color: '#991b1b',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <span style={{ fontSize: '1.6rem' }}>🛡️</span>
                      <div>
                        <strong style={{ fontSize: '0.95rem', color: '#b91c1c' }}>CẢNH BÁO KIỂM DUYỆT (ADMIN):</strong>
                        <p style={{ margin: '2px 0 0 0', fontSize: '0.85rem', color: '#7f1d1d' }}>
                          {post.flagReason || 'Bài viết chứa yếu tố nhạy cảm Chính Trị hoặc từ ngữ bị hạn chế.'}
                        </p>
                      </div>
                    </div>

                    {user?.role === 'admin' && (
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <button
                          type="button"
                          disabled={adminApproving}
                          onClick={handleAdminApprove}
                          style={{
                            background: '#ecfdf5',
                            border: '1px solid #10b981',
                            color: '#047857',
                            padding: '6px 14px',
                            borderRadius: '8px',
                            fontWeight: 700,
                            fontSize: '0.82rem',
                            cursor: 'pointer',
                          }}
                        >
                          {adminApproving ? '...' : '✓ Duyệt an toàn'}
                        </button>
                        <button
                          type="button"
                          disabled={adminDeleting}
                          onClick={handleAdminDelete}
                          style={{
                            background: 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)',
                            border: 'none',
                            color: '#ffffff',
                            padding: '6px 16px',
                            borderRadius: '8px',
                            fontWeight: 700,
                            fontSize: '0.82rem',
                            cursor: 'pointer',
                            boxShadow: '0 3px 8px rgba(220, 38, 38, 0.3)',
                          }}
                        >
                          {adminDeleting ? 'Đang xóa...' : '🚨 Xóa ngang vi phạm'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="post-header-badges-row" style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', flexWrap: 'wrap' }}>
                <Link
                  to={categoryData.slug ? `/?category=${categoryData.slug}` : '/'}
                  className="post-header-badge post-header-badge-category"
                  style={{
                    textDecoration: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                    maxWidth: '100%',
                    background: isDarkCustomBg
                      ? 'rgba(255, 255, 255, 0.22)'
                      : isLightCustomBg
                      ? 'rgba(255, 255, 255, 0.72)'
                      : 'rgba(13, 148, 136, 0.12)',
                    color: isDarkCustomBg
                      ? '#ffffff'
                      : isLightCustomBg
                      ? '#0f172a'
                      : 'var(--primary-hover)',
                    border: isDarkCustomBg
                      ? '1.5px solid rgba(255, 255, 255, 0.4)'
                      : isLightCustomBg
                      ? '1.5px solid rgba(15, 23, 42, 0.18)'
                      : '1px solid rgba(13, 148, 136, 0.25)',
                    padding: '4px 14px',
                    borderRadius: '999px',
                    fontWeight: 800,
                    fontSize: '0.82rem',
                    textShadow: isDarkCustomBg ? '0 1px 2px rgba(0,0,0,0.3)' : 'none',
                    boxShadow: isCustomBg ? '0 2px 8px rgba(0,0,0,0.12)' : 'none',
                    backdropFilter: isCustomBg ? 'blur(8px)' : 'none',
                  }}
                  title={`Thể loại: ${categoryData.name} (Xem các bài viết liên quan)`}
                >
                  <span style={{ fontSize: '1rem', flexShrink: 0 }}>{categoryData.icon}</span>
                  <span className="badge-text-ellipsis">{categoryData.name}</span>
                </Link>

                {/* Huy hiệu định dạng bài viết: photo / video */}
                {post.postType === 'photo' && (
                  <span
                    className="post-header-badge"
                    style={{
                      background: 'linear-gradient(135deg, #a855f7 0%, #ec4899 100%)',
                      color: '#ffffff',
                      padding: '4px 14px',
                      borderRadius: '999px',
                      fontWeight: 800,
                      fontSize: '0.8rem',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      boxShadow: '0 2px 8px rgba(168, 85, 247, 0.35)',
                    }}
                    title="Định dạng: Khoảnh khắc ảnh"
                  >
                    <span>📸</span>
                    <span>Khoảnh khắc ảnh</span>
                  </span>
                )}
                {post.postType === 'video' && (
                  <span
                    className="post-header-badge"
                    style={{
                      background: 'linear-gradient(135deg, #ef4444 0%, #f97316 100%)',
                      color: '#ffffff',
                      padding: '4px 14px',
                      borderRadius: '999px',
                      fontWeight: 800,
                      fontSize: '0.8rem',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      boxShadow: '0 2px 8px rgba(239, 68, 68, 0.35)',
                    }}
                    title="Định dạng: Video ngắn"
                  >
                    <span>🎬</span>
                    <span>Video ngắn</span>
                  </span>
                )}
                <span
                  className={`post-header-badge post-header-badge-visibility ${post.visibility === 'friends' ? 'is-friends' : 'is-public'} ${isCustomBg ? 'custom-atm-visibility-pill' : ''}`}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                    background: isDarkCustomBg
                      ? (post.visibility === 'friends' ? 'rgba(245, 158, 11, 0.25)' : 'rgba(255, 255, 255, 0.22)')
                      : isLightCustomBg
                      ? (post.visibility === 'friends' ? 'rgba(254, 243, 199, 0.9)' : 'rgba(255, 255, 255, 0.72)')
                      : undefined,
                    color: isDarkCustomBg
                      ? (post.visibility === 'friends' ? '#fef08a' : '#ffffff')
                      : isLightCustomBg
                      ? (post.visibility === 'friends' ? '#92400e' : '#0f172a')
                      : undefined,
                    border: isDarkCustomBg
                      ? (post.visibility === 'friends' ? '1.5px solid rgba(245, 158, 11, 0.5)' : '1.5px solid rgba(255, 255, 255, 0.4)')
                      : isLightCustomBg
                      ? (post.visibility === 'friends' ? '1.5px solid rgba(217, 119, 6, 0.45)' : '1.5px solid rgba(15, 23, 42, 0.18)')
                      : undefined,
                    padding: '4px 14px',
                    borderRadius: '999px',
                    fontWeight: 800,
                    fontSize: '0.8rem',
                    textShadow: isDarkCustomBg ? '0 1px 2px rgba(0,0,0,0.3)' : 'none',
                    backdropFilter: isCustomBg ? 'blur(8px)' : 'none',
                  }}
                  title={post.visibility === 'friends' ? 'Chế độ: Chỉ bạn bè mới xem được' : 'Chế độ: Công khai cho tất cả'}
                >
                  {post.visibility === 'friends' ? (
                    <>
                      <i className="fa-solid fa-user-group" style={{ flexShrink: 0 }}></i> <span>Chỉ bạn bè</span>
                    </>
                  ) : (
                    <>
                      <i className="fa-solid fa-globe" style={{ flexShrink: 0 }}></i> <span>Công khai</span>
                    </>
                  )}
                </span>
                {postAtmosphere.theme !== 'default' && (
                  <span
                    className="post-header-badge post-header-badge-atmosphere"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                      maxWidth: '100%',
                      padding: '4px 14px',
                      borderRadius: '999px',
                      fontSize: '0.8rem',
                      fontWeight: 800,
                      background: isDarkCustomBg
                        ? 'rgba(255, 255, 255, 0.22)'
                        : isLightCustomBg
                        ? 'rgba(255, 255, 255, 0.72)'
                        : `${themeMeta.accentColor}25`,
                      color: isDarkCustomBg
                        ? '#ffffff'
                        : isLightCustomBg
                        ? '#0f172a'
                        : themeMeta.accentColor,
                      border: isDarkCustomBg
                        ? '1.5px solid rgba(255, 255, 255, 0.4)'
                        : isLightCustomBg
                        ? '1.5px solid rgba(15, 23, 42, 0.18)'
                        : `1px solid ${themeMeta.accentColor}60`,
                      textShadow: isDarkCustomBg ? '0 1px 2px rgba(0,0,0,0.3)' : 'none',
                      backdropFilter: isCustomBg ? 'blur(8px)' : 'none',
                    }}
                  >
                    <span style={{ flexShrink: 0 }}>{themeMeta.icon}</span>
                    <span className="badge-text-ellipsis">Không gian: {themeMeta.badgeText}</span>
                  </span>
                )}
              </div>

              <h1
                className="post-full-title"
                style={
                  isCustomBg
                    ? {
                        color: isLightCustomBg ? (customArticleStyle.color || '#1e293b') : '#f8fafc',
                        textShadow: isLightCustomBg
                          ? '0 1px 1px rgba(255, 255, 255, 0.4)'
                          : '0 2px 10px rgba(0, 0, 0, 0.45)',
                      }
                    : undefined
                }
              >
                <IdleWeatherText>{post.title}</IdleWeatherText>
              </h1>

              <div className="post-author-bar">
                <div className="post-author-left">
                  <Link
                    to={authorProfileUrl}
                    className="post-author-avatar-link"
                    title={`Xem trang cá nhân của ${authorName}`}
                    onMouseEnter={() => scheduleAuthorProfilePrefetch(false)}
                    onMouseLeave={cancelAuthorProfilePrefetch}
                    onFocus={() => scheduleAuthorProfilePrefetch(true)}
                  >
                    <img
                      src={authorAvatar}
                      alt={authorName}
                      className={`post-author-avatar-lg frame-${authorFrame}`}
                    />
                  </Link>
                  <div className="post-author-details">
                    <div className="post-author-name-row">
                      <Link
                        to={authorProfileUrl}
                        className="post-author-name-link"
                        title={`Xem trang cá nhân của ${authorName}`}
                        onMouseEnter={() => scheduleAuthorProfilePrefetch(false)}
                        onMouseLeave={cancelAuthorProfilePrefetch}
                        onFocus={() => scheduleAuthorProfilePrefetch(true)}
                      >
                        <h4
                          className="post-author-name"
                          style={{
                            color: isDarkCustomBg ? '#ffffff' : isLightCustomBg ? (customArticleStyle.color || '#0f172a') : undefined,
                            textShadow: isDarkCustomBg ? '0 1px 4px rgba(0,0,0,0.5)' : undefined,
                          }}
                        >
                          {authorName}
                        </h4>
                      </Link>
                      {authorHonorBadge && (
                        <span
                          className="author-detail-honor-badge"
                          style={{
                            background: authorHonorBadge.bg,
                            color: authorHonorBadge.color,
                            border: `1px solid ${authorHonorBadge.border}`,
                            fontSize: '0.74rem',
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: '999px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            boxShadow: `0 0 10px ${authorHonorBadge.bg}`,
                          }}
                          title={`Chuỗi ${authorStreak} ngày giữ lửa: ${authorHonorBadge.desc}`}
                        >
                          <span>{authorHonorBadge.icon}</span>
                          <span>{authorHonorBadge.name}</span>
                          <span style={{ opacity: 0.85, fontSize: '0.68rem' }}>({authorStreak}d)</span>
                        </span>
                      )}
                      {isCurrentUserAuthor && <span className="author-self-badge">Tác giả</span>}
                    </div>
                    <div className="post-author-sub-row">
                      <span
                        className="post-author-job"
                        style={{
                          color: isDarkCustomBg ? 'rgba(255, 255, 255, 0.9)' : isLightCustomBg ? '#334155' : undefined,
                        }}
                      >
                        {authorJob}
                      </span>
                      {authorSocial && (authorSocial.facebook || authorSocial.instagram || authorSocial.tiktok || authorSocial.x || authorSocial.linkedin || authorSocial.github || authorSocial.website) && (
                        <div className="author-bar-social-mini">
                          {authorSocial.facebook && (
                            <a href={sanitizeSafeHref(authorSocial.facebook.startsWith('http') ? authorSocial.facebook : `https://${authorSocial.facebook}`)} target="_blank" rel="noopener noreferrer" title="Facebook" className="mini-social-icon">
                              <i className="fa-brands fa-facebook-f"></i>
                            </a>
                          )}
                          {authorSocial.instagram && (
                            <a href={sanitizeSafeHref(authorSocial.instagram.startsWith('http') ? authorSocial.instagram : `https://${authorSocial.instagram}`)} target="_blank" rel="noopener noreferrer" title="Instagram" className="mini-social-icon">
                              <i className="fa-brands fa-instagram"></i>
                            </a>
                          )}
                          {authorSocial.tiktok && (
                            <a href={sanitizeSafeHref(authorSocial.tiktok.startsWith('http') ? authorSocial.tiktok : `https://${authorSocial.tiktok}`)} target="_blank" rel="noopener noreferrer" title="TikTok" className="mini-social-icon">
                              <i className="fa-brands fa-tiktok"></i>
                            </a>
                          )}
                          {authorSocial.x && (
                            <a href={sanitizeSafeHref(authorSocial.x.startsWith('http') ? authorSocial.x : `https://${authorSocial.x}`)} target="_blank" rel="noopener noreferrer" title="X (Twitter)" className="mini-social-icon">
                              <i className="fa-brands fa-x-twitter"></i>
                            </a>
                          )}
                          {authorSocial.linkedin && (
                            <a href={sanitizeSafeHref(authorSocial.linkedin.startsWith('http') ? authorSocial.linkedin : `https://${authorSocial.linkedin}`)} target="_blank" rel="noopener noreferrer" title="LinkedIn" className="mini-social-icon">
                              <i className="fa-brands fa-linkedin-in"></i>
                            </a>
                          )}
                          {authorSocial.github && (
                            <a href={sanitizeSafeHref(authorSocial.github.startsWith('http') ? authorSocial.github : `https://${authorSocial.github}`)} target="_blank" rel="noopener noreferrer" title="GitHub" className="mini-social-icon">
                              <i className="fa-brands fa-github"></i>
                            </a>
                          )}
                          {authorSocial.website && (
                            <a href={sanitizeSafeHref(authorSocial.website.startsWith('http') ? authorSocial.website : `https://${authorSocial.website}`)} target="_blank" rel="noopener noreferrer" title="Website" className="mini-social-icon">
                              <i className="fa-solid fa-globe"></i>
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Cụm Thống Kê & Nút Hành Động Bên Phải (Tự động xuống dòng gọn gàng, chống tràn lề) */}
                <div
                  className="post-author-right-wrap"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    flexWrap: 'wrap',
                    justifyContent: 'flex-end',
                    maxWidth: '100%',
                  }}
                >
                  {/* Viên thuốc hiển thị Ngày & Lượt đọc */}
                  <div
                    className="post-stats-pill"
                    style={{
                      background: isDarkCustomBg
                        ? 'rgba(0, 0, 0, 0.35)'
                        : isLightCustomBg
                        ? 'rgba(255, 255, 255, 0.72)'
                        : undefined,
                      border: isDarkCustomBg
                        ? '1px solid rgba(255, 255, 255, 0.28)'
                        : isLightCustomBg
                        ? '1px solid rgba(15, 23, 42, 0.16)'
                        : undefined,
                      backdropFilter: isCustomBg ? 'blur(8px)' : undefined,
                      flexShrink: 0,
                    }}
                  >
                    <span
                      className="post-stat-item"
                      style={{
                        color: isDarkCustomBg ? '#ffffff' : isLightCustomBg ? '#0f172a' : undefined,
                        fontWeight: isCustomBg ? 700 : undefined,
                        textShadow: isDarkCustomBg ? '0 1px 2px rgba(0,0,0,0.4)' : undefined,
                      }}
                    >
                      <span>🗓️</span>
                      <span>{formatDate(post.createdAt)}</span>
                    </span>
                    <span
                      className="post-stat-item"
                      style={{
                        color: isDarkCustomBg ? '#ffffff' : isLightCustomBg ? '#0f172a' : undefined,
                        fontWeight: isCustomBg ? 700 : undefined,
                        textShadow: isDarkCustomBg ? '0 1px 2px rgba(0,0,0,0.4)' : undefined,
                      }}
                    >
                      <span>👁️</span>
                      <span>{post.views || 1} lượt đọc</span>
                    </span>
                    <span
                      className="post-stat-item"
                      style={{
                        color: isDarkCustomBg ? '#fef08a' : isLightCustomBg ? '#9a3412' : '#d97706',
                        fontWeight: 700,
                        textShadow: isDarkCustomBg ? '0 1px 2px rgba(0,0,0,0.4)' : undefined,
                      }}
                      title="Thời gian đọc ước tính"
                    >
                      <span>{readingTimeInfo.text}</span>
                    </span>
                  </div>

                  {/* Nhóm Các Nút Hành Động: Chia Sẻ, Sửa Bài, Kiểm Duyệt, Xóa Bài */}
                  <div
                    className="post-action-buttons-group"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      flexWrap: 'wrap',
                    }}
                  >
                    {/* Nút Chia sẻ Đa Năng */}
                    <button
                      type="button"
                      className="post-share-trigger-btn"
                      onClick={() => setIsShareOpen(true)}
                      title="Chia sẻ bài viết lên trang cá nhân hoặc mạng xã hội"
                      style={{
                        background: isDarkCustomBg
                          ? 'rgba(255, 255, 255, 0.22)'
                          : isLightCustomBg
                          ? 'rgba(255, 255, 255, 0.78)'
                          : 'rgba(13, 148, 136, 0.15)',
                        border: isDarkCustomBg
                          ? '1.5px solid rgba(255, 255, 255, 0.45)'
                          : isLightCustomBg
                          ? '1.5px solid rgba(15, 23, 42, 0.2)'
                          : '1px solid #0d9488',
                        color: isDarkCustomBg ? '#ffffff' : isLightCustomBg ? '#0f172a' : '#0d9488',
                        padding: '5px 12px',
                        borderRadius: '6px',
                        fontWeight: 800,
                        fontSize: '0.8rem',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        whiteSpace: 'nowrap',
                        flexShrink: 0,
                        textShadow: isDarkCustomBg ? '0 1px 2px rgba(0,0,0,0.4)' : undefined,
                        backdropFilter: isCustomBg ? 'blur(6px)' : undefined,
                      }}
                    >
                      💌 Chia sẻ
                    </button>

                    {/* Nút Chỉnh sửa (Tác giả hoặc Admin đã đăng nhập) */}
                    {canEdit && (
                      <button
                        type="button"
                        className="edit-post-trigger-btn"
                        onClick={() => setIsEditModalOpen(true)}
                        title="Chỉnh sửa bài viết này"
                      >
                        ✏️ Chỉnh sửa
                      </button>
                    )}

                    {/* Nút Xóa bài viết dành riêng cho chính chủ tác giả */}
                    {canAuthorDelete && (
                      <button
                        type="button"
                        disabled={isDeletingPost}
                        onClick={handleAuthorDelete}
                        className="author-delete-post-btn"
                        style={{
                          background: isDarkCustomBg ? 'rgba(239, 68, 68, 0.32)' : 'rgba(239, 68, 68, 0.12)',
                          color: isDarkCustomBg ? '#ffffff' : '#dc2626',
                          border: isDarkCustomBg ? '1px solid rgba(255, 255, 255, 0.45)' : '1px solid rgba(239, 68, 68, 0.35)',
                          padding: '5px 12px',
                          borderRadius: '6px',
                          fontWeight: 700,
                          fontSize: '0.8rem',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          whiteSpace: 'nowrap',
                          flexShrink: 0,
                          backdropFilter: isCustomBg ? 'blur(6px)' : undefined,
                          transition: 'all 0.2s ease',
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.background = '#ef4444';
                          e.currentTarget.style.color = '#ffffff';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.background = isDarkCustomBg ? 'rgba(239, 68, 68, 0.32)' : 'rgba(239, 68, 68, 0.12)';
                          e.currentTarget.style.color = isDarkCustomBg ? '#ffffff' : '#dc2626';
                        }}
                        title="Xóa vĩnh viễn bài tâm sự này của bạn"
                      >
                        {isDeletingPost ? 'Đang xóa...' : '🗑️ Xóa bài'}
                      </button>
                    )}

                    {/* Nút Kiểm duyệt dành cho Admin */}
                    {user?.role === 'admin' && (
                      <button
                        type="button"
                        className="admin-moderation-pill-btn"
                        onClick={() => setIsModerationOpen(true)}
                        title="Mở Bảng kiểm duyệt an toàn nội dung cộng đồng (Admin)"
                        style={{
                          background: 'rgba(59, 130, 246, 0.18)',
                          border: '1px solid #3b82f6',
                          color: '#60a5fa',
                          padding: '5px 12px',
                          borderRadius: '6px',
                          fontWeight: 700,
                          fontSize: '0.8rem',
                          cursor: 'pointer',
                          transition: 'all 0.2s',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          whiteSpace: 'nowrap',
                          flexShrink: 0,
                        }}
                      >
                        <span>🛡️ Kiểm duyệt</span>
                      </button>
                    )}

                    {/* Nút Xóa Ngang Dành Cho Admin (khi xem bài viết của thành viên khác) */}
                    {user?.role === 'admin' && !canEdit && !post.isFlagged && (
                      <button
                        type="button"
                        disabled={adminDeleting}
                        onClick={handleAdminDelete}
                        style={{
                          background: 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)',
                          color: '#ffffff',
                          border: 'none',
                          padding: '5px 12px',
                          borderRadius: '6px',
                          fontWeight: 700,
                          fontSize: '0.8rem',
                          cursor: 'pointer',
                          boxShadow: '0 2px 6px rgba(220, 38, 38, 0.25)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          whiteSpace: 'nowrap',
                          flexShrink: 0,
                        }}
                        title="Quyền Admin: Xóa ngang bài viết khỏi toàn hệ thống"
                      >
                        {adminDeleting ? 'Đang xóa...' : '🚨 Xóa ngang (Admin)'}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Media hiển thị: Video ngắn / Khoảnh khắc ảnh / Ảnh bìa bài viết */}
              {(() => {
                const postFormat = post.postType || post.type || 'article';
                const mediaItems = Array.isArray(post.mediaUrls) ? post.mediaUrls.filter(Boolean) : [];
                const rawPrimaryMedia =
                  postFormat === 'video'
                    ? (post.videoUrl || mediaItems[0] || post.coverImage || '')
                    : postFormat === 'photo'
                    ? (post.imageUrl || mediaItems[0] || post.coverImage || '')
                    : (post.coverImage || post.videoUrl || mediaItems[0] || '');

                const safePrimaryMedia = sanitizeSafeMediaUrl(
                  rawPrimaryMedia,
                  postFormat === 'photo' ? '/images/office-night.jpg' : '',
                  { allowRelative: true, allowDataImage: true, allowDataVideo: true }
                );
                const ytId = extractYouTubeId(safePrimaryMedia);

                if (ytId) {
                  return (
                    <div
                      style={{
                        position: 'relative',
                        paddingBottom: '56.25%',
                        height: 0,
                        overflow: 'hidden',
                        borderRadius: '16px',
                        marginBottom: '24px',
                        boxShadow: '0 8px 30px rgba(0,0,0,0.3)',
                        background: '#0f172a',
                      }}
                    >
                      <iframe
                        src={`https://www.youtube.com/embed/${ytId}`}
                        title={post.title}
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          width: '100%',
                          height: '100%',
                          border: 0,
                        }}
                      />
                    </div>
                  );
                }

                if (postFormat === 'video' || isVideoUrl(safePrimaryMedia)) {
                  if (!safePrimaryMedia) return null;
                  return (
                    <div style={{ borderRadius: '16px', overflow: 'hidden', marginBottom: '24px', background: '#000000' }}>
                      <SubtitledVideoPlayer
                        src={safePrimaryMedia}
                        subtitleVtt={post.subtitleVtt || ''}
                        controls
                        preload="metadata"
                        playsInline
                        style={{ width: '100%', maxHeight: '520px', display: 'block', objectFit: 'contain' }}
                        fallbackTitle="Video không khả dụng hoặc liên kết cũ đã hỏng"
                      />
                    </div>
                  );
                }

                if (postFormat === 'photo') {
                  return (
                    <div style={{ marginBottom: '24px' }}>
                      {mediaItems.length > 1 ? (
                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))',
                            gap: '12px',
                            borderRadius: '16px',
                            overflow: 'hidden',
                          }}
                        >
                          {mediaItems.map((rawMediaUrl, idx) => {
                            const safeItemUrl = sanitizeSafeMediaUrl(rawMediaUrl, '/images/office-night.jpg', {
                              allowRelative: true,
                              allowDataImage: true,
                              allowDataVideo: true,
                            });
                            if (isVideoUrl(safeItemUrl)) {
                              return (
                                <div key={idx} style={{ overflow: 'hidden', borderRadius: '12px', background: '#000000' }}>
                                  <video
                                    src={safeItemUrl}
                                    controls
                                    preload="metadata"
                                    playsInline
                                    style={{ width: '100%', height: '320px', objectFit: 'cover', display: 'block' }}
                                  />
                                </div>
                              );
                            }
                            return (
                              <a
                                key={idx}
                                href={safeItemUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Bấm để mở ảnh kích thước lớn"
                                style={{ display: 'block', overflow: 'hidden', borderRadius: '12px' }}
                              >
                                <img
                                  src={safeItemUrl}
                                  alt={`${post.title} - ${idx + 1}`}
                                  style={{ width: '100%', height: '320px', objectFit: 'cover', display: 'block', transition: 'transform 0.3s' }}
                                  onMouseEnter={(e) => (e.currentTarget.style.transform = 'scale(1.03)')}
                                  onMouseLeave={(e) => (e.currentTarget.style.transform = 'scale(1)')}
                                />
                              </a>
                            );
                          })}
                        </div>
                      ) : (
                        <img
                          src={safePrimaryMedia || '/images/office-night.jpg'}
                          alt={post.title}
                          className="post-featured-image"
                          style={{ borderRadius: '16px', maxHeight: '560px', objectFit: 'cover' }}
                          onError={(e) => {
                            if (!e.target.dataset.triedFallback) {
                              e.target.dataset.triedFallback = '1';
                              e.target.src = '/images/office-night.jpg';
                            }
                          }}
                        />
                      )}
                    </div>
                  );
                }

                if (!safePrimaryMedia) return null;
                return (
                  <img
                    src={safePrimaryMedia}
                    alt={post.title}
                    className="post-featured-image"
                    onError={(e) => {
                      if (!e.target.dataset.triedFallback) {
                        e.target.dataset.triedFallback = '1';
                        e.target.src = '/images/office-night.jpg';
                      }
                    }}
                  />
                );
              })()}

              {/* Thanh Điều Khiển Không Gian Cảm Xúc & Âm Thanh Đặc Trưng */}
              <PostAtmosphereSoundBar atmosphere={postAtmosphere} postTitle={post.title} />

              {/* Trình Đọc Bài Viết A.I (ẩn hoàn toàn đối với định dạng Video Ngắn) */}
              {(post.postType || post.type || 'article') !== 'video' && (
                <PostAudioPlayer post={post} />
              )}

              {/* 🎵 Thẻ Nhạc Cá Nhân Người Viết Đính Kèm (Spotify / SoundCloud / YouTube Music / Zing MP3) */}
              {post.personalMusic && post.personalMusic.url && post.personalMusic.enabled !== false && (
                <div style={{ marginBottom: '1.75rem' }}>
                  <UserPersonalMusicCard
                    musicData={post.personalMusic}
                    authorName={authorName}
                  />
                </div>
              )}

              {/* Body: Nếu là chế độ bạn bè và chưa kết bạn, khóa nội dung an toàn */}
              {canViewFull ? (
                <div
                  className="post-body"
                  dangerouslySetInnerHTML={{ __html: formatPostContent(post.content) }}
                />
              ) : (
                <div className="friends-only-lock-card">
                  <span className="friends-lock-icon">🔒</span>
                  <h3 className="friends-lock-title">Nội dung chỉ dành riêng cho Bạn Bè</h3>
                  <p className="friends-lock-desc">
                    Tác giả <strong>{authorName}</strong> đã cài đặt bài viết này ở chế độ <strong>"Chỉ bạn bè"</strong>. Hãy kết bạn với {authorName} để mở khóa toàn bộ câu chuyện và cùng nhau chia sẻ nhé!
                  </p>
                  {post.summary && (
                    <div className="friends-lock-summary-box">
                      <strong>Tóm tắt cảm xúc:</strong>
                      <p>"{post.summary}"</p>
                    </div>
                  )}
                  {user ? (
                    <button
                      type="button"
                      className="friends-lock-action-btn"
                      onClick={async () => {
                        const targetId = post.user?._id || post.user;
                        if (targetId) {
                          await handleAddFriend(targetId);
                          alert(`Đã kết bạn với ${authorName}! Bạn có thể đọc bài ngay.`);
                          window.dispatchEvent(new Event('post_updated'));
                        }
                      }}
                    >
                      🤝 Kết bạn với {authorName} để mở khóa nội dung
                    </button>
                  ) : (
                    <p style={{ fontSize: '0.82rem', color: '#94a3b8', marginTop: '10px' }}>
                      (Vui lòng đăng nhập để kết bạn và đọc bài viết này)
                    </p>
                  )}
                </div>
              )}

              {/* Tags (Hashtags hoạt động - bấm vào để lọc bài liên quan) */}
              {post.tags && post.tags.length > 0 && (
                <div className="post-tags-row">
                  <span style={{ fontWeight: 600, fontSize: '0.85rem' }}>Chủ đề:</span>
                  {post.tags.map((tag, idx) => (
                    <Link
                      key={idx}
                      to={`/?tag=${encodeURIComponent(tag.replace(/^#/, ''))}`}
                      className="post-tag clickable-tag"
                      title={`Bấm để xem các câu chuyện về #${tag}`}
                    >
                      #{tag.replace(/^#/, '')}
                    </Link>
                  ))}
                </div>
              )}

              {/* Bày tỏ cảm xúc (Facebook-style Reactions) & Chia sẻ */}
              <PostReactionsBar
                post={post}
                onPostUpdated={(updated) => {
                  setPost(updated);
                  if (updated.cheersCount !== undefined) setCheers(updated.cheersCount);
                }}
              />

              {/* 🔗 Cụm nút Chia Sẻ Nhanh & Sao Chép Liên Kết cuối bài */}
              <div className="post-bottom-share-bar">
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="post-quick-share-btn"
                  title="Sao chép liên kết chia sẻ câu chuyện"
                >
                  <i className="fa-solid fa-link"></i>
                  <span>Sao chép liên kết</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playClickSound();
                    setIsShareOpen(true);
                  }}
                  className="post-quick-share-btn secondary"
                  title="Mở bảng chia sẻ đa kênh"
                >
                  <i className="fa-solid fa-share-nodes"></i>
                  <span>Chia sẻ bài viết</span>
                </button>
              </div>
            </article>

            {/* 🕯️ Nến Thắp Bình Yên (Gửi Lời Chúc Thầm Lặng) */}
            <PeaceCandleBox
              postId={post._id || post.slug}
              authorName={authorName}
            />

            {/* 💌 Hộp Thư Sưởi Ấm Tâm Hồn (Gửi Cái Ôm & Tách Trà Ẩn Danh) */}
            <AnonymousWarmthBox
              postId={post._id || post.slug}
              authorName={authorName}
            />

            {/* Social Comment & Encouragement Section */}
            <CommentSection
              postId={post._id}
              postAuthorName={authorName}
              allowComments={post.allowComments !== false}
              isAuthor={canEdit || user?.role === 'admin'}
              onToggleAllowComments={handleToggleAllowComments}
            />
          </div>

          {/* Sidebar */}
          <aside className="sidebar">
            {/* Widget: Tác giả */}
            <div className="sidebar-widget">
              <h3 className="widget-title">Người Chia Sẻ</h3>
              <Link
                to={authorProfileUrl}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '14px',
                  marginBottom: '14px',
                  textDecoration: 'none',
                  minWidth: 0,
                  maxWidth: '100%',
                }}
                title={`Bấm để xem trang cá nhân của ${authorName}`}
                onMouseEnter={() => scheduleAuthorProfilePrefetch(false)}
                onMouseLeave={cancelAuthorProfilePrefetch}
                onFocus={() => scheduleAuthorProfilePrefetch(true)}
              >
                <img
                  src={authorAvatar}
                  alt={authorName}
                  className={`frame-${authorFrame}`}
                  style={{ width: '64px', height: '64px', minWidth: '64px', maxWidth: '64px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }}
                />
                <div style={{ flex: 1, minWidth: 0, maxWidth: '100%' }}>
                  <h4 className="post-sidebar-author-name">{authorName}</h4>
                  <span
                    style={{
                      display: 'block',
                      fontSize: '0.82rem',
                      color: 'var(--primary-color)',
                      fontWeight: 600,
                      overflowWrap: 'break-word',
                      wordBreak: 'break-word',
                    }}
                  >
                    {authorJob}
                  </span>
                </div>
              </Link>
              <p
                style={{
                  fontSize: '0.88rem',
                  color: 'var(--text-muted)',
                  lineHeight: '1.6',
                  overflowWrap: 'break-word',
                  wordBreak: 'break-word',
                  maxWidth: '100%',
                }}
              >
                {authorBio}
              </p>
              <Link
                to={authorProfileUrl}
                style={{
                  display: 'inline-block',
                  marginTop: '10px',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  color: 'var(--primary-color)',
                  textDecoration: 'none',
                  maxWidth: '100%',
                  overflowWrap: 'break-word',
                  wordBreak: 'break-word',
                }}
                onMouseEnter={() => scheduleAuthorProfilePrefetch(false)}
                onMouseLeave={cancelAuthorProfilePrefetch}
                onFocus={() => scheduleAuthorProfilePrefetch(true)}
              >
                👤 Xem trang cá nhân & bài viết &rarr;
              </Link>

              {/* Các liên kết Mạng xã hội của tác giả */}
              {authorSocial && (authorSocial.facebook || authorSocial.instagram || authorSocial.tiktok || authorSocial.x || authorSocial.linkedin || authorSocial.github || authorSocial.website) && (
                <div className="author-social-links-box">
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px', display: 'block', marginBottom: '8px' }}>
                    Kết Nối Mạng Xã Hội
                  </span>
                  <div className="social-badges-flex">
                    {authorSocial.facebook && (
                      <a
                        href={authorSocial.facebook.startsWith('http') ? authorSocial.facebook : `https://${authorSocial.facebook}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="social-badge-btn fb"
                        title="Facebook của tác giả"
                      >
                        📘 Facebook
                      </a>
                    )}
                    {authorSocial.instagram && (
                      <a
                        href={authorSocial.instagram.startsWith('http') ? authorSocial.instagram : `https://${authorSocial.instagram}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="social-badge-btn insta"
                        title="Instagram của tác giả"
                      >
                        📸 Instagram
                      </a>
                    )}
                    {authorSocial.tiktok && (
                      <a
                        href={authorSocial.tiktok.startsWith('http') ? authorSocial.tiktok : `https://${authorSocial.tiktok}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="social-badge-btn tiktok"
                        title="TikTok của tác giả"
                      >
                        🎵 TikTok
                      </a>
                    )}
                    {authorSocial.x && (
                      <a
                        href={authorSocial.x.startsWith('http') ? authorSocial.x : `https://${authorSocial.x}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="social-badge-btn x-twitter"
                        title="X (Twitter) của tác giả"
                      >
                        𝕏 Twitter
                      </a>
                    )}
                    {authorSocial.linkedin && (
                      <a
                        href={authorSocial.linkedin.startsWith('http') ? authorSocial.linkedin : `https://${authorSocial.linkedin}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="social-badge-btn linkedin"
                        title="LinkedIn của tác giả"
                      >
                        💼 LinkedIn
                      </a>
                    )}
                    {authorSocial.github && (
                      <a
                        href={authorSocial.github.startsWith('http') ? authorSocial.github : `https://${authorSocial.github}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="social-badge-btn github"
                        title="GitHub của tác giả"
                      >
                        🐱 GitHub
                      </a>
                    )}
                    {authorSocial.website && (
                      <a
                        href={authorSocial.website.startsWith('http') ? authorSocial.website : `https://${authorSocial.website}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="social-badge-btn web"
                        title="Website cá nhân của tác giả"
                      >
                        🌐 Website
                      </a>
                    )}
                  </div>
                </div>
              )}

              {user && !isCurrentUserAuthor && (
                <div className="author-actions-bar">
                  <button
                    type="button"
                    className="author-chat-btn"
                    onClick={() => {
                      const target = post.user?._id
                        ? post.user
                        : { _id: post.user || 'author', name: authorName, avatar: authorAvatar, jobTitle: authorJob };
                      openChatWithUser(target);
                    }}
                    title={`Nhắn tin trực tiếp với ${authorName}`}
                  >
                    ✉️ Nhắn tin
                  </button>
                  {friendsList.some((f) => f._id === (post.user?._id || post.user) || f.name === authorName) ? (
                    <span className="author-friend-badge">✓ Bạn bè</span>
                  ) : (
                    <button
                      type="button"
                      className="author-friend-btn"
                      onClick={async () => {
                        const targetId = post.user?._id || post.user;
                        if (targetId) {
                          await handleAddFriend(targetId);
                          alert(`Đã kết bạn với ${authorName}! Tên đã lưu vào danh bạ.`);
                        }
                      }}
                      title={`Kết bạn với ${authorName}`}
                    >
                      🤝 Kết bạn
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Widget: Tâm sự khác */}
            <div className="sidebar-widget">
              <h3 className="widget-title">Tâm Sự Khác</h3>
              <div className="recent-posts-list">
                {recentPosts.map((rPost) => {
                  const rFormat = rPost.postType || rPost.type || 'article';
                  const rFirstMedia =
                    Array.isArray(rPost.mediaUrls) && rPost.mediaUrls[0]
                      ? String(rPost.mediaUrls[0]).trim()
                      : '';
                  const rRawThumb =
                    rFormat === 'video'
                      ? (rPost.videoUrl || rFirstMedia || rPost.coverImage || '')
                      : (rPost.imageUrl || rPost.coverImage || rFirstMedia || rPost.videoUrl || '');
                  const rSafeThumb = sanitizeSafeMediaUrl(rRawThumb, '/images/sun.jpg', {
                    allowRelative: true,
                    allowDataImage: true,
                    allowDataVideo: true,
                  });
                  const rYtId = extractYouTubeId(rSafeThumb);
                  const rIsVideo =
                    !rYtId &&
                    isVideoUrl(rSafeThumb, rFormat === 'video' ? 'video' : '') &&
                    !rSafeThumb.endsWith('/images/sun.jpg') &&
                    !failedRecentVideoIds[String(rPost._id)];

                  return (
                    <div key={rPost._id} className="recent-post-item">
                      {rIsVideo ? (
                        <video
                          src={rSafeThumb}
                          muted
                          playsInline
                          preload="metadata"
                          className="recent-post-thumb"
                          style={{ background: '#0f172a' }}
                          onError={() =>
                            setFailedRecentVideoIds((prev) => ({ ...prev, [String(rPost._id)]: true }))
                          }
                        />
                      ) : (
                        <img
                          src={
                            rYtId
                              ? `https://img.youtube.com/vi/${rYtId}/hqdefault.jpg`
                              : rSafeThumb || '/images/sun.jpg'
                          }
                          alt={rPost.title}
                          className="recent-post-thumb"
                          onError={(e) => {
                            if (!e.target.dataset.triedFallback) {
                              e.target.dataset.triedFallback = '1';
                              e.target.src = '/images/sun.jpg';
                            }
                          }}
                        />
                      )}
                      <div className="recent-post-info">
                        <Link to={`/post/${rPost.slug}`} className="recent-post-title">
                          {rPost.title}
                        </Link>
                        <span className="recent-post-meta">
                          💪 {rPost.cheersCount || 0} động viên
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </aside>
        </div>
      </div>

      {/* Popup chỉnh sửa bài viết (Dành riêng cho chính chủ tác giả) */}
      {isEditModalOpen && (
        <EditPostModal
          isOpen={isEditModalOpen}
          onClose={() => setIsEditModalOpen(false)}
          post={post}
          onPostUpdated={handlePostUpdated}
        />
      )}

      {/* Modal Chia Sẻ Bài Viết (Cá nhân & Mạng xã hội) */}
      <SharePostModal
        isOpen={isShareOpen}
        onClose={() => setIsShareOpen(false)}
        post={post}
        onShareSuccess={() => {
          setPost((prev) => prev ? { ...prev, sharesCount: (prev.sharesCount || 0) + 1 } : prev);
        }}
      />

      {/* Bảng kiểm duyệt nội dung cộng đồng (Admin) */}
      {user?.role === 'admin' && isModerationOpen && (
        <AdminModerationModal
          isOpen={isModerationOpen}
          onClose={() => setIsModerationOpen(false)}
          onPostDeleted={(deletedId) => {
            if (deletedId === post._id || deletedId === post.slug) {
              navigate('/', { replace: true });
            }
          }}
        />
      )}

      {/* Chế Độ Đọc Chìm Đắm Rạp Phim (Cinema Mode) */}
      {isCinemaMode && (
        <CinemaReadingOverlay
          post={post}
          atmosphere={postAtmosphere}
          onClose={() => setIsCinemaMode(false)}
        />
      )}
    </div>
  );
};
