import { fitBoundsToViewport } from './ViewportMath.js';

export const DEFAULT_SLIDE_ROW_TOLERANCE = 48;

function isFiniteFrame(shape) {
    if (shape?.shapeName !== 'frame') return false;
    return [shape.x, shape.y, shape.width, shape.height].every(Number.isFinite)
        && shape.width > 0
        && shape.height > 0;
}

/**
 * Order canvas Frames into deterministic slide sequence using transitive
 * top-to-bottom horizontal row bands, then left-to-right within each band.
 */
export function getPresentationSlides(shapes = [], rowTolerance = DEFAULT_SLIDE_ROW_TOLERANCE) {
    if (!Array.isArray(shapes) || shapes.length === 0) return [];
    const tol = Math.max(0, Number.isFinite(Number(rowTolerance)) ? Number(rowTolerance) : DEFAULT_SLIDE_ROW_TOLERANCE);

    const indexed = [];
    for (let i = 0; i < shapes.length; i++) {
        const frame = shapes[i];
        if (!isFiniteFrame(frame)) continue;
        indexed.push({ frame, sourceIndex: i });
    }
    if (indexed.length === 0) return [];

    const sortedTopDown = [...indexed].sort((a, b) => {
        if (a.frame.y !== b.frame.y) return a.frame.y - b.frame.y;
        if (a.frame.x !== b.frame.x) return a.frame.x - b.frame.x;
        return a.sourceIndex - b.sourceIndex;
    });

    const rows = [];
    let currentRow = [];
    let rowAnchorY = null;

    for (const entry of sortedTopDown) {
        if (currentRow.length === 0 || entry.frame.y - rowAnchorY <= tol) {
            if (currentRow.length === 0) rowAnchorY = entry.frame.y;
            currentRow.push(entry);
        } else {
            rows.push(currentRow);
            currentRow = [entry];
            rowAnchorY = entry.frame.y;
        }
    }
    if (currentRow.length > 0) rows.push(currentRow);

    const ordered = [];
    for (const row of rows) {
        row.sort((a, b) => {
            if (a.frame.x !== b.frame.x) return a.frame.x - b.frame.x;
            if (a.frame.y !== b.frame.y) return a.frame.y - b.frame.y;
            return a.sourceIndex - b.sourceIndex;
        });
        ordered.push(...row);
    }

    return ordered.map(({ frame }, index) => {
        const rawTitle = typeof frame.frameName === 'string' ? frame.frameName.trim() : '';
        return {
            index,
            id: frame.shapeID || `slide-${index + 1}`,
            title: rawTitle || `Slide ${index + 1}`,
            frame,
            bounds: {
                x: frame.x,
                y: frame.y,
                width: frame.width,
                height: frame.height,
            },
        };
    });
}

export function clampSlideIndex(index, totalSlides) {
    if (!Number.isFinite(totalSlides) || totalSlides <= 0) return 0;
    const n = Math.trunc(Number(index) || 0);
    return Math.max(0, Math.min(totalSlides - 1, n));
}

export function stepSlideIndex(currentIndex, delta, totalSlides) {
    if (!Number.isFinite(totalSlides) || totalSlides <= 0) return 0;
    const step = Number.isFinite(delta) ? Math.trunc(delta) : 0;
    return clampSlideIndex((Number(currentIndex) || 0) + step, totalSlides);
}

export function computeSlideViewport(bounds, screen, minZoom = 0.2, maxZoom = 30) {
    if (!bounds || !(bounds.width > 0) || !(bounds.height > 0) || !screen?.width || !screen.height) {
        return null;
    }
    return fitBoundsToViewport(bounds, screen, minZoom, maxZoom);
}

export function captureViewportSnapshot(win = typeof window !== 'undefined' ? window : null) {
    if (!win) return null;
    const vbSource = win.currentViewBox || win.svg?.viewBox?.baseVal;
    if (!vbSource) return null;
    const viewBox = {
        x: Number(vbSource.x),
        y: Number(vbSource.y),
        width: Number(vbSource.width),
        height: Number(vbSource.height),
    };
    if (!Object.values(viewBox).every(Number.isFinite) || viewBox.width <= 0 || viewBox.height <= 0) {
        return null;
    }
    const zoom = Number(win.currentZoom);
    return {
        zoom: Number.isFinite(zoom) && zoom > 0 ? zoom : 1,
        viewBox,
    };
}

export function focusPresentationFrame(frame, win = typeof window !== 'undefined' ? window : null) {
    if (!frame || !win) return false;
    if (typeof win.__zoomToShapes === 'function') {
        return Boolean(win.__zoomToShapes([frame]));
    }
    return false;
}

export function restoreViewportSnapshot(snapshot, win = typeof window !== 'undefined' ? window : null) {
    if (!snapshot || !win) return false;
    if (typeof win.__applyViewport === 'function') {
        win.__applyViewport(snapshot.zoom, snapshot.viewBox);
        return true;
    }
    return false;
}

export function requestPresentationStart(uiStore, { onEmpty, shapes } = {}) {
    const slides = getPresentationSlides(
        shapes ?? (typeof window !== 'undefined' ? window.shapes : []) ?? []
    );
    if (slides.length === 0) {
        onEmpty?.();
        return false;
    }
    uiStore?.getState?.().openPresentationMode?.();
    return true;
}
