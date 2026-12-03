import { useRef, useEffect, useCallback } from 'react';

/**
 * Ultra-lightweight GPU 3D tilt & specular spotlight hook.
 * - Uses requestAnimationFrame throttling and updates CSS custom properties directly on DOM
 *   (--tilt-x, --tilt-y, --mx, --my, --tilt-active) with ZERO React setState calls.
 * - Automatically disabled on touch devices (pointer: coarse) and prefers-reduced-motion: reduce.
 */
export const useTilt3D = ({ maxTilt = 4.5, enabled = true, externalRef = null } = {}) => {
  const internalRef = useRef(null);
  const targetRef = externalRef || internalRef;

  const rafIdRef = useRef(null);
  const pointerPosRef = useRef({ x: 0, y: 0 });
  const isInteractiveEnabledRef = useRef(false);

  const resetCssVars = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    const el = targetRef.current;
    if (!el) return;
    el.style.setProperty('--tilt-x', '0deg');
    el.style.setProperty('--tilt-y', '0deg');
    el.style.setProperty('--tilt-active', '0');
  }, [targetRef]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) {
      isInteractiveEnabledRef.current = Boolean(enabled);
      return undefined;
    }

    const coarseQuery = window.matchMedia('(pointer: coarse)');
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

    const syncAvailability = () => {
      const nextAllowed = Boolean(enabled) && !coarseQuery.matches && !motionQuery.matches;
      isInteractiveEnabledRef.current = nextAllowed;
      if (!nextAllowed) {
        resetCssVars();
      }
    };

    syncAvailability();

    if (coarseQuery.addEventListener && motionQuery.addEventListener) {
      coarseQuery.addEventListener('change', syncAvailability);
      motionQuery.addEventListener('change', syncAvailability);
      return () => {
        coarseQuery.removeEventListener('change', syncAvailability);
        motionQuery.removeEventListener('change', syncAvailability);
        resetCssVars();
      };
    }

    coarseQuery.addListener(syncAvailability);
    motionQuery.addListener(syncAvailability);
    return () => {
      coarseQuery.removeListener(syncAvailability);
      motionQuery.removeListener(syncAvailability);
      resetCssVars();
    };
  }, [enabled, resetCssVars]);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, []);

  const applyFrameTilt = useCallback(() => {
    rafIdRef.current = null;
    if (!isInteractiveEnabledRef.current) return;

    const el = targetRef.current;
    if (!el) return;

    const rect = el.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;

    const px = Math.max(0, Math.min(1, (pointerPosRef.current.x - rect.left) / rect.width));
    const py = Math.max(0, Math.min(1, (pointerPosRef.current.y - rect.top) / rect.height));
    const nx = px - 0.5;
    const ny = py - 0.5;

    const rotX = (-ny * 2 * maxTilt).toFixed(2);
    const rotY = (nx * 2 * maxTilt).toFixed(2);

    el.style.setProperty('--tilt-x', `${rotX}deg`);
    el.style.setProperty('--tilt-y', `${rotY}deg`);
    el.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
    el.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
    el.style.setProperty('--tilt-active', '1');
  }, [maxTilt, targetRef]);

  const onMouseMove = useCallback(
    (e) => {
      if (!isInteractiveEnabledRef.current) return;
      pointerPosRef.current.x = e.clientX;
      pointerPosRef.current.y = e.clientY;
      if (rafIdRef.current === null) {
        rafIdRef.current = requestAnimationFrame(applyFrameTilt);
      }
    },
    [applyFrameTilt]
  );

  const onMouseLeave = useCallback(() => {
    resetCssVars();
  }, [resetCssVars]);

  return {
    ref: targetRef,
    onMouseMove,
    onMouseLeave,
    resetTilt: resetCssVars,
  };
};

export default useTilt3D;
