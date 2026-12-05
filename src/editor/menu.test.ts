import { expect, test } from "vite-plus/test";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";

import { filterItems, findTrigger, type MenuItem, type TriggerMenu } from "./menu.ts";
import TextExtensions, { HardBreakExtension } from "../nodes/text.ts";
import CodeBlockExtension from "../nodes/code-block.ts";
import CodeExtension from "../marks/code.ts";

const schema = getSchema(
  [...TextExtensions, CodeBlockExtension, CodeExtension].map((each) => each.extension),
);
const hardBreakSchema = getSchema(
  [...TextExtensions, HardBreakExtension].map((each) => each.extension),
);

/** A state with one paragraph of `text` (or a code block), the cursor at its end. */
function stateWith(text: string, type = "paragraph", marks: string[] = []) {
  const doc = schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type,
        content: text ? [{ type: "text", text, marks: marks.map((mark) => ({ type: mark })) }] : [],
      },
    ],
  });
  const state = EditorState.create({ doc, schema });
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, text.length + 1)));
}

const item = (label: string, keywords?: string[]): MenuItem => ({
  id: label,
  label,
  keywords,
  run: () => {},
});
const slash: TriggerMenu = { char: "/", label: "Blocks", items: [] };
const links: TriggerMenu = {
  char: "[[",
  label: "Pages",
  items: [],
  afterSpace: false,
  allowSpaces: true,
};

test("a slash at the start of a line or after a space opens the menu, with what follows", () => {
  expect(findTrigger(stateWith("/"), [slash])).toMatchObject({ query: "", from: 1, to: 2 });
  expect(findTrigger(stateWith("Hello /hea"), [slash])).toMatchObject({
    query: "hea",
    from: 7,
    to: 11,
  });
});

test("a slash inside a word, or a query with a space, doesn't", () => {
  expect(findTrigger(stateWith("and/or"), [slash])).toBeNull();
  expect(findTrigger(stateWith("/two words"), [slash])).toBeNull();
});

test("a trigger may allow spaces and come right after a word", () => {
  expect(findTrigger(stateWith("See[[Team hand"), [links])).toMatchObject({
    menu: links,
    query: "Team hand",
  });
});

test("no menu in code", () => {
  expect(findTrigger(stateWith("/", "codeBlock"), [slash])).toBeNull();
  expect(findTrigger(stateWith("x /", "paragraph", ["code"]), [slash])).toBeNull();
});

test("the trigger nearest the cursor wins", () => {
  expect(findTrigger(stateWith("[[a /b"), [slash, links])?.menu).toBe(slash);
});

test("items are filtered by their label's start first, then words and keywords", () => {
  const items = [
    item("Bullet list", ["ul"]),
    item("Heading 1", ["h1"]),
    item("Task list", ["todo"]),
  ];
  expect(filterItems(items, "").map((each) => each.label)).toEqual([
    "Bullet list",
    "Heading 1",
    "Task list",
  ]);
  expect(filterItems(items, "list").map((each) => each.label)).toEqual([
    "Bullet list",
    "Task list",
  ]);
  expect(filterItems(items, "TA").map((each) => each.label)).toEqual(["Task list"]);
  expect(filterItems(items, "h1").map((each) => each.label)).toEqual(["Heading 1"]);
  expect(filterItems(items, "nothing")).toEqual([]);
});

test("a slash right after a line break (Shift+Enter) opens the menu", () => {
  const doc = hardBreakSchema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "First" },
          { type: "hardBreak" },
          { type: "text", text: "/he" },
        ],
      },
    ],
  });
  const state = EditorState.create({ doc, schema: hardBreakSchema });
  // "First" (5) + the break (1) + "/he" (3), after the paragraph's start.
  const at = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 10)));
  expect(findTrigger(at, [slash])).toMatchObject({ query: "he", from: 7, to: 10 });
});
