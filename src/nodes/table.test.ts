import { expect, test } from "vite-plus/test";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { CellSelection } from "@tiptap/pm/tables";
import type { DecorationSet } from "@tiptap/pm/view";

import TableExtensions, {
  ACTIVE_CELL_CLASS,
  activeCell,
  moveColumn,
  moveRow,
  selectColumn,
  selectRow,
  tableActions,
} from "./table.ts";
import TextExtensions from "./text.ts";

const schema = getSchema([...TextExtensions, ...TableExtensions].map((each) => each.extension));

const cell = (type: "tableHeader" | "tableCell", text: string) => ({
  type,
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});

/** A table with a header row (A B C) and two rows (1 2 3, 4 5 6), the cursor in `at`. */
function stateAt(at: string) {
  const doc = schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "table",
        content: [
          { type: "tableRow", content: ["A", "B", "C"].map((text) => cell("tableHeader", text)) },
          { type: "tableRow", content: ["1", "2", "3"].map((text) => cell("tableCell", text)) },
          { type: "tableRow", content: ["4", "5", "6"].map((text) => cell("tableCell", text)) },
        ],
      },
      { type: "paragraph", content: [{ type: "text", text: "after" }] },
    ],
  });
  let pos = -1;
  doc.descendants((node, offset) => {
    if (node.isText && node.text === at) pos = offset;
  });
  const state = EditorState.create({ doc, schema });
  return state.apply(state.tr.setSelection(TextSelection.create(doc, pos)));
}

/** The table's cells, row by row. */
const rows = (state: EditorState) =>
  state.doc.firstChild!.content.content.map((row) => row.textContent.split(""));

/** The text of the cell the cursor is in. */
const cursorText = (state: EditorState) => state.selection.$from.parent.textContent;

/** Runs `command` on `state`, returning the state after it, or null if it can't run. */
function run(state: EditorState, command: ReturnType<typeof moveRow>) {
  let next = null as EditorState | null;
  const ran = command(state, (tr) => (next = state.apply(tr)));
  return ran ? next : null;
}

test("outside a table there's nothing to do", () => {
  expect(tableActions(stateAt("after"))).toBeNull();
});

test("the header row stays first: it doesn't move, nothing goes above it", () => {
  expect(tableActions(stateAt("B"))).toMatchObject({
    row: 0,
    column: 1,
    rows: 3,
    columns: 3,
    insertAbove: false,
    moveUp: false,
    moveDown: false,
    deleteRow: false,
    moveLeft: true,
    moveRight: true,
    deleteColumn: true,
  });
  expect(tableActions(stateAt("2"))).toMatchObject({ moveUp: false, moveDown: true });
  expect(tableActions(stateAt("5"))).toMatchObject({ moveUp: true, moveDown: false });
  expect(tableActions(stateAt("4"))).toMatchObject({ moveLeft: false, moveRight: true });
  expect(tableActions(stateAt("6"))).toMatchObject({ moveLeft: true, moveRight: false });
});

test("moving a row moves its cells, and the cursor with them", () => {
  const moved = run(stateAt("5"), moveRow(-1))!;
  expect(rows(moved)).toEqual([
    ["A", "B", "C"],
    ["4", "5", "6"],
    ["1", "2", "3"],
  ]);
  expect(cursorText(moved)).toBe("5");
  expect(run(moved, moveRow(-1))).toBeNull();
});

test("moving a column moves its header too, and the cursor with it", () => {
  const moved = run(stateAt("2"), moveColumn(1))!;
  expect(rows(moved)).toEqual([
    ["A", "C", "B"],
    ["1", "3", "2"],
    ["4", "6", "5"],
  ]);
  expect(cursorText(moved)).toBe("2");
  expect(run(moved, moveColumn(1))).toBeNull();
});

/** The text of the selected cells, row by row. */
function selected(state: EditorState): string[] {
  const { selection } = state;
  if (!(selection instanceof CellSelection)) return [];
  const texts: string[] = [];
  selection.forEachCell((cell) => texts.push(cell.textContent));
  return texts;
}

test("a column's handle selects the whole column, the header too", () => {
  const next = run(stateAt("5"), selectColumn());
  expect(next && selected(next)).toEqual(["B", "2", "5"]);
  expect((next!.selection as CellSelection).isColSelection()).toBe(true);
});

test("a row's handle selects the whole row", () => {
  const next = run(stateAt("5"), selectRow());
  expect(next && selected(next)).toEqual(["4", "5", "6"]);
  expect((next!.selection as CellSelection).isRowSelection()).toBe(true);
});

test("selecting a column or a row needs a table", () => {
  expect(run(stateAt("after"), selectColumn())).toBeNull();
  expect(run(stateAt("after"), selectRow())).toBeNull();
});

test("the cell the cursor is in is marked, and only it", () => {
  const plugin = activeCell();
  const marked = (state: EditorState) => {
    const set = plugin.props.decorations!.call(plugin, state) as DecorationSet | null;
    return (set?.find() ?? []).map((each) => ({
      text: state.doc.nodeAt(each.from)?.textContent,
      class: (each as unknown as { type: { attrs: { class: string } } }).type.attrs.class,
    }));
  };
  expect(marked(stateAt("5"))).toEqual([{ text: "5", class: ACTIVE_CELL_CLASS }]);
  // Outside the table, and with cells selected: none.
  expect(marked(stateAt("after"))).toEqual([]);
  expect(marked(run(stateAt("5"), selectRow())!)).toEqual([]);
});

test("a selected column or row stays selected as it moves", () => {
  const column = run(run(stateAt("5"), selectColumn())!, moveColumn(1))!;
  expect(rows(column)).toEqual([
    ["A", "C", "B"],
    ["1", "3", "2"],
    ["4", "6", "5"],
  ]);
  expect(selected(column)).toEqual(["B", "2", "5"]);
  const row = run(run(stateAt("2"), selectRow())!, moveRow(1))!;
  expect(rows(row)).toEqual([
    ["A", "B", "C"],
    ["4", "5", "6"],
    ["1", "2", "3"],
  ]);
  expect(selected(row)).toEqual(["1", "2", "3"]);
});
