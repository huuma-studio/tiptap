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
import { jsx } from "@huuma/ui/jsx-runtime";
import TableIcon from "@huuma/icons/lucide/table";

import type { EditorExtension } from "../editor/mod.ts";
import { ToolBarButton } from "../editor/toolbar.ts";

/** Tiptap table node with a toolbar button to insert a table. */
export const TableExtension: EditorExtension<typeof Table> = {
  extension: Table,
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
