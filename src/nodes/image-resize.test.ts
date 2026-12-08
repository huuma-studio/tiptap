// @vitest-environment happy-dom
// The image's resize handle as it's used: an editor hydrated in the page (as
// an island), an image selected, the handle dragged, double-clicked and used
// with the keys.
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { jsx } from "@huuma/ui/jsx-runtime";
import { renderToStringSync } from "@huuma/ui/server";
import { launch } from "@huuma/ui/browser";
import type { Editor as Tiptap } from "@tiptap/core";

import { RichTextEditor } from "../editor/mod.ts";
import MarkdownExtension from "../markdown/mod.ts";
import TextExtensions from "./text.ts";
import TableExtensions from "./table.ts";
import { ImageExtension, MIN_IMAGE_WIDTH } from "./image.ts";

const extensions = [
  ...TextExtensions,
  ...TableExtensions,
  ImageExtension({ allowSrc: (src) => src.startsWith("/files/") }),
  MarkdownExtension,
];

/** happy-dom lays nothing out: images are 400 by 200, paragraphs 600 wide. */
beforeEach(() => {
  vi.spyOn(globalThis.HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const [width, height] =
      this.tagName === "IMG" ? [400, 200] : this.tagName === "P" ? [600, 24] : [0, 0];
    return { width, height, top: 0, left: 0, right: width, bottom: height, x: 0, y: 0 } as DOMRect;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  globalThis.document.body.innerHTML = "";
});

let islands = 0;

/** An editor with `content`, hydrated in the page, its first image selected. */
async function editorWith(content: string) {
  let editor: Tiptap | null = null;
  const props = {
    editable: true,
    extensions,
    content,
    toolbar: "bubble",
    "on-create": (created: Tiptap) => (editor = created),
  };
  const id = `image${++islands}`;
  globalThis.document.body.innerHTML = `<!--start_island_${id}-->${renderToStringSync(
    jsx(RichTextEditor, props),
  )}<!--end_island_${id}-->`;
  launch([{ fn: RichTextEditor, props, islandId: id }], {});
  await new Promise((resolve) => setTimeout(resolve));
  if (!editor) throw new Error("no editor");
  const tiptap = editor as Tiptap;
  let pos = -1;
  tiptap.state.doc.descendants((node, at) => {
    if (pos < 0 && node.type.name === "image") pos = at;
  });
  tiptap.chain().focus().setNodeSelection(pos).run();
  await new Promise((resolve) => setTimeout(resolve));
  return { editor: tiptap, pos };
}

const handle = () =>
  globalThis.document.querySelector<HTMLElement>(".rich-text-editor__image-resize");

const pointer = (target: EventTarget, type: string, clientX: number, pointerId = 1) =>
  target.dispatchEvent(
    new PointerEvent(type, { pointerId, clientX, button: 0, bubbles: true, cancelable: true }),
  );

test("a selected image has the handle, on its right edge, its width as its value", async () => {
  await editorWith("![](/files/1)");
  const resize = handle();
  expect(resize).not.toBeNull();
  expect(resize!.getAttribute("role")).toBe("separator");
  expect(resize!.getAttribute("aria-valuenow")).toBe("400");
  expect(resize!.getAttribute("aria-valuemin")).toBe(String(MIN_IMAGE_WIDTH));
  expect(resize!.getAttribute("aria-valuemax")).toBe("600");
  expect(resize!.style.left).toBe("400px");
});

test("dragging the handle shows the width as it goes, then sets it once; the image stays selected", async () => {
  const { editor, pos } = await editorWith("![](/files/1)");
  let changes = 0;
  editor.on("transaction", ({ transaction }) => {
    if (transaction.docChanged) changes++;
  });
  pointer(handle()!, "pointerdown", 400);
  pointer(globalThis.document, "pointermove", 250);
  expect(handle()!.getAttribute("aria-valuenow")).toBe("250");
  expect((editor.view.nodeDOM(pos) as HTMLElement).style.width).toBe("250px");
  expect(changes).toBe(0);
  pointer(globalThis.document, "pointerup", 250);
  expect(changes).toBe(1);
  expect(editor.state.doc.nodeAt(pos)?.attrs.width).toBe(250);
  expect(editor.view.nodeDOM(pos)).toHaveProperty("tagName", "IMG");
  expect(handle()).not.toBeNull();
});

test("a cancelled drag changes nothing", async () => {
  const { editor, pos } = await editorWith("![](/files/1)");
  pointer(handle()!, "pointerdown", 400);
  pointer(globalThis.document, "pointermove", 250);
  pointer(globalThis.document, "pointercancel", 250);
  expect(editor.state.doc.nodeAt(pos)?.attrs.width).toBeNull();
  expect((editor.view.nodeDOM(pos) as HTMLElement).style.width).toBe("");
});

test("the handle's keys resize it; a double click gives it its own size back", async () => {
  const { editor, pos } = await editorWith("![](/files/1)");
  handle()!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  expect(editor.state.doc.nodeAt(pos)?.attrs.width).toBe(430);
  handle()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
  expect(editor.state.doc.nodeAt(pos)?.attrs.width).toBe(MIN_IMAGE_WIDTH);
  handle()!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  expect(editor.state.doc.nodeAt(pos)?.attrs.width).toBeNull();
});

test("an image in a table's cell has the handle too, beside the table's", async () => {
  const { editor, pos } = await editorWith("| A |\n| --- |\n| ![](/files/1) |");
  expect(globalThis.document.querySelectorAll(".rich-text-editor__overlay")).toHaveLength(2);
  pointer(handle()!, "pointerdown", 400);
  pointer(globalThis.document, "pointermove", 300);
  pointer(globalThis.document, "pointerup", 300);
  expect(editor.state.doc.nodeAt(pos)?.attrs.width).toBe(300);
});
