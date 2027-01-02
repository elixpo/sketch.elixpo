// A DOM-free scan of opening tags. Quoted '>' characters, comments, and CDATA
// must not turn literal text into attributes during headless template imports.
const TOKENS =
    /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<[A-Za-z_][\w:.-]*(?:[^"'<>]|"[^"]*"|'[^']*')*>/g;
const ATTRIBUTES = /(\s)([\w:.-]+)(\s*=\s*)(["'])([\s\S]*?)\4/g;
const ID_LISTS = new Set([
    "aria-labelledby",
    "aria-describedby",
    "aria-controls",
    "aria-owns",
    "aria-flowto",
    "aria-details",
    "aria-activedescendant",
]);
const URL_ATTRIBUTES = new Set([
    "fill",
    "stroke",
    "filter",
    "clip-path",
    "mask",
    "marker",
    "marker-start",
    "marker-mid",
    "marker-end",
    "cursor",
    "style",
]);

function decode(value) {
    const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
    return value.replace(
        /&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi,
        (match, entity) => {
            if (!entity.startsWith("#")) return entities[entity] ?? match;
            const point =
                entity[1].toLowerCase() === "x"
                    ? Number.parseInt(entity.slice(2), 16)
                    : Number(entity.slice(1));
            return point <= 0x10ffff ? String.fromCodePoint(point) : match;
        },
    );
}

function encode(value, quote) {
    return value
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(quote, quote === '"' ? "&quot;" : "&apos;");
}

function mapAttributes(markup, map) {
    return markup.replace(TOKENS, (tag) => {
        if (tag.startsWith("<!") || tag.startsWith("<?")) return tag;
        return tag.replace(
            ATTRIBUTES,
            (attribute, space, name, equals, quote, raw) => {
                const value = decode(raw);
                const mapped = map(name, value);
                return mapped === value
                    ? attribute
                    : `${space}${name}${equals}${quote}${encode(mapped, quote)}${quote}`;
            },
        );
    });
}

export function createTemplateSvgIdMap(shapes, shapeIds) {
    const ids = new Map(shapeIds);
    for (const shape of shapes) {
        for (const markup of [shape.groupHTML, shape.elementHTML]) {
            if (typeof markup !== "string") continue;
            mapAttributes(markup, (name, value) => {
                if (name === "id" && value && !ids.has(value)) {
                    const prefix = `${shape.shapeID}-`;
                    ids.set(
                        value,
                        value.startsWith(prefix)
                            ? `${shapeIds.get(shape.shapeID)}${value.slice(shape.shapeID.length)}`
                            : `svg-${crypto.randomUUID()}`,
                    );
                }
                return value;
            });
        }
    }
    return ids;
}

export function remapSvgIds(markup, ids) {
    return mapAttributes(markup, (name, value) => {
        if (name === "id") return ids.get(value) ?? value;
        if (
            (name === "href" || name === "xlink:href") &&
            value.startsWith("#")
        ) {
            return ids.has(value.slice(1))
                ? `#${ids.get(value.slice(1))}`
                : value;
        }
        if (ID_LISTS.has(name))
            return value.replace(/\S+/g, (id) => ids.get(id) ?? id);
        if (!URL_ATTRIBUTES.has(name)) return value;
        return value.replace(
            /url\(\s*(["']?)#([^\s"'()]+)\1\s*\)/g,
            (reference, quote, id) =>
                ids.has(id)
                    ? `url(${quote}#${ids.get(id)}${quote})`
                    : reference,
        );
    });
}
