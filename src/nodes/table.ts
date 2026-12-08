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
import { type Command, type EditorState, TextSelection, type Transaction } from "@tiptap/pm/state";
import {
  isInTable,
  moveTableColumn,
  moveTableRow,
  rowIsHeader,
  selectedRect,
  TableMap,
} from "@tiptap/pm/tables";
import { $signal } from "@huuma/ui/hooks/signal";
import type { Ref } from "@huuma/ui/ref";
import { Fragment, type JSX, jsx } from "@huuma/ui/jsx-runtime";
import TableIcon from "@huuma/icons/lucide/table";
import ChevronDownIcon from "@huuma/icons/lucide/chevron-down";
import Trash2Icon from "@huuma/icons/lucide/trash-2";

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

/** Moves the row the cursor is in up (`-1`) or down (`1`); the cursor moves with it. */
export function moveRow(by: -1 | 1): Command {
  return (state, dispatch) => {
    const actions = tableActions(state);
    if (!actions || !(by < 0 ? actions.moveUp : actions.moveDown)) return false;
    const { tableStart } = selectedRect(state);
    const to = actions.row + by;
    return moveTableRow({ from: actions.row, to, select: false })(
      state,
      dispatch &&
        ((tr) => dispatch(cursorInCell(tr, tableStart, to, actions.column).scrollIntoView())),
    );
  };
}

/** Moves the column the cursor is in left (`-1`) or right (`1`); the cursor moves with it. */
export function moveColumn(by: -1 | 1): Command {
  return (state, dispatch) => {
    const actions = tableActions(state);
    if (!actions || !(by < 0 ? actions.moveLeft : actions.moveRight)) return false;
    const { tableStart } = selectedRect(state);
    const to = actions.column + by;
    return moveTableColumn({ from: actions.column, to, select: false })(
      state,
      dispatch &&
        ((tr) => dispatch(cursorInCell(tr, tableStart, actions.row, to).scrollIntoView())),
    );
  };
}

/** Where the table the cursor is in starts; null outside a table. */
function tableAt(editor: Tiptap): number | null {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    if ($from.node(depth).type.name === "table") return $from.before(depth);
  }
  return null;
}

type Item = { label: string; enabled: boolean; run: (editor: Tiptap) => void };

/** Runs a ProseMirror command on the editor, then gives it the focus back. */
const command = (run: Command) => (editor: Tiptap) => {
  run(editor.state, (tr) => editor.view.dispatch(tr));
  editor.commands.focus();
};

/**
 * The table's toolbar, under it while the cursor is in it: a Row and a
 * Column menu (insert, move, delete) and deleting the table.
 */
/** The enabled items of the open menu in `within`. */
function menuItems(within: Element | null): HTMLElement[] {
  return Array.from(
    within?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [],
  );
}

function TableBar(props: { editor: Ref<Tiptap | null> }): JSX.Element {
  // Which menu is open, and where the cursor was: it closes when the cursor moves.
  const open = $signal<{ menu: "row" | "column"; at: number } | null>(null);
  const editor = props.editor.get;
  const actions = editor && tableActions(editor.state);
  if (!editor || !actions) return jsx(Fragment, {});
  const at = editor.state.selection.from;
  const shown = open.get()?.at === at ? open.get()?.menu : null;

  const menus: Record<"row" | "column", Item[]> = {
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

  const trigger = (menu: "row" | "column", label: string) =>
    jsx("button", {
      type: "button",
      class: "rich-text-editor__toolbar__button rich-text-editor__context__menu-button",
      "aria-haspopup": "menu",
      "aria-expanded": shown === menu ? "true" : "false",
      "on-mousedown": (event: MouseEvent) => event.preventDefault(),
      "on-click": (event: MouseEvent) => {
        const opening = shown !== menu;
        open.set(opening ? { menu, at } : null);
        // Opened from the keyboard (no pointer): to its first item.
        const bar = (event.currentTarget as Element).closest(".rich-text-editor__context");
        if (opening && event.detail === 0) {
          globalThis.requestAnimationFrame(() => menuItems(bar)[0]?.focus());
        }
      },
      children: [label, jsx(ChevronDownIcon, { size: 14 })],
    });

  return jsx(Fragment, {
    children: [
      trigger("row", "Row"),
      trigger("column", "Column"),
      jsx(ToolBarButton, {
        label: "Delete table",
        toggle: false,
        "on-click": () => editor.chain().focus().deleteTable().run(),
        children: jsx(Trash2Icon, { size: 16 }),
      }),
      shown &&
        jsx("div", {
          class: "rich-text-editor__context-menu",
          role: "menu",
          "aria-label": shown === "row" ? "Row" : "Column",
          "on-mousedown": (event: MouseEvent) => event.preventDefault(),
          "on-keydown": (event: KeyboardEvent) => {
            const menu = event.currentTarget as Element;
            if (event.key === "Escape") {
              // Closed, back to the button that opened it (not to the text).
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
          children: menus[shown].map((item) =>
            jsx(
              "button",
              {
                type: "button",
                role: "menuitem",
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
 * block for the slash menu, and a toolbar under the table the cursor is in
 * for its rows and columns.
 */
export const TableExtension: EditorExtension<typeof Table> = {
  extension: Table,
  contextToolbar: {
    label: "Table",
    target: tableAt,
    element: (editor) => jsx(TableBar, { editor }),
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
