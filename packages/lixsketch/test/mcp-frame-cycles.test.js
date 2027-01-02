import assert from "node:assert/strict";
import test from "node:test";
import {
    applyScenePatch,
    createEmptyScene,
    mergeTemplateScene,
    validateScene,
} from "../src/mcp/scene.js";
import { createLixSketchMcpServer } from "../src/mcp/server.js";
import { MemorySceneStore } from "../src/mcp/store.js";

const frame = (shapeID, parentFrame = null) => ({
    type: "frame",
    shapeID,
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    parentFrame,
});

test("rejects self-parenting without changing the scene", () => {
    const scene = createEmptyScene();
    const before = structuredClone(scene);
    assert.throws(
        () =>
            applyScenePatch(scene, [
                { op: "add", shape: frame("self", "self") },
            ]),
        /containment cycle/i,
    );
    assert.deepEqual(scene, before);
});

test("rejects a cycle created by updating an ancestor frame", () => {
    const scene = applyScenePatch(createEmptyScene(), [
        { op: "add", shape: frame("a") },
        { op: "add", shape: frame("b", "a") },
        { op: "add", shape: frame("c", "b") },
    ]).scene;
    const before = structuredClone(scene);
    assert.throws(
        () =>
            applyScenePatch(scene, [
                { op: "update", shapeID: "a", changes: { parentFrame: "c" } },
            ]),
        /containment cycle/i,
    );
    assert.deepEqual(scene, before);
});

test("validates cycles in saved containedShapeIDs as well as parentFrame", () => {
    for (const shapes of [
        [frame("a", "b"), frame("b", "a")],
        [
            { ...frame("a"), containedShapeIDs: ["b"] },
            { ...frame("b"), containedShapeIDs: ["a"] },
        ],
        [{ ...frame("a"), containedShapeIDs: ["a"] }],
    ]) {
        const scene = { ...createEmptyScene(), shapes };
        assert.equal(validateScene(scene).valid, false);
        assert.throws(
            () => mergeTemplateScene(createEmptyScene(), scene),
            /containment cycle/i,
        );
    }
});

test("accepts deep valid nesting and ordinary shared parents", () => {
    const shapes = Array.from({ length: 4500 }, (_, index) =>
        frame(`f${index}`, index ? `f${index - 1}` : null),
    );
    shapes.push(frame("sibling", "f0"));
    assert.equal(validateScene({ ...createEmptyScene(), shapes }).valid, true);
});

test("rejects cyclic MCP patches and dry runs without writing the store", async () => {
    const original = createEmptyScene();
    const store = new MemorySceneStore(original);
    const server = createLixSketchMcpServer({ store });
    for (const dryRun of [true, false]) {
        const result = await server.callTool("canvas_apply_patch", {
            dryRun,
            operations: [{ op: "add", shape: frame("self", "self") }],
        });
        assert.equal(result.isError, true);
        assert.match(result.structuredContent.error, /containment cycle/i);
        assert.deepEqual(await store.read(), original);
    }
});
