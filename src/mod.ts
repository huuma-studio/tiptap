/**
 * Core module for the `@huuma/tiptap` rich text editor package.
 *
 * Provides {@linkcode registerTiptap} to register the editor's global stylesheet
 * with a `@huuma/ui` application.
 *
 * @module
 */

import type { UIApp, UIAppContext } from "@huuma/ui/server";
import { css } from "./util.ts";

const styles = css`
  .rich-text-editor {
    width: 100%;
    background-color: var(--rich-text-editor-bg-color, white);
    border: var(--rich-text-editor-border, 1px solid var(--color-primary-100, rgb(0 0 0 / 0.1)));
    border-radius: var(--rich-text-editor-radius, 0.25rem);
  }

  /* Opt-in dark mode via the Tailwind class convention: only apps that toggle
     a "dark" class on an ancestor match. :where adds no specificity, so
     app-level overrides always win regardless of stylesheet order. */
  .rich-text-editor:where(.dark, .dark *) {
    background-color: var(--rich-text-editor-bg-color, rgb(20 24 29));
  }
  /* What floats over the text (the bubble, menus, the + button) is placed
     in the editor's wrapper. */
  .rich-text-editor {
    position: relative;
  }
  /* The toolbar over selected text (toolbar="bubble"). */
  .rich-text-editor__bubble {
    position: absolute;
    z-index: 30;
    transform: translate(-50%, calc(-100% - 0.5rem));
    background-color: var(--rich-text-editor-popover-bg-color, white);
    border: 1px solid var(--color-primary-100, rgb(0 0 0 / 0.1));
    border-radius: 0.5rem;
    box-shadow: 0 4px 16px rgb(0 0 0 / 0.12);
    white-space: nowrap;
    .rich-text-editor__toolbar {
      margin: 0;
      list-style: none;
    }
  }
  /* A menu opened by a trigger: the slash menu, links, … */
  .rich-text-editor__menu {
    position: absolute;
    z-index: 30;
    width: max-content;
    min-width: 15rem;
    max-width: min(22rem, 90vw);
    max-height: 20rem;
    overflow-y: auto;
    padding: 0.375rem 0;
    background-color: var(--rich-text-editor-popover-bg-color, white);
    border: 1px solid var(--color-primary-100, rgb(0 0 0 / 0.1));
    border-radius: 0.5rem;
    box-shadow: 0 8px 24px rgb(0 0 0 / 0.14);
    font-size: var(--text-sm, 0.875rem);
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
  }
  .rich-text-editor__menu__label {
    margin: 0;
    padding: 0.25rem 0.75rem 0.375rem;
    font-size: var(--text-xs, 0.75rem);
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--rich-text-editor-placeholder-color, rgb(0 0 0 / 0.45));
  }
  .rich-text-editor__menu__item {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    padding: 0.375rem 0.75rem;
    cursor: pointer;
    &[aria-selected="true"] {
      background-color: var(--color-primary-50, rgb(0 0 0 / 0.05));
    }
  }
  .rich-text-editor__menu__icon {
    display: flex;
    color: var(--color-primary-700, rgb(0 0 0 / 0.6));
  }
  .rich-text-editor__menu__text {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .rich-text-editor__menu__hint,
  .rich-text-editor__menu__empty {
    color: var(--rich-text-editor-placeholder-color, rgb(0 0 0 / 0.45));
  }
  .rich-text-editor__menu__empty {
    margin: 0;
    padding: 0.375rem 0.75rem;
  }
  /* The + button beside an empty line (inserter): opens the slash menu. */
  .rich-text-editor__inserter {
    position: absolute;
    z-index: 20;
    display: grid;
    place-items: center;
    width: 1.5rem;
    height: 1.5rem;
    padding: 0;
    transform: translate(calc(-100% - 0.5rem), -50%);
    border: 1px solid var(--color-primary-100, rgb(0 0 0 / 0.15));
    border-radius: 9999px;
    background-color: var(--rich-text-editor-popover-bg-color, white);
    color: var(--rich-text-editor-placeholder-color, rgb(0 0 0 / 0.45));
    cursor: pointer;
    &:hover {
      color: var(--color-primary-700, rgb(0 0 0 / 0.8));
    }
    &:focus-visible {
      outline: 2px solid var(--color-primary-400, rgb(0 0 0 / 0.4));
      outline-offset: 1px;
    }
  }
  /* The toolbar under the node the cursor is in, e.g. a table's (contextToolbar). */
  .rich-text-editor__context {
    position: absolute;
    z-index: 25;
    background-color: var(--rich-text-editor-popover-bg-color, white);
    border: 1px solid var(--color-primary-100, rgb(0 0 0 / 0.1));
    border-radius: 0.5rem;
    box-shadow: 0 4px 16px rgb(0 0 0 / 0.1);
    white-space: nowrap;

    .rich-text-editor__toolbar {
      margin: 0;
      list-style: none;
      align-items: center;
    }
  }

  .rich-text-editor__context__menu-button {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.25rem 0.5rem;
    font: inherit;
    font-size: var(--text-sm, 0.875rem);

    &[aria-expanded="true"] {
      background-color: var(--color-primary-100, rgb(0 0 0 / 0.1));
    }
  }

  .rich-text-editor__context-menu {
    position: absolute;
    top: calc(100% + 0.25rem);
    left: 0;
    display: flex;
    flex-direction: column;
    min-width: 12rem;
    padding: 0.375rem 0;
    background-color: var(--rich-text-editor-popover-bg-color, white);
    border: 1px solid var(--color-primary-100, rgb(0 0 0 / 0.1));
    border-radius: 0.5rem;
    box-shadow: 0 8px 24px rgb(0 0 0 / 0.14);
    font-size: var(--text-sm, 0.875rem);

    button {
      padding: 0.375rem 0.75rem;
      border: none;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;

      &:hover:not(:disabled),
      &:focus-visible {
        background-color: var(--color-primary-50, rgb(0 0 0 / 0.05));
        outline: none;
      }

      &:disabled {
        opacity: 0.4;
        cursor: default;
      }
    }
  }

  /* Cells selected together (dragging across them). */
  .tiptap :is(td, th).selectedCell {
    background-color: var(--color-primary-50, rgb(0 0 0 / 0.05));
  }

  /* The cell the cursor is in, while the editor (or its table's handles) has the focus. */
  .rich-text-editor:focus-within .tiptap :is(td, th).rich-text-editor__cell--active {
    box-shadow: inset 0 0 0 2px var(--color-primary-500, rgb(0 0 0 / 0.5));
  }

  /* Controls over the node the cursor is in (contextOverlay): only they take the pointer. */
  .rich-text-editor__overlay {
    position: absolute;
    z-index: 24;
    pointer-events: none;

    > * {
      pointer-events: auto;
    }
  }

  /* A table's column and row handles, on its edges: they select it and open its menu. */
  .rich-text-editor__table-handle {
    position: absolute;
    padding: 0;
    border: none;
    border-radius: 9999px;
    background-color: var(--color-primary-200, rgb(0 0 0 / 0.2));
    transform: translate(-50%, -50%);
    cursor: grab;
    /* Dragged by touch too, not scrolling the page. */
    touch-action: none;

    /* Easier to hit than to see. */
    &::before {
      content: "";
      position: absolute;
      inset: -0.375rem;
    }

    &.rich-text-editor__table-handle--column {
      width: 2rem;
      height: 0.5rem;
    }

    &.rich-text-editor__table-handle--row {
      width: 0.5rem;
      height: 2rem;
    }

    &:hover,
    &[aria-expanded="true"] {
      background-color: var(--color-primary-500, rgb(0 0 0 / 0.5));
    }

    &:focus-visible {
      outline: 2px solid var(--color-primary-400, rgb(0 0 0 / 0.4));
      outline-offset: 2px;
    }
  }

  /* Where a column or a row dragged by its handle lands. */
  .rich-text-editor__overlay > .rich-text-editor__table-drop {
    position: absolute;
    pointer-events: none;
    background-color: var(--color-primary-500, rgb(0 0 0 / 0.5));
    border-radius: 9999px;

    &.rich-text-editor__table-drop--column {
      margin-left: -0.125rem;
      border-left: 0.25rem solid var(--color-primary-500, rgb(0 0 0 / 0.5));
    }

    &.rich-text-editor__table-drop--row {
      margin-top: -0.125rem;
      border-top: 0.25rem solid var(--color-primary-500, rgb(0 0 0 / 0.5));
    }
  }

  /* A dot on a table's edge, beside the cell: a + on hover, inserting a column or a row there. */
  .rich-text-editor__table-insert {
    position: absolute;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 1.25rem;
    height: 1.25rem;
    padding: 0;
    border: none;
    border-radius: 9999px;
    background-color: transparent;
    color: white;
    transform: translate(-50%, -50%);
    cursor: pointer;

    &::before {
      content: "";
      position: absolute;
      width: 0.375rem;
      height: 0.375rem;
      border-radius: 9999px;
      background-color: var(--color-primary-300, rgb(0 0 0 / 0.3));
    }

    svg {
      position: relative;
      opacity: 0;
    }

    &:hover,
    &:focus-visible {
      background-color: var(--color-primary-600, rgb(0 0 0 / 0.7));
      outline: none;

      &::before {
        display: none;
      }

      svg {
        opacity: 1;
      }
    }
  }

  .rich-text-editor__context-menu .rich-text-editor__menu-danger {
    margin-top: 0.25rem;
    border-top: 1px solid var(--color-primary-100, rgb(0 0 0 / 0.1));
    padding-top: 0.5rem;
    color: var(--color-red-600, rgb(185 28 28));
  }

  :where(.dark, .dark *)
    :is(
      .rich-text-editor__bubble,
      .rich-text-editor__menu,
      .rich-text-editor__inserter,
      .rich-text-editor__context,
      .rich-text-editor__context-menu
    ) {
    background-color: var(--rich-text-editor-popover-bg-color, rgb(28 33 40));
  }
  /* Text that's a link by its pattern (@huuma/tiptap/pattern-link). */
  .rich-text-editor__pattern-link {
    color: var(--color-primary-700, inherit);
    text-decoration: underline;
    cursor: pointer;
  }
  /* The hint on the empty line the cursor is on (linePlaceholder). */
  .rich-text-editor--line-placeholder .tiptap p.is-empty::before {
    content: attr(data-placeholder);
    float: left;
    height: 0;
    pointer-events: none;
    color: var(--rich-text-editor-placeholder-color, rgb(0 0 0 / 0.4));
  }

  .rich-text-editor__toolbar {
    display: flex;
    gap: 0.25rem;
    padding: 0.25rem;
  }

  .rich-text-editor__toolbar__button {
    padding: 0.25rem;
    border: none;
    background-color: transparent;
    cursor: pointer;
    border-radius: 0.25rem;
    color: var(--color-primary-700, #1f2937);
    transition-property: background-color, box-shadow;
    transition-duration: var(--default-transition-duration, 0.3s);
  }

  .rich-text-editor__toolbar__button--active {
    background-color: var(--color-primary-100, rgb(0 0 0 / 0.1));
  }

  .rich-text-editor__toolbar__button:active {
    box-shadow: 0 0 0 3px var(--color-primary-200, rgb(0 0 0 / 0.2));
  }

  .rich-text-editor__toolbar__button:focus-visible {
    outline: 2px solid var(--color-primary-400, rgb(0 0 0 / 0.4));
    outline-offset: 1px;
  }

  .tiptap {
    padding: var(--rich-text-editor-padding, 0.5rem);
    font-size: var(--text-base, 1rem);
  }

  /* The text, in the editor and rendered read-only (RichTextEditor without
     editable). The read-only element takes its size from where it's placed. */
  :is(.tiptap, .rich-text-content) {
    p,
    ul,
    ol,
    blockquote,
    h1,
    h2,
    h3,
    h4,
    h5,
    h6 {
      &:first-child {
        margin-top: 0;
      }
    }

    > :last-child {
      margin-bottom: 0;
    }

    h1,
    h2,
    h3,
    h4,
    h5,
    h6 {
      font-weight: bold;
    }

    h1,
    h2,
    h3 {
      margin-top: 1rem;
      margin-bottom: 0.75rem;
    }

    h1 {
      font-size: var(--text-2xl, 1.5rem);
      line-height: var(--text-2xl--line-height, calc(1.75 / 1.5));
    }

    h2 {
      font-size: var(--text-xl, 1.25rem);
      line-height: var(--text-xl--line-height, calc(1.75 / 1.25));
    }

    h3 {
      font-size: var(--text-lg, 1.125rem);
      line-height: var(--text-lg--line-height, calc(1.75 / 1.125));
    }

    p,
    ul,
    ol,
    blockquote,
    h4,
    h5,
    h6 {
      margin-top: 0.5rem;
      margin-bottom: 0.5rem;
    }

    ul {
      list-style-type: disc;
      padding-left: 1.25rem;
    }

    ol {
      list-style-type: decimal;
      padding-left: 1.5rem;
    }

    blockquote {
      border-left: 3px solid var(--color-primary-200, rgb(0 0 0 / 0.2));
      padding-left: 0.75rem;
      color: var(--color-primary-700, inherit);
    }

    s {
      text-decoration: line-through;
    }

    p.is-editor-empty:first-child::before {
      content: attr(data-placeholder);
      float: left;
      height: 0;
      pointer-events: none;
      color: var(--rich-text-editor-placeholder-color, rgb(0 0 0 / 0.4));
    }

    a {
      text-decoration: underline;
    }

    code {
      font-family: var(--font-mono, ui-monospace, monospace);
      background-color: var(--color-primary-100, rgb(0 0 0 / 0.07));
      padding: 0.125rem 0.25rem;
      border-radius: 0.25rem;
    }

    pre {
      font-family: var(--font-mono, ui-monospace, monospace);
      background-color: var(--color-primary-200, rgb(0 0 0 / 0.9));
      padding: 0.75rem;
      border-radius: 0.25rem;
      overflow-x: auto;

      code {
        background-color: transparent;
        padding: 0;
        border-radius: 0;
      }
    }

    table {
      border-collapse: collapse;
      table-layout: fixed;
      width: 100%;
      margin-top: 0.5rem;
      margin-bottom: 0.5rem;
      overflow: hidden;
    }

    th,
    td {
      border: 1px solid var(--color-primary-100, rgb(0 0 0 / 0.1));
      padding: 0.375rem 0.5rem;
      vertical-align: top;
    }

    th {
      font-weight: bold;
      background-color: color-mix(
        in srgb,
        var(--color-primary-100, rgb(0 0 0 / 0.1)) 40%,
        transparent
      );
    }

    td {
      font-weight: normal;
    }

    /* Tiptap wraps the text of cells and list items in paragraphs. */
    :is(th, td) > p {
      margin: 0;
    }

    li > p {
      margin-top: 0.125rem;
      margin-bottom: 0.125rem;
    }

    hr {
      border: none;
      border-top: 1px solid var(--color-primary-100, rgb(0 0 0 / 0.1));
      margin: 1rem 0;
    }

    ul[data-type="taskList"] {
      list-style: none;
      padding-left: 0.25rem;

      ul[data-type="taskList"] {
        padding-left: 1.25rem;
      }
    }

    /* Each task: its checkbox, then its text beside it. Any item of a task
       list: in the editor, Tiptap's task items have no data-type. */
    ul[data-type="taskList"] > li {
      display: flex;
      align-items: flex-start;
      gap: 0.5rem;

      > label {
        flex-shrink: 0;
        user-select: none;
      }

      > div {
        flex: 1 1 auto;
        min-width: 0;

        > p {
          margin: 0;
        }
      }
    }

    ul[data-type="taskList"] > li[data-checked="true"] > div {
      color: var(--color-primary-700, rgb(0 0 0 / 0.6));
    }

    /* Images (@huuma/tiptap/nodes/image): as wide as the text at most; one
       alone on its line is a block. */
    img {
      display: inline-block;
      max-width: 100%;
      height: auto;
      border-radius: 0.25rem;
      vertical-align: bottom;
    }

    p > img:only-child {
      display: block;
    }

    /* An image from a source that isn't allowed: its alt text, not loaded. */
    .rich-text-image--blocked {
      color: var(--rich-text-editor-placeholder-color, rgb(0 0 0 / 0.55));
      font-style: italic;
    }
  }

  /* A widget (nodes/widget.ts): a card saying what it shows; the app may show it live. */
  .rich-text-editor__widget {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.25rem 0.75rem;
    margin: 0.75rem 0;
    padding: 0.75rem 1rem;
    border: 1px dashed var(--color-gray-300, rgb(0 0 0 / 0.2));
    border-radius: 0.75rem;
    background-color: var(--color-gray-50, rgb(0 0 0 / 0.03));
    cursor: default;
    user-select: none;
  }
  .rich-text-editor__widget-label {
    font-weight: 600;
  }
  .rich-text-editor__widget-detail {
    font-size: 0.875em;
    color: var(--color-gray-500, rgb(0 0 0 / 0.55));
  }
  .tiptap .rich-text-editor__widget.ProseMirror-selectednode {
    outline: 2px solid var(--color-primary-500, rgb(0 0 0 / 0.5));
    outline-offset: 2px;
  }

  /* The handle on a selected image's right edge, resizing it. */
  .rich-text-editor__image-resize {
    position: absolute;
    width: 0.5rem;
    height: 2.5rem;
    margin-left: 0.375rem;
    border-radius: 9999px;
    background-color: var(--color-primary-500, rgb(0 0 0 / 0.5));
    box-shadow: 0 0 0 2px var(--rich-text-editor-popover-bg-color, white);
    transform: translate(-50%, -50%);
    cursor: ew-resize;
    /* Dragged by touch too, not scrolling the page. */
    touch-action: none;

    /* Easier to hit than to see. */
    &::before {
      content: "";
      position: absolute;
      inset: -0.5rem;
    }

    &:hover {
      background-color: var(--color-primary-600, rgb(0 0 0 / 0.7));
    }

    &:focus-visible {
      outline: 2px solid var(--color-primary-400, rgb(0 0 0 / 0.4));
      outline-offset: 2px;
    }
  }

  /* A selected image, and one being dragged. */
  .tiptap img.ProseMirror-selectednode {
    outline: 3px solid var(--color-primary-300, rgb(0 0 0 / 0.3));
    outline-offset: 2px;
  }

  /* Text an image pasted over it will replace, once it's uploaded. */
  .rich-text-editor__image-replaced {
    opacity: 0.45;
  }

  /* Where an image that's being uploaded goes, with its progress. */
  .rich-text-editor__image-upload {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    margin: 0.25rem 0;
    padding: 0.5rem 0.75rem;
    border: 1px dashed var(--color-primary-200, rgb(0 0 0 / 0.25));
    border-radius: 0.375rem;
    font-size: var(--text-sm, 0.875rem);
    color: var(--rich-text-editor-placeholder-color, rgb(0 0 0 / 0.55));
    user-select: none;
  }

  .rich-text-editor__image-upload::before {
    content: "";
    width: 0.75rem;
    height: 0.75rem;
    border: 2px solid currentColor;
    border-right-color: transparent;
    border-radius: 9999px;
    animation: rich-text-editor-spin 0.8s linear infinite;
  }

  @media (prefers-reduced-motion: reduce) {
    .rich-text-editor__image-upload::before {
      animation: none;
    }
  }

  @keyframes rich-text-editor-spin {
    to {
      transform: rotate(360deg);
    }
  }

  /* Text in a toolbar button (e.g. "Alt text"), where most have an icon. */
  .rich-text-editor__toolbar__text {
    display: inline-block;
    padding: 0 0.25rem;
    font-size: var(--text-sm, 0.875rem);
    line-height: 1.125rem;
  }

  :where(.dark, .dark *) .rich-text-editor__image-upload,
  :where(.dark, .dark *) :is(.tiptap, .rich-text-content) .rich-text-image--blocked {
    color: var(--rich-text-editor-placeholder-color, rgb(255 255 255 / 0.55));
  }

  /* Read-only: its checkboxes are disabled (RichTextEditor), but show as
     they are; no layout of its own (e.g. table widths). */
  .rich-text-content {
    overflow-wrap: anywhere;

    input[type="checkbox"]:disabled {
      opacity: 1;
    }

    /* Not focusable (RichTextEditor's focusable={false}): a wide code block
       doesn't scroll, which would make it a stop for the Tab key. */
    &.rich-text-content--unfocusable pre {
      overflow: hidden;
    }

    table {
      table-layout: auto;
    }
  }

  .rich-text-editor:where(.dark, .dark *) .tiptap p.is-editor-empty:first-child::before,
  .rich-text-editor--line-placeholder:where(.dark, .dark *) .tiptap p.is-empty::before {
    color: var(--rich-text-editor-placeholder-color, rgb(255 255 255 / 0.4));
  }

  .tiptap:focus {
    outline-style: solid;
    outline-width: 3px;
    outline-color: var(--color-primary-100, rgb(0 0 0 / 0.1));
  }
`;

/** Registers the rich text editor stylesheet with the given `@huuma/ui` application. */
export function registerTiptap(app: UIApp<UIAppContext>) {
  app.addStylesheet({
    entrypoint: true,
    name: "rich-text-editor",
    content: styles,
  });
}

/**
 * Registers the rich text editor stylesheet with the given `@huuma/ui` application.
 *
 * @deprecated Use {@linkcode registerTiptap}; this misspelled name stays for existing apps.
 */
export function registerTitap(app: UIApp<UIAppContext>) {
  registerTiptap(app);
}
