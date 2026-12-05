import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  DEFAULT_IDLE_MIST_MS,
  FAN_AWAY_DURATION_MS,
  WIPE_GRACE_MS,
  AUTO_DISPERSE_WIPE_RATIO,
  computeSwipeVector,
  shouldSuspendIdleMist,
  createWipeCoverageGrid,
  markWipedGridCells,
} from '../../utils/idle-mist-math';

const PARTICLE_COUNT = 38;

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
      r: 1.2 + Math.random() * 2.4,
      vx: (Math.random() - 0.5) * 0.25,
      vy: 0.12 + Math.random() * 0.3,
      alpha: 0.25 + Math.random() * 0.45,
      twinklePhase: Math.random() * Math.PI * 2,
      warmTint: i % 6 === 0,
    });
  }
  return list;
};

/**
 * Draws the persistent winter frosted glass coating onto the frost canvas.
 * Day Mode vs Night Mode use tailored translucent hues so frost stands out clearly.
 */
const paintFrostWindowSurface = (ctx, width, height, isDark) => {
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, width, height);

  if (isDark) {
    // Night Mode: frosty moonlight slate window with icy blue mist swirls
    const baseGrad = ctx.createLinearGradient(0, 0, width, height);
    baseGrad.addColorStop(0, 'rgba(15, 23, 42, 0.88)');
    baseGrad.addColorStop(0.5, 'rgba(20, 34, 56, 0.84)');
    baseGrad.addColorStop(1, 'rgba(13, 21, 36, 0.90)');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, width, height);

    const patches = [
      [0.2, 0.22, 0.46, 'rgba(56, 189, 248, 0.16)'],
      [0.78, 0.28, 0.42, 'rgba(186, 230, 253, 0.12)'],
      [0.48, 0.72, 0.5, 'rgba(125, 211, 252, 0.14)'],
      [0.14, 0.84, 0.35, 'rgba(226, 232, 240, 0.10)'],
    ];
    for (let i = 0; i < patches.length; i += 1) {
      const [px, py, pr, color] = patches[i];
      const rad = Math.max(width, height) * pr;
      const g = ctx.createRadialGradient(width * px, height * py, 0, width * px, height * py, rad);
      g.addColorStop(0, color);
      g.addColorStop(1, 'rgba(15, 23, 42, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, width, height);
    }
  } else {
    // Day Mode: cool milky icy-blue frosted window condensation
    const baseGrad = ctx.createLinearGradient(0, 0, width, height);
    baseGrad.addColorStop(0, 'rgba(234, 245, 255, 0.88)');
    baseGrad.addColorStop(0.5, 'rgba(219, 237, 253, 0.84)');
    baseGrad.addColorStop(1, 'rgba(241, 248, 255, 0.90)');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, width, height);

    const patches = [
      [0.22, 0.2, 0.48, 'rgba(255, 255, 255, 0.78)'],
      [0.78, 0.26, 0.45, 'rgba(186, 230, 253, 0.46)'],
      [0.45, 0.76, 0.52, 'rgba(224, 242, 254, 0.65)'],
      [0.85, 0.82, 0.38, 'rgba(254, 249, 195, 0.28)'],
    ];
    for (let i = 0; i < patches.length; i += 1) {
      const [px, py, pr, color] = patches[i];
      const rad = Math.max(width, height) * pr;
      const g = ctx.createRadialGradient(width * px, height * py, 0, width * px, height * py, rad);
      g.addColorStop(0, color);
      g.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, width, height);
    }
  }

  // Soft frost speckles for organic frosted texture
  const grainCount = Math.min(420, Math.max(180, Math.round((width * height) / 4200)));
  for (let i = 0; i < grainCount; i += 1) {
    const gx = Math.random() * width;
    const gy = Math.random() * height;
    const gr = 0.7 + Math.random() * 1.9;
    ctx.beginPath();
    ctx.arc(gx, gy, gr, 0, Math.PI * 2);
    ctx.fillStyle = isDark
      ? `rgba(224, 242, 254, ${(0.04 + Math.random() * 0.1).toFixed(3)})`
      : `rgba(255, 255, 255, ${(0.22 + Math.random() * 0.35).toFixed(3)})`;
    ctx.fill();
  }

  // Subtle condensation water droplets on window glass
  const dropletCount = Math.min(34, Math.max(14, Math.round((width * height) / 48000)));
  for (let i = 0; i < dropletCount; i += 1) {
    const dx = Math.random() * width;
    const dy = Math.random() * height;
    const dr = 2.4 + Math.random() * 4.2;

    ctx.beginPath();
    ctx.arc(dx, dy, dr, 0, Math.PI * 2);
    ctx.fillStyle = isDark ? 'rgba(186, 230, 253, 0.12)' : 'rgba(14, 165, 233, 0.1)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(dx - dr * 0.25, dy - dr * 0.25, dr * 0.35, 0, Math.PI * 2);
    ctx.fillStyle = isDark ? 'rgba(255, 255, 255, 0.38)' : 'rgba(255, 255, 255, 0.75)';
    ctx.fill();
  }

  ctx.restore();
};

const eraseFrostCircle = (ctx, x, y, radius) => {
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  const grad = ctx.createRadialGradient(x, y, radius * 0.22, x, y, radius);
  grad.addColorStop(0, 'rgba(0, 0, 0, 1)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.8)');
  grad.addColorStop(0.85, 'rgba(0, 0, 0, 0.35)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
};

export const IdleMistVeil = ({
  enabled = true,
  isAiBotOpen = false,
  idleMs = DEFAULT_IDLE_MIST_MS,
}) => {
  // phase: 'hidden' | 'visible' | 'dispersing'
  const [phase, setPhase] = useState('hidden');
  const [wipedPercent, setWipedPercent] = useState(0);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  const veilRef = useRef(null);
  const frostCanvasRef = useRef(null);
  const particleCanvasRef = useRef(null);
  const particlesRef = useRef([]);
  const coverageGridRef = useRef(createWipeCoverageGrid());
  const rafIdRef = useRef(null);
  const idleTimerRef = useRef(null);
  const disperseTimerRef = useRef(null);
  const phaseRef = useRef('hidden');
  const aiBotOpenRef = useRef(Boolean(isAiBotOpen));
  const enabledRef = useRef(Boolean(enabled));
  const reducedMotionRef = useRef(Boolean(prefersReducedMotion));

  const lastWipePointRef = useRef(null);
  const wipeStartPointRef = useRef(null);
  const openedAtRef = useRef(0);
  const fanImpulseRef = useRef(null);
  const lastReportedPercentRef = useRef(0);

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

  const stopCanvasLoops = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    particlesRef.current = [];
    const pCanvas = particleCanvasRef.current;
    if (pCanvas) {
      const pCtx = pCanvas.getContext('2d');
      if (pCtx) pCtx.clearRect(0, 0, pCanvas.width, pCanvas.height);
    }
    const fCanvas = frostCanvasRef.current;
    if (fCanvas) {
      const fCtx = fCanvas.getContext('2d');
      if (fCtx) fCtx.clearRect(0, 0, fCanvas.width, fCanvas.height);
    }
  }, []);

  const activateMistVeil = useCallback(() => {
    if (disperseTimerRef.current) {
      clearTimeout(disperseTimerRef.current);
      disperseTimerRef.current = null;
    }
    fanImpulseRef.current = null;
    lastWipePointRef.current = null;
    wipeStartPointRef.current = null;
    coverageGridRef.current = createWipeCoverageGrid();
    lastReportedPercentRef.current = 0;
    setWipedPercent(0);
    openedAtRef.current = Date.now();
    phaseRef.current = 'visible';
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
        stopCanvasLoops();
        phaseRef.current = 'hidden';
        setPhase('hidden');
        scheduleIdleTimer();
      }, FAN_AWAY_DURATION_MS + 40);
    },
    [scheduleIdleTimer, stopCanvasLoops]
  );

  // Đăng ký Smart Idle Listeners + nút Xem thử
  useEffect(() => {
    if (!enabled) {
      if (idleTimerRef.current) {
        clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
      if (disperseTimerRef.current) {
        clearTimeout(disperseTimerRef.current);
        disperseTimerRef.current = null;
      }
      stopCanvasLoops();
      phaseRef.current = 'hidden';
      setPhase('hidden');
    } else if (!prefersReducedMotion) {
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
  }, [enabled, prefersReducedMotion, activateMistVeil, scheduleIdleTimer, stopCanvasLoops]);

  // Phím Esc luôn đóng màn sương nhanh gọn bất cứ lúc nào
  useEffect(() => {
    if (phase !== 'visible') return undefined;
    const handleEscDisperse = (e) => {
      if (e.key !== 'Escape') return;
      const vpW = window.innerWidth || 1200;
      const vpH = window.innerHeight || 800;
      disperseMist({ x: vpW / 2, y: vpH / 2 }, { x: vpW / 2, y: vpH / 2 - 120 });
    };
    window.addEventListener('keydown', handleEscDisperse);
    return () => window.removeEventListener('keydown', handleEscDisperse);
  }, [phase, disperseMist]);

  // Vẽ lớp kính phủ sương persistent + vòng lặp hạt ánh sương nhẹ nhàng khi visible/dispersing
  useEffect(() => {
    if (phase === 'hidden') {
      stopCanvasLoops();
      return undefined;
    }

    const frostCanvas = frostCanvasRef.current;
    const particleCanvas = particleCanvasRef.current;
    if (!frostCanvas) return undefined;
    const frostCtx = frostCanvas.getContext('2d');
    if (!frostCtx) return undefined;

    let isDisposed = false;
    let isInitialized = false;

    const setupCanvases = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const width = window.innerWidth || 1200;
      const height = window.innerHeight || 800;
      const isDark =
        document.body.classList.contains('theme-dark') ||
        document.documentElement.getAttribute('data-theme') === 'dark';

      // Preserve any already-wiped areas seamlessly across resize
      let snapshotCanvas = null;
      if (isInitialized && frostCanvas.width > 0 && frostCanvas.height > 0) {
        snapshotCanvas = document.createElement('canvas');
        snapshotCanvas.width = frostCanvas.width;
        snapshotCanvas.height = frostCanvas.height;
        const snapCtx = snapshotCanvas.getContext('2d');
        if (snapCtx) {
          snapCtx.drawImage(frostCanvas, 0, 0);
        }
      }

      frostCanvas.width = Math.floor(width * dpr);
      frostCanvas.height = Math.floor(height * dpr);
      frostCanvas.style.width = `${width}px`;
      frostCanvas.style.height = `${height}px`;
      frostCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (snapshotCanvas) {
        frostCtx.clearRect(0, 0, width, height);
        frostCtx.drawImage(snapshotCanvas, 0, 0, width, height);
      } else {
        paintFrostWindowSurface(frostCtx, width, height, isDark);
        isInitialized = true;
      }

      if (particleCanvas) {
        const pCtx = particleCanvas.getContext('2d');
        particleCanvas.width = Math.floor(width * dpr);
        particleCanvas.height = Math.floor(height * dpr);
        particleCanvas.style.width = `${width}px`;
        particleCanvas.style.height = `${height}px`;
        if (pCtx) pCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (particlesRef.current.length === 0) {
          particlesRef.current = createMistParticles(width, height);
        }
      }
    };

    setupCanvases();
    window.addEventListener('resize', setupCanvases);

    if (particleCanvas && !prefersReducedMotion) {
      const pCtx = particleCanvas.getContext('2d');
      const renderParticles = (now) => {
        if (isDisposed || !pCtx) return;
        const width = window.innerWidth || 1200;
        const height = window.innerHeight || 800;
        const isDark =
          document.body.classList.contains('theme-dark') ||
          document.documentElement.getAttribute('data-theme') === 'dark';

        pCtx.clearRect(0, 0, width, height);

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
            p.twinklePhase += 0.024;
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

          pCtx.beginPath();
          pCtx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          if (p.warmTint) {
            pCtx.fillStyle = isDark
              ? `rgba(253, 224, 71, ${alpha.toFixed(3)})`
              : `rgba(14, 165, 233, ${(alpha * 0.55).toFixed(3)})`;
          } else {
            pCtx.fillStyle = isDark
              ? `rgba(224, 242, 254, ${alpha.toFixed(3)})`
              : `rgba(255, 255, 255, ${(alpha * 0.95).toFixed(3)})`;
          }
          pCtx.fill();
        }

        rafIdRef.current = requestAnimationFrame(renderParticles);
      };

      rafIdRef.current = requestAnimationFrame(renderParticles);
    }

    return () => {
      isDisposed = true;
      window.removeEventListener('resize', setupCanvases);
      stopCanvasLoops();
    };
  }, [phase, prefersReducedMotion, stopCanvasLoops]);

  // Dọn dẹp triệt để khi unmount component
  useEffect(() => {
    return () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      if (disperseTimerRef.current) clearTimeout(disperseTimerRef.current);
      stopCanvasLoops();
    };
  }, [stopCanvasLoops]);

  // Lau sương theo tọa độ con trỏ / chạm vuốt
  const applyWipeStroke = useCallback(
    (x, y, isSingleTap = false) => {
      if (phaseRef.current !== 'visible') return;
      if (Date.now() - openedAtRef.current < WIPE_GRACE_MS) return;

      const frostCanvas = frostCanvasRef.current;
      if (!frostCanvas) return;
      const ctx = frostCanvas.getContext('2d');
      if (!ctx) return;

      const vpW = window.innerWidth || 1200;
      const vpH = window.innerHeight || 800;
      const baseRadius = Math.max(46, Math.min(68, Math.round(Math.min(vpW, vpH) * 0.088)));
      const brushRadius = isSingleTap ? baseRadius * 1.15 : baseRadius;

      const prevPoint = isSingleTap ? null : lastWipePointRef.current;
      if (prevPoint) {
        const dist = Math.hypot(x - prevPoint.x, y - prevPoint.y);
        const steps = Math.min(28, Math.max(1, Math.ceil(dist / 14)));
        for (let s = 1; s <= steps; s += 1) {
          const t = s / steps;
          const ix = prevPoint.x + (x - prevPoint.x) * t;
          const iy = prevPoint.y + (y - prevPoint.y) * t;
          eraseFrostCircle(ctx, ix, iy, brushRadius);
          markWipedGridCells(coverageGridRef.current, vpW, vpH, ix, iy, brushRadius);
        }
      } else {
        eraseFrostCircle(ctx, x, y, brushRadius);
        markWipedGridCells(coverageGridRef.current, vpW, vpH, x, y, brushRadius);
      }

      lastWipePointRef.current = { x, y };
      if (!wipeStartPointRef.current) {
        wipeStartPointRef.current = { x, y };
      }

      const grid = coverageGridRef.current;
      const ratio = grid.totalCells > 0 ? grid.wipedCount / grid.totalCells : 0;
      const pct = Math.min(100, Math.round(ratio * 100));
      if (pct !== lastReportedPercentRef.current) {
        lastReportedPercentRef.current = pct;
        setWipedPercent(pct);
      }

      if (ratio >= AUTO_DISPERSE_WIPE_RATIO) {
        disperseMist(wipeStartPointRef.current || { x, y }, { x, y });
      }
    },
    [disperseMist]
  );

  const handleDismissClick = (e) => {
    e.stopPropagation();
    const vpW = window.innerWidth || 1200;
    const vpH = window.innerHeight || 800;
    disperseMist({ x: vpW / 2, y: vpH / 2 }, { x: vpW / 2, y: vpH / 2 - 120 });
  };

  if (phase === 'hidden') return null;

  return (
    <div
      ref={veilRef}
      className={`idle-mist-veil ${phase === 'dispersing' ? 'is-dispersing' : 'is-visible'}`}
      role="status"
      aria-live="polite"
      aria-label="Màn sương cửa sổ mùa đông - lướt nhẹ để lau tan"
      onPointerDown={(e) => {
        if (Date.now() - openedAtRef.current < WIPE_GRACE_MS) return;
        lastWipePointRef.current = null;
        applyWipeStroke(e.clientX, e.clientY, true);
      }}
      onPointerMove={(e) => {
        applyWipeStroke(e.clientX, e.clientY, false);
      }}
      onPointerLeave={() => {
        lastWipePointRef.current = null;
      }}
      onPointerUp={() => {
        lastWipePointRef.current = null;
      }}
      onPointerCancel={() => {
        lastWipePointRef.current = null;
      }}
    >
      <canvas ref={frostCanvasRef} className="idle-mist-frost-canvas" aria-hidden="true" />
      <canvas ref={particleCanvasRef} className="idle-mist-canvas" aria-hidden="true" />

      <div
        className="idle-mist-hint-bar"
        onPointerDown={(e) => e.stopPropagation()}
        onPointerMove={(e) => e.stopPropagation()}
      >
        <span className="idle-mist-hint-text">
          <span aria-hidden="true">🌬️</span> Lướt nhẹ để lau tan màn sương
          {wipedPercent > 0 && (
            <span className="idle-mist-wipe-pct">{wipedPercent}%</span>
          )}
        </span>
        <button
          type="button"
          className="idle-mist-dismiss-btn"
          onClick={handleDismissClick}
          title="Tan sương ngay lập tức (Esc)"
          aria-label="Tan sương (Esc)"
        >
          Tan sương (Esc)
        </button>
      </div>
    </div>
  );
};

export default IdleMistVeil;
