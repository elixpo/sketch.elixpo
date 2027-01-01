import { describe, expect, it, vi } from 'vitest';
import {
    captureViewportSnapshot,
    clampSlideIndex,
    computeSlideViewport,
    DEFAULT_SLIDE_ROW_TOLERANCE,
    focusPresentationFrame,
    getPresentationSlides,
    requestPresentationStart,
    restoreViewportSnapshot,
    stepSlideIndex,
} from '../../src/core/PresentationMode.js';

describe('PresentationMode helpers', () => {
    it('filters non-frames and degenerate frames and sorts row-banded slides deterministically', () => {
        const shapes = [
            { shapeName: 'rectangle', x: 0, y: 0, width: 200, height: 100 },
            { shapeName: 'frame', shapeID: 'bad-size', x: 0, y: 0, width: 0, height: 100 },
            { shapeName: 'frame', shapeID: 'f4', frameName: '  Wrap Up ', x: 520, y: 310, width: 400, height: 300 },
            { shapeName: 'frame', shapeID: 'f2', frameName: '', x: 540, y: 35, width: 400, height: 220 },
            { shapeName: 'frame', shapeID: 'f3', frameName: 'Architecture', x: 40, y: 295, width: 420, height: 260 },
            { shapeName: 'frame', shapeID: 'f1', frameName: 'Intro', x: 20, y: 10, width: 400, height: 220 },
        ];

        const slides = getPresentationSlides(shapes, DEFAULT_SLIDE_ROW_TOLERANCE);

        expect(slides.map((slide) => slide.id)).toEqual(['f1', 'f2', 'f3', 'f4']);
        expect(slides.map((slide) => slide.title)).toEqual([
            'Intro',
            'Slide 2',
            'Architecture',
            'Wrap Up',
        ]);
        expect(slides.map((slide) => slide.index)).toEqual([0, 1, 2, 3]);
    });

    it('clamps and steps slide indices safely within range', () => {
        expect(clampSlideIndex(-3, 4)).toBe(0);
        expect(clampSlideIndex(9, 4)).toBe(3);
        expect(clampSlideIndex(2, 4)).toBe(2);
        expect(clampSlideIndex(1, 0)).toBe(0);

        expect(stepSlideIndex(0, -1, 4)).toBe(0);
        expect(stepSlideIndex(1, 1, 4)).toBe(2);
        expect(stepSlideIndex(3, 1, 4)).toBe(3);
        expect(stepSlideIndex(0, 2, 0)).toBe(0);
    });

    it('computes centered slide viewports and returns null for invalid inputs', () => {
        const vp = computeSlideViewport(
            { x: 100, y: 50, width: 800, height: 400 },
            { width: 1200, height: 800 }
        );
        expect(vp).not.toBeNull();
        expect(vp.zoom).toBeGreaterThan(0);
        expect(vp.viewBox.width).toBeGreaterThan(800);
        expect(vp.viewBox.height).toBeGreaterThan(400);

        expect(computeSlideViewport(null, { width: 1200, height: 800 })).toBeNull();
        expect(
            computeSlideViewport({ x: 0, y: 0, width: 0, height: 400 }, { width: 1200, height: 800 })
        ).toBeNull();
    });

    it('captures, focuses, and restores viewport snapshots through window bridges', () => {
        const frame = { shapeName: 'frame', shapeID: 'f1', x: 10, y: 20, width: 640, height: 360 };
        const fakeWin = {
            currentZoom: 1.5,
            currentViewBox: { x: -40, y: 12, width: 800, height: 500 },
            __zoomToShapes: vi.fn(() => true),
            __applyViewport: vi.fn(() => true),
        };

        const snapshot = captureViewportSnapshot(fakeWin);
        expect(snapshot).toEqual({
            zoom: 1.5,
            viewBox: { x: -40, y: 12, width: 800, height: 500 },
        });

        expect(focusPresentationFrame(frame, fakeWin)).toBe(true);
        expect(fakeWin.__zoomToShapes).toHaveBeenCalledWith([frame]);

        expect(restoreViewportSnapshot(snapshot, fakeWin)).toBe(true);
        expect(fakeWin.__applyViewport).toHaveBeenCalledWith(1.5, {
            x: -40,
            y: 12,
            width: 800,
            height: 500,
        });

        expect(captureViewportSnapshot(null)).toBeNull();
        expect(focusPresentationFrame(null, fakeWin)).toBe(false);
        expect(restoreViewportSnapshot(null, fakeWin)).toBe(false);
    });

    it('notifies onEmpty when no frames exist and opens presentation mode otherwise', () => {
        const openPresentationMode = vi.fn();
        const uiStore = { getState: () => ({ openPresentationMode }) };
        const onEmpty = vi.fn();

        expect(
            requestPresentationStart(uiStore, {
                onEmpty,
                shapes: [{ shapeName: 'rectangle', x: 0, y: 0, width: 100, height: 80 }],
            })
        ).toBe(false);
        expect(onEmpty).toHaveBeenCalledTimes(1);
        expect(openPresentationMode).not.toHaveBeenCalled();

        expect(
            requestPresentationStart(uiStore, {
                onEmpty,
                shapes: [{ shapeName: 'frame', shapeID: 'f1', x: 0, y: 0, width: 500, height: 300 }],
            })
        ).toBe(true);
        expect(openPresentationMode).toHaveBeenCalledTimes(1);
    });
});
