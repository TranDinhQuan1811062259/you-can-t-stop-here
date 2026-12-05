import React, { useState, useEffect, useRef } from 'react';
import '../../styles/update-toast.css';

const POLL_INTERVAL_MS = 5 * 60 * 1000;
const VISIBILITY_THROTTLE_MS = 60 * 1000;
const FETCH_TIMEOUT_MS = 5 * 1000;
const SW_UPDATE_TIMEOUT_MS = 1500;
const DISMISSED_VERSION_KEY = 'freedom_dismissed_app_version';
const CURRENT_APP_VERSION =
  typeof __APP_VERSION__ !== 'undefined' ? String(__APP_VERSION__) : '';

const readDismissedVersion = () => {
  try {
    return window.sessionStorage.getItem(DISMISSED_VERSION_KEY) || '';
  } catch (_) {
    return '';
  }
};

const saveDismissedVersion = (version) => {
  try {
    window.sessionStorage.setItem(DISMISSED_VERSION_KEY, version);
  } catch (_) {}
};

const clearDismissedVersion = () => {
  try {
    window.sessionStorage.removeItem(DISMISSED_VERSION_KEY);
  } catch (_) {}
};

const clearCachesAndRefreshSw = async () => {
  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      const cacheKeys = await window.caches.keys();
      await Promise.allSettled(cacheKeys.map((key) => window.caches.delete(key)));
    } catch (_) {}
  }

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      if (registrations && registrations.length > 0) {
        await Promise.race([
          Promise.allSettled(registrations.map((reg) => reg.update())),
          new Promise((resolve) => window.setTimeout(resolve, SW_UPDATE_TIMEOUT_MS)),
        ]);
      }
    } catch (_) {}
  }
};

export const UpdateToast = () => {
  const [isVisible, setIsVisible] = useState(false);
  const [latestVersion, setLatestVersion] = useState('');
  const [isUpdating, setIsUpdating] = useState(false);

  const isMountedRef = useRef(true);
  const isCheckingRef = useRef(false);
  const lastCheckAtRef = useRef(0);
  const activeControllerRef = useRef(null);
  const activeTimeoutRef = useRef(null);

  useEffect(() => {
    if (!import.meta.env.PROD) return undefined;

    isMountedRef.current = true;

    const cleanupActiveRequest = () => {
      if (activeTimeoutRef.current !== null) {
        window.clearTimeout(activeTimeoutRef.current);
        activeTimeoutRef.current = null;
      }
      if (activeControllerRef.current) {
        activeControllerRef.current.abort();
        activeControllerRef.current = null;
      }
    };

    const checkForUpdate = async () => {
      if (!isMountedRef.current || !CURRENT_APP_VERSION || isCheckingRef.current) {
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return;
      }

      isCheckingRef.current = true;
      lastCheckAtRef.current = Date.now();
      cleanupActiveRequest();

      const controller = new AbortController();
      activeControllerRef.current = controller;
      const timeoutId = window.setTimeout(() => {
        controller.abort();
      }, FETCH_TIMEOUT_MS);
      activeTimeoutRef.current = timeoutId;

      try {
        const response = await fetch(`/version.json?t=${Date.now()}`, {
          cache: 'no-store',
          signal: controller.signal,
        });

        const contentType = response.headers.get('content-type') || '';
        if (!response.ok || !contentType.toLowerCase().includes('application/json')) {
          return;
        }

        const payload = await response.json();
        const remoteVersion =
          payload && typeof payload.version === 'string' ? payload.version.trim() : '';

        if (!isMountedRef.current || !remoteVersion) {
          return;
        }

        if (remoteVersion !== CURRENT_APP_VERSION) {
          if (readDismissedVersion() === remoteVersion) {
            return;
          }
          setLatestVersion(remoteVersion);
          setIsVisible(true);
        }
      } catch (_) {
        // Silent fail khi offline, timeout hoặc lỗi mạng tạm thời
      } finally {
        if (activeTimeoutRef.current === timeoutId) {
          window.clearTimeout(timeoutId);
          activeTimeoutRef.current = null;
        }
        if (activeControllerRef.current === controller) {
          activeControllerRef.current = null;
        }
        isCheckingRef.current = false;
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastCheckAtRef.current < VISIBILITY_THROTTLE_MS) return;
      checkForUpdate();
    };

    const handlePreloadError = (event) => {
      if (event && typeof event.preventDefault === 'function') {
        event.preventDefault();
      }
      if (!isMountedRef.current) return;
      setLatestVersion((prev) => prev || 'chunk-update');
      setIsVisible(true);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('vite:preloadError', handlePreloadError);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        checkForUpdate();
      }
    }, POLL_INTERVAL_MS);

    return () => {
      isMountedRef.current = false;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('vite:preloadError', handlePreloadError);
      cleanupActiveRequest();
    };
  }, []);

  const handleUpdateNow = async () => {
    if (isUpdating) return;
    setIsUpdating(true);

    try {
      clearDismissedVersion();
      await clearCachesAndRefreshSw();
    } catch (_) {
      // Đảm bảo vẫn reload kể cả khi dọn cache bị trình duyệt từ chối
    } finally {
      window.location.reload();
    }
  };

  const handleDismiss = () => {
    if (isUpdating) return;
    saveDismissedVersion(latestVersion || 'deferred');
    setIsVisible(false);
  };

  if (!isVisible) return null;

  return (
    <div className="update-toast-region" role="status" aria-live="polite">
      <div className="update-toast-card">
        <div className="update-toast-info">
          <span className="update-toast-badge" aria-hidden="true">
            ↻
          </span>
          <div className="update-toast-copy">
            <h4 className="update-toast-title">Phiên bản mới đã sẵn sàng</h4>
            <p className="update-toast-subtitle">
              Tải lại trang để sử dụng bản cập nhật mới nhất.
            </p>
          </div>
        </div>

        <div className="update-toast-actions">
          <button
            type="button"
            className="update-toast-btn update-toast-btn-primary"
            onClick={handleUpdateNow}
            disabled={isUpdating}
          >
            {isUpdating ? 'Đang cập nhật...' : 'Cập nhật ngay'}
          </button>
          <button
            type="button"
            className="update-toast-btn update-toast-btn-secondary"
            onClick={handleDismiss}
            disabled={isUpdating}
          >
            Để sau
          </button>
        </div>
      </div>
    </div>
  );
};

export default UpdateToast;
