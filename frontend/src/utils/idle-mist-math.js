/**
 * Pure vector & idle suspension math for IdleMistVeil.
 * Guarantees NaN-safe swipe/click wind calculation when start and end coordinates match.
 */

export const DEFAULT_IDLE_MIST_MS = 50000;
export const FAN_AWAY_DURATION_MS = 650;

/**
 * Computes a normalized fan-away wind vector and force from start/end pointer points.
 * Never produces NaN even when startPoint and endPoint are identical (tap / click in place).
 */
export const computeSwipeVector = (startPoint, endPoint) => {
  const sx = Number(startPoint?.x);
  const sy = Number(startPoint?.y);
  const ex = Number(endPoint?.x);
  const ey = Number(endPoint?.y);

  if (!Number.isFinite(sx) || !Number.isFinite(sy) || !Number.isFinite(ex) || !Number.isFinite(ey)) {
    return {
      dx: 0,
      dy: -1,
      dirX: 0,
      dirY: -0.65,
      angleRad: -Math.PI / 2,
      distance: 0,
      force: 1,
      mode: 'tap',
    };
  }

  const dx = ex - sx;
  const dy = ey - sy;
  const distance = Math.hypot(dx, dy);

  if (!Number.isFinite(distance) || distance < 8) {
    return {
      dx: 0,
      dy: -1,
      dirX: 0,
      dirY: -0.65,
      angleRad: -Math.PI / 2,
      distance: 0,
      force: 1,
      mode: 'tap',
    };
  }

  return {
    dx,
    dy,
    dirX: dx / distance,
    dirY: dy / distance,
    angleRad: Math.atan2(dy, dx),
    distance,
    force: Math.min(2.8, Math.max(1.15, distance / 85)),
    mode: 'swipe',
  };
};

/**
 * Evaluates whether automatic idle mist veil should be temporarily suspended.
 */
export const shouldSuspendIdleMist = ({
  isEditingModalOpen = false,
  hasFocusedEditable = false,
  hasPlayingVideo = false,
  isAiBotOpen = false,
} = {}) => {
  return Boolean(isEditingModalOpen || hasFocusedEditable || hasPlayingVideo || isAiBotOpen);
};
