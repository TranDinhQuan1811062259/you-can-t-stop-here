import React from 'react';
import { PostCard } from './PostCard';
import { PhotoGalleryCard } from './PhotoGalleryCard';
import { VideoReelsFeed } from './VideoReelsFeed';

export const PostList = ({ posts = [], maxPosts = 6, layout = 'default' }) => {
  if (!posts || posts.length === 0) {
    return (
      <div className="empty-state">
        <h3>Chưa có bài viết nào trong danh mục này.</h3>
        <p>Vui lòng quay lại sau hoặc chọn danh mục khác!</p>
      </div>
    );
  }

  const displayPosts = maxPosts ? posts.slice(0, maxPosts) : posts;

  if (layout === 'photo') {
    return (
      <div className="posts-gallery-grid posts-content-reveal">
        {displayPosts.map((post, index) => (
          <PhotoGalleryCard
            key={post._id || post.slug || index}
            post={post}
            index={index}
          />
        ))}
      </div>
    );
  }

  if (layout === 'video') {
    return (
      <div className="posts-content-reveal">
        <VideoReelsFeed posts={displayPosts} />
      </div>
    );
  }

  return (
    <div className="posts-grid posts-content-reveal">
      {displayPosts.map((post, index) => (
        <div
          key={post._id || post.slug || index}
          className="post-stagger-item"
          style={{ '--stagger-index': Math.min(index, 5) }}
        >
          <PostCard post={post} />
        </div>
      ))}
    </div>
  );
};

