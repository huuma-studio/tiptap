// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from "vite-plus/test";
import { jsx } from "@huuma/ui/jsx-runtime";
import { renderToStringSync } from "@huuma/ui/server";
import { Editor as Tiptap } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";

import { RichTextEditor } from "../editor/mod.ts";
import MarkdownExtension, { jsonToMarkdown, markdownToJSON } from "../markdown/mod.ts";
import TextExtensions from "./text.ts";
import CodeBlockExtension from "./code-block.ts";
import {
  editWidget,
  parseWidgetConfig,
  selectedWidget,
  splitWidgets,
  type WidgetOptions,
  WidgetExtension,
} from "./widget.ts";

const tasks = {
  type: "tasks",
  label: "Tasks",
  initial: () => ({ project: null }),
  describe: (config: Record<string, unknown>) =>
    `Project ${typeof config.project === "string" ? config.project : "none"}`,
};
const extensionsWith = (options: Partial<WidgetOptions> = {}) => [
  ...TextExtensions,
  CodeBlockExtension,
  WidgetExtension({ widgets: [tasks], ...options }),
  MarkdownExtension,
];
const extensions = extensionsWith();

const editors: Tiptap[] = [];
afterEach(() => {
  for (const each of editors.splice(0)) each.destroy();
});

function editorWith(content: string, options: Partial<WidgetOptions> = {}) {
  const editor = new Tiptap({
    element: document.createElement("div"),
    extensions: extensionsWith(options).map((each) => each.extension),
    contentType: "markdown",
    content,
  });
  editors.push(editor);
  return editor;
}

/** Where the first widget is. */
function widgetAt(editor: Tiptap): number {
  let pos = -1;
  editor.state.doc.descendants((node, at) => {
    if (pos < 0 && node.type.name === "widget") pos = at;
  });
  return pos;
}

const source = 'Before\n\n```widget tasks\n{"project":"p1","column":"open"}\n```\n\nAfter';

test("widgets round-trip as fenced blocks", () => {
  const json = markdownToJSON(source, extensions);
  expect(json.content?.[1]).toEqual({
    type: "widget",
    attrs: { type: "tasks", config: { project: "p1", column: "open" } },
  });
  expect(jsonToMarkdown(json, extensions)).toEqual(source);
});

test("other fenced blocks stay code blocks", () => {
  for (const code of [
    "```ts\nconst a = 1;\n```",
    "```widget\n{}\n```",
    "```widgets tasks\n{}\n```",
    "```widget tasks extra\n{}\n```",
  ]) {
    const json = markdownToJSON(code, extensions);
    expect(json.content?.[0]?.type, code).toBe("codeBlock");
    expect(jsonToMarkdown(json, extensions), code).toEqual(code);
  }
});

test("settings that aren't a JSON object are none", () => {
  expect(parseWidgetConfig("not json")).toEqual({});
  expect(parseWidgetConfig("[1, 2]")).toEqual({});
  expect(parseWidgetConfig("")).toEqual({});
  expect(parseWidgetConfig(' {"a": 1} ')).toEqual({ a: 1 });
  const json = markdownToJSON("```widget tasks\noops\n```", extensions);
  expect(json.content?.[0]?.attrs).toEqual({ type: "tasks", config: {} });
});

test("rendered, a widget is a card saying what it shows; an unknown one says so", () => {
  const html = renderToStringSync(
    jsx(RichTextEditor, {
      extensions,
      content: `${source}\n\n\`\`\`widget chart\n{}\n\`\`\``,
    }),
  );
  expect(html).toContain('data-widget="tasks"');
  expect(html).toContain("Tasks");
  expect(html).toContain("Project p1");
  expect(html).toContain('data-widget="chart"');
  expect(html).toContain("Not available here");
});

test("the slash menu's item adds a widget and asks for its settings", () => {
  const onEdit = vi.fn<NonNullable<WidgetOptions["onEdit"]>>();
  const editor = editorWith("Hello", { onEdit });
  editor.commands.setTextSelection(editor.state.doc.content.size - 1);
  const [item] = WidgetExtension({ widgets: [tasks], onEdit }).blocks!;
  expect(item).toMatchObject({ id: "widget-tasks", label: "Tasks" });
  item!.run(editor);
  expect(widgetAt(editor)).toBeGreaterThan(0);
  expect(onEdit).toHaveBeenCalledOnce();
  const [widget, actions] = onEdit.mock.calls[0]!;
  expect(widget).toEqual({ type: "tasks", config: { project: null } });
  expect(actions.added).toBe(true);

  actions.update({ project: "p2" });
  expect(editor.getMarkdown()).toContain('```widget tasks\n{"project":"p2"}\n```');
  expect(selectedWidget(editor)?.pos).toBe(widgetAt(editor));
});

test("update and remove find the widget after other edits, and do nothing once it's gone", () => {
  const onEdit = vi.fn<NonNullable<WidgetOptions["onEdit"]>>();
  const editor = editorWith(source, { onEdit });
  editWidget(editor, { widgets: [tasks], onEdit }, widgetAt(editor), false);
  const [, actions] = onEdit.mock.calls[0]!;
  expect(actions.added).toBe(false);

  // Text added before it moves it.
  editor.commands.insertContentAt(1, "More ");
  actions.update({ project: "p3" });
  expect(editor.getMarkdown()).toContain('{"project":"p3"}');
  actions.update({ project: "p4" });
  expect(editor.getMarkdown()).toContain('{"project":"p4"}');

  actions.remove();
  expect(widgetAt(editor)).toBe(-1);
  expect(editor.getMarkdown()).toEqual("More Before\n\nAfter");
  actions.update({ project: "p5" });
  expect(editor.getMarkdown()).toEqual("More Before\n\nAfter");
});

test("a double-click on a widget, or its bubble's Settings, opens its settings", () => {
  const onEdit = vi.fn<NonNullable<WidgetOptions["onEdit"]>>();
  // Two widgets next to each other: a click at the end of the first is where the second starts.
  const editor = editorWith(
    'Before\n\n```widget tasks\n{"project":"p1","column":"open"}\n```\n\n```widget tasks\n{"project":"p9"}\n```',
    { onEdit },
  );
  const pos = widgetAt(editor);
  const node = editor.state.doc.nodeAt(pos)!;
  expect(editor.state.doc.nodeAt(pos + node.nodeSize)?.type.name).toBe("widget");
  const handled = editor.view.someProp("handleDoubleClickOn", (handle) =>
    // ProseMirror gives where the click was (here: its end) and where the widget is.
    handle(editor.view, pos + node.nodeSize, node, pos, new MouseEvent("dblclick"), true),
  );
  expect(handled).toBe(true);
  expect(onEdit).toHaveBeenCalledTimes(1);
  expect(onEdit.mock.calls[0]![0].config).toEqual({ project: "p1", column: "open" });
  onEdit.mock.calls[0]![1].update({ project: "p2" });
  expect(editor.getMarkdown()).toContain('{"project":"p2"}');
  expect(editor.getMarkdown()).toContain('{"project":"p9"}');

  editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, pos)));
  const bubble = WidgetExtension({ widgets: [tasks], onEdit }).nodeBubble!({
    get: editor,
  } as never);
  (bubble as unknown as { props: { "on-click": () => void } }).props["on-click"]();
  expect(onEdit).toHaveBeenCalledTimes(2);
  expect(onEdit.mock.calls[1]![0]).toEqual({ type: "tasks", config: { project: "p2" } });
});

test("without onEdit, there's no Settings and a double-click does nothing", () => {
  const editor = editorWith(source);
  const pos = widgetAt(editor);
  const handled = editor.view.someProp("handleDoubleClickOn", (handle) =>
    handle(editor.view, pos, editor.state.doc.nodeAt(pos)!, pos, new MouseEvent("dblclick"), true),
  );
  expect(handled).toBeFalsy();
  expect(WidgetExtension({ widgets: [tasks] }).nodeBubble).toBeUndefined();
});

test("splitWidgets: the widgets alone, the blocks between them together", () => {
  const json = markdownToJSON(`${source}\n\nLast\n\n\`\`\`widget tasks\n{}\n\`\`\``, extensions);
  const parts = splitWidgets(json);
  expect(parts.map((each) => each.kind)).toEqual(["content", "widget", "content", "widget"]);
  expect(parts[1]).toEqual({
    kind: "widget",
    widget: { type: "tasks", config: { project: "p1", column: "open" } },
  });
  expect(parts[2]).toMatchObject({ kind: "content", doc: { type: "doc" } });
  expect((parts[2] as { doc: { content: unknown[] } }).doc.content).toHaveLength(2);
});

test("widget types are letters, digits and dashes", () => {
  expect(() => WidgetExtension({ widgets: [{ type: "no spaces", label: "x" }] })).toThrow();
  expect(() => WidgetExtension({ widgets: [{ type: "ok-2", label: "x" }] })).not.toThrow();
});
