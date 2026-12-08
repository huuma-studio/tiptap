/**
 * Rich text editor built on top of [Tiptap](https://tiptap.dev/).
 *
 * Exports the {@linkcode Editor} class for programmatic usage and the
 * {@linkcode RichTextEditor} component for declarative rendering.
 *
 * @module
 */

import { $mount } from "@huuma/ui/hooks/lifecycle";
import { $computed, $signal } from "@huuma/ui/hooks/signal";
import { $ref } from "@huuma/ui/hooks/ref";
import type { Ref } from "@huuma/ui/ref";
import type { Props } from "@huuma/ui";

import {
  type Content,
  type DocumentType,
  Editor as Tiptap,
  type EditorOptions,
  type Extension,
  type Extensions,
  type JSONContent,
  type Mark,
  type Node,
} from "@tiptap/core";
import { Placeholder } from "@tiptap/extensions";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";

import { generateJSON } from "@tiptap/html";
import { renderToHTMLString } from "@tiptap/static-renderer/pm/html-string";

import { Fragment, type JSX, jsx } from "@huuma/ui/jsx-runtime";
import { ToolBar } from "./toolbar.ts";
import {
  choose,
  findTrigger,
  itemsFor,
  Menu,
  type MenuItem,
  menuKeys,
  optionId,
  type TriggerMatch,
  type TriggerMenu,
} from "./menu.ts";
import PlusIcon from "@huuma/icons/lucide/plus";

export type { IconComponent, MenuItem, TriggerMenu } from "./menu.ts";

/** The Tiptap editor the callbacks get, so apps can type it without depending on `@tiptap/core`. */
export type TiptapEditor = Tiptap;

/**
 * A text format the editor's content can be written in, other than HTML
 * (e.g. Markdown, from `@huuma/tiptap/markdown`). An extension that brings
 * one makes string content mean that format.
 */
export interface ContentFormat {
  /** The format's name, e.g. `"markdown"`. */
  name: string;
  /** Parses a string in this format into Tiptap JSON. */
  parse(content: string, extensions: Extensions): JSONContent;
  /** Serialises Tiptap JSON into this format. */
  serialize(content: JSONContent, extensions: Extensions): string;
}

/** Describes a Tiptap extension together with its optional toolbar UI. */
export interface EditorExtension<T extends Mark | Node | Extension> {
  /** The underlying Tiptap extension, mark, or node. */
  extension: T;
  /** Extra options forwarded to the Tiptap editor on initialisation. */
  initOptions?: Record<string, unknown>;
  /** Returns a toolbar element rendered inside the editor toolbar. */
  toolbarElement?: (editorRef: Ref<Tiptap | null>) => JSX.Element;
  /** The format string content is written in, when this extension sets one. */
  format?: ContentFormat;
  /**
   * The blocks it adds, for the slash menu (`slashMenu`), e.g. "Heading 1"
   * or "Table": in the order of the extensions.
   */
  blocks?: MenuItem[];
  /**
   * Whether its toolbar element formats selected text (bold, a link, …), so
   * it's in the bubble toolbar (`toolbar="bubble"`).
   */
  bubble?: boolean;
  /**
   * Buttons over a selected node of this extension's (e.g. an image's alt
   * text), when the editor has a toolbar: the bubble a selected node gets.
   */
  nodeBubble?: (editorRef: Ref<Tiptap | null>) => JSX.Element;
  /**
   * A toolbar for the node the cursor is in, e.g. a table's rows and
   * columns: shown under that node while the editor (or the toolbar) has
   * the focus, unless `toolbar={false}`. Alt+F10 in the text moves to it,
   * Escape back.
   */
  contextToolbar?: ContextToolbar;
  /**
   * Controls laid over the node the cursor is in, e.g. a table's handles
   * for its rows and columns: shown while the editor (or the controls) has
   * the focus, unless `toolbar={false}`. Alt+F10 in the text moves to the
   * first of them, Escape back.
   */
  contextOverlay?: ContextOverlay;
}

/** A toolbar shown under the node the cursor is in (see {@linkcode EditorExtension}). */
export interface ContextToolbar {
  /** Its accessible name, e.g. "Table". */
  label: string;
  /** Where the node it's for starts, if the cursor is in one; null hides it. */
  target: (editor: Tiptap) => number | null;
  /** Its buttons. */
  element: (editorRef: Ref<Tiptap | null>) => JSX.Element;
}

/** Controls laid over the node the cursor is in (see {@linkcode EditorExtension}). */
export interface ContextOverlay {
  /** Their accessible name, e.g. "Table". */
  label: string;
  /** Where the node they're for starts, if the cursor is in one; null hides them. */
  target: (editor: Tiptap) => number | null;
  /**
   * The controls, placed in a box over the node's element (`node`): they
   * place themselves within it, from where the node's parts are.
   */
  element: (editorRef: Ref<Tiptap | null>, node: HTMLElement) => JSX.Element;
}

/** Whether `target` is in the toolbar under a node or the controls over it (or their menus). */
function inContext(target: EventTarget | null): boolean {
  return (
    target instanceof globalThis.Element &&
    !!target.closest(".rich-text-editor__context, .rich-text-editor__overlay")
  );
}

/** Numbers the editors' menus, for their ids. */
let menus = 0;

/** What the hidden `<input>` holds: the content as HTML, as Tiptap JSON, or as Markdown. */
export type InputFormat = "html" | "json" | "markdown";

/**
 * Wrapper around the Tiptap editor that manages extensions, toolbar elements,
 * and HTML serialisation.
 */
export class Editor {
  #extensions: Extensions;
  #initOptions: Record<string, unknown>;
  #toolbarElements: ((editorRef: Ref<Tiptap | null>) => JSX.Element)[] = [];
  #bubbleElements: ((editorRef: Ref<Tiptap | null>) => JSX.Element)[] = [];
  #blocks: MenuItem[] = [];
  #nodeBubbles = new Map<string, (editorRef: Ref<Tiptap | null>) => JSX.Element>();
  #contextToolbars: ContextToolbar[] = [];
  #contextOverlays: ContextOverlay[] = [];
  #format?: ContentFormat;

  /** Creates an editor instance from the given set of extensions. */
  constructor(extensions: EditorExtension<Mark | Extension | Node>[]) {
    this.#extensions = extensions.map((ext) => ext.extension);
    this.#initOptions = extensions.reduce(
      (acc, extension) => ({ ...acc, ...extension.initOptions }),
      {},
    );
    extensions.forEach((extension) => {
      if (extension.toolbarElement) {
        this.#toolbarElements.push(extension.toolbarElement);
        if (extension.bubble) this.#bubbleElements.push(extension.toolbarElement);
      }
      this.#blocks.push(...(extension.blocks ?? []));
      if (extension.nodeBubble) {
        this.#nodeBubbles.set(extension.extension.name, extension.nodeBubble);
      }
      if (extension.contextToolbar) this.#contextToolbars.push(extension.contextToolbar);
      if (extension.contextOverlay) this.#contextOverlays.push(extension.contextOverlay);
    });
    // Without formats of selected text, the bubble has all the buttons.
    if (!this.#bubbleElements.length) this.#bubbleElements = this.#toolbarElements;
    this.#format = extensions.find((extension) => extension.format)?.format;
  }

  /**
   * Generates HTML from JSON content using the provided extensions.
   *
   * This is useful when you need to serialize editor content to HTML
   * without creating an editor instance. Needs no DOM, so it also works on
   * the server and in workers: text and attribute values are escaped, and
   * only what the extensions' schema knows is rendered.
   *
   * @param content - The JSON content to convert to HTML.
   * @param extensions - The Tiptap extensions to use for rendering.
   * @returns An HTML string representation of the content.
   *
   * @example
   * ```ts
   * import { Editor } from "@huuma/tiptap";
   * import StarterKit from "@tiptap/starter-kit";
   *
   * const html = Editor.generateHTML(
   *   { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hello World" }] }] },
   *   [StarterKit]
   * );
   * console.log(html); // "<p>Hello World</p>"
   * ```
   */
  static generateHTML(content: JSONContent, extensions: Extensions): string {
    return renderToHTMLString({ content, extensions: [...extensions] });
  }

  /**
   * Parses HTML content into JSON using the provided extensions.
   *
   * This is useful when you need to convert HTML to Tiptap's JSON format
   * without creating an editor instance. Parsing HTML needs a DOM: in the
   * browser, or on Node with `happy-dom` installed.
   *
   * @param content - The HTML string to parse into JSON.
   * @param extensions - The Tiptap extensions to use for parsing.
   * @returns A JSONContent object representing the parsed content.
   *
   * @example
   * ```ts
   * import { Editor } from "@huuma/tiptap";
   * import StarterKit from "@tiptap/starter-kit";
   *
   * const json = Editor.generateJSON("<p>Hello World</p>", [StarterKit]);
   * console.log(json);
   * // { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hello World" }] }] }
   * ```
   */
  static generateJSON(content: string, extensions: Extensions): JSONContent {
    return generateJSON(content, [...extensions]);
  }

  /**
   * Converts editor content (JSON or an HTML string) to an HTML string.
   *
   * Strings are always read as HTML here. To render content that may be
   * Markdown (with the Markdown extension), use {@linkcode Editor.toJSON}
   * first: `Editor.generateHTML(editor.toJSON(content), …)`.
   */
  toHTML(content?: Content): string {
    if (!content) {
      return "";
    }

    if (typeof content === "string") {
      content = Editor.generateJSON(content, [...this.#extensions]);
    }

    return Editor.generateHTML(content, [...this.#extensions]);
  }

  /**
   * Converts editor content to Tiptap JSON. A string is read in the content
   * format of the extensions: Markdown with the Markdown extension, HTML
   * otherwise.
   */
  toJSON(content: Content): JSONContent {
    if (typeof content !== "string") {
      return content as JSONContent;
    }
    return this.#format
      ? this.#format.parse(content, this.#extensions)
      : Editor.generateJSON(content, [...this.#extensions]);
  }

  /**
   * Converts editor content (JSON, or a string in the extensions' content
   * format) to Markdown. Needs the Markdown extension among the extensions.
   */
  toMarkdown(content: Content): string {
    if (this.#format?.name !== "markdown") {
      throw new Error("toMarkdown() needs the Markdown extension (@huuma/tiptap/markdown)");
    }
    if (typeof content === "string") {
      return content;
    }
    return this.#format.serialize(content as JSONContent, this.#extensions);
  }

  /**
   * Serialises editor content (JSON, or a string in the extensions' content
   * format) as HTML (the default), as Tiptap JSON (a JSON string) or as
   * Markdown (needs the Markdown extension). Empty content gives `""`.
   */
  serialize(content: Content | undefined, format: InputFormat = "html"): string {
    if (!content) return "";
    if (format === "html") return Editor.generateHTML(this.toJSON(content), [...this.#extensions]);
    if (format === "json") return JSON.stringify(this.toJSON(content));
    return this.toMarkdown(content);
  }

  /** The value of the hidden input for what the editor holds. */
  #editorInputValue(editor: Tiptap, format: InputFormat): string {
    // As before for HTML: re-rendered through the extensions.
    if (format === "html") return this.toHTML(editor.getHTML());
    if (format === "json") return JSON.stringify(editor.getJSON());
    return this.toMarkdown(editor.getJSON());
  }

  /** Renders the editor with its toolbar as a JSX element. */
  render({
    content = "",
    "on-change": change,
    "on-blur": blur,
    "on-focus": focus,
    "on-create": create,
    inputName,
    inputId,
    inputFormat = "html",
    placeholder,
    linePlaceholder,
    label,
    class: className,
    toolbar = true,
    toolbarLabel,
    slashMenu = false,
    blockItems = [],
    menus: triggerMenus = [],
    inserter = false,
  }: EditorRenderProps = {}): JSX.Element {
    const wrapperRef = $ref<HTMLElement | null>(null);
    const elementRef = $ref<Element | null>(null);
    const inputRef = $ref<HTMLInputElement | null>(null);
    const editorRef = $ref<Tiptap | null>(null);
    // The latest callbacks: the editor is created once, the props change.
    const handlersRef = $ref<Handlers>({});
    handlersRef.set = { change, blur, focus };

    const revision$ = $signal<number>(0);
    // The open menu: its id, the item Enter chooses (for which match), and
    // the match Escape closed (it stays closed while the trigger is there).
    const menuIdRef = $ref(`rich-text-editor-menu-${++menus}`);
    const activeRef = $ref<{ key: string; index: number }>({ key: "", index: 0 });
    const dismissedRef = $ref<string | null>(null);
    const keysRef = $ref<(event: KeyboardEvent) => boolean>(() => false);
    // Whether the focus is in the toolbar under a node (reached with Alt+F10):
    // it stays while the focus is there, though the text no longer has it.
    const inContextRef = $ref(false);

    function updateRevision() {
      revision$.set(revision$.get() + 1);
    }

    const { inputValue } = $computed(() => {
      return {
        changed: revision$.get() !== 0,
        revision: revision$.get(),
        // Only with an input: rendering it needs @tiptap/html (and so a DOM
        // implementation), also on the server.
        inputValue: !inputName
          ? ""
          : inputFormat === "html"
            ? editorRef.get?.getHTML() || this.serialize(content)
            : editorRef.get
              ? this.#editorInputValue(editorRef.get, inputFormat)
              : this.serialize(content, inputFormat),
      };
    }).get();

    $mount(() => {
      const element = elementRef.get;

      if (element) {
        const extensions = [...this.#extensions, menuKeys(keysRef)];
        if (linePlaceholder) {
          // The empty document shows `placeholder`; an empty line, where the cursor is, the hint.
          extensions.push(
            Placeholder.configure({
              placeholder: ({ editor, node }) =>
                editor.isEmpty
                  ? (placeholder ?? linePlaceholder)
                  : node.type.name === "paragraph"
                    ? linePlaceholder
                    : "",
            }),
          );
        } else if (placeholder) {
          extensions.push(Placeholder.configure({ placeholder }));
        }
        const options: Partial<EditorOptions> = {
          element,
          extensions,
          content,
          ...this.#initOptions,
        };
        if (label) {
          options.editorProps = {
            ...options.editorProps,
            attributes: {
              ...(options.editorProps?.attributes as Record<string, string> | undefined),
              role: "textbox",
              "aria-multiline": "true",
              "aria-label": label,
            },
          };
        }
        const tiptap = new Tiptap(options);

        tiptap.on("selectionUpdate", () => updateRevision());
        tiptap.on("transaction", () => updateRevision());
        // The menus, the bubble and the inserter show only while it has the focus.
        tiptap.on("focus", () => updateRevision());
        tiptap.on("blur", () => updateRevision());
        tiptap.on("update", (event) => {
          updateRevision();

          if (inputRef.get instanceof HTMLInputElement) {
            inputRef.get.value = this.#editorInputValue(event.editor, inputFormat);
          }

          const { change } = handlersRef.get;
          if (typeof change === "function") {
            change(event.editor.getJSON(), event.editor);
          }
        });

        editorRef.set = tiptap;
        create?.(tiptap);
      }
      // What floats over the text is placed from where the text is: placed
      // again when the editor's size changes (text wraps differently).
      const floats =
        toolbar === "bubble" ||
        slashMenu ||
        triggerMenus.length > 0 ||
        inserter ||
        this.#contextToolbars.length > 0 ||
        this.#contextOverlays.length > 0;
      const resized =
        floats && wrapperRef.get && typeof ResizeObserver === "function"
          ? new ResizeObserver(() => updateRevision())
          : null;
      if (resized && wrapperRef.get) resized.observe(wrapperRef.get);
      // The focus leaving the text for the toolbar or the controls of the
      // node: they stay. Known before the editor hears of the blur (this
      // listens first, capturing), as it renders without them otherwise,
      // and they'd be made again, their menus closed.
      const wrapper = wrapperRef.get;
      const leaving = (event: FocusEvent) => {
        if (inContext(event.relatedTarget)) inContextRef.set = true;
      };
      wrapper?.addEventListener("blur", leaving, true);
      return () => {
        wrapper?.removeEventListener("blur", leaving, true);
        resized?.disconnect();
        return editorRef.get?.destroy();
      };
    });

    /** Whether the focus moved within the editor (e.g. to a toolbar button). */
    const staysInside = (event: FocusEvent) =>
      event.relatedTarget instanceof globalThis.Node &&
      !!wrapperRef.get?.contains(event.relatedTarget);
    /** Sets whether the focus is in that toolbar, rendering again on a change. */
    const contextFocus = (inside: boolean) => {
      if (inContextRef.get === inside) return;
      inContextRef.set = inside;
      updateRevision();
    };

    const toolbarElements =
      toolbar === true
        ? this.#toolbarElements.map((toolbarElement) => toolbarElement(editorRef))
        : [];

    // What floats over the text, in the browser: worked out from the editor
    // on every render (each transaction, selection change, focus and blur).
    const tiptap = editorRef.get;
    const wrapper = wrapperRef.get;
    const allMenus: TriggerMenu[] = [
      ...(slashMenu
        ? [{ char: "/", label: "Blocks", items: [...this.#blocks, ...blockItems] }]
        : []),
      ...triggerMenus,
    ];
    /** Where the position is in the wrapper, in pixels; null if it can't be told. */
    const place = (pos: number) => {
      if (!tiptap || !wrapper) return null;
      try {
        const at = tiptap.view.coordsAtPos(pos);
        const box = wrapper.getBoundingClientRect();
        return { top: at.top - box.top, bottom: at.bottom - box.top, left: at.left - box.left };
      } catch {
        return null;
      }
    };

    /** Where the top middle of the node at `pos` is in the wrapper; null if it can't be told. */
    const placeNode = (pos: number) => {
      if (!tiptap || !wrapper) return null;
      const dom = tiptap.view.nodeDOM(pos);
      if (!(dom instanceof globalThis.Element)) return null;
      const at = dom.getBoundingClientRect();
      const box = wrapper.getBoundingClientRect();
      return { top: at.top - box.top, left: Math.max(0, at.left - box.left + at.width / 2) };
    };

    let match: TriggerMatch | null =
      tiptap?.isFocused && tiptap.isEditable && allMenus.length
        ? findTrigger(tiptap.state, allMenus)
        : null;
    const matchKey = match ? `${match.menu.char}@${match.from}` : null;
    if (!match) dismissedRef.set = null;
    else if (dismissedRef.get === matchKey) match = null;
    const items = match ? itemsFor(match) : [];
    const queryKey = match ? `${matchKey}:${match.query}` : "";
    if (activeRef.get.key !== queryKey) activeRef.set = { key: queryKey, index: 0 };
    const active = Math.min(activeRef.get.index, Math.max(items.length - 1, 0));
    const menuAt = match && place(match.from);

    keysRef.set = (event: KeyboardEvent) => {
      if (!match || !tiptap || event.isComposing) return false;
      const move = (by: number) => {
        if (!items.length) return true;
        const index = (active + by + items.length) % items.length;
        activeRef.set = { key: queryKey, index };
        updateRevision();
        // The menu scrolls: the item Enter would choose stays in view.
        globalThis.requestAnimationFrame?.(() =>
          globalThis.document
            ?.getElementById(optionId(menuIdRef.get, index))
            ?.scrollIntoView({ block: "nearest" }),
        );
        return true;
      };
      if (event.key === "ArrowDown") return move(1);
      if (event.key === "ArrowUp") return move(-1);
      if ((event.key === "Enter" || event.key === "Tab") && items[active]) {
        choose(tiptap, match, items[active]);
        return true;
      }
      if (event.key === "Escape") {
        dismissedRef.set = matchKey;
        updateRevision();
        return true;
      }
      return false;
    };

    // The editor names the menu and its active item, for screen readers.
    if (tiptap && !tiptap.isDestroyed) {
      const dom = tiptap.view.dom;
      if (match && menuAt) {
        dom.setAttribute("aria-autocomplete", "list");
        dom.setAttribute("aria-controls", menuIdRef.get);
        if (items.length)
          dom.setAttribute("aria-activedescendant", optionId(menuIdRef.get, active));
        else dom.removeAttribute("aria-activedescendant");
      } else {
        dom.removeAttribute("aria-controls");
        dom.removeAttribute("aria-activedescendant");
      }
    }

    const selection = tiptap?.state.selection;
    const bubbleAt =
      toolbar === "bubble" &&
      tiptap?.isFocused &&
      selection instanceof TextSelection &&
      !selection.empty &&
      !selection.$from.parent.type.spec.code
        ? [place(selection.from), place(selection.to)]
        : null;
    // A selected node with buttons of its own (e.g. an image): over it.
    const nodeBubble =
      toolbar !== false &&
      tiptap?.isFocused &&
      tiptap.isEditable &&
      selection instanceof NodeSelection
        ? this.#nodeBubbles.get(selection.node.type.name)
        : undefined;
    const nodeAt = nodeBubble && selection ? placeNode(selection.from) : null;
    const bubble = nodeAt
      ? nodeAt
      : bubbleAt?.[0] && bubbleAt[1]
        ? {
            top: Math.min(bubbleAt[0].top, bubbleAt[1].top),
            left: Math.max(0, (bubbleAt[0].left + bubbleAt[1].left) / 2),
          }
        : null;

    const $from = selection?.$from;
    const inserterAt =
      inserter &&
      slashMenu &&
      tiptap?.isFocused &&
      tiptap.isEditable &&
      !match &&
      selection?.empty &&
      $from?.depth === 1 &&
      $from.parent.type.name === "paragraph" &&
      $from.parent.content.size === 0
        ? place($from.pos)
        : null;

    // The toolbar of the node the cursor is in (e.g. a table), under it,
    // and the controls over it.
    let context: { toolbar: ContextToolbar; top: number; left: number } | null = null;
    // Each for a node the cursor is in, e.g. an image's in a table's.
    const overlays: {
      overlay: ContextOverlay;
      node: HTMLElement;
      top: number;
      left: number;
      width: number;
      height: number;
    }[] = [];
    if (
      toolbar !== false &&
      tiptap &&
      (tiptap.isFocused || inContextRef.get) &&
      tiptap.isEditable &&
      wrapper &&
      !tiptap.isDestroyed
    ) {
      const box = wrapper.getBoundingClientRect();
      /** The element of the node a toolbar or overlay is for, if the cursor is in one. */
      const nodeOf = (target: (editor: Tiptap) => number | null) => {
        const pos = target(tiptap);
        const node = pos === null ? null : tiptap.view.nodeDOM(pos);
        return node instanceof globalThis.HTMLElement ? node : null;
      };
      for (const toolbar of this.#contextToolbars) {
        const node = nodeOf(toolbar.target);
        if (!node) continue;
        const at = node.getBoundingClientRect();
        context = { toolbar, top: at.bottom - box.top + 6, left: at.left - box.left };
        break;
      }
      for (const each of this.#contextOverlays) {
        const node = nodeOf(each.target);
        if (!node) continue;
        const at = node.getBoundingClientRect();
        overlays.push({
          overlay: each,
          node,
          top: at.top - box.top,
          left: at.left - box.left,
          width: at.width,
          height: at.height,
        });
      }
    }

    return jsx("div", {
      bind: wrapperRef,
      class: [
        "rich-text-editor",
        toolbar === "bubble" && "rich-text-editor--bubble",
        linePlaceholder && "rich-text-editor--line-placeholder",
        className,
      ]
        .filter(Boolean)
        .join(" "),
      "on-focusin": (event: FocusEvent) => {
        contextFocus(inContext(event.target));
        const { focus } = handlersRef.get;
        if (focus && editorRef.get && !staysInside(event)) focus(editorRef.get, event);
      },
      "on-focusout": (event: FocusEvent) => {
        if (!inContext(event.relatedTarget)) contextFocus(false);
        const { blur } = handlersRef.get;
        if (blur && editorRef.get && !staysInside(event)) blur(editorRef.get, event);
      },
      // Alt+F10 in the text: to the toolbar under the node the cursor is in.
      "on-keydown": (event: KeyboardEvent) => {
        if (!event.altKey || event.key !== "F10" || inContext(event.target)) return;
        const first = wrapperRef.get?.querySelector<HTMLElement>(
          ":is(.rich-text-editor__context, .rich-text-editor__overlay) :is(button:not([disabled]), [tabindex='0'])",
        );
        if (!first) return;
        event.preventDefault();
        first.focus();
      },
      children: [
        !!toolbarElements?.length &&
          jsx(ToolBar, { label: toolbarLabel, children: toolbarElements }),
        jsx("div", { bind: elementRef }),
        bubble &&
          jsx("div", {
            class: "rich-text-editor__bubble",
            style: `top: ${bubble.top}px; left: ${bubble.left}px`,
            children: jsx(ToolBar, {
              label: toolbarLabel,
              children: nodeAt
                ? [nodeBubble!(editorRef)]
                : this.#bubbleElements.map((element) => element(editorRef)),
            }),
          }),
        context &&
          jsx("div", {
            class: "rich-text-editor__context",
            style: `top: ${context.top}px; left: ${context.left}px`,
            // Escape: back to the text, where the cursor was.
            "on-keydown": (event: KeyboardEvent) => {
              if (event.key !== "Escape" || !tiptap) return;
              event.preventDefault();
              tiptap.commands.focus();
            },
            children: jsx(ToolBar, {
              label: context.toolbar.label,
              children: [context.toolbar.element(editorRef)],
            }),
          }),
        ...this.#contextOverlays.map((each) => {
          // One place each, shown or not, so they keep what's theirs (e.g. an open menu).
          const overlay = overlays.find((shown) => shown.overlay === each);
          return (
            overlay &&
            jsx("div", {
              class: "rich-text-editor__overlay",
              role: "group",
              "aria-label": overlay.overlay.label,
              style: `top: ${overlay.top}px; left: ${overlay.left}px; width: ${overlay.width}px; height: ${overlay.height}px`,
              // Escape: back to the text, where the cursor was.
              "on-keydown": (event: KeyboardEvent) => {
                if (event.key !== "Escape" || !tiptap) return;
                event.preventDefault();
                tiptap.commands.focus();
              },
              children: overlay.overlay.element(editorRef, overlay.node),
            })
          );
        }),
        match &&
          menuAt &&
          jsx(Menu, {
            id: menuIdRef.get,
            label: match.menu.label,
            items,
            active,
            top: menuAt.bottom + 4,
            left: menuAt.left,
            "on-choose": (item: MenuItem) => tiptap && match && choose(tiptap, match, item),
            "on-hover": (index: number) => {
              activeRef.set = { key: queryKey, index };
              updateRevision();
            },
          }),
        inserterAt &&
          jsx("button", {
            type: "button",
            class: "rich-text-editor__inserter",
            style: `top: ${(inserterAt.top + inserterAt.bottom) / 2}px; left: ${inserterAt.left}px`,
            "aria-label": "Insert a block",
            title: "Insert a block",
            "on-mousedown": (event: MouseEvent) => event.preventDefault(),
            "on-click": () => tiptap?.chain().focus().insertContent("/").run(),
            children: jsx(PlusIcon, { size: 16 }),
          }),
        inputName &&
          jsx("input", {
            bind: inputRef,
            value: inputValue,
            name: inputName,
            id: inputId,
            hidden: true,
          }),
      ],
    });
  }
}

/** The callbacks of {@linkcode EditorRenderProps}, kept current across renders. */
interface Handlers {
  change?: EditorRenderProps["on-change"];
  blur?: EditorRenderProps["on-blur"];
  focus?: EditorRenderProps["on-focus"];
}

/** Options of the editable editor shared by {@linkcode EditorRenderProps} and {@linkcode RichTextEditorProps}. */
interface EditableOptions {
  /** What the hidden `<input>` holds. Defaults to `"html"`. */
  inputFormat?: InputFormat;
  /**
   * Called once the Tiptap editor exists (in the browser, after mounting),
   * e.g. to keep it for commands: `editor.commands.setContent(…)`.
   */
  "on-create"?: (editor: Tiptap) => void;
  /**
   * Called when the focus leaves the editor: the text and its toolbar. Moving
   * between them doesn't count. `editor.getMarkdown()` (with the Markdown
   * extension), `getHTML()` or `getJSON()` read what it holds.
   */
  "on-blur"?: (editor: Tiptap, event: FocusEvent) => void;
  /** Called when the focus enters the editor (the text or its toolbar) from outside it. */
  "on-focus"?: (editor: Tiptap, event: FocusEvent) => void;
  /** Text shown while the editor is empty. */
  placeholder?: string;
  /**
   * Text shown on the empty line the cursor is on, e.g. "Type / for blocks".
   * The empty editor shows `placeholder`, or this without one.
   */
  linePlaceholder?: string;
  /** The editable area's accessible name (`aria-label`), when no `<label>` names it. */
  label?: string;
  /** Classes added to the editor's wrapper (`.rich-text-editor`). */
  class?: string;
  /**
   * Whether to show the toolbar: above the text (`true`, the default), not
   * at all (`false`), or over selected text (`"bubble"`), with the buttons
   * of the extensions that format text (their `bubble`).
   */
  toolbar?: boolean | "bubble";
  /** The toolbar's accessible name. Defaults to "Formatting". */
  toolbarLabel?: string;
  /**
   * Whether typing `/` (at the start of a line or after a space) opens a
   * menu of the blocks the extensions add, then `blockItems`. Defaults to
   * `false`.
   */
  slashMenu?: boolean;
  /** More items for the slash menu, after the extensions' blocks. */
  blockItems?: MenuItem[];
  /** Other menus that open as their trigger is typed, e.g. `[[` for links. */
  menus?: TriggerMenu[];
  /**
   * Whether an empty line the cursor is on shows a + button to its left,
   * which opens the slash menu (so only with `slashMenu`). Defaults to `false`.
   */
  inserter?: boolean;
}

/** Props accepted by {@linkcode Editor.render}. */
export interface EditorRenderProps extends Omit<Props, "children">, EditableOptions {
  /** Initial content to populate the editor with. */
  content?: Content;
  /** Name attribute for the hidden `<input>` that holds the serialised content. */
  inputName?: string;
  /** Id attribute for the hidden `<input>` that holds the serialised content. */
  inputId?: string;
  /**
   * Callback fired whenever the editor content changes, with the content as
   * Tiptap JSON and the Tiptap editor.
   */
  // deno-lint-ignore no-explicit-any
  "on-change"?: (content: DocumentType<any>, editor: Tiptap) => void;
}

/** Props accepted by {@linkcode RichTextEditor}. */
export interface RichTextEditorProps extends EditableOptions {
  /**
   * When `true` the editor is interactive; otherwise content is rendered as
   * static HTML in a `.rich-text-content` element, styled like the editor's
   * text. Static HTML needs no DOM, so it renders on the server too.
   */
  editable?: boolean;
  /**
   * Read-only content only: `false` keeps the keyboard's focus out of it, for
   * a preview cut short whose hidden rest the Tab key mustn't reach. Its
   * links leave the Tab order (screen readers still read them, a click still
   * follows them) and its code blocks don't scroll. Defaults to `true`.
   */
  focusable?: boolean;
  /**
   * Initial content for the editor: Tiptap JSON, or a string. A string is
   * Markdown with the Markdown extension, HTML otherwise.
   */
  content?: Content;
  /** Extensions to enable in the editor. */
  extensions: EditorExtension<Mark | Node | Extension>[];
  /** Name attribute for the hidden `<input>` that holds the serialised content. */
  inputName?: string;
  /** Id attribute for the hidden `<input>`. */
  inputId?: string;
  /**
   * Callback fired whenever the editor content changes, with the content as
   * Tiptap JSON and the Tiptap editor.
   */
  "on-change"?: (content: DocumentType, editor: Tiptap) => void;
}

/**
 * Static HTML as read-only: its task list checkboxes disabled, so they can't
 * be ticked by click, label or keyboard; not `focusable`, its links out of
 * the Tab order too. Only the renderer's own tags match: text in the content
 * is escaped (`&lt;input`, `&lt;a`).
 */
function readOnly(html: string, focusable: boolean): string {
  const disabled = html.replace(/<input type="checkbox"/g, '<input disabled type="checkbox"');
  return focusable ? disabled : disabled.replace(/<a /g, '<a tabindex="-1" ');
}

/**
 * A ready-to-use rich text editor component.
 *
 * Renders an interactive Tiptap editor when `editable` is `true`, or static
 * HTML otherwise. An optional hidden `<input>` is rendered when `inputName` is
 * provided so the serialised content (HTML by default, see `inputFormat`) can
 * be submitted with a form.
 */
export function RichTextEditor({
  editable = false,
  content,
  "on-change": change,
  extensions,
  inputName,
  inputId,
  inputFormat = "html",
  class: className,
  focusable = true,
  ...options
}: RichTextEditorProps): JSX.Element {
  const editorRef = $ref(new Editor(extensions));

  return jsx(Fragment, {
    children: editable
      ? /* "editor.render()" not called as JSX Component" so signals based reactivity
         * is delegated to this "<RichTextEditor>" component
         */
        editorRef.get.render({
          ...options,
          "on-change": change,
          content,
          inputId,
          inputName,
          inputFormat,
          class: className,
        })
      : jsx(Fragment, {
          children: [
            jsx("div", {
              class: [
                "rich-text-content",
                !focusable && "rich-text-content--unfocusable",
                className,
              ]
                .filter(Boolean)
                .join(" "),
              dangerouslySetInnerHTML: {
                __html: readOnly(editorRef.get.serialize(content), focusable),
              },
            }),
            (inputName || inputId) &&
              jsx("input", {
                type: "hidden",
                name: inputName,
                id: inputId,
                value: editorRef.get.serialize(content, inputFormat),
              }),
          ],
        }),
  });
}
