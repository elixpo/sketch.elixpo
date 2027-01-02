import assert from "node:assert/strict";
import test from "node:test";
import { applyScenePatch, createEmptyScene } from "../src/mcp/scene.js";

function browserText() {
    return {
        type: "text",
        shapeID: "browser-text",
        x: 10,
        y: 20,
        rotation: 30,
        groupId: "old",
        groupHTML: `<g id="browser-text" data-x="10" data-y="20" transform="translate(10, 20) rotate(30, 40, 15)"><text id="browser-text-text" x="12" font-size="64px" fill="#ff0000" font-family="lixCode" text-anchor="middle" data-initial-size="64"><tspan font-weight="bold">Hello</tspan><tspan dy="1.2em">world</tspan></text></g>`,
    };
}

function update(shape, changes) {
    const scene = { ...createEmptyScene(), shapes: [shape] };
    const before = structuredClone(scene);
    const result = applyScenePatch(scene, [
        { op: "update", shapeID: shape.shapeID, changes },
    ]).scene.shapes[0];
    assert.deepEqual(scene, before);
    return result;
}

test("position-only browser text updates retain typography, alignment, and rich spans", () => {
    const moved = update(browserText(), { x: 100, y: 200 });
    assert.equal(moved.mcpFontSize, 64);
    assert.equal(moved.mcpColor, "#ff0000");
    assert.equal(moved.mcpFontFamily, "lixCode");
    assert.equal(moved.mcpText, "Hello\nworld");
    assert.ok(moved.groupHTML.includes('font-size="64px"'));
    assert.ok(moved.groupHTML.includes('text-anchor="middle"'));
    assert.ok(
        moved.groupHTML.includes('<tspan font-weight="bold">Hello</tspan>'),
    );
    assert.ok(
        moved.groupHTML.includes("translate(100, 200) rotate(30, 40, 15)"),
    );
});

test("metadata-only changes preserve markup exactly and permit clearing groupId", () => {
    const shape = browserText();
    const updated = update(shape, { groupId: null });
    assert.equal(updated.groupId, null);
    assert.equal(updated.groupHTML, shape.groupHTML);
});

test("content changes keep existing typography and text anchor", () => {
    const updated = update(browserText(), { text: "New <label>\nSecond line" });
    assert.ok(updated.groupHTML.includes('font-size="64px"'));
    assert.ok(updated.groupHTML.includes('fill="#ff0000"'));
    assert.ok(updated.groupHTML.includes('font-family="lixCode"'));
    assert.ok(updated.groupHTML.includes('text-anchor="middle"'));
    assert.ok(
        updated.groupHTML.includes(
            '<tspan x="12" dy="0">New &lt;label&gt;</tspan>',
        ),
    );
    assert.equal(updated.mcpText, "New <label>\nSecond line");
});

test("explicit style changes affect only requested properties", () => {
    const updated = update(browserText(), { fontSize: 32 });
    assert.equal(updated.mcpFontSize, 32);
    assert.ok(updated.groupHTML.includes('font-size="32"'));
    assert.ok(updated.groupHTML.includes('data-initial-size="32"'));
    assert.ok(updated.groupHTML.includes('fill="#ff0000"'));
    assert.ok(updated.groupHTML.includes('font-family="lixCode"'));
    assert.ok(
        updated.groupHTML.includes('<tspan font-weight="bold">Hello</tspan>'),
    );
    const recolored = update(updated, {
        color: "#008800",
        fontFamily: "Font & Family",
    });
    assert.ok(recolored.groupHTML.includes('font-family="Font &amp; Family"'));
    assert.ok(recolored.groupHTML.includes('fill="#008800"'));
    assert.equal(recolored.mcpFontSize, 32);
});

test("rotation changes preserve the stored pivot and styling", () => {
    const updated = update(browserText(), { rotation: 60 });
    assert.ok(updated.groupHTML.includes("rotate(60, 40, 15)"));
    assert.ok(updated.groupHTML.includes('font-size="64px"'));
});

test("MCP-created text retains existing fields unless explicitly replaced", () => {
    const shape = applyScenePatch(createEmptyScene(), [
        {
            op: "add",
            shape: {
                type: "text",
                shapeID: "mcp-text",
                text: "MCP",
                fontSize: 48,
                color: "#123456",
                fontFamily: "lixCode",
            },
        },
    ]).scene.shapes[0];
    const updated = update(shape, { x: 50, text: "Changed" });
    assert.equal(updated.mcpFontSize, 48);
    assert.equal(updated.mcpColor, "#123456");
    assert.equal(updated.mcpFontFamily, "lixCode");
    assert.equal(updated.mcpText, "Changed");
});

test("supports single-quoted attributes and preserves matrix transforms on movement", () => {
    const shape = {
        ...browserText(),
        groupHTML: `<g id='browser-text' transform='matrix(1, 0, 0, 1, 10, 20)'><text font-size='72' fill='#008800' font-family='A &amp; B'>Hello</text></g>`,
    };
    const moved = update(shape, { x: 30 });
    assert.equal(moved.mcpFontFamily, "A & B");
    assert.equal(moved.mcpFontSize, 72);
    assert.ok(
        moved.groupHTML.includes("translate(20, 0) matrix(1, 0, 0, 1, 10, 20)"),
    );
});

test("keeps inline typography and applies explicit changes over inline declarations", () => {
    const shape = {
        ...browserText(),
        groupHTML:
            '<g><text style="font-size: 50px; fill: #008800; font-family: lixCode; font-weight: bold">Styled</text></g>',
    };
    const moved = update(shape, { groupId: null });
    assert.equal(moved.groupHTML, shape.groupHTML);
    assert.equal(moved.mcpFontSize, 50);
    assert.equal(moved.mcpColor, "#008800");
    const changed = update(moved, { fontSize: 30, color: "#ff0000" });
    assert.ok(
        changed.groupHTML.includes(
            "font-size: 30; fill: #ff0000; font-family: lixCode; font-weight: bold",
        ),
    );
});

test("ignores fake text tags in comments and preserves quoted greater-than signs", () => {
    const shape = {
        ...browserText(),
        groupHTML:
            '<g><!-- <text font-size="10">fake</text> --><text data-note="a > b" font-size="64" fill="#ff0000">Real</text></g>',
    };
    const changed = update(shape, { text: "Updated" });
    assert.equal(changed.mcpFontSize, 64);
    assert.ok(
        changed.groupHTML.includes('<!-- <text font-size="10">fake</text> -->'),
    );
    assert.ok(changed.groupHTML.includes('data-note="a > b"'));
});
