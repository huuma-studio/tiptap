/**
 * Table node extensions for the rich text editor.
 *
 * Exports {@linkcode TableExtension}, {@linkcode TableRowExtension},
 * {@linkcode TableCellExtension}, and {@linkcode TableHeaderExtension}
 * individually, and a combined array as the default export.
 *
 * @module
 */

import { Table } from "@tiptap/extension-table/table";
import { TableRow } from "@tiptap/extension-table/row";
import { TableCell } from "@tiptap/extension-table/cell";
import { TableHeader } from "@tiptap/extension-table/header";
import type { Editor as Tiptap } from "@tiptap/core";
import {
  type Command,
  type EditorState,
  Plugin,
  PluginKey,
  TextSelection,
  type Transaction,
} from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import {
  cellAround,
  CellSelection,
  isInTable,
  moveTableColumn,
  moveTableRow,
  rowIsHeader,
  selectedRect,
  TableMap,
} from "@tiptap/pm/tables";
import { $ref } from "@huuma/ui/hooks/ref";
import { $signal } from "@huuma/ui/hooks/signal";
import type { Ref } from "@huuma/ui/ref";
import { Fragment, type JSX, jsx } from "@huuma/ui/jsx-runtime";
import TableIcon from "@huuma/icons/lucide/table";
import PlusIcon from "@huuma/icons/lucide/plus";

import type { EditorExtension } from "../editor/mod.ts";
import { ToolBarButton } from "../editor/toolbar.ts";

/**
 * What can be done to the row and the column the cursor is in. A first row
 * of header cells is the table's header (Markdown tables have one): it stays
 * first, so it doesn't move, nothing goes above it, and it's deleted with
 * the table.
 */
export interface TableActions {
  /** The row and the column the cursor is in, from 0, and how many there are. */
  row: number;
  column: number;
  rows: number;
  columns: number;
  insertAbove: boolean;
  moveUp: boolean;
  moveDown: boolean;
  deleteRow: boolean;
  moveLeft: boolean;
  moveRight: boolean;
  deleteColumn: boolean;
}

/** What can be done where the cursor is; null outside a table. */
export function tableActions(state: EditorState): TableActions | null {
  if (!isInTable(state)) return null;
  const { map, table, top, bottom, left, right } = selectedRect(state);
  const inHeader = top === 0 && rowIsHeader(map, table, 0);
  const firstBody = rowIsHeader(map, table, 0) ? 1 : 0;
  return {
    row: top,
    column: left,
    rows: map.height,
    columns: map.width,
    insertAbove: !inHeader,
    moveUp: !inHeader && top > firstBody,
    moveDown: !inHeader && bottom < map.height,
    deleteRow: !inHeader && map.height > 1,
    moveLeft: left > 0,
    moveRight: right < map.width,
    deleteColumn: map.width > 1,
  };
}

/** The cursor into the cell at `row` and `column` of the table starting at `tableStart`. */
function cursorInCell(tr: Transaction, tableStart: number, row: number, column: number) {
  const table = tr.doc.nodeAt(tableStart - 1);
  if (!table) return tr;
  const cell = tableStart + TableMap.get(table).positionAt(row, column, table);
  return tr.setSelection(TextSelection.near(tr.doc.resolve(cell + 1)));
}

/**
 * Moves the row the cursor is in up (`-1`) or down (`1`); the cursor moves
 * with it, or the row stays selected if it was (its handle selects it).
 */
export function moveRow(by: -1 | 1): Command {
  return (state, dispatch) => {
    const actions = tableActions(state);
    if (!actions || !(by < 0 ? actions.moveUp : actions.moveDown)) return false;
    const { tableStart } = selectedRect(state);
    const to = actions.row + by;
    const select = state.selection instanceof CellSelection;
    return moveTableRow({ from: actions.row, to, select })(
      state,
      dispatch &&
        ((tr) =>
          dispatch(
            (select ? tr : cursorInCell(tr, tableStart, to, actions.column)).scrollIntoView(),
          )),
    );
  };
}

/**
 * Moves the column the cursor is in left (`-1`) or right (`1`); the cursor
 * moves with it, or the column stays selected if it was (its handle selects it).
 */
export function moveColumn(by: -1 | 1): Command {
  return (state, dispatch) => {
    const actions = tableActions(state);
    if (!actions || !(by < 0 ? actions.moveLeft : actions.moveRight)) return false;
    const { tableStart } = selectedRect(state);
    const to = actions.column + by;
    const select = state.selection instanceof CellSelection;
    return moveTableColumn({ from: actions.column, to, select })(
      state,
      dispatch &&
        ((tr) =>
          dispatch((select ? tr : cursorInCell(tr, tableStart, actions.row, to)).scrollIntoView())),
    );
  };
}

/** Selects the whole columns the cursor (or the selected cells) is in. */
export function selectColumn(): Command {
  return (state, dispatch) => {
    if (!isInTable(state)) return false;
    const { map, table, tableStart, left, right } = selectedRect(state);
    if (dispatch) {
      const $anchor = state.doc.resolve(tableStart + map.positionAt(0, left, table));
      const $head = state.doc.resolve(
        tableStart + map.positionAt(map.height - 1, right - 1, table),
      );
      dispatch(state.tr.setSelection(new CellSelection($anchor, $head)));
    }
    return true;
  };
}

/** Selects the whole rows the cursor (or the selected cells) is in. */
export function selectRow(): Command {
  return (state, dispatch) => {
    if (!isInTable(state)) return false;
    const { map, table, tableStart, top, bottom } = selectedRect(state);
    if (dispatch) {
      const $anchor = state.doc.resolve(tableStart + map.positionAt(top, 0, table));
      const $head = state.doc.resolve(
        tableStart + map.positionAt(bottom - 1, map.width - 1, table),
      );
      dispatch(state.tr.setSelection(new CellSelection($anchor, $head)));
    }
    return true;
  };
}

/** The class of the cell the cursor is in. */
export const ACTIVE_CELL_CLASS = "rich-text-editor__cell--active";

/**
 * Marks the cell the cursor is in ({@linkcode ACTIVE_CELL_CLASS}), so it
 * shows as the one being edited. Not while cells are selected: those are
 * marked as selected instead.
 */
export function activeCell(): Plugin {
  return new Plugin({
    key: new PluginKey("tableActiveCell"),
    props: {
      decorations(state) {
        const { selection } = state;
        if (selection instanceof CellSelection || !isInTable(state)) return null;
        const $cell = cellAround(selection.$head);
        const cell = $cell?.nodeAfter;
        if (!$cell || !cell) return null;
        return DecorationSet.create(state.doc, [
          Decoration.node($cell.pos, $cell.pos + cell.nodeSize, { class: ACTIVE_CELL_CLASS }),
        ]);
      },
    },
  });
}

/** Where the table the cursor is in starts; null outside a table. */
function tableAt(editor: Tiptap): number | null {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    if ($from.node(depth).type.name === "table") return $from.before(depth);
  }
  return null;
}

type Line = "row" | "column";
type Item = { label: string; enabled: boolean; run: (editor: Tiptap) => void };

/** Runs a ProseMirror command on the editor, then gives it the focus back. */
const command = (run: Command) => (editor: Tiptap) => {
  run(editor.state, (tr) => editor.view.dispatch(tr));
  editor.commands.focus();
};

/** How far a handle is pulled before it's a drag, not a click, in pixels. */
const DRAG_THRESHOLD = 4;

/**
 * Where a column (by `x`) or a row (by `y`) dragged to `at` lands: the one
 * whose middle is nearest. Not above a header row.
 */
function dropIndex(editor: Tiptap, line: Line, at: number): number | null {
  if (!isInTable(editor.state)) return null;
  const { map, table, tableStart } = selectedRect(editor.state);
  const count = line === "column" ? map.width : map.height;
  const first = line === "row" && rowIsHeader(map, table, 0) ? 1 : 0;
  let best: number | null = null;
  let distance = Infinity;
  for (let index = first; index < count; index++) {
    const [row, column] = line === "column" ? [0, index] : [index, 0];
    const dom = editor.view.nodeDOM(tableStart + map.positionAt(row, column, table));
    if (!(dom instanceof globalThis.Element)) continue;
    const box = dom.getBoundingClientRect();
    const middle = line === "column" ? (box.left + box.right) / 2 : (box.top + box.bottom) / 2;
    if (Math.abs(at - middle) < distance) {
      distance = Math.abs(at - middle);
      best = index;
    }
  }
  return best;
}

/** The enabled items of the open menu in `within`. */
function menuItems(within: Element | null): HTMLElement[] {
  return Array.from(
    within?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [],
  );
}

/** Keeps the editor's focus and cursor when a control is pressed. */
const keepFocus = (event: MouseEvent) => event.preventDefault();

/**
 * The handles over the table the cursor is in, as in Slack's canvases: the
 * cell being edited is outlined (activeCell); a handle on the top edge of
 * its column and one on the left edge of its row select the column or the
 * row and open its menu (insert, move, delete; delete the table); and dots
 * on the edges beside the cell insert a column or a row there. Selected
 * columns keep only their handle, selected rows theirs. Dragging a handle
 * moves its column or row: a line shows where it lands.
 */
function TableHandles(props: { editor: Ref<Tiptap | null>; node: HTMLElement }): JSX.Element {
  // Which menu is open, and where the selection was: it closes when that changes.
  const open = $signal<{ menu: Line; at: number } | null>(null);
  /** The column or row being dragged by its handle, and where it would land. */
  const drag = $signal<{ line: Line; from: number; to: number } | null>(null);
  /** The last press of a handle was a drag: its click doesn't open the menu. */
  const dragged = $ref(false);
  const editor = props.editor.get;
  const actions = editor && tableActions(editor.state);
  if (!editor || !actions) return jsx(Fragment, {});
  const { selection } = editor.state;
  const { map, table, tableStart, top, bottom, left, right } = selectedRect(editor.state);
  const cellBox = (row: number, column: number) => {
    const dom = editor.view.nodeDOM(tableStart + map.positionAt(row, column, table));
    return dom instanceof globalThis.Element ? dom.getBoundingClientRect() : null;
  };
  const first = cellBox(top, left);
  const last = cellBox(bottom - 1, right - 1);
  if (!first || !last) return jsx(Fragment, {});
  // Where things are, in the box over the table's element.
  const box = props.node.getBoundingClientRect();
  const edges = (props.node.querySelector("table") ?? props.node).getBoundingClientRect();
  const x = (at: number) => at - box.left;
  const y = (at: number) => at - box.top;
  const at = selection.from;
  const shown = open.get()?.at === at ? open.get()?.menu : null;
  const cells = selection instanceof CellSelection ? selection : null;
  const columns = !cells || cells.isColSelection() || !cells.isRowSelection();
  const rows = !cells || cells.isRowSelection() || !cells.isColSelection();

  const menus: Record<Line, Item[]> = {
    row: [
      {
        label: "Insert row above",
        enabled: actions.insertAbove,
        run: (tiptap) => tiptap.chain().focus().addRowBefore().run(),
      },
      {
        label: "Insert row below",
        enabled: true,
        run: (tiptap) => tiptap.chain().focus().addRowAfter().run(),
      },
      { label: "Move row up", enabled: actions.moveUp, run: command(moveRow(-1)) },
      { label: "Move row down", enabled: actions.moveDown, run: command(moveRow(1)) },
      {
        label: "Delete row",
        enabled: actions.deleteRow,
        run: (tiptap) => tiptap.chain().focus().deleteRow().run(),
      },
    ],
    column: [
      {
        label: "Insert column left",
        enabled: true,
        run: (tiptap) => tiptap.chain().focus().addColumnBefore().run(),
      },
      {
        label: "Insert column right",
        enabled: true,
        run: (tiptap) => tiptap.chain().focus().addColumnAfter().run(),
      },
      { label: "Move column left", enabled: actions.moveLeft, run: command(moveColumn(-1)) },
      { label: "Move column right", enabled: actions.moveRight, run: command(moveColumn(1)) },
      {
        label: "Delete column",
        enabled: actions.deleteColumn,
        run: (tiptap) => tiptap.chain().focus().deleteColumn().run(),
      },
    ],
  };
  const deleteTable: Item = {
    label: "Delete table",
    enabled: true,
    run: (tiptap) => tiptap.chain().focus().deleteTable().run(),
  };

  /** Pressed on a handle: a drag once it's pulled, moving its column or row where it's let go. */
  const startDrag = (menu: Line, event: PointerEvent) => {
    dragged.set = false;
    const movable = menu === "row" ? actions.moveUp || actions.moveDown : actions.columns > 1;
    if (event.button !== 0 || !movable) return;
    const from = menu === "row" ? top : left;
    const start = { x: event.clientX, y: event.clientY };
    const document = globalThis.document;
    const move = (moved: PointerEvent) => {
      if (!dragged.get) {
        if (Math.hypot(moved.clientX - start.x, moved.clientY - start.y) < DRAG_THRESHOLD) return;
        dragged.set = true;
        open.set(null);
        // What's dragged shows as selected.
        (menu === "row" ? selectRow() : selectColumn())(editor.state, (tr) =>
          editor.view.dispatch(tr),
        );
      }
      const to = dropIndex(editor, menu, menu === "row" ? moved.clientY : moved.clientX);
      drag.set(to === null ? null : { line: menu, from, to });
    };
    const end = (ended: PointerEvent) => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", end);
      document.removeEventListener("pointercancel", end);
      const landed = drag.get();
      drag.set(null);
      if (ended.type === "pointercancel" || !landed || landed.to === landed.from) return;
      const moveLine = menu === "row" ? moveTableRow : moveTableColumn;
      moveLine({ from: landed.from, to: landed.to, select: true })(editor.state, (tr) =>
        editor.view.dispatch(tr.scrollIntoView()),
      );
      editor.commands.focus();
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", end);
    document.addEventListener("pointercancel", end);
  };

  const handle = (menu: Line, place: { top: number; left: number }) =>
    jsx("button", {
      type: "button",
      class: `rich-text-editor__table-handle rich-text-editor__table-handle--${menu}`,
      style: `top: ${place.top}px; left: ${place.left}px`,
      "aria-label": menu === "row" ? "Row" : "Column",
      title:
        menu === "row"
          ? "Row: click for options, drag to move"
          : "Column: click for options, drag to move",
      "aria-haspopup": "menu",
      "aria-expanded": shown === menu ? "true" : "false",
      "on-mousedown": keepFocus,
      "on-pointerdown": (event: PointerEvent) => startDrag(menu, event),
      "on-click": (event: Event) => {
        // The end of a drag, not a click.
        if (dragged.get) {
          dragged.set = false;
          return;
        }
        const opening = shown !== menu;
        // Opening: the whole column or row is selected, what the menu acts on.
        if (opening) {
          (menu === "row" ? selectRow() : selectColumn())(editor.state, (tr) =>
            editor.view.dispatch(tr),
          );
        }
        open.set(opening ? { menu, at: editor.state.selection.from } : null);
        // Opened: to its first item, so the arrow keys and Escape work in it.
        const overlay = (event.currentTarget as Element).closest(".rich-text-editor__overlay");
        if (opening) globalThis.requestAnimationFrame(() => menuItems(overlay)[0]?.focus());
      },
    });

  const insert = (label: string, place: { top: number; left: number }, run: Item["run"]) =>
    jsx("button", {
      type: "button",
      class: "rich-text-editor__table-insert",
      style: `top: ${place.top}px; left: ${place.left}px`,
      "aria-label": label,
      title: label,
      "on-mousedown": keepFocus,
      "on-click": () => {
        open.set(null);
        run(editor);
      },
      children: jsx(PlusIcon, { size: 12 }),
    });

  // Under the handle: the column's under its top, the row's under it, so it stays in view.
  const menuAt =
    shown === "column"
      ? { top: y(edges.top) + 10, left: x(first.left) }
      : { top: y(last.bottom) + 4, left: x(edges.left) + 6 };

  // Where a dragged column or row would land: a line on that edge.
  const dragging = drag.get();
  const landing = dragging && dragging.to !== dragging.from ? dragging : null;
  const landsAt =
    landing && (landing.line === "column" ? cellBox(0, landing.to) : cellBox(landing.to, 0));
  const dropLine =
    landing && landsAt
      ? landing.line === "column"
        ? {
            left: x(landing.to > landing.from ? landsAt.right : landsAt.left),
            top: y(edges.top),
            width: 0,
            height: edges.height,
          }
        : {
            left: x(edges.left),
            top: y(landing.to > landing.from ? landsAt.bottom : landsAt.top),
            width: edges.width,
            height: 0,
          }
      : null;

  return jsx(Fragment, {
    children: [
      dropLine &&
        jsx("div", {
          class: `rich-text-editor__table-drop rich-text-editor__table-drop--${landing!.line}`,
          style: `top: ${dropLine.top}px; left: ${dropLine.left}px; width: ${dropLine.width}px; height: ${dropLine.height}px`,
          "aria-hidden": "true",
        }),
      columns && handle("column", { top: y(edges.top), left: (x(first.left) + x(last.right)) / 2 }),
      rows && handle("row", { top: (y(first.top) + y(last.bottom)) / 2, left: x(edges.left) }),
      columns &&
        !dragging &&
        insert(
          "Insert column left",
          { top: y(edges.top), left: x(first.left) },
          menus.column[0]!.run,
        ),
      columns &&
        !dragging &&
        insert(
          "Insert column right",
          { top: y(edges.top), left: x(last.right) },
          menus.column[1]!.run,
        ),
      rows &&
        !dragging &&
        actions.insertAbove &&
        insert("Insert row above", { top: y(first.top), left: x(edges.left) }, menus.row[0]!.run),
      rows &&
        !dragging &&
        insert("Insert row below", { top: y(last.bottom), left: x(edges.left) }, menus.row[1]!.run),
      shown &&
        jsx("div", {
          class: "rich-text-editor__context-menu",
          role: "menu",
          "aria-label": shown === "row" ? "Row" : "Column",
          style: `top: ${menuAt.top}px; left: ${menuAt.left}px`,
          "on-mousedown": keepFocus,
          "on-keydown": (event: KeyboardEvent) => {
            const menu = event.currentTarget as Element;
            if (event.key === "Escape") {
              // Closed, back to the handle that opened it (not to the text).
              event.preventDefault();
              event.stopPropagation();
              menu.parentElement
                ?.querySelector<HTMLElement>('[aria-haspopup="menu"][aria-expanded="true"]')
                ?.focus();
              open.set(null);
              return;
            }
            const by = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
            if (!by) return;
            event.preventDefault();
            const items = menuItems(menu);
            const index = items.indexOf(globalThis.document.activeElement as HTMLElement);
            items[(index + by + items.length) % items.length]?.focus();
          },
          children: [...menus[shown], deleteTable].map((item) =>
            jsx(
              "button",
              {
                type: "button",
                role: "menuitem",
                class: item === deleteTable ? "rich-text-editor__menu-danger" : undefined,
                disabled: !item.enabled,
                "on-click": () => {
                  open.set(null);
                  item.run(editor);
                },
                children: item.label,
              },
              item.label,
            ),
          ),
        }),
    ],
  });
}

/**
 * Tiptap table node with a toolbar button to insert a table, a "Table"
 * block for the slash menu, and handles over the table the cursor is in
 * for its rows and columns (TableHandles).
 */
export const TableExtension: EditorExtension<typeof Table> = {
  extension: Table.extend({
    addProseMirrorPlugins() {
      return [...(this.parent?.() ?? []), activeCell()];
    },
  }),
  contextOverlay: {
    label: "Table",
    target: tableAt,
    element: (editor, node) => jsx(TableHandles, { editor, node }),
  },
  blocks: [
    {
      id: "table",
      label: "Table",
      keywords: ["grid", "rows", "columns"],
      icon: TableIcon,
      run: (editor) =>
        editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    },
  ],
  toolbarElement: (editor) => {
    return jsx(ToolBarButton, {
      active: editor.get?.isActive("table"),
      label: "Insert table",
      toggle: false,
      "on-click": () => {
        editor.get
          ?.chain()
          .focus()
          .insertTable({
            rows: 3,
            cols: 3,
            withHeaderRow: true,
          })
          .run();
      },
      children: jsx(TableIcon, { size: 18 }),
    });
  },
};

/** Tiptap table row node (required companion for {@linkcode TableExtension}). */
export const TableRowExtension: EditorExtension<typeof TableRow> = {
  extension: TableRow,
};

/** Tiptap table cell node (required companion for {@linkcode TableExtension}). */
export const TableCellExtension: EditorExtension<typeof TableCell> = {
  extension: TableCell,
};

/** Tiptap table header node (required companion for {@linkcode TableExtension}). */
export const TableHeaderExtension: EditorExtension<typeof TableHeader> = {
  extension: TableHeader,
};

export default [TableExtension, TableRowExtension, TableCellExtension, TableHeaderExtension];
