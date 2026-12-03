import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  DEFAULT_IDLE_MIST_MS,
  FAN_AWAY_DURATION_MS,
  computeSwipeVector,
  shouldSuspendIdleMist,
} from '../../utils/idle-mist-math';

const PARTICLE_COUNT = 54;

const checkDomShouldSuspendIdle = (aiBotOpen) => {
  if (typeof document === 'undefined') return true;

  const isEditingModalOpen = Boolean(
    document.querySelector(
      '.create-post-modal-box, .edit-post-modal-box, [role="dialog"][aria-modal="true"]'
    )
  );

  const activeEl = document.activeElement;
  let hasFocusedEditable = false;
  if (activeEl) {
    const tag = activeEl.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'OPTION') {
      hasFocusedEditable = true;
    } else if (
      activeEl.isContentEditable ||
      activeEl.closest?.('[contenteditable="true"], .rich-visual-editor, [role="textbox"]')
    ) {
      hasFocusedEditable = true;
    }
  }

  let hasPlayingVideo = false;
  try {
    const videos = document.querySelectorAll('video');
    for (let i = 0; i < videos.length; i += 1) {
      const v = videos[i];
      if (v && !v.paused && !v.ended && v.readyState > 1) {
        hasPlayingVideo = true;
        break;
      }
    }
  } catch (_) {}

  return shouldSuspendIdleMist({
    isEditingModalOpen,
    hasFocusedEditable,
    hasPlayingVideo,
    isAiBotOpen: aiBotOpen,
  });
};

const createMistParticles = (width, height) => {
  const list = [];
  for (let i = 0; i < PARTICLE_COUNT; i += 1) {
    list.push({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 1.3 + Math.random() * 2.9,
      vx: (Math.random() - 0.5) * 0.28,
      vy: 0.14 + Math.random() * 0.36,
      alpha: 0.25 + Math.random() * 0.55,
      twinklePhase: Math.random() * Math.PI * 2,
      warmTint: i % 6 === 0,
    });
  }
  return list;
};

export const IdleMistVeil = ({
  enabled = true,
  isAiBotOpen = false,
  idleMs = DEFAULT_IDLE_MIST_MS,
}) => {
  // phase: 'hidden' | 'visible' | 'dispersing'
  const [phase, setPhase] = useState('hidden');
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  const veilRef = useRef(null);
  const canvasRef = useRef(null);
  const particlesRef = useRef([]);
  const rafIdRef = useRef(null);
  const idleTimerRef = useRef(null);
  const disperseTimerRef = useRef(null);
  const phaseRef = useRef('hidden');
  const aiBotOpenRef = useRef(Boolean(isAiBotOpen));
  const enabledRef = useRef(Boolean(enabled));
  const reducedMotionRef = useRef(Boolean(prefersReducedMotion));

  const pointerStartRef = useRef(null);
  const hoverSampleRef = useRef(null);
  const openedAtRef = useRef(0);
  const fanImpulseRef = useRef(null);

  phaseRef.current = phase;
  aiBotOpenRef.current = Boolean(isAiBotOpen);
  enabledRef.current = Boolean(enabled);
  reducedMotionRef.current = Boolean(prefersReducedMotion);

  // Theo dõi prefers-reduced-motion hệ thống
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e) => setPrefersReducedMotion(Boolean(e.matches));
    setPrefersReducedMotion(Boolean(mq.matches));
    if (mq.addEventListener) {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  // Lắng nghe sự kiện trạng thái AI Bot từ mọi nơi
  useEffect(() => {
    const handleBotEvent = (e) => {
      aiBotOpenRef.current = Boolean(e?.detail?.open);
    };
    window.addEventListener('freedom_ai_bot_state_changed', handleBotEvent);
    return () => {
      window.removeEventListener('freedom_ai_bot_state_changed', handleBotEvent);
    };
  }, []);

  const stopCanvasLoop = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    particlesRef.current = [];
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }
  }, []);

  const activateMistVeil = useCallback(() => {
    if (disperseTimerRef.current) {
      clearTimeout(disperseTimerRef.current);
      disperseTimerRef.current = null;
    }
    fanImpulseRef.current = null;
    pointerStartRef.current = null;
    hoverSampleRef.current = null;
    openedAtRef.current = Date.now();
    setPhase('visible');
  }, []);

  const scheduleIdleTimer = useCallback(() => {
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }

    if (!enabledRef.current || reducedMotionRef.current || phaseRef.current !== 'hidden') {
      return;
    }

    const waitMs = Math.max(5000, Number(idleMs) || DEFAULT_IDLE_MIST_MS);
    idleTimerRef.current = setTimeout(() => {
      idleTimerRef.current = null;
      if (!enabledRef.current || reducedMotionRef.current || phaseRef.current !== 'hidden') {
        return;
      }

      if (checkDomShouldSuspendIdle(aiBotOpenRef.current)) {
        scheduleIdleTimer();
        return;
      }

      activateMistVeil();
    }, waitMs);
  }, [activateMistVeil, idleMs]);

  const disperseMist = useCallback(
    (startPoint, endPoint) => {
      if (phaseRef.current !== 'visible') return;

      const vector = computeSwipeVector(startPoint, endPoint);
      const vpW = typeof window !== 'undefined' ? window.innerWidth || 1200 : 1200;
      const vpH = typeof window !== 'undefined' ? window.innerHeight || 800 : 800;

      const originX = Number.isFinite(Number(endPoint?.x)) ? Number(endPoint.x) : vpW / 2;
      const originY = Number.isFinite(Number(endPoint?.y)) ? Number(endPoint.y) : vpH / 2;

      const veilEl = veilRef.current;
      if (veilEl) {
        veilEl.style.setProperty('--mist-origin-x', `${Math.round(originX)}px`);
        veilEl.style.setProperty('--mist-origin-y', `${Math.round(originY)}px`);
        veilEl.style.setProperty(
          '--mist-wind-x',
          `${Math.round(vector.dirX * 140 * vector.force)}px`
        );
        veilEl.style.setProperty(
          '--mist-wind-y',
          `${Math.round(vector.dirY * 140 * vector.force)}px`
        );
      }

      fanImpulseRef.current = {
        originX,
        originY,
        dirX: vector.dirX,
        dirY: vector.dirY,
        force: vector.force,
        startedAt: performance.now(),
      };

      // Thổi dạt tức thì các hạt sương theo hướng quạt + tỏa từ tâm chạm
      const particles = particlesRef.current;
      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        const rx = p.x - originX;
        const ry = p.y - originY;
        const dist = Math.hypot(rx, ry) || 1;
        const radialStrength = Math.max(0.35, 1 - Math.min(dist, 550) / 700);
        const blast = (8 + radialStrength * 14) * vector.force;
        p.vx = (rx / dist) * (4.5 * radialStrength) + vector.dirX * blast;
        p.vy = (ry / dist) * (4.5 * radialStrength) + vector.dirY * blast;
      }

      phaseRef.current = 'dispersing';
      setPhase('dispersing');

      if (disperseTimerRef.current) clearTimeout(disperseTimerRef.current);
      disperseTimerRef.current = setTimeout(() => {
        disperseTimerRef.current = null;
        stopCanvasLoop();
        phaseRef.current = 'hidden';
        setPhase('hidden');
        scheduleIdleTimer();
      }, FAN_AWAY_DURATION_MS + 40);
    },
    [scheduleIdleTimer, stopCanvasLoop]
  );

  // Đăng ký & dọn sạch Smart Idle Listeners + nút Xem thử
  useEffect(() => {
    if (!enabled || prefersReducedMotion) {
      if (idleTimerRef.current) {
        clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
      if (disperseTimerRef.current) {
        clearTimeout(disperseTimerRef.current);
        disperseTimerRef.current = null;
      }
      stopCanvasLoop();
      phaseRef.current = 'hidden';
      setPhase('hidden');
    } else {
      scheduleIdleTimer();
    }

    const handleActivity = () => {
      if (phaseRef.current === 'hidden') {
        scheduleIdleTimer();
      }
    };

    const handlePreviewTrigger = () => {
      activateMistVeil();
    };

    const activityEvents = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart', 'pointerdown'];
    activityEvents.forEach((ev) => {
      window.addEventListener(ev, handleActivity, { passive: true });
    });
    window.addEventListener('freedom_idle_mist_preview', handlePreviewTrigger);

    return () => {
      activityEvents.forEach((ev) => {
        window.removeEventListener(ev, handleActivity);
      });
      window.removeEventListener('freedom_idle_mist_preview', handlePreviewTrigger);
      if (idleTimerRef.current) {
        clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
      if (disperseTimerRef.current) {
        clearTimeout(disperseTimerRef.current);
        disperseTimerRef.current = null;
      }
    };
  }, [enabled, prefersReducedMotion, activateMistVeil, scheduleIdleTimer, stopCanvasLoop]);

  // Nhấn phím bất kỳ khi đang phủ màn sương -> quạt tan nhẹ nhàng
  useEffect(() => {
    if (phase !== 'visible') return undefined;
    const handleKeyDisperse = () => {
      if (Date.now() - openedAtRef.current < 220) return;
      const vpW = window.innerWidth || 1200;
      const vpH = window.innerHeight || 800;
      disperseMist({ x: vpW / 2, y: vpH / 2 }, { x: vpW / 2, y: vpH / 2 - 120 });
    };
    window.addEventListener('keydown', handleKeyDisperse);
    return () => window.removeEventListener('keydown', handleKeyDisperse);
  }, [phase, disperseMist]);

  // Vòng lặp <canvas> siêu nhẹ: CHỈ chạy khi phase !== 'hidden', tự hủy hoàn toàn khi ẩn
  useEffect(() => {
    if (phase === 'hidden' || prefersReducedMotion) {
      stopCanvasLoop();
      return undefined;
    }

    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let isDisposed = false;
    const setupCanvasDimensions = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const width = window.innerWidth || 1200;
      const height = window.innerHeight || 800;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (particlesRef.current.length === 0) {
        particlesRef.current = createMistParticles(width, height);
      }
    };

    setupCanvasDimensions();
    window.addEventListener('resize', setupCanvasDimensions);

    const renderFrame = (now) => {
      if (isDisposed) return;
      const width = window.innerWidth || 1200;
      const height = window.innerHeight || 800;
      const isDark =
        document.body.classList.contains('theme-dark') ||
        document.documentElement.getAttribute('data-theme') === 'dark';

      ctx.clearRect(0, 0, width, height);

      const isDispersing = Boolean(fanImpulseRef.current);
      let disperseProgress = 0;
      if (isDispersing) {
        disperseProgress = Math.min(
          1,
          (now - fanImpulseRef.current.startedAt) / FAN_AWAY_DURATION_MS
        );
      }

      const particles = particlesRef.current;
      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;

        if (isDispersing) {
          p.vx *= 0.96;
          p.vy *= 0.96;
        } else {
          p.twinklePhase += 0.025;
          if (p.x < -10) p.x = width + 10;
          if (p.x > width + 10) p.x = -10;
          if (p.y > height + 10) {
            p.y = -8;
            p.x = Math.random() * width;
          }
        }

        const fadeMult = isDispersing ? Math.max(0, 1 - disperseProgress * 1.15) : 1;
        const shimmer = 0.72 + Math.sin(p.twinklePhase) * 0.28;
        const alpha = p.alpha * shimmer * fadeMult;
        if (alpha <= 0.01) continue;

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        if (p.warmTint) {
          ctx.fillStyle = isDark
            ? `rgba(253, 224, 71, ${alpha.toFixed(3)})`
            : `rgba(245, 158, 11, ${alpha.toFixed(3)})`;
        } else {
          ctx.fillStyle = isDark
            ? `rgba(224, 242, 254, ${alpha.toFixed(3)})`
            : `rgba(56, 189, 248, ${(alpha * 0.85).toFixed(3)})`;
        }
        ctx.fill();
      }

      rafIdRef.current = requestAnimationFrame(renderFrame);
    };

    rafIdRef.current = requestAnimationFrame(renderFrame);

    return () => {
      isDisposed = true;
      window.removeEventListener('resize', setupCanvasDimensions);
      stopCanvasLoop();
    };
  }, [phase, prefersReducedMotion, stopCanvasLoop]);

  // Dọn dẹp triệt để khi unmount component
  useEffect(() => {
    return () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      if (disperseTimerRef.current) clearTimeout(disperseTimerRef.current);
      stopCanvasLoop();
    };
  }, [stopCanvasLoop]);

  if (phase === 'hidden') return null;

  const handlePointerDown = (e) => {
    pointerStartRef.current = { x: e.clientX, y: e.clientY };
  };

  const handlePointerMove = (e) => {
    if (phaseRef.current !== 'visible') return;
    if (Date.now() - openedAtRef.current < 320) return;

    if (pointerStartRef.current) {
      const dist = Math.hypot(
        e.clientX - pointerStartRef.current.x,
        e.clientY - pointerStartRef.current.y
      );
      if (dist > 20) {
        disperseMist(pointerStartRef.current, { x: e.clientX, y: e.clientY });
      }
      return;
    }

    // Quét chuột tự nhiên không cần bấm giữ vẫn tạo luồng gió quạt tan màn sương
    if (!hoverSampleRef.current) {
      hoverSampleRef.current = { x: e.clientX, y: e.clientY };
      return;
    }
    const hoverDist = Math.hypot(
      e.clientX - hoverSampleRef.current.x,
      e.clientY - hoverSampleRef.current.y
    );
    if (hoverDist > 52) {
      disperseMist(hoverSampleRef.current, { x: e.clientX, y: e.clientY });
    }
  };

  const handlePointerUp = (e) => {
    if (phaseRef.current !== 'visible') return;
    if (Date.now() - openedAtRef.current < 150) return;
    const start = pointerStartRef.current || { x: e.clientX, y: e.clientY };
    disperseMist(start, { x: e.clientX, y: e.clientY });
  };

  return (
    <div
      ref={veilRef}
      className={`idle-mist-veil ${phase === 'dispersing' ? 'is-dispersing' : 'is-visible'}`}
      role="status"
      aria-live="polite"
      aria-label="Màn sương thư giãn khi nghỉ"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onClick={handlePointerUp}
    >
      <div className="idle-mist-backdrop-layer" aria-hidden="true" />
      <canvas ref={canvasRef} className="idle-mist-canvas" aria-hidden="true" />

      <div className="idle-mist-message-card" aria-hidden="true">
        <span className="idle-mist-icon">🌬️</span>
        <div className="idle-mist-title">Nghỉ một nhịp cùng làn gió nhé</div>
        <p className="idle-mist-hint">
          Chạm hoặc lướt nhẹ tay để quạt tan màn sương
        </p>
      </div>
    </div>
  );
};

export default IdleMistVeil;
