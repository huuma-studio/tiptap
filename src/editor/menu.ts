/**
 * Menus that open as you type a trigger in the editor: `/` for the blocks
 * of the editor's extensions (the slash menu), or any other trigger an app
 * sets up, e.g. `[[` for links to its pages. The editor (mod.ts) finds the
 * trigger before the cursor, shows the menu under it and passes the keys
 * the menu takes (arrows, Enter, Tab, Escape) to it.
 *
 * @module
 */

import type { Editor as Tiptap } from "@tiptap/core";
import { Extension } from "@tiptap/core";
import { type EditorState, Plugin, PluginKey } from "@tiptap/pm/state";
import type { Ref } from "@huuma/ui/ref";
import { type JSX, jsx } from "@huuma/ui/jsx-runtime";

/** An icon component, e.g. one of `@huuma/icons`. */
export type IconComponent = (props: { size?: number }) => JSX.Element;

/** Something a menu offers: a block to insert, a page to link, … */
export interface MenuItem {
  /** Unique within its menu. */
  id: string;
  /** What the menu shows, e.g. "Heading 1". */
  label: string;
  /** Shown after the label, dimmed, e.g. a shortcut or where a page is. */
  hint?: string;
  /** Other words it's found by, e.g. ["h1", "title"]. */
  keywords?: string[];
  icon?: IconComponent;
  /** Does it, once the trigger and what was typed after it are removed. */
  run: (editor: Tiptap) => void;
}

/** A menu that opens when its trigger is typed. */
export interface TriggerMenu {
  /** What opens it, e.g. "/" or "[[". */
  char: string;
  /** The menu's accessible name and heading, e.g. "Blocks". */
  label: string;
  /**
   * What it offers for what was typed after the trigger (the query). Without
   * it, the menu filters `items` itself (see {@linkcode filterItems}).
   */
  items: MenuItem[] | ((query: string) => MenuItem[]);
  /**
   * Whether the trigger counts only at the start of a line or after a space,
   * as `/` does (so "and/or" doesn't open it). Defaults to `true`.
   */
  afterSpace?: boolean;
  /** Whether what's typed after the trigger may have spaces. Defaults to `false`. */
  allowSpaces?: boolean;
}

/** A trigger typed before the cursor, and what was typed after it. */
export interface TriggerMatch {
  menu: TriggerMenu;
  query: string;
  /** Where the trigger starts and the query ends: what choosing an item replaces. */
  from: number;
  to: number;
}

/** The most items a menu shows. */
const MAX_ITEMS = 50;

/**
 * The trigger typed right before the cursor, if any: in a text block that
 * isn't code, with nothing selected.
 */
export function findTrigger(state: EditorState, menus: TriggerMenu[]): TriggerMatch | null {
  const { selection } = state;
  if (!selection.empty) return null;
  const { $from } = selection;
  const parent = $from.parent;
  if (!parent.isTextblock || parent.type.spec.code) return null;
  if ($from.marks().some((mark) => mark.type.spec.code)) return null;
  // A line break (Shift+Enter) starts a line; other inline content counts as
  // one character that no trigger has.
  const before = parent.textBetween(0, $from.parentOffset, undefined, (leaf) =>
    leaf.type.name === "hardBreak" ? "\n" : "￼",
  );
  let found: TriggerMatch | null = null;
  for (const menu of menus) {
    const start = before.lastIndexOf(menu.char);
    if (start === -1) continue;
    if ((menu.afterSpace ?? true) && start > 0 && !/\s/.test(before[start - 1]!)) continue;
    const query = before.slice(start + menu.char.length);
    if (query.includes("￼") || query.includes("\n")) continue;
    if (!(menu.allowSpaces ?? false) && /\s/.test(query)) continue;
    if (query.length > 100) continue;
    // The trigger nearest the cursor wins.
    if (found && found.query.length <= query.length) continue;
    found = { menu, query, from: $from.pos - query.length - menu.char.length, to: $from.pos };
  }
  return found;
}

/**
 * The items that match `query`, ignoring case: those whose label starts
 * with it first, then those with it in a word of the label or a keyword.
 */
export function filterItems(items: MenuItem[], query: string): MenuItem[] {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return items.slice(0, MAX_ITEMS);
  const starts: MenuItem[] = [];
  const contains: MenuItem[] = [];
  for (const item of items) {
    const label = item.label.toLowerCase();
    if (label.startsWith(wanted)) starts.push(item);
    else if (
      label.includes(wanted) ||
      item.keywords?.some((keyword) => keyword.toLowerCase().startsWith(wanted))
    ) {
      contains.push(item);
    }
  }
  return [...starts, ...contains].slice(0, MAX_ITEMS);
}

/** The items the menu offers for the match. */
export function itemsFor(match: TriggerMatch): MenuItem[] {
  const { items } = match.menu;
  return typeof items === "function"
    ? items(match.query).slice(0, MAX_ITEMS)
    : filterItems(items, match.query);
}

/** Replaces the trigger and its query with what the item does. */
export function choose(editor: Tiptap, match: TriggerMatch, item: MenuItem): void {
  editor.chain().focus().deleteRange({ from: match.from, to: match.to }).run();
  item.run(editor);
}

/**
 * An extension that gives the editor's keys to `handler` first, so an open
 * menu can take the arrows, Enter, Tab and Escape. `handler` returns
 * whether it took the key.
 */
export function menuKeys(handler: Ref<(event: KeyboardEvent) => boolean>): Extension {
  return Extension.create({
    name: "huumaMenuKeys",
    // Before the other extensions' keymaps (e.g. Enter in a list).
    priority: 1000,
    addProseMirrorPlugins() {
      return [
        new Plugin({
          key: new PluginKey("huumaMenuKeys"),
          props: { handleKeyDown: (_view, event) => handler.get(event) },
        }),
      ];
    },
  });
}

/** Props accepted by {@linkcode Menu}. */
export interface MenuProps {
  id: string;
  label: string;
  items: MenuItem[];
  /** The index of the item Enter would choose. */
  active: number;
  /** Where it goes in the editor's wrapper, in pixels. */
  top: number;
  left: number;
  "on-choose": (item: MenuItem) => void;
  "on-hover": (index: number) => void;
}

/** The id of a menu's item, for `aria-activedescendant`. */
export function optionId(menuId: string, index: number): string {
  return `${menuId}-option-${index}`;
}

/**
 * The open menu: a list box under the trigger. The focus stays in the
 * editor, which points at the active item (`aria-activedescendant`).
 * Clicking an item doesn't take the focus from the editor.
 */
export function Menu(props: MenuProps): JSX.Element {
  return jsx("div", {
    class: "rich-text-editor__menu",
    style: `top: ${props.top}px; left: ${props.left}px`,
    "on-mousedown": (event: MouseEvent) => event.preventDefault(),
    children: [
      jsx("p", {
        class: "rich-text-editor__menu__label",
        "aria-hidden": "true",
        children: props.label,
      }),
      props.items.length
        ? jsx("ul", {
            id: props.id,
            role: "listbox",
            "aria-label": props.label,
            children: props.items.map((item, index) =>
              jsx(
                "li",
                {
                  id: optionId(props.id, index),
                  role: "option",
                  "aria-selected": index === props.active ? "true" : "false",
                  class: "rich-text-editor__menu__item",
                  "on-mousemove": () => index !== props.active && props["on-hover"](index),
                  "on-click": () => props["on-choose"](item),
                  children: [
                    item.icon &&
                      jsx("span", {
                        class: "rich-text-editor__menu__icon",
                        "aria-hidden": "true",
                        children: jsx(item.icon, { size: 16 }),
                      }),
                    jsx("span", { class: "rich-text-editor__menu__text", children: item.label }),
                    item.hint &&
                      jsx("span", { class: "rich-text-editor__menu__hint", children: item.hint }),
                  ],
                },
                item.id,
              ),
            ),
          })
        : jsx("p", {
            id: props.id,
            class: "rich-text-editor__menu__empty",
            role: "status",
            children: "Nothing matches",
          }),
    ],
  });
}
