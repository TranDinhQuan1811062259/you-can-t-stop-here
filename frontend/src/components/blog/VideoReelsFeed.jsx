import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { postService } from '../../services/postService';
import { extractYouTubeId } from '../../utils/contentFormatter';
import { sanitizeSafeMediaUrl } from '../../utils/safe-url';
import { playClickSound } from '../../utils/soundEffects';
import { SharePostModal } from './SharePostModal';
import { SubtitledVideoPlayer } from './SubtitledVideoPlayer';

const DEFAULT_EMPTY_AVATAR =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%2394a3b8'%3E%3Cpath fill-rule='evenodd' d='M12 2.25c-5.385 0-9.75 4.365-9.75 9.75s4.365 9.75 9.75 9.75 9.75-4.365 9.75-9.75S17.385 2.25 12 2.25zM12 7.5a3 3 0 100 6 3 3 0 000-6zm-6.75 10.5a7.48 7.48 0 0113.5 0 8.22 8.22 0 01-13.5 0z' clip-rule='evenodd'/%3E%3C/svg%3E";

const ReelSlide = ({ post, index, scrollRootRef }) => {
  const { user, isAuthenticated, openLoginModal } = useAuth();
  const slideRef = useRef(null);
  const videoRef = useRef(null);

  const checkUserLoved = () => {
    if (!user || !Array.isArray(post?.reactions)) return false;
    return post.reactions.some(
      (r) =>
        ((r.user && String(r.user._id || r.user) === String(user._id)) ||
          (r.userName && user.name && r.userName === user.name)) &&
        Array.isArray(r.types) &&
        r.types.includes('love')
    );
  };

  const [isLoved, setIsLoved] = useState(checkUserLoved);
  const [likesCount, setLikesCount] = useState(
    post?.reactionCounts?.total ?? post?.cheersCount ?? 0
  );
  const [sharesCount, setSharesCount] = useState(
    post?.sharesCount || post?.repostCount || 0
  );
  const [reacting, setReacting] = useState(false);
  const [isShareOpen, setIsShareOpen] = useState(false);

  useEffect(() => {
    setIsLoved(checkUserLoved());
    setLikesCount(post?.reactionCounts?.total ?? post?.cheersCount ?? 0);
    setSharesCount(post?.sharesCount || post?.repostCount || 0);
  }, [post?._id, post?.cheersCount, post?.sharesCount]);

  // Tự động tạm dừng video khi lướt ra khỏi khung nhìn hoặc khi unmount
  useEffect(() => {
    const slideEl = slideRef.current;
    const videoEl = videoRef.current;
    if (!slideEl || !videoEl || typeof IntersectionObserver === 'undefined') {
      return () => {
        if (videoEl) {
          try {
            videoEl.pause();
          } catch (_) {}
        }
      };
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting && !videoEl.paused) {
            try {
              videoEl.pause();
            } catch (_) {}
          }
        });
      },
      {
        root: scrollRootRef?.current || null,
        threshold: 0.45,
      }
    );

    observer.observe(slideEl);
    return () => {
      observer.disconnect();
      try {
        videoEl.pause();
      } catch (_) {}
    };
  }, [scrollRootRef]);

  if (!post) return null;

  const rawMediaFirst =
    Array.isArray(post.mediaUrls) && post.mediaUrls[0]
      ? String(post.mediaUrls[0]).trim()
      : '';
  const safeVideoUrl = sanitizeSafeMediaUrl(
    post.videoUrl || rawMediaFirst || post.coverImage || '',
    '',
    { allowRelative: true, allowDataImage: false }
  );
  const ytVideoId = extractYouTubeId(safeVideoUrl);
  const isDirectVideo =
    Boolean(safeVideoUrl) &&
    !ytVideoId &&
    !safeVideoUrl.endsWith('/images/sun.jpg');

  const isCurrentUserAuthor = Boolean(
    user && post.user && String(post.user._id || post.user) === String(user._id)
  );
  const authorName = String(
    post?.user?.name ||
      post?.author ||
      (isCurrentUserAuthor ? user?.name : '') ||
      'Thành viên cộng đồng'
  ).trim();
  const rawAvatar =
    post?.authorAvatar ||
    post?.user?.avatar ||
    (isCurrentUserAuthor ? user?.avatar : '');
  const authorAvatar = sanitizeSafeMediaUrl(rawAvatar, DEFAULT_EMPTY_AVATAR, {
    allowRelative: true,
    allowDataImage: true,
  });
  const authorProfileLink = `/profile/${post.user?._id || post.user || encodeURIComponent(authorName)}`;
  const captionText = (post.caption || post.content || post.summary || '').trim();
  const postKey = post._id || post.slug;

  const handleToggleLike = async () => {
    if (playClickSound) playClickSound();
    if (!isAuthenticated) {
      openLoginModal('login');
      return;
    }
    if (reacting || !postKey) return;

    const prevLoved = isLoved;
    const prevCount = likesCount;
    setIsLoved(!prevLoved);
    setLikesCount(Math.max(0, prevCount + (prevLoved ? -1 : 1)));
    setReacting(true);

    try {
      const res = await postService.reactPost(postKey, 'love');
      if (res?.data?.reactionCounts) {
        setLikesCount(res.data.reactionCounts.total ?? res.data.cheersCount ?? prevCount);
      }
      if (Array.isArray(res?.data?.myReactions)) {
        setIsLoved(res.data.myReactions.includes('love'));
      }
    } catch (_) {
      setIsLoved(prevLoved);
      setLikesCount(prevCount);
    } finally {
      setReacting(false);
    }
  };

  return (
    <article
      ref={slideRef}
      className="reel-snap-slide post-stagger-item"
      style={{ '--stagger-index': Math.min(index, 5) }}
    >
      <div className="reel-player-column">
        <div className="reel-video-stage">
          {ytVideoId ? (
            <iframe
              src={`https://www.youtube.com/embed/${ytVideoId}?rel=0&playsinline=1`}
              title={post.title || 'Video ngắn'}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              className="reel-iframe-media"
            />
          ) : isDirectVideo ? (
            <SubtitledVideoPlayer
              videoRef={videoRef}
              src={safeVideoUrl}
              subtitleVtt={post.subtitleVtt || ''}
              controls
              playsInline
              loop
              preload="metadata"
              className="reel-native-video"
              fallbackTitle="Không thể phát trực tiếp định dạng video này"
              fallbackLinkTo={`/post/${post.slug}`}
              isReelMode
            />
          ) : (
            <div className="reel-fallback-poster">
              <span aria-hidden="true" style={{ fontSize: '2.4rem' }}>🎬</span>
              <p>Không thể phát trực tiếp định dạng video này</p>
              <Link to={`/post/${post.slug}`} className="reel-fallback-link">
                Mở chi tiết bài đăng &rarr;
              </Link>
            </div>
          )}

          {/* Thanh thông tin tác giả trên góc */}
          <div className="reel-top-overlay">
            <Link to={authorProfileLink} className="reel-author-pill">
              <img src={authorAvatar} alt={authorName} className="reel-author-avatar" />
              <span className="reel-author-name">{authorName}</span>
            </Link>
            {post.category?.name && (
              <span className="reel-cat-pill">
                <span>{post.category.icon || '🎬'}</span>
                <span>{post.category.name}</span>
              </span>
            )}
          </div>

          {/* Caption góc dưới */}
          <div className="reel-bottom-overlay">
            <Link to={`/post/${post.slug}`} className="reel-title-link">
              <h3 className="reel-title">{post.title}</h3>
            </Link>
            {captionText && <p className="reel-caption">{captionText}</p>}
            <div className="reel-meta-line">
              <span>
                <i className="fa-regular fa-eye" aria-hidden="true"></i> {post.views || 1} lượt xem
              </span>
              <Link to={`/post/${post.slug}`} className="reel-detail-inline-link">
                Xem đầy đủ &rarr;
              </Link>
            </div>
          </div>
        </div>
      </div>

      {/* Thanh nút hành động dọc bên hông */}
      <div className="reel-actions-rail" aria-label="Tương tác video">
        <button
          type="button"
          className={`reel-action-btn ${isLoved ? 'is-loved' : ''}`}
          onClick={handleToggleLike}
          disabled={reacting}
          aria-pressed={isLoved}
          title={isAuthenticated ? 'Thích video này' : 'Đăng nhập để thích video'}
        >
          <span className="reel-action-circle">
            <i className={isLoved ? 'fa-solid fa-heart' : 'fa-regular fa-heart'} aria-hidden="true"></i>
          </span>
          <span className="reel-action-count">
            {post.showReactionCount !== false ? likesCount : 'Ẩn'}
          </span>
        </button>

        <Link
          to={`/post/${post.slug}#comments`}
          className="reel-action-btn"
          title={post.allowComments === false ? 'Tác giả đã tắt bình luận' : 'Xem & viết bình luận'}
          onClick={() => {
            if (playClickSound) playClickSound();
          }}
        >
          <span className="reel-action-circle">
            <i className="fa-regular fa-comment-dots" aria-hidden="true"></i>
          </span>
          <span className="reel-action-count">
            {post.allowComments === false ? 'Khóa' : 'Bình luận'}
          </span>
        </Link>

        <button
          type="button"
          className="reel-action-btn"
          onClick={() => {
            if (playClickSound) playClickSound();
            setIsShareOpen(true);
          }}
          title="Chia sẻ thước phim này"
        >
          <span className="reel-action-circle">
            <i className="fa-regular fa-paper-plane" aria-hidden="true"></i>
          </span>
          <span className="reel-action-count">{sharesCount > 0 ? sharesCount : 'Chia sẻ'}</span>
        </button>

        <Link
          to={`/post/${post.slug}`}
          className="reel-action-btn"
          title="Mở trang chi tiết bài đăng"
        >
          <span className="reel-action-circle">
            <i className="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i>
          </span>
          <span className="reel-action-count">Chi tiết</span>
        </Link>
      </div>

      <SharePostModal
        isOpen={isShareOpen}
        onClose={() => setIsShareOpen(false)}
        post={post}
        onShareSuccess={() => setSharesCount((prev) => prev + 1)}
      />
    </article>
  );
};

export const VideoReelsFeed = ({ posts = [] }) => {
  const viewportRef = useRef(null);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    setActiveIndex(0);
    if (viewportRef.current) {
      viewportRef.current.scrollTop = 0;
    }
  }, [posts.length]);

  const handleViewportScroll = () => {
    const el = viewportRef.current;
    if (!el || !el.clientHeight) return;
    const nextIdx = Math.round(el.scrollTop / el.clientHeight);
    const bounded = Math.max(0, Math.min(posts.length - 1, nextIdx));
    if (bounded !== activeIndex) {
      setActiveIndex(bounded);
    }
  };

  const scrollToIndex = (targetIndex) => {
    const el = viewportRef.current;
    if (!el) return;
    const bounded = Math.max(0, Math.min(posts.length - 1, targetIndex));
    if (playClickSound) playClickSound();
    el.scrollTo({
      top: bounded * el.clientHeight,
      behavior: 'smooth',
    });
    setActiveIndex(bounded);
  };

  if (!posts || posts.length === 0) return null;

  return (
    <div className="reels-feed-section">
      {posts.length > 1 && (
        <div className="reels-nav-strip">
          <span className="reels-counter-badge">
            🎬 Reels {activeIndex + 1} / {posts.length}
          </span>
          <div className="reels-nav-arrows">
            <button
              type="button"
              className="reels-nav-btn"
              disabled={activeIndex <= 0}
              onClick={() => scrollToIndex(activeIndex - 1)}
              aria-label="Video trước"
            >
              &uarr; Trước
            </button>
            <button
              type="button"
              className="reels-nav-btn"
              disabled={activeIndex >= posts.length - 1}
              onClick={() => scrollToIndex(activeIndex + 1)}
              aria-label="Video tiếp theo"
            >
              Tiếp &darr;
            </button>
          </div>
        </div>
      )}

      <div
        ref={viewportRef}
        className="reels-scroll-viewport"
        onScroll={handleViewportScroll}
      >
        {posts.map((post, idx) => (
          <ReelSlide
            key={post._id || post.slug || idx}
            post={post}
            index={idx}
            scrollRootRef={viewportRef}
          />
        ))}
      </div>
    </div>
  );
};
