/**
 * Widgets: blocks an app fills itself, e.g. a project's tasks. A widget is
 * a type (`tasks`) and its settings (`config`, JSON); in Markdown it's a
 * fenced block, so other Markdown readers show its settings as code:
 *
 * ````md
 * ```widget tasks
 * {"project":"…"}
 * ```
 * ````
 *
 * In the editor it's a card saying what it shows (`describe`); its Settings
 * (the selected widget's bubble, or a double-click) and the slash menu's
 * item for it call the app's `onEdit`, which changes them with `update`.
 * Rendered read-only it's the same card: an app that shows widgets live
 * renders the document's widgets itself (see {@linkcode splitWidgets}).
 *
 * @module
 */

import { type Editor as Tiptap, type JSONContent, Node } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { NodeSelection, Plugin, PluginKey } from "@tiptap/pm/state";
import { jsx } from "@huuma/ui/jsx-runtime";
import type { Ref } from "@huuma/ui/ref";
import type { EditorExtension } from "../editor/mod.ts";
import type { IconComponent, MenuItem } from "../editor/menu.ts";
import { ToolBarButton } from "../editor/toolbar.ts";

/** A widget's settings: whatever its type keeps, as JSON. */
export type WidgetConfig = Record<string, unknown>;

/** A widget in a document: its type and settings. */
export interface Widget {
  type: string;
  config: WidgetConfig;
}

/** A kind of widget an app offers. */
export interface WidgetType {
  /** What it's called in Markdown, e.g. "tasks": letters, digits and dashes. */
  type: string;
  /** What the slash menu and the card call it, e.g. "Tasks". */
  label: string;
  /** Other words the slash menu finds it by. */
  keywords?: string[];
  icon?: IconComponent;
  /** The settings a new one starts with. Defaults to none (`{}`). */
  initial?: () => WidgetConfig;
  /** What the card says about its settings, e.g. "Website · Open tasks". */
  describe?: (config: WidgetConfig) => string;
}

/** What {@linkcode WidgetExtension} is given. */
export interface WidgetOptions {
  widgets: WidgetType[];
  /**
   * Edits a widget's settings, e.g. in a dialog: `update` changes them (or
   * isn't called, to keep them), `remove` deletes the widget. `added`: it
   * was just inserted from the slash menu (so Cancel could remove it).
   */
  onEdit?: (
    widget: Widget,
    actions: { update: (config: WidgetConfig) => void; remove: () => void; added: boolean },
  ) => void;
}

/** A widget type's name: letters, digits and dashes, starting with a letter. */
const TYPE = /^[a-z][a-z0-9-]*$/i;

/** The info string of a widget's fenced block: "widget" and its type. */
const INFO = /^widget\s+([a-z][a-z0-9-]*)\s*$/i;

/** `text` as settings: a JSON object, or none if it isn't one. */
export function parseWidgetConfig(text: string): WidgetConfig {
  try {
    const value: unknown = JSON.parse(text.trim() || "{}");
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as WidgetConfig)
      : {};
  } catch {
    return {};
  }
}

/** A widget as Markdown: its fenced block. */
export function widgetMarkdown(widget: Widget): string {
  return `\`\`\`widget ${widget.type}\n${JSON.stringify(widget.config ?? {})}\n\`\`\``;
}

/** The widget node: a block that holds no text, only its type and settings. */
function widgetNode(options: WidgetOptions) {
  const types = new Map(options.widgets.map((each) => [each.type.toLowerCase(), each]));
  const card = (widget: Widget) => {
    const known = types.get(widget.type.toLowerCase());
    return {
      label: known?.label ?? `Widget "${widget.type}"`,
      detail: known ? (known.describe?.(widget.config) ?? "") : "Not available here",
    };
  };
  return Node.create({
    name: "widget",
    group: "block",
    atom: true,
    selectable: true,
    draggable: true,
    // Before the code block's handling of fenced blocks.
    priority: 150,
    markdownTokenName: "code",

    addAttributes() {
      return {
        type: { default: "" },
        config: {
          default: {},
          parseHTML: (element) => parseWidgetConfig(element.getAttribute("data-config") ?? ""),
          renderHTML: (attrs) => ({ "data-config": JSON.stringify(attrs.config ?? {}) }),
        },
      };
    },

    parseHTML() {
      return [
        {
          tag: "div[data-widget]",
          getAttrs: (element) => {
            const type = (element as HTMLElement).getAttribute("data-widget") ?? "";
            return TYPE.test(type) ? { type } : false;
          },
        },
      ];
    },

    renderHTML({ node, HTMLAttributes }) {
      const widget = node.attrs as Widget;
      const { label, detail } = card(widget);
      return [
        "div",
        {
          ...HTMLAttributes,
          "data-widget": widget.type,
          class: "rich-text-editor__widget",
          contenteditable: "false",
        },
        ["span", { class: "rich-text-editor__widget-label" }, label],
        ...(detail ? [["span", { class: "rich-text-editor__widget-detail" }, detail]] : []),
      ];
    },

    parseMarkdown: (token) => {
      const match = INFO.exec(typeof token.lang === "string" ? token.lang : "");
      if (token.type !== "code" || !match) return [];
      return {
        type: "widget",
        attrs: { type: match[1], config: parseWidgetConfig(String(token.text ?? "")) },
      };
    },

    renderMarkdown: (node) => {
      const attrs = (node.attrs ?? {}) as Partial<Widget>;
      return attrs.type ? widgetMarkdown({ type: attrs.type, config: attrs.config ?? {} }) : "";
    },

    addProseMirrorPlugins() {
      const editor = this.editor;
      return [
        new Plugin({
          key: new PluginKey("widgetSettings"),
          props: {
            // A double-click on a widget opens its settings: the widget's
            // own position (nodePos), not where in it the click was (pos).
            handleDoubleClickOn: (_view, _pos, node, nodePos) => {
              if (node.type.name !== "widget" || !options.onEdit) return false;
              editWidget(editor, options, nodePos, false);
              return true;
            },
          },
        }),
      ];
    },
  });
}

/**
 * Calls `onEdit` for the widget at `pos`; its `update` and `remove` act on
 * that widget wherever it is by then (and do nothing once it's gone).
 */
export function editWidget(
  editor: Tiptap,
  options: WidgetOptions,
  pos: number,
  added: boolean,
): void {
  const start = editor.state.doc.nodeAt(pos);
  if (!start || start.type.name !== "widget" || !options.onEdit) return;
  /** The widget as it is now: nodes don't change, so an update replaces it. */
  let node: ProseMirrorNode = start;
  let last = pos;
  /** Where it is now, found by identity (other edits may have moved it); null once it's gone. */
  const find = (): number | null => {
    if (editor.isDestroyed) return null;
    const doc = editor.state.doc;
    if (last < doc.content.size && doc.nodeAt(last) === node) return last;
    let found: number | null = null;
    doc.descendants((each, at) => {
      if (found !== null) return false;
      if (each === node) found = at;
      return each.type.name !== "widget";
    });
    return found;
  };
  options.onEdit(
    { type: start.attrs.type as string, config: (start.attrs.config ?? {}) as WidgetConfig },
    {
      added,
      update: (config) => {
        const at = find();
        if (at === null) return;
        const { tr } = editor.state;
        tr.setNodeMarkup(at, undefined, { ...node.attrs, config });
        tr.setSelection(NodeSelection.create(tr.doc, at));
        editor.view.dispatch(tr);
        node = editor.state.doc.nodeAt(at) ?? node;
        last = at;
      },
      remove: () => {
        const at = find();
        if (at === null) return;
        editor
          .chain()
          .focus()
          .deleteRange({ from: at, to: at + node.nodeSize })
          .run();
      },
    },
  );
}

/** The selected widget (a NodeSelection of one) and where it is; null otherwise. */
export function selectedWidget(editor: Tiptap): { node: ProseMirrorNode; pos: number } | null {
  const { selection } = editor.state;
  return selection instanceof NodeSelection && selection.node.type.name === "widget"
    ? { node: selection.node, pos: selection.from }
    : null;
}

/**
 * A document's top-level blocks in runs: the widgets alone, the blocks
 * between them together. For rendering widgets live and the rest as
 * Markdown (e.g. with `RichTextEditor`, given each run's `doc`).
 */
export function splitWidgets(
  doc: JSONContent,
): ({ kind: "content"; doc: JSONContent } | { kind: "widget"; widget: Widget })[] {
  const parts: ({ kind: "content"; doc: JSONContent } | { kind: "widget"; widget: Widget })[] = [];
  let run: JSONContent[] = [];
  const flush = () => {
    if (run.length) parts.push({ kind: "content", doc: { type: "doc", content: run } });
    run = [];
  };
  for (const block of doc.content ?? []) {
    if (block.type === "widget" && typeof block.attrs?.type === "string") {
      flush();
      parts.push({
        kind: "widget",
        widget: { type: block.attrs.type, config: (block.attrs.config ?? {}) as WidgetConfig },
      });
    } else {
      run.push(block);
    }
  }
  flush();
  return parts;
}

/**
 * The widget extension: a block per {@linkcode WidgetType} in the slash
 * menu, and widgets kept as fenced blocks in Markdown. With `onEdit`, a new
 * widget's settings are asked for right away, and a selected one has a
 * Settings button.
 */
export function WidgetExtension(options: WidgetOptions): EditorExtension<Node> {
  for (const each of options.widgets) {
    if (!TYPE.test(each.type)) throw new Error(`Not a widget type: "${each.type}"`);
  }
  const blocks: MenuItem[] = options.widgets.map((each) => ({
    id: `widget-${each.type}`,
    label: each.label,
    keywords: [...(each.keywords ?? []), "widget"],
    icon: each.icon,
    run: (editor) => {
      const pos = editor.state.selection.from;
      editor
        .chain()
        .focus()
        .insertContent({
          type: "widget",
          attrs: { type: each.type, config: each.initial?.() ?? {} },
        })
        .run();
      // The widget is where the text block the menu was typed in was (or after it).
      const at = findWidgetNear(editor, pos);
      if (at !== null) editWidget(editor, options, at, true);
    },
  }));
  return {
    extension: widgetNode(options),
    blocks,
    nodeBubble: options.onEdit
      ? (editor: Ref<Tiptap | null>) =>
          jsx(ToolBarButton, {
            label: "Settings",
            toggle: false,
            "on-click": () => {
              const selected = editor.get && selectedWidget(editor.get);
              if (editor.get && selected) editWidget(editor.get, options, selected.pos, false);
            },
            children: jsx("span", {
              class: "rich-text-editor__toolbar__text",
              children: "Settings",
            }),
          })
      : undefined,
  };
}

/** The widget inserted around `pos`: the selected one, or the nearest after it. */
function findWidgetNear(editor: Tiptap, pos: number): number | null {
  const selected = selectedWidget(editor);
  if (selected) return selected.pos;
  let found: number | null = null;
  editor.state.doc.descendants((node, at) => {
    if (found !== null) return false;
    if (node.type.name === "widget" && at + node.nodeSize >= pos - 2) found = at;
    return node.type.name !== "widget";
  });
  return found;
}

export default WidgetExtension;
