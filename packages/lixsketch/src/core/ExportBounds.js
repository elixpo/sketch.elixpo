import { getCommandShapeBounds } from './CanvasCommands.js';
import { unionBounds } from './ViewportMath.js';

export const EXPORT_SCOPES = Object.freeze({
    CONTENT: 'content',
    SELECTION: 'selection',
    VIEWPORT: 'viewport',
});

export const DEFAULT_EXPORT_PADDING = 24;

export function getSelectedShapesForExport(win = typeof window !== 'undefined' ? window : null) {
    if (!win) return [];
    const selected = win.multiSelection?.selectedShapes;
    if (selected && selected.size > 0) return [...selected];
    if (win.currentShape?.isSelected) return [win.currentShape];
    return [];
}

export function normalizeViewBox(viewBox, fallback = { x: 0, y: 0, width: 800, height: 600 }) {
    if (
        viewBox &&
        [viewBox.x, viewBox.y, viewBox.width, viewBox.height].every(Number.isFinite) &&
        viewBox.width > 0 &&
        viewBox.height > 0
    ) {
        return {
            x: viewBox.x,
            y: viewBox.y,
            width: viewBox.width,
            height: viewBox.height,
        };
    }
    return { ...fallback };
}

export function parseSvgViewBox(svgEl) {
    if (!svgEl) return null;
    const attr = typeof svgEl.getAttribute === 'function' ? svgEl.getAttribute('viewBox') : null;
    if (attr) {
        const parts = attr.trim().split(/[\s,]+/).map(Number);
        if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
            return { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
        }
    }
    const base = svgEl.viewBox?.baseVal;
    if (base && [base.x, base.y, base.width, base.height].every(Number.isFinite) && base.width > 0 && base.height > 0) {
        return { x: base.x, y: base.y, width: base.width, height: base.height };
    }
    return null;
}

export function computeExportViewBox({
    scope = EXPORT_SCOPES.VIEWPORT,
    shapes = [],
    selectedShapes = [],
    viewport = null,
    padding = DEFAULT_EXPORT_PADDING,
    win = typeof window !== 'undefined' ? window : null,
    getBounds = (shape) => getCommandShapeBounds(shape, win),
} = {}) {
    const fallbackViewport = normalizeViewBox(viewport);
    if (scope === EXPORT_SCOPES.VIEWPORT) {
        return fallbackViewport;
    }

    const targets = scope === EXPORT_SCOPES.SELECTION ? selectedShapes : shapes;
    const bounds = unionBounds((targets || []).map(getBounds));
    if (!bounds) {
        return fallbackViewport;
    }

    const pad = Math.max(0, Number.isFinite(Number(padding)) ? Number(padding) : 0);
    return {
        x: bounds.x - pad,
        y: bounds.y - pad,
        width: Math.max(1, bounds.width + pad * 2),
        height: Math.max(1, bounds.height + pad * 2),
    };
}

function collectLiveExportNodes(selectedShapes) {
    const keepNodes = new Set();
    const visitShape = (shape, visited = new Set()) => {
        if (!shape || visited.has(shape)) return;
        visited.add(shape);
        if (shape.group) keepNodes.add(shape.group);
        if (shape.element) keepNodes.add(shape.element);
        if (shape.shapeName === 'frame') {
            if (shape.clipGroup) keepNodes.add(shape.clipGroup);
            for (const child of shape.containedShapes || []) {
                visitShape(child, visited);
            }
        }
    };
    for (const shape of selectedShapes || []) {
        visitShape(shape);
    }
    return keepNodes;
}

/**
 * Filter a freshly cloned export `<svg>` so only elements belonging to
 * `selectedShapes` (plus `<defs>` / `<style>`) remain visible.
 * Must run before removing selection handles so live/cloned trees align 1:1.
 */
export function pruneSvgCloneToSelection(clone, sourceSvg, selectedShapes) {
    if (!clone || !sourceSvg || !selectedShapes?.length) return clone;
    const keepLiveNodes = collectLiveExportNodes(selectedShapes);
    if (keepLiveNodes.size === 0) return clone;

    const keepCloneNodes = new Set();
    const markKeptNodes = (srcNode, cloneNode) => {
        if (!srcNode || !cloneNode) return false;
        const tag = (cloneNode.tagName || '').toLowerCase();
        if (tag === 'defs' || tag === 'style' || tag === 'title' || tag === 'desc') {
            keepCloneNodes.add(cloneNode);
            return true;
        }
        if (keepLiveNodes.has(srcNode)) {
            const markSubtree = (node) => {
                keepCloneNodes.add(node);
                const children = node.children || [];
                for (let i = 0; i < children.length; i++) {
                    markSubtree(children[i]);
                }
            };
            markSubtree(cloneNode);
            return true;
        }
        let hasKeptDescendant = false;
        const srcChildren = srcNode.children || [];
        const cloneChildren = cloneNode.children || [];
        const count = Math.min(srcChildren.length, cloneChildren.length);
        for (let i = 0; i < count; i++) {
            if (markKeptNodes(srcChildren[i], cloneChildren[i])) {
                hasKeptDescendant = true;
            }
        }
        if (hasKeptDescendant) {
            keepCloneNodes.add(cloneNode);
        }
        return hasKeptDescendant;
    };

    const srcChildren = sourceSvg.children || [];
    const cloneChildren = clone.children || [];
    const count = Math.min(srcChildren.length, cloneChildren.length);
    for (let i = 0; i < count; i++) {
        markKeptNodes(srcChildren[i], cloneChildren[i]);
    }

    const pruneUnkept = (node) => {
        const children = [...(node.children || [])];
        for (const child of children) {
            if (!keepCloneNodes.has(child)) {
                child.remove();
            } else if (!keepLiveNodes.has(child)) {
                pruneUnkept(child);
            }
        }
    };
    pruneUnkept(clone);
    return clone;
}
