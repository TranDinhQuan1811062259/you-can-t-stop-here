/**
 * Pure vector & idle suspension math for IdleMistVeil.
 * Guarantees NaN-safe swipe/click wind calculation when start and end coordinates match.
 */

export const DEFAULT_IDLE_MIST_MS = 50000;
export const FAN_AWAY_DURATION_MS = 620;
export const WIPE_GRACE_MS = 550;
export const AUTO_DISPERSE_WIPE_RATIO = 0.4;
export const WIPE_GRID_COLS = 24;
export const WIPE_GRID_ROWS = 14;

/**
 * Creates a compact sample grid to track wiped frosted window coverage.
 */
export const createWipeCoverageGrid = (cols = WIPE_GRID_COLS, rows = WIPE_GRID_ROWS) => {
  return {
    cols,
    rows,
    totalCells: cols * rows,
    cells: new Uint8Array(cols * rows),
    wipedCount: 0,
  };
};

/**
 * Marks grid cells covered by a circular wipe brush and returns newly marked count.
 */
export const markWipedGridCells = (grid, vpWidth, vpHeight, x, y, brushRadius) => {
  if (!grid || !vpWidth || !vpHeight || brushRadius <= 0) return 0;

  const cellW = vpWidth / grid.cols;
  const cellH = vpHeight / grid.rows;
  const effectiveRadius = brushRadius * 0.85;
  const radiusSq = effectiveRadius * effectiveRadius;

  const minCol = Math.max(0, Math.floor((x - effectiveRadius) / cellW));
  const maxCol = Math.min(grid.cols - 1, Math.floor((x + effectiveRadius) / cellW));
  const minRow = Math.max(0, Math.floor((y - effectiveRadius) / cellH));
  const maxRow = Math.min(grid.rows - 1, Math.floor((y + effectiveRadius) / cellH));

  let newlyWiped = 0;
  for (let row = minRow; row <= maxRow; row += 1) {
    const centerY = (row + 0.5) * cellH;
    const dy = centerY - y;
    for (let col = minCol; col <= maxCol; col += 1) {
      const idx = row * grid.cols + col;
      if (grid.cells[idx] === 1) continue;
      const centerX = (col + 0.5) * cellW;
      const dx = centerX - x;
      if (dx * dx + dy * dy <= radiusSq) {
        grid.cells[idx] = 1;
        grid.wipedCount += 1;
        newlyWiped += 1;
      }
    }
  }

  return newlyWiped;
};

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
