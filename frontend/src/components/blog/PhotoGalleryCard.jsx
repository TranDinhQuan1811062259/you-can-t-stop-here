import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { prefetchPostBySlug } from '../../services/postService';
import { prefetchUserProfile } from '../../services/authService';
import { sanitizeSafeMediaUrl, isVideoUrl } from '../../utils/safe-url';

const DEFAULT_EMPTY_AVATAR =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%2394a3b8'%3E%3Cpath fill-rule='evenodd' d='M12 2.25c-5.385 0-9.75 4.365-9.75 9.75s4.365 9.75 9.75 9.75 9.75-4.365 9.75-9.75S17.385 2.25 12 2.25zM12 7.5a3 3 0 100 6 3 3 0 000-6zm-6.75 10.5a7.48 7.48 0 0113.5 0 8.22 8.22 0 01-13.5 0z' clip-rule='evenodd'/%3E%3C/svg%3E";

export const PhotoGalleryCard = ({ post, index = 0 }) => {
  const { user } = useAuth();
  const [imgFailed, setImgFailed] = useState(false);
  const prefetchTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (prefetchTimerRef.current) {
        clearTimeout(prefetchTimerRef.current);
      }
    };
  }, []);

  if (!post) return null;

  const isCurrentUserAuthor = Boolean(
    user &&
      post.user &&
      String(post.user._id || post.user) === String(user._id)
  );
  const rawAuthor = post?.user?.name || post?.author || (isCurrentUserAuthor ? user.name : '') || 'Thành viên cộng đồng';
  const authorName = String(rawAuthor).trim();
  const rawAvatar = post?.authorAvatar || post?.user?.avatar || (isCurrentUserAuthor ? user?.avatar : '');
  const authorAvatar = sanitizeSafeMediaUrl(rawAvatar, DEFAULT_EMPTY_AVATAR, {
    allowRelative: true,
    allowDataImage: true,
  });

  const mediaList = Array.isArray(post.mediaUrls) ? post.mediaUrls.filter(Boolean) : [];
  const rawPhoto = post.imageUrl || mediaList[0] || post.coverImage || '/images/office-night.jpg';
  const photoUrl = imgFailed
    ? '/images/office-night.jpg'
    : sanitizeSafeMediaUrl(rawPhoto, '/images/office-night.jpg', {
        allowRelative: true,
        allowDataImage: true,
        allowDataVideo: true,
      });
  const photoIsVideo = !imgFailed && isVideoUrl(photoUrl);

  const photoCount = mediaList.length > 0 ? mediaList.length : 1;
  const captionText = (post.caption || post.content || post.summary || post.title || '').trim();
  const reactionsTotal = post.reactionCounts?.total || post.cheersCount || 0;
  const viewsTotal = post.views || 1;
  const authorId = post.user?._id || post.user;

  const handleMouseEnter = () => {
    if (!post.slug) return;
    if (prefetchTimerRef.current) clearTimeout(prefetchTimerRef.current);
    prefetchTimerRef.current = setTimeout(() => {
      prefetchPostBySlug(post.slug);
      if (authorId) prefetchUserProfile(authorId);
    }, 120);
  };

  const handleMouseLeave = () => {
    if (prefetchTimerRef.current) {
      clearTimeout(prefetchTimerRef.current);
      prefetchTimerRef.current = null;
    }
  };

  return (
    <article
      className="gallery-photo-card post-stagger-item"
      style={{ '--stagger-index': Math.min(index, 5) }}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <Link
        to={`/post/${post.slug}`}
        className="gallery-photo-link"
        title={captionText || post.title}
      >
        {photoIsVideo ? (
          <video
            src={photoUrl}
            muted
            playsInline
            preload="metadata"
            className="gallery-photo-img"
            onError={() => {
              if (!imgFailed) setImgFailed(true);
            }}
          />
        ) : (
          <img
            src={photoUrl}
            alt={post.title || 'Khoảnh khắc ảnh'}
            className="gallery-photo-img"
            loading="lazy"
            onError={() => {
              if (!imgFailed) setImgFailed(true);
            }}
          />
        )}

        <div className="gallery-photo-top-badges">
          {post.category?.name && (
            <span className="gallery-category-chip">
              <span>{post.category.icon || '📸'}</span>
              <span>{post.category.name}</span>
            </span>
          )}
          {photoCount > 1 && (
            <span className="gallery-count-chip">+{photoCount - 1} ảnh</span>
          )}
        </div>

        <div className="gallery-photo-overlay">
          {captionText && (
            <p className="gallery-photo-caption">{captionText}</p>
          )}

          <div className="gallery-photo-meta-row">
            <div className="gallery-photo-author">
              <img src={authorAvatar} alt={authorName} className="gallery-photo-avatar" />
              <span className="gallery-photo-author-name">{authorName}</span>
            </div>

            <div className="gallery-photo-stats">
              {post.showReactionCount !== false && (
                <span>
                  <i className="fa-solid fa-heart" aria-hidden="true"></i> {reactionsTotal}
                </span>
              )}
              <span>
                <i className="fa-regular fa-eye" aria-hidden="true"></i> {viewsTotal}
              </span>
            </div>
          </div>

          <span className="gallery-hover-cta">Xem khoảnh khắc &rarr;</span>
        </div>
      </Link>
    </article>
  );
};
