import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, Link, Navigate } from 'react-router-dom';
import {
  getPlaylistBySlug,
  getAllPlaylists,
  DEFAULT_PLAYLIST_SLUG,
  isValidMusicThemeSlug,
} from '../data/playlists';
import { getActiveSeason } from '../utils/seasonUtils';
import { useMusicPlayer } from '../hooks/useMusicPlayer';
import { MusicPlayerCard } from '../components/music/MusicPlayerCard';
import { MusicTrackList } from '../components/music/MusicTrackList';
import { WinterSnowAtmosphere } from '../components/music/WinterSnowAtmosphere';
import { playClickSound } from '../utils/soundEffects';
import { setPendingBannerTransition } from '../utils/category-navigation';

/**
 * Trang Không Gian Nhạc & Playlist Đa Chủ Đề (Music Lounge)
 * Khởi đầu với chủ đề Mùa Đông (Winter Chill & Tĩnh Lặng)
 */
export const MusicPage = () => {
  const { themeId } = useParams();
  const navigate = useNavigate();

  const player = useMusicPlayer();
  const allThemes = player.allThemes || getAllPlaylists();
  const hasThemeParam = Boolean(themeId);
  const isThemeParamValid = !hasThemeParam || isValidMusicThemeSlug(themeId);
  const currentTheme = player.currentTheme || getPlaylistBySlug(DEFAULT_PLAYLIST_SLUG);

  const [isZenMode, setIsZenMode] = useState(false);

  // Đồng bộ theme theo tham số URL hợp lệ nếu có thay đổi rõ ràng
  useEffect(() => {
    if (themeId && !isValidMusicThemeSlug(themeId)) {
      if (player.currentTheme?.slug !== DEFAULT_PLAYLIST_SLUG) {
        player.switchTheme(DEFAULT_PLAYLIST_SLUG);
      }
      return;
    }

    const normalizedParam = themeId ? String(themeId).toLowerCase().trim() : '';
    const resolvedParam = normalizedParam === 'liked' ? 'favorites' : normalizedParam;

    if (resolvedParam && resolvedParam !== player.currentTheme?.slug) {
      player.switchTheme(resolvedParam);
    } else if (!player.currentTheme) {
      player.switchTheme(DEFAULT_PLAYLIST_SLUG);
    }
  }, [themeId]);

  // Cập nhật tiêu đề tab trình duyệt
  useEffect(() => {
    const originalTitle = document.title;
    document.title = `${currentTheme.name} Chill • Không Gian Nhạc Freedom`;
    return () => {
      document.title = originalTitle;
    };
  }, [currentTheme]);

  // Chuyển chủ đề qua URL
  const handleSelectTheme = (slug) => {
    navigate(`/music/${slug}`);
  };

  const handleToggleZenMode = () => {
    setIsZenMode((prev) => !prev);
  };

  // Điều hướng về mặc định /music nếu người dùng truy cập route cũ hoặc không hợp lệ (ví dụ /music/autumn)
  if (!isThemeParamValid) {
    return <Navigate to="/music" replace />;
  }

  return (
    <div
      className={`music-page-wrapper ${isZenMode ? 'zen-mode-active' : ''}`}
      data-music-theme={currentTheme?.slug || DEFAULT_PLAYLIST_SLUG}
    >
      {/* Hiệu ứng thời tiết theo chủ đề (Chỉ render cục bộ nếu layout toàn cục chưa kích hoạt mùa đông) */}
      {currentTheme.atmosphere?.type === 'snow' && getActiveSeason()?.id !== 'winter' && (
        <WinterSnowAtmosphere
          density={currentTheme.atmosphere.density || 35}
          speed={currentTheme.atmosphere.speed || 0.6}
        />
      )}

      <div className="music-page-container">
        {/* Banner Hero căn giữa đồng bộ Small Wins + Dải 4 Tab Chủ Đề căn giữa bên dưới */}
        {!isZenMode && (
          <section className="music-hero-section">
            <header className="music-page-header">
              <div className="music-title-group">
                <span className="music-page-tagline">
                  <i className="fa-solid fa-headphones" aria-hidden="true"></i>
                  <span>Không gian nhạc &amp; chữa lành</span>
                </span>
                <h1 className="music-page-title">
                  {currentTheme.name}: {currentTheme.title}
                </h1>
                <p className="music-page-desc">
                  {currentTheme.subtitle} • Giai điệu dịu nhẹ xoa dịu tâm trí
                </p>
              </div>

              <div className="music-header-actions">
                <Link
                  to="/"
                  state={{ transitionDirection: 'prev', targetSlug: '', forceScrollTop: true }}
                  onClick={() => setPendingBannerTransition('prev', '')}
                  className="music-back-home-btn"
                  title="Quay về trang chủ"
                >
                  <i className="fa-solid fa-arrow-left" aria-hidden="true"></i>
                  <span>Trang Chủ</span>
                </Link>
              </div>
            </header>

            <nav className="music-theme-pills-bar" aria-label="Chọn chủ đề nhạc">
              <div className="theme-pills-scroller" role="tablist" aria-label="Danh sách chủ đề nhạc">
                {allThemes.map((item) => {
                  const isFavorites = item.slug === 'favorites';
                  const isSelected = item.slug === currentTheme?.slug;
                  const trackCount = item.tracks?.length || 0;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      className={`theme-pill-btn ${isSelected ? 'active' : ''} ${isFavorites ? 'favorites-pill' : ''}`}
                      onClick={() => {
                        playClickSound();
                        handleSelectTheme(item.slug);
                      }}
                      title={
                        isFavorites
                          ? `Nhạc Đã Thích (${trackCount} bài)`
                          : `Chủ đề: ${item.name} (${trackCount} bài hát)`
                      }
                    >
                      <span className="pill-icon" aria-hidden="true">{item.icon}</span>
                      <span className="pill-name">{isFavorites ? 'Nhạc Đã Thích' : item.name}</span>
                      <span className={`pill-track-count ${isFavorites ? 'is-favorites-count' : ''}`}>
                        {trackCount}
                      </span>
                    </button>
                  );
                })}
              </div>
            </nav>
          </section>
        )}

        {/* Nội dung chính 2 cột */}
        <div className="music-content-grid">
          {/* Cột trái: Trình phát đĩa than, seekbar, 3 chế độ phát & volume */}
          <MusicPlayerCard
            theme={currentTheme}
            player={player}
            isZenMode={isZenMode}
            onToggleZenMode={handleToggleZenMode}
          />

          {/* Cột phải: Danh sách bài hát & trích dẫn cảm hứng */}
          <MusicTrackList
            theme={currentTheme}
            currentTrackIndex={player.currentTrackIndex}
            isPlaying={player.isPlaying}
            onSelectTrack={player.playTrack}
            onSelectTheme={handleSelectTheme}
          />
        </div>
      </div>
    </div>
  );
};
