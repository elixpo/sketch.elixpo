const TAGS =
    /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<\/?[A-Za-z_][\w:.-]*(?:[^"'<>]|"[^"]*"|'[^']*')*>/g;
const ATTRIBUTES = /(\s)([\w:.-]+)(\s*=\s*)(["'])([\s\S]*?)\4/g;

function escapeXml(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&apos;");
}

function readAttributes(tag) {
    const result = {};
    const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
    for (const match of tag.matchAll(ATTRIBUTES)) {
        result[match[2]] = match[5].replace(
            /&(amp|lt|gt|quot|apos);/g,
            (_match, entity) => entities[entity],
        );
    }
    return result;
}

function findTextTags(markup) {
    const result = {};
    for (const match of markup.matchAll(TAGS)) {
        const name = match[0].match(/^<(\/?[\w:.-]+)/)?.[1];
        const tag = {
            markup: match[0],
            start: match.index,
            end: match.index + match[0].length,
        };
        if (name === "g" && !result.group) result.group = tag;
        if (name === "text" && !result.text) result.text = tag;
        if (name === "/text" && result.text) {
            result.close = tag;
            break;
        }
    }
    return result;
}

export function readTextStyle(markup) {
    const text = findTextTags(markup).text;
    const attributes = text ? readAttributes(text.markup) : {};
    for (const declaration of (attributes.style || "").split(";")) {
        const separator = declaration.indexOf(":");
        if (separator < 0) continue;
        const name = declaration.slice(0, separator).trim();
        if (["font-size", "font-family", "fill"].includes(name))
            attributes[name] = declaration.slice(separator + 1).trim();
    }
    return {
        fontSize: Number.parseFloat(attributes["font-size"]) || undefined,
        color: attributes.fill,
        fontFamily: attributes["font-family"],
    };
}

function setAttributes(tag, updates) {
    const remaining = new Map(Object.entries(updates));
    const result = tag.replace(
        ATTRIBUTES,
        (attribute, space, name, equals, quote) => {
            if (!remaining.has(name)) return attribute;
            const value = remaining.get(name);
            remaining.delete(name);
            return `${space}${name}${equals}${quote}${escapeXml(value)}${quote}`;
        },
    );
    const extra = [...remaining]
        .map(([name, value]) => ` ${name}="${escapeXml(value)}"`)
        .join("");
    return result.replace(/\/?>$/, (ending) => `${extra}${ending}`);
}

export function patchTextMarkup(markup, shape, changes, normalized) {
    const tags = findTextTags(markup);
    if (!tags.group || !tags.text || !tags.close) return normalized.groupHTML;
    const edits = [];
    if (changes.x != null || changes.y != null || changes.rotation != null) {
        let transform = readAttributes(tags.group.markup).transform || "";
        if (changes.x != null || changes.y != null) {
            const dx = normalized.x - shape.x,
                dy = normalized.y - shape.y;
            const translation =
                /^translate\(\s*([-+.\deE]+)(?:[,\s]+([-+.\deE]+))?\s*\)/;
            if (translation.test(transform)) {
                transform = transform.replace(
                    translation,
                    (_match, x, y) =>
                        `translate(${Number(x) + dx}, ${Number(y || 0) + dy})`,
                );
            } else {
                transform = transform
                    ? `translate(${dx}, ${dy}) ${transform}`
                    : `translate(${normalized.x}, ${normalized.y})`;
            }
        }
        if (changes.rotation != null) {
            const rotation = /rotate\(\s*[-+.\deE]+([^)]*)\)/;
            transform = rotation.test(transform)
                ? transform.replace(
                      rotation,
                      (_match, pivot) =>
                          `rotate(${normalized.rotation}${pivot})`,
                  )
                : `${transform} rotate(${normalized.rotation - (shape.rotation || 0)}, 0, 0)`.trim();
        }
        edits.push({
            ...tags.group,
            markup: setAttributes(tags.group.markup, {
                transform,
                "data-x": normalized.x,
                "data-y": normalized.y,
            }),
        });
    }
    const style = {};
    if (changes.fontSize != null) {
        style["font-size"] = normalized.mcpFontSize;
        style["data-initial-size"] = normalized.mcpFontSize;
    }
    if (changes.color != null) {
        style.fill = normalized.mcpColor;
        style["data-initial-color"] = normalized.mcpColor;
    }
    if (changes.fontFamily != null) {
        style["font-family"] = normalized.mcpFontFamily;
        style["data-initial-font"] = normalized.mcpFontFamily;
    }
    const inlineStyle = readAttributes(tags.text.markup).style;
    if (inlineStyle && Object.keys(style).length) {
        style.style = inlineStyle.replace(
            /(^|;)(\s*)(font-size|font-family|fill)(\s*:)[^;]*/g,
            (declaration, separator, space, name, colon) =>
                Object.hasOwn(style, name)
                    ? `${separator}${space}${name}${colon} ${style[name]}`
                    : declaration,
        );
    }
    if (Object.keys(style).length)
        edits.push({
            ...tags.text,
            markup: setAttributes(tags.text.markup, style),
        });
    if (changes.text != null) {
        const x = readAttributes(tags.text.markup).x || "0";
        const content = normalized.mcpText
            .split("\n")
            .map(
                (line, index) =>
                    `<tspan x="${escapeXml(x)}" dy="${index ? "1.2em" : 0}">${escapeXml(line || " ")}</tspan>`,
            )
            .join("");
        edits.push({
            start: tags.text.end,
            end: tags.close.start,
            markup: content,
        });
    }
    for (const edit of edits.sort((a, b) => b.start - a.start))
        markup =
            markup.slice(0, edit.start) + edit.markup + markup.slice(edit.end);
    return markup;
}
