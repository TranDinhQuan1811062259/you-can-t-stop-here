import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import { parseVttToCues, findActiveSubtitleCue } from '../../utils/subtitle-parser';

/**
 * Trình phát Video có hỗ trợ Phụ đề CC (WebVTT + Plain Text Overlay chống XSS) & fallback gọn gàng khi link lỗi.
 */
export const SubtitledVideoPlayer = ({
  src,
  subtitleVtt = '',
  videoRef: externalVideoRef = null,
  className = '',
  style = {},
  controls = true,
  loop = false,
  muted = false,
  preload = 'metadata',
  playsInline = true,
  fallbackTitle = 'Video không khả dụng hoặc liên kết cũ đã hỏng',
  fallbackLinkTo = '',
  isReelMode = false,
}) => {
  const internalVideoRef = useRef(null);
  const resolvedVideoRef = externalVideoRef || internalVideoRef;

  const cues = useMemo(() => parseVttToCues(subtitleVtt), [subtitleVtt]);
  const hasSubtitles = cues.length > 0;

  const [ccEnabled, setCcEnabled] = useState(true);
  const [activeCueText, setActiveCueText] = useState('');
  const [vttBlobUrl, setVttBlobUrl] = useState('');
  const [videoFailed, setVideoFailed] = useState(false);

  useEffect(() => {
    setVideoFailed(false);
    setActiveCueText('');
  }, [src, subtitleVtt]);

  // Tạo same-origin blob: text/vtt cho thẻ <track kind="subtitles" /> và cleanup an toàn khi unmount
  useEffect(() => {
    if (!hasSubtitles || !subtitleVtt) {
      setVttBlobUrl('');
      return undefined;
    }

    let objectUrl = '';
    try {
      const blob = new Blob([subtitleVtt], { type: 'text/vtt;charset=utf-8' });
      objectUrl = URL.createObjectURL(blob);
      setVttBlobUrl(objectUrl);
    } catch (_) {
      setVttBlobUrl('');
    }

    return () => {
      if (objectUrl && objectUrl.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(objectUrl);
        } catch (_) {}
      }
    };
  }, [hasSubtitles, subtitleVtt]);

  const handleTimeUpdate = (e) => {
    if (!hasSubtitles || !ccEnabled) {
      if (activeCueText) setActiveCueText('');
      return;
    }
    const time = e.currentTarget?.currentTime || 0;
    const match = findActiveSubtitleCue(cues, time);
    const nextText = match ? match.text : '';
    if (nextText !== activeCueText) {
      setActiveCueText(nextText);
    }
  };

  if (!src || videoFailed) {
    return (
      <div className={isReelMode ? 'reel-fallback-poster' : 'video-media-error-fallback'}>
        <span aria-hidden="true" style={{ fontSize: '2.2rem' }}>🎬</span>
        <p style={{ margin: '6px 0' }}>{fallbackTitle}</p>
        {fallbackLinkTo && (
          <Link to={fallbackLinkTo} className="reel-fallback-link">
            Mở chi tiết bài đăng &rarr;
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className={`subtitled-video-shell ${isReelMode ? 'is-reel' : ''}`}>
      <video
        ref={resolvedVideoRef}
        key={src}
        src={src}
        controls={controls}
        loop={loop}
        muted={muted}
        preload={preload}
        playsInline={playsInline}
        className={className}
        style={style}
        onTimeUpdate={handleTimeUpdate}
        onEnded={() => setActiveCueText('')}
        onError={() => setVideoFailed(true)}
      >
        {ccEnabled && vttBlobUrl && (
          <track kind="subtitles" src={vttBlobUrl} srcLang="vi" label="Tiếng Việt" default />
        )}
      </video>

      {/* Lớp hiển thị phụ đề 100% plain-text đồng bộ theo thời gian phát */}
      {hasSubtitles && ccEnabled && activeCueText && (
        <div
          className={`video-cc-overlay ${isReelMode ? 'is-reel' : ''}`}
          role="region"
          aria-live="polite"
          aria-label="Phụ đề video"
        >
          <span>{activeCueText}</span>
        </div>
      )}

      {/* Nút bật / tắt CC nổi rõ nét */}
      {hasSubtitles && (
        <button
          type="button"
          className={`video-cc-toggle-btn ${ccEnabled ? 'is-active' : ''} ${isReelMode ? 'is-reel' : ''}`}
          aria-pressed={ccEnabled}
          onClick={(e) => {
            e.stopPropagation();
            setCcEnabled((prev) => !prev);
          }}
          title={ccEnabled ? 'Tắt phụ đề (CC)' : 'Bật phụ đề (CC)'}
        >
          CC {ccEnabled ? 'BẬT' : 'TẮT'}
        </button>
      )}
    </div>
  );
};
