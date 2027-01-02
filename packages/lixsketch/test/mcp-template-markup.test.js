import assert from "node:assert/strict";
import test from "node:test";
import { createEmptyScene, mergeTemplateScene } from "../src/mcp/scene.js";

function templateWith(markup, shapeID = "text") {
    return {
        ...createEmptyScene(),
        shapes: [{ type: "text", shapeID, x: 0, y: 0, groupHTML: markup }],
    };
}

test("ID remapping preserves element names, labels, and unrelated attributes", () => {
    const template = templateWith(
        '<g id="text"><text id="text-text" font-family="text-font" data-label="text"><tspan>Plain text label</tspan></text></g>',
    );
    const shape = mergeTemplateScene(createEmptyScene(), template).scene
        .shapes[0];
    assert.ok(shape.groupHTML.includes("<text "));
    assert.ok(shape.groupHTML.includes("Plain text label"));
    assert.ok(shape.groupHTML.includes('font-family="text-font"'));
    assert.ok(shape.groupHTML.includes('data-label="text"'));
    assert.ok(shape.groupHTML.includes(`id="${shape.shapeID}-text"`));
});

test("remaps local definitions and references without rewriting literal text", () => {
    const markup = `<g id='text' data-note='text > #paint' data-label="url(#paint)"><defs><linearGradient id="paint"/></defs><text id="text-text" fill="url(#paint)" style="stroke: url('#paint')" aria-labelledby="text-text other">#paint url(#paint) text</text><use href="#text-text"/><use xlink:href='#paint'/><use href="https://example.com/#paint"/></g>`;
    const template = templateWith(markup);
    const first = mergeTemplateScene(createEmptyScene(), template).scene
        .shapes[0];
    const second = mergeTemplateScene(createEmptyScene(), template).scene
        .shapes[0];
    const gradient = first.groupHTML.match(/linearGradient id="([^"]+)"/)[1];
    assert.notEqual(gradient, "paint");
    assert.ok(first.groupHTML.includes(`fill="url(#${gradient})"`));
    assert.ok(first.groupHTML.includes(`style="stroke: url('#${gradient}')"`));
    assert.ok(first.groupHTML.includes(`xlink:href='#${gradient}'`));
    assert.ok(first.groupHTML.includes(`href="#${first.shapeID}-text"`));
    assert.ok(
        first.groupHTML.includes(
            `aria-labelledby="${first.shapeID}-text other"`,
        ),
    );
    assert.ok(first.groupHTML.includes(">#paint url(#paint) text</text>"));
    assert.ok(first.groupHTML.includes("data-note='text > #paint'"));
    assert.ok(first.groupHTML.includes('data-label="url(#paint)"'));
    assert.ok(first.groupHTML.includes("https://example.com/#paint"));
    assert.ok(!second.groupHTML.includes(gradient));
    assert.equal(template.shapes[0].groupHTML, markup);
});

test("preserves comments and CDATA while remapping cross-shape references", () => {
    const template = templateWith(
        '<g id="text"><!-- <text id="text">text</text> --><![CDATA[<text id="text">text</text>]]><text>text</text></g>',
    );
    template.shapes.push({
        type: "icon",
        shapeID: "icon",
        x: 0,
        y: 0,
        width: 24,
        height: 24,
        elementHTML:
            '<svg id="icon"><use href="#text"/><text>icon text</text></svg>',
    });
    const [textShape, icon] = mergeTemplateScene(createEmptyScene(), template)
        .scene.shapes;
    assert.ok(
        textShape.groupHTML.includes('<!-- <text id="text">text</text> -->'),
    );
    assert.ok(
        textShape.groupHTML.includes('<![CDATA[<text id="text">text</text>]]>'),
    );
    assert.ok(icon.elementHTML.includes(`href="#${textShape.shapeID}"`));
    assert.ok(icon.elementHTML.includes(">icon text</text>"));
});

test("handles XML-escaped IDs and attribute quotes", () => {
    const template = templateWith(
        '<g id="a&amp;b"><text id="a&amp;b-text">a&amp;b</text><use href="#a&amp;b-text"/></g>',
        "a&b",
    );
    const shape = mergeTemplateScene(createEmptyScene(), template).scene
        .shapes[0];
    assert.ok(shape.groupHTML.includes(`id="${shape.shapeID}"`));
    assert.ok(shape.groupHTML.includes(`href="#${shape.shapeID}-text"`));
    assert.ok(shape.groupHTML.includes(">a&amp;b</text>"));
});
