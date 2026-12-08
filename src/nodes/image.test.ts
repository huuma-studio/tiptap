// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from "vite-plus/test";
import { jsx } from "@huuma/ui/jsx-runtime";
import { renderToStringSync } from "@huuma/ui/server";
import { Editor as Tiptap } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";

import { RichTextEditor } from "../editor/mod.ts";
import MarkdownExtension, { jsonToMarkdown, markdownToJSON } from "../markdown/mod.ts";
import TextExtensions from "./text.ts";
import LinkExtension from "../marks/link.ts";
import BoldExtension from "../marks/bold.ts";
import {
  ImageExtension,
  type ImageOptions,
  MIN_IMAGE_WIDTH,
  resizeImage,
  sameOriginPath,
  selectedImage,
  srcAndWidth,
  uploadImages,
  widestImage,
  widthForKey,
} from "./image.ts";
import TableExtensions from "./table.ts";

const allowSrc = (src: string) => src.startsWith("/files/");
const extensionsWith = (options: ImageOptions = {}) => [
  ...TextExtensions,
  BoldExtension,
  LinkExtension,
  ImageExtension({ allowSrc, ...options }),
  MarkdownExtension,
];
const extensions = extensionsWith();

const render = (content: string, list = extensions) =>
  renderToStringSync(jsx(RichTextEditor, { extensions: list, content }));

test("Markdown images round-trip, with alt text and titles", () => {
  const source = [
    "![A chart](/files/1)",
    "",
    'Before ![](/files/2 "Its title") after',
    "",
    "![Brackets \\[here\\]](</files/a b(1).png>)",
  ].join("\n");
  const json = markdownToJSON(source, extensions);
  expect(json.content?.[0]?.content).toEqual([
    { type: "image", attrs: { src: "/files/1", alt: "A chart", title: null, width: null } },
  ]);
  expect(json.content?.[1]?.content?.[1]).toEqual({
    type: "image",
    attrs: { src: "/files/2", alt: "", title: "Its title", width: null },
  });
  expect(json.content?.[2]?.content?.[0]?.attrs).toMatchObject({
    src: "/files/a b(1).png",
    alt: "Brackets [here]",
  });
  expect(jsonToMarkdown(json, extensions)).toEqual(source);
});

test("an image's width is the fragment of its src in Markdown, its width read-only", () => {
  const source = [
    "![A chart](/files/1?v=2#width=480)",
    "",
    '![Spaced](</files/a b.png#width=200> "Title")',
  ].join("\n");
  const json = markdownToJSON(source, extensions);
  expect(json.content?.[0]?.content?.[0]?.attrs).toEqual({
    src: "/files/1?v=2",
    alt: "A chart",
    title: null,
    width: 480,
  });
  expect(json.content?.[1]?.content?.[0]?.attrs).toMatchObject({
    src: "/files/a b.png",
    width: 200,
  });
  expect(jsonToMarkdown(json, extensions)).toEqual(source);
  // allowSrc sees the src without it; read-only, it's the image's width.
  expect(render(source)).toContain('<img src="/files/1?v=2" alt="A chart" width="480"');
});

test("a src with a fragment of its own keeps it, and the image no width", () => {
  const json = markdownToJSON("![](/files/1#page=2)", extensions);
  expect(json.content?.[0]?.content?.[0]?.attrs).toMatchObject({
    src: "/files/1#page=2",
    width: null,
  });
  const wide = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [{ type: "image", attrs: { src: "/files/1#page=2", alt: "", width: 300 } }],
      },
    ],
  };
  expect(jsonToMarkdown(wide, extensions)).toEqual("![](/files/1#page=2)");
});

test("pasted HTML keeps an image's width", () => {
  const editor = new Tiptap({ extensions: extensions.map((each) => each.extension) });
  editor.commands.setContent('<p><img src="/files/1" width="320"></p>');
  expect(editor.state.doc.firstChild?.firstChild?.attrs).toMatchObject({ width: 320 });
  editor.destroy();
});

test("images it doesn't allow keep their Markdown, and render as links, loading nothing", () => {
  const source = "![Tracker](https://example.com/t.gif) ![x](javascript:alert`1`) ![ok](/files/3)";
  const json = markdownToJSON(source, extensions);
  expect(jsonToMarkdown(json, extensions)).toEqual(source);

  const html = render(source);
  expect(html.match(/<img /g)).toHaveLength(1);
  expect(html).toContain('<img src="/files/3" alt="ok" loading="lazy" decoding="async"/>');
  expect(html).toContain(
    '<a href="https://example.com/t.gif" class="rich-text-image--blocked" target="_blank" rel="noopener noreferrer nofollow">Image: Tracker</a>',
  );
  expect(html).toContain('<span class="rich-text-image--blocked">Image: x</span>');
  expect(html).not.toContain("javascript:");
});

test("read-only escapes alt text and titles", () => {
  const html = render('![a "quote" <b>](/files/4 "t<i>")');
  expect(html).toContain('alt="a &quot;quote&quot; &lt;b&gt;"');
  expect(html).toContain('title="t&lt;i&gt;"');
  expect(html).not.toContain("<b>");
});

test("by default only paths on the app's own origin are allowed", () => {
  for (const src of ["/files/1", "/a/b.png?x=1&preview"]) expect(sameOriginPath(src)).toBe(true);
  for (const src of [
    "https://example.com/a.png",
    "//example.com/a.png",
    "/\\example.com/a.png",
    "/\t/example.com",
    "data:image/png;base64,AAAA",
    "javascript:alert(1)",
    "files/1",
    "",
  ]) {
    expect(sameOriginPath(src)).toBe(false);
  }
  const html = render("![a](/x.png) ![b](https://example.com/b.png)", [
    ...TextExtensions,
    LinkExtension,
    ImageExtension(),
    MarkdownExtension,
  ]);
  expect(html.match(/<img /g)).toHaveLength(1);
});

test("the slash menu offers an Image block only with upload", () => {
  expect(ImageExtension().blocks).toEqual([]);
  expect(ImageExtension({ upload: async () => ({ src: "/files/1" }) }).blocks).toMatchObject([
    { id: "image", label: "Image" },
  ]);
});

// The upload flow, in an editor (happy-dom).

const editors: Tiptap[] = [];
afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy());
});

function editorWith(options: ImageOptions, content = "Hello world") {
  const editor = new Tiptap({
    element: document.createElement("div"),
    extensions: extensionsWith(options).map((each) => each.extension),
    contentType: "markdown",
    content,
  });
  editors.push(editor);
  return editor;
}

/** A promise and its settling functions. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const png = (name = "shot.png", size = 10) =>
  new File([new Uint8Array(size)], name, { type: "image/png" });

test("an upload shows a placeholder with its progress, then the image in its place", async () => {
  const pending = deferred<{ src: string; alt?: string }>();
  let progress: (share: number) => void = () => {};
  const upload = vi.fn((_file: File, onProgress: (share: number) => void) => {
    progress = onProgress;
    return pending.promise;
  });
  const editor = editorWith({ upload });
  const done = uploadImages(editor.view, [png()], 7, { upload, allowSrc });

  expect(upload).toHaveBeenCalledOnce();
  const placeholder = editor.view.dom.querySelector(".rich-text-editor__image-upload");
  expect(placeholder?.getAttribute("role")).toBe("status");
  expect(placeholder?.textContent).toBe("Uploading shot.png…");
  progress(0.5);
  expect(placeholder?.textContent).toBe("Uploading shot.png… 50%");
  // The text isn't changed until the image is there, and can be edited meanwhile.
  expect(editor.getMarkdown()).toBe("Hello world");
  editor.commands.insertContentAt(1, "Oh, ");

  pending.resolve({ src: "/files/9", alt: "A shot" });
  await done;
  expect(editor.getMarkdown()).toBe("Oh, Hello ![A shot](/files/9)world");
  expect(editor.view.dom.querySelector(".rich-text-editor__image-upload")).toBeNull();
  expect(editor.view.dom.querySelector("img")?.getAttribute("src")).toBe("/files/9");
});

test("a failed upload loses only its placeholder, and tells onError", async () => {
  const onError = vi.fn();
  const upload = vi.fn(() => Promise.reject(new Error("Network down")));
  const editor = editorWith({ upload, onError });
  await uploadImages(editor.view, [png()], 3, { upload, allowSrc, onError });
  expect(editor.getMarkdown()).toBe("Hello world");
  expect(editor.view.dom.querySelector(".rich-text-editor__image-upload")).toBeNull();
  expect(onError).toHaveBeenCalledOnce();
  expect(onError.mock.calls[0]?.[0].message).toBe("Network down");
  expect(onError.mock.calls[0]?.[1].name).toBe("shot.png");
});

test("an upload whose src isn't allowed, or a file too large, isn't added", async () => {
  const onError = vi.fn();
  const upload = vi.fn(async () => ({ src: "https://example.com/x.png" }));
  const editor = editorWith({ upload, onError });
  await uploadImages(editor.view, [png()], 3, { upload, allowSrc, onError });
  expect(editor.getMarkdown()).toBe("Hello world");
  expect(onError.mock.calls[0]?.[0].message).toMatch(/isn't one images are shown from/);

  await uploadImages(editor.view, [png("big.png", 2048)], 3, {
    upload,
    allowSrc,
    onError,
    maxSize: 1024,
  });
  expect(upload).toHaveBeenCalledOnce();
  expect(onError.mock.calls[1]?.[0].message).toMatch(/"big.png" is too large/);
});

test("pasting image files uploads them; pasting text with a picture of it pastes the text", async () => {
  const upload = vi.fn(async () => ({ src: "/files/5" }));
  const editor = editorWith({ upload });
  editor.commands.setTextSelection(6);
  const paste = (files: File[], text = "") => {
    const event = {
      clipboardData: { files, getData: (type: string) => (type === "text/plain" ? text : "") },
      preventDefault: () => {},
    } as unknown as ClipboardEvent;
    return editor.view.someProp("handlePaste", (handle) =>
      handle(editor.view, event, editor.state.doc.slice(0, 0)),
    );
  };
  expect(paste([new File(["<svg/>"], "a.svg", { type: "image/svg+xml" })])).toBeFalsy();
  paste([png()], "Some text");
  expect(upload).not.toHaveBeenCalled();
  expect(editor.getMarkdown()).toContain("Some text");
  editor.commands.setContent("Hello world", { contentType: "markdown" });
  editor.commands.setTextSelection(6);
  expect(paste([png()])).toBe(true);
  await vi.waitFor(() => expect(editor.getMarkdown()).toBe("Hello![](/files/5) world"));
});

test("images uploaded together go in in their order, however their uploads finish", async () => {
  const uploads = [
    deferred<{ src: string }>(),
    deferred<{ src: string }>(),
    deferred<{ src: string }>(),
  ];
  let call = 0;
  const upload = vi.fn(() => uploads[call++]!.promise);
  const editor = editorWith({ upload });
  const done = uploadImages(editor.view, [png("a.png"), png("b.png"), png("c.png")], 7, {
    upload,
    allowSrc,
  });
  const placeholders = () =>
    Array.from(editor.view.dom.querySelectorAll(".rich-text-editor__image-upload")).map(
      (each) => each.textContent,
    );
  expect(placeholders()).toEqual(["Uploading a.png…", "Uploading b.png…", "Uploading c.png…"]);
  // The last finishes first: it waits for those before it.
  uploads[2]!.resolve({ src: "/files/3" });
  await Promise.resolve();
  await Promise.resolve();
  expect(editor.getMarkdown()).toBe("Hello world");
  uploads[0]!.resolve({ src: "/files/1" });
  uploads[1]!.resolve({ src: "/files/2" });
  await done;
  expect(editor.getMarkdown()).toBe("Hello ![](/files/1)![](/files/2)![](/files/3)world");
  expect(placeholders()).toEqual([]);
});

test("an image pasted over text replaces it once it's there; a failed one leaves it", async () => {
  const pasteOver = (editor: Tiptap) => {
    // "world" selected.
    editor.commands.setTextSelection({ from: 7, to: 12 });
    const event = {
      clipboardData: { files: [png()], getData: () => "" },
      preventDefault: () => {},
    } as unknown as ClipboardEvent;
    editor.view.someProp("handlePaste", (handle) =>
      handle(editor.view, event, editor.state.doc.slice(0, 0)),
    );
  };

  const pending = deferred<{ src: string }>();
  const editor = editorWith({ upload: () => pending.promise });
  pasteOver(editor);
  // Still there while it uploads, shown as about to be replaced.
  expect(editor.getMarkdown()).toBe("Hello world");
  expect(editor.view.dom.querySelector(".rich-text-editor__image-replaced")?.textContent).toBe(
    "world",
  );
  pending.resolve({ src: "/files/7" });
  await vi.waitFor(() => expect(editor.getMarkdown()).toBe("Hello ![](/files/7)"));
  expect(editor.view.dom.querySelector(".rich-text-editor__image-replaced")).toBeNull();

  // Several over it: the first replaces it, the others follow, in order.
  let call = 0;
  const several = editorWith({ upload: async () => ({ src: `/files/${++call}` }) });
  several.commands.setTextSelection({ from: 7, to: 12 });
  await uploadImages(
    several.view,
    [png("a.png"), png("b.png"), png("c.png")],
    { from: 7, to: 12 },
    {
      upload: async () => ({ src: `/files/${++call}` }),
      allowSrc,
    },
  );
  expect(several.getMarkdown()).toBe("Hello ![](/files/1)![](/files/2)![](/files/3)");

  const onError = vi.fn();
  const failing = editorWith({ upload: () => Promise.reject(new Error("Network down")), onError });
  pasteOver(failing);
  await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
  expect(failing.getMarkdown()).toBe("Hello world");
  expect(failing.view.dom.querySelector(".rich-text-editor__image-replaced")).toBeNull();
});

test("Enter edits the alt text without uploads too", () => {
  const editor = editorWith({}, "![](/files/1)");
  editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 1)));
  vi.stubGlobal(
    "prompt",
    vi.fn(() => "A chart"),
  );
  const handled = editor.view.someProp("handleKeyDown", (handle) =>
    handle(editor.view, new KeyboardEvent("keydown", { key: "Enter" })),
  );
  expect(handled).toBe(true);
  expect(editor.getMarkdown()).toBe("![A chart](/files/1)");
  vi.unstubAllGlobals();
});

test("Enter on a selected image edits its alt text", () => {
  const editor = editorWith({ upload: async () => ({ src: "/files/1" }) }, "![](/files/1)");
  editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 1)));
  const prompt = vi.fn(() => "  A diagram ");
  vi.stubGlobal("prompt", prompt);
  const handled = editor.view.someProp("handleKeyDown", (handle) =>
    handle(editor.view, new KeyboardEvent("keydown", { key: "Enter" })),
  );
  expect(handled).toBe(true);
  expect(prompt).toHaveBeenCalledOnce();
  expect(editor.getMarkdown()).toBe("![A diagram](/files/1)");
  vi.unstubAllGlobals();
});

test("pasted HTML keeps only the images it allows", () => {
  const editor = editorWith({});
  editor.commands.setContent(
    '<p>a <img src="/files/1" alt="mine"> b <img src="https://example.com/t.gif"> c</p>',
    { contentType: "html" },
  );
  expect(editor.getMarkdown()).toBe("a ![mine](/files/1) b c");
});

/** Gives `element` a size, as happy-dom lays nothing out. */
function sized(element: Element | null | undefined, width: number, height = width / 2) {
  if (!element) throw new Error("no element");
  Object.defineProperty(element, "getBoundingClientRect", {
    configurable: true,
    value: () => ({ width, height, top: 0, left: 0, right: width, bottom: height, x: 0, y: 0 }),
  });
  return element as HTMLElement;
}

/** An editor with `html`, the first image selected, its element 400 wide in a 600 wide block. */
function withImage(html: string, more: typeof extensions = []) {
  const editor = new Tiptap({
    extensions: [...extensions, ...more].map((each) => each.extension),
    content: html,
  });
  let pos = -1;
  editor.state.doc.descendants((node, at) => {
    if (pos < 0 && node.type.name === "image") pos = at;
  });
  editor.commands.setNodeSelection(pos);
  const image = sized(editor.view.nodeDOM(pos) as Element, 400);
  sized(image.closest("p"), 600);
  return { editor, pos, image };
}

const pointer = (type: string, pointerId: number, clientX: number) =>
  globalThis.document.dispatchEvent(new PointerEvent(type, { pointerId, clientX, bubbles: true }));

/** The changes to the document from now on. */
function changes(editor: Tiptap) {
  const seen: number[] = [];
  editor.on("transaction", ({ transaction }) => {
    if (transaction.docChanged) seen.push(1);
  });
  return seen;
}

test("dragging the handle shows the width as it goes and sets it once, keeping the image selected", () => {
  const { editor, pos, image } = withImage('<p><img src="/files/1"></p>');
  const changed = changes(editor);
  const previews: (number | null)[] = [];
  resizeImage(editor, { pointerId: 1, clientX: 400 }, (width) => previews.push(width));
  pointer("pointermove", 1, 300);
  pointer("pointermove", 1, 250);
  expect(image.style.width).toBe("250px");
  expect(changed).toEqual([]);
  // Another finger neither resizes it nor ends the drag.
  pointer("pointermove", 2, 590);
  pointer("pointerup", 2, 590);
  expect(image.style.width).toBe("250px");
  pointer("pointerup", 1, 250);
  expect(changed).toEqual([1]);
  expect(editor.state.doc.nodeAt(pos)?.attrs.width).toBe(250);
  expect(selectedImage(editor)).toBe(pos);
  expect(previews).toEqual([300, 250, null]);
  // Done: moves no longer count.
  pointer("pointermove", 1, 100);
  expect(editor.state.doc.nodeAt(pos)?.attrs.width).toBe(250);
  editor.destroy();
});

test("a resize is no narrower than the least and no wider than the image's block", () => {
  const { editor, pos } = withImage('<p><img src="/files/1"></p>');
  resizeImage(editor, { pointerId: 1, clientX: 400 });
  pointer("pointermove", 1, 2000);
  pointer("pointerup", 1, 2000);
  expect(editor.state.doc.nodeAt(pos)?.attrs.width).toBe(600);
  editor.commands.setNodeSelection(pos);
  resizeImage(editor, { pointerId: 1, clientX: 400 });
  pointer("pointermove", 1, -2000);
  pointer("pointerup", 1, -2000);
  expect(editor.state.doc.nodeAt(pos)?.attrs.width).toBe(MIN_IMAGE_WIDTH);
  editor.destroy();
});

test("a cancelled resize changes nothing", () => {
  const { editor, pos, image } = withImage('<p><img src="/files/1"></p>');
  const changed = changes(editor);
  resizeImage(editor, { pointerId: 1, clientX: 400 });
  pointer("pointermove", 1, 200);
  pointer("pointercancel", 1, 200);
  expect(changed).toEqual([]);
  expect(image.style.width).toBe("");
  expect(editor.state.doc.nodeAt(pos)?.attrs.width).toBeNull();
  editor.destroy();
});

test("an image in a link grows to its paragraph's width, not the link's", () => {
  const { editor, pos, image } = withImage(
    '<p><a href="https://example.com"><img src="/files/1" width="200"></a></p>',
  );
  expect(image.parentElement?.tagName).toBe("A");
  sized(image.parentElement, 200);
  expect(widestImage(editor, pos)).toBe(600);
  editor.destroy();
});

test("an image in a table's cell is resized there, no wider than the cell", () => {
  const { editor, pos } = withImage(
    '<table><tbody><tr><th><p>A</p></th></tr><tr><td><p><img src="/files/1"></p></td></tr></tbody></table>',
    TableExtensions,
  );
  expect(selectedImage(editor)).toBe(pos);
  sized(editor.view.nodeDOM(pos)?.parentElement, 300);
  expect(widestImage(editor, pos)).toBe(300);
  resizeImage(editor, { pointerId: 1, clientX: 400 });
  pointer("pointermove", 1, 900);
  pointer("pointerup", 1, 900);
  expect(editor.state.doc.nodeAt(pos)?.attrs.width).toBe(300);
  editor.destroy();
});

test("the handle's keys resize by steps, Shift by larger ones, Home and End to the ends", () => {
  expect(widthForKey("ArrowRight", false, 300, 600)).toBe(330);
  expect(widthForKey("ArrowLeft", false, 300, 600)).toBe(270);
  expect(widthForKey("ArrowLeft", true, 300, 600)).toBe(180);
  expect(widthForKey("ArrowRight", true, 580, 600)).toBe(600);
  expect(widthForKey("Home", false, 300, 600)).toBe(MIN_IMAGE_WIDTH);
  expect(widthForKey("End", false, 300, 600)).toBe(600);
  expect(widthForKey("a", false, 300, 600)).toBeNull();
});

test("only a fragment that's just the width is read as it, one of the src's own stays", () => {
  expect(srcAndWidth("/files/1#width=480")).toEqual({ src: "/files/1", width: 480 });
  expect(srcAndWidth("/files/1#view#width=480")).toEqual({
    src: "/files/1#view#width=480",
    width: null,
  });
  expect(srcAndWidth("/files/1#width=0")).toEqual({ src: "/files/1#width=0", width: null });
});
