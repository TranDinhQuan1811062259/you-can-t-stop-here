import React, { useState, useEffect, useRef } from 'react';
import {
  MAX_SUBTITLE_BYTES,
  getUtf8ByteLength,
  parseSubtitleInputToVtt,
} from '../../utils/subtitle-parser';

const SAMPLE_SUBTITLE_LINES =
  '00:00 - 00:04 | Chào bạn, chúc bạn một khoảnh khắc thật bình yên.\n00:04 - 00:09 | Chậm lại một chút để hít thở sâu nhé!';

/**
 * Khối nhập hoặc tải lên Phụ đề Video (Subtitles / CC) dùng chung cho CreatePostModal & EditPostModal.
 * Hỗ trợ file .vtt, .srt hoặc nhập nhanh từng dòng mốc thời gian (`00:00 - 00:05 | Nội dung`).
 */
export const VideoSubtitlesInput = ({ value = '', onChange, onValidityChange }) => {
  const [editorText, setEditorText] = useState(value || '');
  const [errorText, setErrorText] = useState(() => {
    const initialVal = value || '';
    return initialVal.trim() ? parseSubtitleInputToVtt(initialVal).error : '';
  });
  const [cueCount, setCueCount] = useState(() => parseSubtitleInputToVtt(value || '').cues.length);
  const fileInputRef = useRef(null);
  const lastExternalValueRef = useRef(value || '');

  // Đồng bộ khi mở modal mới hoặc khôi phục nháp từ bên ngoài
  useEffect(() => {
    const nextVal = value || '';
    if (nextVal !== lastExternalValueRef.current) {
      lastExternalValueRef.current = nextVal;
      setEditorText(nextVal);
      const parsed = parseSubtitleInputToVtt(nextVal);
      setCueCount(parsed.cues.length);
      setErrorText(nextVal.trim() ? parsed.error : '');
      if (onValidityChange) onValidityChange(parsed.valid);
    }
  }, [value, onValidityChange]);

  const handleTextUpdate = (nextRaw) => {
    setEditorText(nextRaw);
    const parsed = parseSubtitleInputToVtt(nextRaw);
    setCueCount(parsed.cues.length);
    setErrorText(nextRaw.trim() ? parsed.error : '');

    if (parsed.valid) {
      lastExternalValueRef.current = parsed.vtt;
      if (onChange) onChange(parsed.vtt);
      if (onValidityChange) onValidityChange(true);
    } else {
      if (onValidityChange) onValidityChange(false);
    }
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (e.target) e.target.value = '';
    if (!file) return;

    if (file.size > MAX_SUBTITLE_BYTES) {
      setErrorText('Tệp phụ đề vượt quá giới hạn tối đa 50KB.');
      if (onValidityChange) onValidityChange(false);
      return;
    }

    const lowerName = (file.name || '').toLowerCase();
    if (!lowerName.endsWith('.vtt') && !lowerName.endsWith('.srt') && !lowerName.endsWith('.txt')) {
      setErrorText('Chỉ hỗ trợ tệp phụ đề định dạng .vtt, .srt hoặc .txt.');
      if (onValidityChange) onValidityChange(false);
      return;
    }

    try {
      const content = await file.text();
      handleTextUpdate(content);
    } catch (_) {
      setErrorText('Không thể đọc nội dung tệp phụ đề vừa chọn.');
      if (onValidityChange) onValidityChange(false);
    }
  };

  const currentBytes = getUtf8ByteLength(editorText);

  return (
    <div
      className="form-group modal-surface-box video-subtitles-card"
      style={{ marginTop: '14px', padding: '14px 16px' }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '8px',
          flexWrap: 'wrap',
          marginBottom: '6px',
        }}
      >
        <label className="modal-indigo-title" style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px', margin: 0, fontSize: '0.95rem' }}>
          <span>💬</span>
          <span>Phụ đề Video (Subtitles / CC)</span>
        </label>

        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="page-btn"
            style={{ fontSize: '0.76rem', padding: '4px 10px', cursor: 'pointer' }}
            onClick={() => fileInputRef.current?.click()}
          >
            📂 Tải tệp .vtt / .srt
          </button>
          <button
            type="button"
            className="page-btn"
            style={{ fontSize: '0.76rem', padding: '4px 10px', cursor: 'pointer' }}
            onClick={() => handleTextUpdate(SAMPLE_SUBTITLE_LINES)}
          >
            ✨ Chèn dòng mẫu
          </button>
          {editorText.trim() && (
            <button
              type="button"
              className="page-btn"
              style={{ fontSize: '0.76rem', padding: '4px 10px', cursor: 'pointer', color: '#ef4444' }}
              onClick={() => handleTextUpdate('')}
            >
              ✕ Xóa phụ đề
            </button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept=".vtt,.srt,.txt,text/vtt"
            style={{ display: 'none' }}
            onChange={handleFileUpload}
          />
        </div>
      </div>

      <p className="modal-muted-text" style={{ margin: '0 0 10px', fontSize: '0.8rem', lineHeight: 1.45 }}>
        Tải lên tệp <code>.vtt</code> / <code>.srt</code> hoặc nhập nhanh theo từng dòng: <strong>00:00 - 00:05 | Nội dung phụ đề</strong> (tối đa 50KB).
      </p>

      <textarea
        rows={4}
        value={editorText}
        onChange={(e) => handleTextUpdate(e.target.value)}
        placeholder={'00:00 - 00:05 | Câu mở đầu của video...\n00:05 - 00:10 | Câu tiếp theo...'}
        style={{
          width: '100%',
          padding: '10px 12px',
          borderRadius: '10px',
          fontSize: '0.84rem',
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
          lineHeight: 1.5,
          boxSizing: 'border-box',
          resize: 'vertical',
        }}
      />

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '8px',
          marginTop: '8px',
          flexWrap: 'wrap',
          fontSize: '0.76rem',
        }}
      >
        {errorText ? (
          <span style={{ color: '#ef4444', fontWeight: 600 }}>⚠️ {errorText}</span>
        ) : cueCount > 0 ? (
          <span style={{ color: '#10b981', fontWeight: 700 }}>
            ✓ Sẵn sàng hiển thị CC ({cueCount} câu phụ đề hợp lệ)
          </span>
        ) : (
          <span className="modal-muted-text">Chưa gắn phụ đề (tùy chọn).</span>
        )}

        <span
          className="modal-muted-text"
          style={{
            color: currentBytes > MAX_SUBTITLE_BYTES ? '#ef4444' : undefined,
            fontWeight: 600,
          }}
        >
          {(currentBytes / 1024).toFixed(1)} / 50.0 KB
        </span>
      </div>
    </div>
  );
};
