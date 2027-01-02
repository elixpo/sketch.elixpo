import assert from "node:assert/strict";
import test from "node:test";
import {
    applyScenePatch,
    createEmptyScene,
    mergeTemplateScene,
} from "../src/mcp/scene.js";

function groupedTemplate() {
    return applyScenePatch(createEmptyScene(), [
        {
            op: "add",
            shape: { type: "rectangle", shapeID: "a", groupId: "shared" },
        },
        {
            op: "add",
            shape: { type: "circle", shapeID: "b", groupId: "shared" },
        },
        {
            op: "add",
            shape: { type: "rectangle", shapeID: "c", groupId: "other" },
        },
        { op: "add", shape: { type: "rectangle", shapeID: "ungrouped" } },
    ]).scene;
}

test("template groups stay together without joining groups in the destination", () => {
    const template = groupedTemplate();
    const destination = structuredClone(template);
    const original = structuredClone(template);
    const result = mergeTemplateScene(destination, template).scene;
    const [a, b, c, ungrouped] = result.shapes.slice(4);
    assert.equal(a.groupId, b.groupId);
    assert.notEqual(a.groupId, "shared");
    assert.notEqual(c.groupId, "other");
    assert.notEqual(a.groupId, c.groupId);
    assert.equal(ungrouped.groupId, null);
    assert.deepEqual(template, original);
    assert.deepEqual(destination, original);
});

test("repeated template insertions get independent group IDs", () => {
    const template = groupedTemplate();
    const first = mergeTemplateScene(createEmptyScene(), template).scene;
    const second = mergeTemplateScene(first, template).scene;
    assert.notEqual(second.shapes[0].groupId, second.shapes[4].groupId);
    assert.equal(
        second.shapes.filter(
            (shape) => shape.groupId === second.shapes[0].groupId,
        ).length,
        2,
    );
    assert.equal(
        second.shapes.filter(
            (shape) => shape.groupId === second.shapes[4].groupId,
        ).length,
        2,
    );
});
