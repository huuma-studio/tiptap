/**
 * Image node extension for the rich text editor: `![alt](src)` in
 * Markdown, an `<img>` in the editor and in read-only content.
 *
 * The app stores the images: it gives `upload`, which takes a file and
 * returns where it's served. Pasting or dropping image files into the
 * editor, or the "Image" block of the slash menu, uploads them; a
 * placeholder shows where each goes, with its progress, until it's there.
 *
 * Only images whose `src` the app allows (`allowSrc`; by default, paths on
 * the app's own origin) are shown as images, in the editor and read-only:
 * showing an image loads it from its host, telling it who's looking. Others
 * show as links to them ("Image: alt text", for an `http(s)` one) or as that
 * text, loading nothing; their Markdown stays as it is. Pasted HTML keeps
 * only the images it allows.
 *
 * ```ts
 * import { ImageExtension } from "@huuma/tiptap/nodes/image";
 *
 * const Images = ImageExtension({
 *   upload: async (file, progress) => ({ src: await myUpload(file, progress) }),
 *   allowSrc: (src) => src.startsWith("/uploads/"),
 *   onError: (error) => showError(error),
 * });
 * ```
 *
 * A selected image (a click, or the arrow keys) has a bubble with its alt
 * text; Enter edits it too. A handle on its right edge resizes it (drag,
 * or the arrow keys; a double click gives it its own size back). Its width
 * goes in Markdown as the fragment of its `src`, `![alt](/files/1#width=480)`,
 * which other Markdown ignores and isn't sent when it's loaded.
 *
 * @module
 */

import { type Editor as Tiptap, Node } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { type EditorState, NodeSelection, Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import type { Ref } from "@huuma/ui/ref";
import { $signal } from "@huuma/ui/hooks/signal";
import { Fragment, type JSX, jsx } from "@huuma/ui/jsx-runtime";
import ImageIcon from "@huuma/icons/lucide/image";

import type { EditorExtension, MenuItem } from "../editor/mod.ts";
import { ToolBarButton } from "../editor/toolbar.ts";

/** Where an uploaded image is served, and its alt text if the app has one. */
export interface UploadedImage {
  src: string;
  alt?: string;
}

/** Options of {@linkcode ImageExtension}. */
export interface ImageOptions {
  /**
   * Stores an image file and returns where it's served (a `src` that
   * `allowSrc` allows). `progress` takes the share sent so far (0–1), for
   * the placeholder. Without it, images are shown but none can be added.
   */
  upload?: (file: File, progress: (share: number) => void) => Promise<UploadedImage>;
  /**
   * Whether an image from `src` is shown as an image; others stay links to
   * it. Defaults to {@linkcode sameOriginPath}: paths on the app's own
   * origin (`/…`), nothing from other hosts.
   */
  allowSrc?: (src: string) => boolean;
  /** The media types that are uploaded. Defaults to PNG, JPEG, GIF and WebP (no SVG: it can carry scripts). */
  accept?: string[];
  /** The largest file that's uploaded, in bytes; larger ones go to `onError`. Defaults to none. */
  maxSize?: number;
  /**
   * Called when a file can't be added: too large, or the upload failed
   * (with its error). The text stays as it was. Defaults to `console.error`.
   */
  onError?: (error: Error, file: File) => void;
}

/** The media types uploaded by default: images a browser draws without running anything. */
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

/**
 * Whether `src` is a path on the app's own origin (`/images/1.png`): not
 * another host (`//host/…`, `/\host/…`, which browsers read as `//`), no
 * scheme, no whitespace (browsers drop tabs and line breaks from URLs).
 */
export function sameOriginPath(src: string): boolean {
  return /^\/(?![/\\])[^\s\\]*$/.test(src);
}

/** `alt` for Markdown: brackets and backslashes escaped, one line. */
function markdownAlt(alt: string): string {
  return alt.replace(/[\\[\]]/g, "\\$&").replace(/\s*\n\s*/g, " ");
}

/** `src` for Markdown: in angle brackets when it has spaces or parentheses. */
function markdownSrc(src: string): string {
  return /[\s()<>]/.test(src) ? `<${src.replace(/</g, "%3C").replace(/>/g, "%3E")}>` : src;
}

/** The narrowest an image is resized to, in pixels. */
export const MIN_IMAGE_WIDTH = 48;

/** An image's width at the end of its `src` in Markdown: `#width=480`. */
const WIDTH_FRAGMENT = /#width=(\d{1,5})$/;

/**
 * The `src` of an image from Markdown and its width, from its fragment
 * (`#width=480`); null without one. Only a fragment that's just the width:
 * one of the `src`'s own (`#view#width=480`) stays as it is.
 */
export function srcAndWidth(href: string): { src: string; width: number | null } {
  const match = WIDTH_FRAGMENT.exec(href);
  const width = match && href.indexOf("#") === match.index ? Number(match[1]) : 0;
  return width > 0 ? { src: href.slice(0, match!.index), width } : { src: href, width: null };
}

/**
 * An image as Markdown: `![alt](src "title")`, its width as the fragment
 * of `src` (`src#width=480`), unless `src` has a fragment of its own.
 */
export function imageMarkdown(attrs: {
  src: string;
  alt?: string | null;
  title?: string | null;
  width?: number | null;
}): string {
  const title = attrs.title ? ` "${attrs.title.replace(/["\\]/g, "\\$&")}"` : "";
  const src =
    attrs.width && attrs.width > 0 && !attrs.src.includes("#")
      ? `${attrs.src}#width=${Math.round(attrs.width)}`
      : attrs.src;
  return `![${markdownAlt(attrs.alt ?? "")}](${markdownSrc(src)}${title})`;
}

/** Where the selected image is, if one is and it's shown as an image: what the resize handle is for. */
export function selectedImage(editor: Tiptap): number | null {
  const { selection } = editor.state;
  if (!(selection instanceof NodeSelection) || selection.node.type.name !== "image") return null;
  const dom = editor.view.nodeDOM(selection.from);
  return dom instanceof globalThis.Element && dom.tagName === "IMG" ? selection.from : null;
}

/** Sets the selected image's width (null: its own), keeping it selected. */
function setWidth(editor: Tiptap, width: number | null): void {
  const pos = selectedImage(editor);
  if (pos === null) return;
  editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, "width", width));
}

/**
 * The widest the image at `pos` may be: as wide as the text block it's in
 * (its paragraph, e.g. in a table's cell), not what's around it on its line
 * (a link it's in is only as wide as it).
 */
export function widestImage(editor: Tiptap, pos: number): number {
  const $pos = editor.state.doc.resolve(pos);
  const block = $pos.depth > 0 ? editor.view.nodeDOM($pos.before($pos.depth)) : null;
  if (!(block instanceof globalThis.Element)) return MIN_IMAGE_WIDTH;
  const style = globalThis.getComputedStyle(block);
  const padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
  return Math.max(MIN_IMAGE_WIDTH, Math.floor(block.getBoundingClientRect().width - padding));
}

/**
 * The selected image's width after `key` on its handle, from `width`: the
 * arrows by steps (with Shift, larger ones), Home and End to the narrowest
 * and the widest. Null for other keys.
 */
export function widthForKey(
  key: string,
  shift: boolean,
  width: number,
  widest: number,
): number | null {
  const step = Math.max(16, Math.round(widest / 20)) * (shift ? 4 : 1);
  const next =
    key === "ArrowLeft" || key === "ArrowDown"
      ? width - step
      : key === "ArrowRight" || key === "ArrowUp"
        ? width + step
        : key === "Home"
          ? MIN_IMAGE_WIDTH
          : key === "End"
            ? widest
            : null;
  return next === null ? null : Math.round(Math.min(Math.max(next, MIN_IMAGE_WIDTH), widest));
}

/**
 * Resizes the selected image by its handle, from `start` (where the
 * pointer went down on it) until that pointer lets go: the image is shown
 * at its width as it goes (`preview` hears of it, null at the end), and
 * the node changes once, when it's let go, keeping it selected. Cancelled
 * (`pointercancel`), nothing changes. Other pointers (a second finger)
 * don't count.
 */
export function resizeImage(
  editor: Tiptap,
  start: { pointerId: number; clientX: number },
  preview?: (width: number | null) => void,
): void {
  const pos = selectedImage(editor);
  const image = pos === null ? null : editor.view.nodeDOM(pos);
  if (pos === null || !(image instanceof globalThis.HTMLElement)) return;
  const widest = widestImage(editor, pos);
  const from = image.getBoundingClientRect().width;
  const document = globalThis.document;
  let width: number | null = null;
  const move = (moved: PointerEvent) => {
    if (moved.pointerId !== start.pointerId) return;
    width = Math.round(
      Math.min(Math.max(from + moved.clientX - start.clientX, MIN_IMAGE_WIDTH), widest),
    );
    // Shown as it goes: an image's own element, which the editor doesn't read back.
    image.style.width = `${width}px`;
    preview?.(width);
  };
  const end = (ended: PointerEvent) => {
    if (ended.pointerId !== start.pointerId) return;
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", end);
    document.removeEventListener("pointercancel", end);
    preview?.(null);
    if (ended.type !== "pointercancel" && width !== null && width !== Math.round(from)) {
      setWidth(editor, width);
    }
    image.style.width = "";
  };
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", end);
  document.addEventListener("pointercancel", end);
}

/**
 * The handle on the selected image's right edge: dragged, it resizes the
 * image (resizeImage); the arrow keys resize it by steps (widthForKey); a
 * double click gives it its own size back. No wider than its text block.
 */
function ImageResize(props: { editor: Ref<Tiptap | null>; node: HTMLElement }): JSX.Element {
  /** The width while it's dragged. */
  const dragging = $signal<number | null>(null);
  const editor = props.editor.get;
  const pos = editor && selectedImage(editor);
  if (!editor || pos === null || pos === undefined) return jsx(Fragment, {});
  const box = props.node.getBoundingClientRect();
  if (!box.width) return jsx(Fragment, {});
  const widest = widestImage(editor, pos);
  const width = dragging.get() ?? box.width;
  const height = width * (box.height / box.width);

  return jsx("div", {
    class: "rich-text-editor__image-resize",
    role: "separator",
    tabindex: 0,
    "aria-orientation": "vertical",
    "aria-label": "Image width",
    "aria-valuemin": MIN_IMAGE_WIDTH,
    "aria-valuemax": widest,
    "aria-valuenow": Math.round(width),
    "aria-valuetext": `${Math.round(width)} pixels`,
    title: "Drag to resize; double-click for its own size",
    style: `top: ${height / 2}px; left: ${width}px`,
    "on-mousedown": (event: MouseEvent) => event.preventDefault(),
    "on-pointerdown": (event: PointerEvent) => {
      if (event.button === 0) resizeImage(editor, event, (next) => dragging.set(next));
    },
    "on-dblclick": () => setWidth(editor, null),
    "on-keydown": (event: KeyboardEvent) => {
      const next = widthForKey(event.key, event.shiftKey, width, widest);
      if (next === null) return;
      event.preventDefault();
      setWidth(editor, next);
    },
  });
}

/** An upload under way: where its placeholder is (a widget decoration), and what it shows. */
interface Pending {
  id: object;
  element: HTMLElement | null;
}

type UploadMeta =
  | { add: { id: object; pos: number; element: HTMLElement | null; order: number } }
  | { replace: { id: object; from: number; to: number } }
  | { remove: object };

const uploadsKey = new PluginKey<DecorationSet>("huumaImageUploads");

/** Where the placeholder of upload `id` is now; null if its place was deleted. */
function placeholderAt(state: EditorState, id: object): number | null {
  const found = uploadsKey.getState(state)?.find(undefined, undefined, (spec) => spec.id === id);
  return found?.[0]?.from ?? null;
}

/** Where the text the images replace is now (it moves as the text is edited); null once it's gone. */
function rangeOf(state: EditorState, id: object): { from: number; to: number } | null {
  const found = uploadsKey.getState(state)?.find(undefined, undefined, (spec) => spec.id === id);
  const range = found?.[0];
  return range && range.to > range.from ? { from: range.from, to: range.to } : null;
}

/** The placeholder's element: its file's name and progress, read out as it changes. */
function placeholderElement(file: File): HTMLElement | null {
  const document = globalThis.document;
  if (!document) return null;
  const element = document.createElement("span");
  element.className = "rich-text-editor__image-upload";
  element.setAttribute("role", "status");
  element.setAttribute("contenteditable", "false");
  element.textContent = `Uploading ${file.name}…`;
  return element;
}

/** The image files of a list (clipboard, drop, file picker) that `accept` takes. */
function imageFiles(files: FileList | readonly File[] | null | undefined, accept: string[]) {
  return Array.from(files ?? []).filter((file) => accept.includes(file.type.toLowerCase()));
}

/**
 * Uploads `files` to `at`: a placeholder each, then the image in its place,
 * in the order of the files (one that's done waits for those before it). A
 * failed or refused one only loses its placeholder. `at` may be a range,
 * e.g. the text an image is pasted over: the first image that arrives
 * replaces it, and it stays as it is when none does.
 */
export function uploadImages(
  view: EditorView,
  files: File[],
  at: number | { from: number; to: number },
  options: ImageOptions,
): Promise<void> {
  // After the text they replace: replacing it then keeps them (after the first image).
  const pos = typeof at === "number" ? at : at.to;
  const upload = options.upload;
  const onError = options.onError ?? ((error: Error) => console.error(error));
  if (!upload) return Promise.resolve();
  const accepted = files.filter((file) => {
    if (options.maxSize !== undefined && file.size > options.maxSize) {
      const most = `${Math.round((options.maxSize / 1024 / 1024) * 10) / 10} MB`;
      onError(new RangeError(`"${file.name}" is too large: images are at most ${most}.`), file);
      return false;
    }
    return true;
  });
  if (!accepted.length) return Promise.resolve();
  const pending: Pending[] = accepted.map((file) => ({
    id: {},
    element: placeholderElement(file),
  }));
  const metas: UploadMeta[] = pending.map((each, order) => ({
    add: { id: each.id, pos, element: each.element, order },
  }));
  // The text the images replace stays until the first one is there.
  const range = typeof at === "number" || at.to <= at.from ? null : { id: {}, ...at };
  if (range) metas.push({ replace: range });
  view.dispatch(view.state.tr.setMeta(uploadsKey, metas));

  const allowSrc = options.allowSrc ?? sameOriginPath;
  /** What each upload came to, in the files' order: the image, or nothing (failed). */
  const results: (UploadedImage | null | undefined)[] = accepted.map(() => undefined);
  let next = 0;
  /** Puts the images that are done in, in order, as far as the first one still uploading. */
  const insertDone = () => {
    if (view.isDestroyed) return;
    while (next < results.length && results[next] !== undefined) {
      const { id } = pending[next]!;
      const insert = results[next];
      next++;
      const place = placeholderAt(view.state, id);
      const tr = view.state.tr;
      const removed: UploadMeta[] = [{ remove: id }];
      if (place !== null && insert) {
        const type = view.state.schema.nodes.image!;
        const image = type.create({ src: insert.src, alt: insert.alt ?? "" });
        const replaced = range && rangeOf(view.state, range.id);
        if (replaced) {
          tr.replaceWith(replaced.from, replaced.to, image);
          removed.push({ remove: range.id });
        } else {
          const paragraph = view.state.schema.nodes.paragraph;
          if (tr.doc.resolve(place).parent.inlineContent) tr.insert(place, image);
          else if (paragraph) tr.insert(place, paragraph.create(null, image));
        }
      }
      // All done: the text no image replaced stays as it is.
      if (next === results.length && range) removed.push({ remove: range.id });
      view.dispatch(tr.setMeta(uploadsKey, removed));
    }
  };
  const uploads = accepted.map(async (file, index) => {
    const { element } = pending[index]!;
    try {
      const uploaded = await upload(file, (share) => {
        if (element) {
          element.textContent = `Uploading ${file.name}… ${Math.round(Math.min(1, share) * 100)}%`;
        }
      });
      if (!uploaded?.src || !allowSrc(uploaded.src)) {
        throw new Error(`The image's address isn't one images are shown from: ${uploaded?.src}`);
      }
      results[index] = uploaded;
    } catch (caught) {
      results[index] = null;
      onError(caught instanceof Error ? caught : new Error(String(caught)), file);
    }
    insertDone();
  });
  return Promise.all(uploads).then(() => {});
}

/** Opens the file picker for images, and uploads what's picked to where the cursor is. */
export function pickImages(editor: Tiptap, options: ImageOptions): void {
  const document = globalThis.document;
  if (!document || !options.upload) return;
  const accept = options.accept ?? IMAGE_TYPES;
  const input = document.createElement("input");
  input.type = "file";
  input.accept = accept.join(",");
  input.multiple = true;
  input.addEventListener("change", () => {
    const files = imageFiles(input.files, accept);
    if (!files.length || editor.isDestroyed) return;
    const view = editor.view;
    void uploadImages(view, files, view.state.selection.from, options);
    editor.commands.focus();
  });
  input.click();
}

/** Asks for the selected image's alt text, and sets it. */
export function editAltText(editor: Tiptap): void {
  const { selection } = editor.state;
  if (!(selection instanceof NodeSelection) || selection.node.type.name !== "image") return;
  const alt = globalThis.prompt?.(
    "Describe the image for people who can't see it (alt text):",
    selection.node.attrs.alt ?? "",
  );
  if (alt === null || alt === undefined) return;
  editor
    .chain()
    .focus()
    .command(({ tr }) => {
      tr.setNodeAttribute(selection.from, "alt", alt.trim());
      return true;
    })
    .run();
}

/** The plugin that shows uploads' placeholders and starts uploads on paste and drop. */
function uploadsPlugin(options: ImageOptions): Plugin<DecorationSet> {
  const accept = options.accept ?? IMAGE_TYPES;
  return new Plugin<DecorationSet>({
    key: uploadsKey,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, set) {
        let next = set.map(tr.mapping, tr.doc);
        const metas = tr.getMeta(uploadsKey) as UploadMeta[] | undefined;
        for (const meta of metas ?? []) {
          if ("add" in meta) {
            const { id, pos, element, order } = meta.add;
            // After what's put in at its place (side > 0): an image put in at
            // the place of the first keeps the others after it. Shown in order.
            const widget = Decoration.widget(
              Math.min(pos, tr.doc.content.size),
              element ?? ((view) => view.dom.ownerDocument.createElement("span")),
              { id, side: 1 + order },
            );
            next = next.add(tr.doc, [widget]);
          } else if ("replace" in meta) {
            const { id, from, to } = meta.replace;
            const size = tr.doc.content.size;
            const range = Decoration.inline(
              Math.min(from, size),
              Math.min(to, size),
              { class: "rich-text-editor__image-replaced" },
              { id },
            );
            next = next.add(tr.doc, [range]);
          } else {
            next = next.remove(next.find(undefined, undefined, (spec) => spec.id === meta.remove));
          }
        }
        return next;
      },
    },
    props: {
      decorations: (state) => uploadsKey.getState(state),
      handlePaste: (view, event) => {
        const data = event.clipboardData;
        // Text with a picture of it (e.g. from a word processor) pastes as text.
        if (!data || data.getData("text/plain")) return false;
        const files = imageFiles(data.files, accept);
        if (!files.length) return false;
        event.preventDefault();
        // The selected text stays until an image replaces it (and when none does).
        const { from, to } = view.state.selection;
        void uploadImages(view, files, { from, to }, options);
        return true;
      },
      handleDrop: (view, event, _slice, moved) => {
        if (moved) return false;
        const files = imageFiles(event.dataTransfer?.files, accept);
        if (!files.length) return false;
        event.preventDefault();
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
        void uploadImages(view, files, at?.pos ?? view.state.selection.from, options);
        return true;
      },
    },
  });
}

/** Enter on a selected image edits its alt text (instead of replacing it); with or without uploads. */
function altTextPlugin(editor: Tiptap): Plugin {
  return new Plugin({
    key: new PluginKey("huumaImageAltText"),
    props: {
      handleKeyDown: (_view, event) => {
        const { selection } = editor.state;
        if (
          event.key !== "Enter" ||
          event.isComposing ||
          !(selection instanceof NodeSelection) ||
          selection.node.type.name !== "image"
        ) {
          return false;
        }
        event.preventDefault();
        editAltText(editor);
        return true;
      },
    },
  });
}

/**
 * The image node: inline (Markdown's images are), shown alone on its line
 * as a block. Only `allowSrc` sources are shown as images; Markdown keeps
 * the others (shown as links), pasted HTML drops them.
 */
function imageNode(options: ImageOptions) {
  const allowSrc = options.allowSrc ?? sameOriginPath;
  return Node.create({
    name: "image",
    inline: true,
    group: "inline",
    draggable: true,
    selectable: true,
    atom: true,
    // Before the link extension's handling of Markdown images (as links).
    priority: 150,
    markdownTokenName: "image",

    addAttributes() {
      return {
        src: { default: null },
        alt: { default: "", parseHTML: (element) => element.getAttribute("alt") ?? "" },
        title: { default: null },
        // In pixels; null: its own (as wide as its line at most).
        width: {
          default: null,
          parseHTML: (element) => {
            const width = Number(element.getAttribute("width"));
            return Number.isInteger(width) && width > 0 ? width : null;
          },
        },
      };
    },

    parseHTML() {
      return [
        {
          tag: "img[src]",
          getAttrs: (element) => {
            const src = (element as HTMLElement).getAttribute("src");
            return src && allowSrc(src) ? null : false;
          },
        },
      ];
    },

    renderHTML({ node }) {
      const { src, alt, title, width } = node.attrs as {
        src: string | null;
        alt: string;
        title: string;
        width: number | null;
      };
      if (!src || !allowSrc(src)) {
        // Not loaded: a link to it, as the link extension makes them, or its text.
        const text = `Image: ${alt || src || ""}`;
        return src && /^https?:\/\//i.test(src)
          ? [
              "a",
              {
                href: src,
                class: "rich-text-image--blocked",
                target: "_blank",
                rel: "noopener noreferrer nofollow",
              },
              text,
            ]
          : ["span", { class: "rich-text-image--blocked" }, text];
      }
      return ["img", { src, alt: alt ?? "", title, width, loading: "lazy", decoding: "async" }];
    },

    parseMarkdown: (token) => {
      const { src, width } = srcAndWidth(typeof token.href === "string" ? token.href : "");
      if (!src) return [];
      const alt = typeof token.text === "string" ? token.text : "";
      return { type: "image", attrs: { src, alt, title: token.title || null, width } };
    },

    renderMarkdown: (node) => {
      const attrs = (node.attrs ?? {}) as {
        src?: string;
        alt?: string;
        title?: string;
        width?: number | null;
      };
      return attrs.src ? imageMarkdown({ ...attrs, src: attrs.src }) : "";
    },

    addProseMirrorPlugins() {
      return [altTextPlugin(this.editor), ...(options.upload ? [uploadsPlugin(options)] : [])];
    },
  });
}

/**
 * An image node extension: Markdown images whose `src` is allowed, shown
 * as images; with `upload`, images pasted, dropped or picked from the
 * slash menu's "Image" block are uploaded and added.
 */
export function ImageExtension(options: ImageOptions = {}): EditorExtension<Node> {
  const blocks: MenuItem[] = options.upload
    ? [
        {
          id: "image",
          label: "Image",
          keywords: ["picture", "photo", "upload", "img"],
          icon: ImageIcon,
          run: (editor) => pickImages(editor, options),
        },
      ]
    : [];
  return {
    extension: imageNode(options),
    blocks,
    toolbarElement: options.upload
      ? (editor: Ref<Tiptap | null>) =>
          jsx(ToolBarButton, {
            label: "Image",
            toggle: false,
            "on-click": () => editor.get && pickImages(editor.get, options),
            children: jsx(ImageIcon, { size: 18 }),
          })
      : undefined,
    contextOverlay: {
      label: "Image",
      target: selectedImage,
      element: (editor, node) => jsx(ImageResize, { editor, node }),
    },
    nodeBubble: (editor: Ref<Tiptap | null>) => {
      const selection = editor.get?.state.selection;
      const alt =
        selection instanceof NodeSelection && (selection.node as ProseMirrorNode).attrs.alt;
      return jsx(ToolBarButton, {
        label: alt ? `Alt text: ${alt}` : "Add alt text",
        toggle: false,
        "on-click": () => editor.get && editAltText(editor.get),
        children: jsx("span", {
          class: "rich-text-editor__toolbar__text",
          children: alt ? "Alt text" : "Add alt text",
        }),
      });
    },
  };
}

export default ImageExtension;
