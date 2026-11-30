import React, { useState, useEffect, useRef, useMemo } from 'react';
import { postService } from '../../services/postService';

const CURATED_HASHTAGS = [
  'chualanh',
  'smallwins',
  'burnout',
  'batdaulai',
  'tamsu',
  'gocnhac',
  'dailyvlog',
  'healing',
  'overthinking',
  'deadline',
];

let cachedHashtagsList = null;
let cachedHashtagsAt = 0;

export const normalizeHashtagToken = (raw) => {
  return String(raw || '')
    .trim()
    .replace(/^#+/, '')
    .toLowerCase()
    .replace(/\s+/g, '');
};

export const parseTagsCsv = (csvValue = '') => {
  const seen = new Set();
  const result = [];
  String(csvValue || '')
    .split(/[,\n]+/)
    .forEach((raw) => {
      const normalized = normalizeHashtagToken(raw);
      if (normalized && !seen.has(normalized)) {
        seen.add(normalized);
        result.push(normalized);
      }
    });
  return result;
};

/**
 * Ô nhập Hashtag thông minh dùng chung cho CreatePostModal & EditPostModal.
 * Tự chuẩn hóa chữ thường, loại bỏ dấu # thừa, chống trùng lặp và đề xuất hashtag từ MongoDB + bộ gợi ý chữa lành.
 */
export const SmartHashtagInput = ({ value = '', onChange, postFormat = 'article' }) => {
  const [suggestedPool, setSuggestedPool] = useState(() => cachedHashtagsList || CURATED_HASHTAGS);
  const [draftTagInput, setDraftTagInput] = useState('');
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

  const containerRef = useRef(null);
  const inputRef = useRef(null);

  const selectedTags = useMemo(() => parseTagsCsv(value), [value]);

  useEffect(() => {
    let mounted = true;
    const isFresh = cachedHashtagsList && Date.now() - cachedHashtagsAt < 2 * 60 * 1000;
    if (isFresh) {
      setSuggestedPool(cachedHashtagsList);
      return () => {
        mounted = false;
      };
    }

    postService
      .getHashtags()
      .then((res) => {
        const remote = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : [];
        const merged = [];
        const seen = new Set();

        [...CURATED_HASHTAGS, ...remote].forEach((rawTag) => {
          const clean = normalizeHashtagToken(rawTag);
          if (clean && clean.length <= 40 && !seen.has(clean)) {
            seen.add(clean);
            merged.push(clean);
          }
        });

        cachedHashtagsList = merged;
        cachedHashtagsAt = Date.now();
        if (mounted) {
          setSuggestedPool(merged);
        }
      })
      .catch(() => {
        if (mounted) setSuggestedPool(CURATED_HASHTAGS);
      });

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const emitUpdatedTags = (nextList) => {
    const unique = [];
    const seen = new Set();
    nextList.forEach((item) => {
      const clean = normalizeHashtagToken(item);
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        unique.push(clean);
      }
    });
    if (onChange) {
      onChange(unique.join(', '));
    }
  };

  const handleToggleTag = (rawTag) => {
    const clean = normalizeHashtagToken(rawTag);
    if (!clean) return;

    if (selectedTags.includes(clean)) {
      emitUpdatedTags(selectedTags.filter((t) => t !== clean));
    } else {
      emitUpdatedTags([...selectedTags, clean]);
    }
    setDraftTagInput('');
    inputRef.current?.focus();
  };

  const commitDraftInput = (rawText) => {
    const rawPieces = String(rawText || '').split(/[,\s]+/);
    const additions = rawPieces.map(normalizeHashtagToken).filter(Boolean);
    if (additions.length > 0) {
      emitUpdatedTags([...selectedTags, ...additions]);
    }
    setDraftTagInput('');
  };

  const cleanSearchQuery = normalizeHashtagToken(draftTagInput);
  const filteredSuggestions = useMemo(() => {
    const baseList =
      postFormat === 'video'
        ? ['dailyvlog', 'chualanh', 'smallwins', 'gocnhac', ...suggestedPool]
        : postFormat === 'photo'
        ? ['smallwins', 'chualanh', 'tamsu', 'dailyvlog', ...suggestedPool]
        : suggestedPool;

    const deduped = [];
    const seen = new Set();
    baseList.forEach((tag) => {
      const clean = normalizeHashtagToken(tag);
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        deduped.push(clean);
      }
    });

    if (!cleanSearchQuery) {
      return deduped.slice(0, 12);
    }
    return deduped.filter((tag) => tag.includes(cleanSearchQuery)).slice(0, 12);
  }, [suggestedPool, cleanSearchQuery, postFormat]);

  return (
    <div className="form-group smart-hashtag-field" ref={containerRef}>
      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <span>Thẻ hashtag liên quan (Gõ `#` hoặc bấm chọn nhanh)</span>
        <span className="modal-muted-text" style={{ fontSize: '0.76rem', fontWeight: 500 }}>
          {selectedTags.length} thẻ đã gắn
        </span>
      </label>

      {/* Vùng hiển thị các thẻ đã chọn & ô nhập trực tiếp */}
      <div
        className="smart-hashtag-input-shell"
        onClick={() => {
          setIsDropdownOpen(true);
          inputRef.current?.focus();
        }}
      >
        {selectedTags.map((tag) => (
          <span key={tag} className="smart-hashtag-chip is-active">
            <span>#{tag}</span>
            <button
              type="button"
              className="smart-hashtag-chip-remove"
              aria-label={`Gỡ hashtag ${tag}`}
              onClick={(e) => {
                e.stopPropagation();
                emitUpdatedTags(selectedTags.filter((t) => t !== tag));
              }}
            >
              ×
            </button>
          </span>
        ))}

        <input
          ref={inputRef}
          type="text"
          className="smart-hashtag-text-input"
          placeholder={
            selectedTags.length === 0
              ? 'Gõ #chualanh, smallwins hoặc chọn gợi ý bên dưới...'
              : 'Thêm hashtag...'
          }
          value={draftTagInput}
          onFocus={() => setIsDropdownOpen(true)}
          onChange={(e) => {
            const nextVal = e.target.value;
            if (nextVal.endsWith(',') && nextVal.replace(/,/g, '').trim()) {
              commitDraftInput(nextVal);
            } else {
              setDraftTagInput(nextVal);
            }
            setIsDropdownOpen(true);
          }}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ',') && draftTagInput.trim()) {
              e.preventDefault();
              commitDraftInput(draftTagInput);
            } else if (e.key === 'Backspace' && !draftTagInput && selectedTags.length > 0) {
              emitUpdatedTags(selectedTags.slice(0, -1));
            } else if (e.key === 'Escape') {
              setIsDropdownOpen(false);
            }
          }}
          onBlur={() => {
            if (draftTagInput.trim()) {
              commitDraftInput(draftTagInput);
            }
          }}
        />
      </div>

      {/* Khay chip Hashtag gợi ý thông minh */}
      {(isDropdownOpen || cleanSearchQuery.length > 0 || postFormat !== 'article') && (
        <div className="smart-hashtag-suggestions-panel modal-surface-box">
          <div className="smart-hashtag-suggestions-head">
            <span className="modal-accent-title" style={{ fontSize: '0.76rem', fontWeight: 700 }}>
              ✨ Hashtag gợi ý {cleanSearchQuery ? `cho "#${cleanSearchQuery}"` : 'phổ biến'}:
            </span>
            {isDropdownOpen && (
              <button
                type="button"
                className="smart-hashtag-close-btn"
                onClick={() => setIsDropdownOpen(false)}
              >
                Thu gọn
              </button>
            )}
          </div>

          <div className="smart-hashtag-chip-list">
            {cleanSearchQuery && !filteredSuggestions.includes(cleanSearchQuery) && !selectedTags.includes(cleanSearchQuery) && (
              <button
                type="button"
                className="smart-hashtag-suggestion-chip is-create-new"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleToggleTag(cleanSearchQuery)}
              >
                + Thêm #{cleanSearchQuery}
              </button>
            )}

            {filteredSuggestions.map((tag) => {
              const isSelected = selectedTags.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  className={`smart-hashtag-suggestion-chip ${isSelected ? 'is-selected' : ''}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleToggleTag(tag)}
                  aria-pressed={isSelected}
                >
                  <span>#{tag}</span>
                  <span aria-hidden="true">{isSelected ? '✓' : '+'}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
