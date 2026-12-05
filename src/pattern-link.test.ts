import { expect, test } from "vite-plus/test";
import { getSchema } from "@tiptap/core";

import { patternLinks } from "./pattern-link.ts";
import TextExtensions from "./nodes/text.ts";
import CodeBlockExtension from "./nodes/code-block.ts";
import CodeExtension from "./marks/code.ts";

const schema = getSchema(
  [...TextExtensions, CodeBlockExtension, CodeExtension].map((each) => each.extension),
);

const options = {
  pattern: /\[\[([^[\]\n]+)\]\]/g,
  link: (match: RegExpExecArray) =>
    match[1] === "Plain"
      ? null
      : { href: `/wiki/${match[1]}`, class: match[1] === "New" ? "missing" : undefined },
};

test("text that matches is a link, not in code and not when link() says no", () => {
  const doc = schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "See [[Home]] and [[New]], [[Plain]] " },
          { type: "text", text: "[[Coded]]", marks: [{ type: "code" }] },
        ],
      },
      { type: "codeBlock", content: [{ type: "text", text: "[[Block]]" }] },
    ],
  });
  const found = patternLinks(doc, options)
    .find()
    .map((each) => ({
      text: doc.textBetween(each.from, each.to),
      attrs: (each as unknown as { type: { attrs: Record<string, string> } }).type.attrs,
    }));
  expect(found.map((each) => each.text)).toEqual(["[[Home]]", "[[New]]"]);
  expect(found[0]!.attrs).toMatchObject({ nodeName: "a", href: "/wiki/Home" });
  expect(found[1]!.attrs.class).toBe("rich-text-editor__pattern-link missing");
});
