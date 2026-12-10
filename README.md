# @huuma/tiptap

A rich text editor built on [Tiptap](https://tiptap.dev/) for
[@huuma/ui](https://jsr.io/@huuma/ui) applications.

## Usage

```tsx
import { registerTiptap } from "@huuma/tiptap";
import { RichTextEditor } from "@huuma/tiptap/editor";
import TextExtensions from "@huuma/tiptap/nodes/text";
import HeadingExtension from "@huuma/tiptap/nodes/heading";
import BoldExtension from "@huuma/tiptap/marks/bold";
import ItalicExtension from "@huuma/tiptap/marks/italic";
import LinkExtension from "@huuma/tiptap/marks/link";

// Register the editor stylesheet with your app
registerTiptap(app);

// Render an editable rich text editor
<RichTextEditor
  editable
  extensions={[
    ...TextExtensions,
    HeadingExtension,
    BoldExtension,
    ItalicExtension,
    LinkExtension,
  ]}
  on-change={(content) => console.log(content)}
/>;
```

`registerTitap` (the earlier, misspelled name) still works.

The modules are plain TypeScript with `jsx()` calls, so they need no JSX
settings in the app and work from npm (via JSR's npm registry) as well as Deno.

### Props

`RichTextEditor` takes:

| Prop | |
| --- | --- |
| `extensions` | The extensions (required). |
| `editable` | Interactive editor when `true`; otherwise the content is rendered as static HTML (see [Read-only](#read-only)). |
| `focusable` | Read-only only: `false` keeps the keyboard's focus out of the content, e.g. for a preview cut short (see [Read-only](#read-only)). |
| `content` | The initial content: Tiptap JSON, or a string (Markdown with the Markdown extension, HTML otherwise). |
| `inputName`, `inputId` | Render a hidden `<input>` holding the content, to submit with a form. |
| `inputFormat` | What the hidden input holds: `"html"` (default), `"json"` or `"markdown"`. |
| `on-change` | `(json, editor)`: on every change, with the Tiptap JSON and the Tiptap editor. |
| `on-blur`, `on-focus` | `(editor, event)`: when the focus leaves or enters the editor (its text and toolbar; moving between them doesn't count). |
| `on-create` | `(editor)`: once the Tiptap editor exists, in the browser. |
| `placeholder` | Text shown while the editor is empty. |
| `linePlaceholder` | Text shown on the empty line the cursor is on, e.g. "Type / for blocks". |
| `label` | The text area's accessible name (`aria-label`). |
| `class` | Classes added to the wrapper (`.rich-text-editor`, or the read-only `.rich-text-content`). |
| `toolbar` | `true` (default): above the text; `false`: none; `"bubble"`: over selected text, with the buttons that format text. |
| `toolbarLabel` | The toolbar's accessible name (default "Formatting"). |
| `slashMenu` | `true`: typing `/` (at the start of a line or after a space) opens a menu of the extensions' blocks. |
| `blockItems` | More items for the slash menu, after the extensions' blocks. |
| `menus` | Other menus that open as their trigger is typed, e.g. `[[` for links to pages (see [Menus](#menus)). |
| `inserter` | `true`: an empty line the cursor is on shows a + button to its left, which opens the slash menu (so only with `slashMenu`). |

### Menus

A document editor, as in Notion or Coda, without a fixed toolbar: a bubble
over selected text, `/` for blocks, and a + beside empty lines.

```tsx
<RichTextEditor
  editable
  extensions={extensions}
  toolbar="bubble"
  slashMenu
  inserter
  linePlaceholder="Type / for blocks"
/>
```

The slash menu offers the `blocks` of the extensions (paragraph, headings,
lists, table, divider, quote, code block), filtered by what's typed after the
`/`; arrows, Enter or Tab, and Escape work it. An app adds its own items with
`blockItems`, and its own menus with `menus`: a `TriggerMenu` names its
trigger (`char`), its `label`, and its `items`, a list (filtered like the
slash menu) or a function of what's typed after the trigger. A `MenuItem`'s
`run(editor)` is called once the trigger and the query are removed:

```tsx
const pages: TriggerMenu = {
  char: "[[",
  label: "Link to a page",
  afterSpace: false, // also right after a word
  allowSpaces: true, // page titles have spaces
  items: (query) =>
    titles
      .filter((title) => title.toLowerCase().includes(query.toLowerCase()))
      .map((title) => ({
        id: title,
        label: title,
        run: (editor) => editor.chain().focus().insertContent(`[[${title}]] `).run(),
      })),
};
```

Extensions of an app's own add blocks to the slash menu with `blocks:
MenuItem[]`, their toolbar button to the bubble with `bubble: true`, and a
toolbar for the node the cursor is in with `contextToolbar: { label, target,
element }` (`target(editor)` returns where that node starts, or null), and
controls laid over that node with `contextOverlay: { label, target, element }`
(`element(editorRef, node)` places them within the box over `node`, the
node's element), as the table does. Alt+F10 in the text moves to the toolbar
or the controls and Escape goes back; `toolbar={false}` hides them, as it
does every toolbar.

### Read-only

Without `editable`, the content is rendered as static HTML in a
`<div class="rich-text-content">`, styled like the editor's text (headings,
lists, task lists, tables, code) at the size of where it's placed. No editor is
created and no DOM is needed, so it renders on the server, also in Cloudflare
Workers and Deno Deploy. Only what the extensions' schema knows is rendered:
text and attributes are escaped, raw HTML in Markdown shows as text, images
become links to them ("Image: alt text", nothing is loaded; with the
[image extension](#images), those from sources it allows are shown), links other than
safe URLs show as their text, and named character references (`&copy;`,
`&mdash;`) as their characters, outside code. That makes it fit for rendering
Markdown from elsewhere, e.g. a model's answer:

```tsx
<RichTextEditor
  content={answer}
  class="text-sm"
  extensions={[
    ...TextExtensions,
    HardBreakExtension,
    HeadingExtension,
    BoldExtension,
    ItalicExtension,
    CodeExtension,
    LinkExtension,
    ...ListExtensions,
    OrderedListExtension,
    ...TaskListExtensions,
    ...TableExtensions,
    HorizontalRuleExtension,
    BlockquoteExtension,
    CodeBlockExtension,
    MarkdownExtension,
  ]}
/>;
```

For a preview cut short (e.g. clipped with `overflow: hidden`), pass
`focusable={false}`: the keyboard's focus stays out of the hidden rest. Its
links leave the Tab order (screen readers still read them, a click still
follows them), and code blocks don't scroll.

```tsx
<div class="max-h-36 overflow-hidden">
  <RichTextEditor content={answer} extensions={extensions} focusable={false} />
</div>
```

### Markdown

With `@huuma/tiptap/markdown` among the extensions, string content is Markdown:
in the editor, rendered read-only, and in the hidden input's first value.
Read it back with `editor.getMarkdown()`, e.g. when the editor loses focus:

```tsx
<RichTextEditor
  editable
  extensions={[...TextExtensions, BoldExtension, MarkdownExtension]}
  content={description}
  placeholder="Add a description…"
  on-blur={(editor) => save(editor.getMarkdown())}
/>;
```

Without an editor, e.g. on the server, convert with the same extensions:

```ts
import { jsonToMarkdown, markdownToJSON } from "@huuma/tiptap/markdown";

const json = markdownToJSON("Hello **world**", extensions);
const markdown = jsonToMarkdown(json, extensions);
```

The `Editor` class also has `toJSON(content)`, `toMarkdown(content)` and
`serialize(content, "html" | "json" | "markdown")`.

### Images

`@huuma/tiptap/nodes/image` shows Markdown images (`![alt](src)`) as images,
in the editor and read-only, and adds images to the text. The library stores
nothing: the app's `upload` takes a file and returns where it's served.

```tsx
import { ImageExtension } from "@huuma/tiptap/nodes/image";

const ImagesExtension = ImageExtension({
  // Store the file, telling `progress` the share sent (0–1); return its address.
  upload: async (file, progress) => ({ src: await uploadImage(file, progress) }),
  // Only the app's own images are shown as images.
  allowSrc: (src) => /^\/images\/\d+$/.test(src),
  maxSize: 10 * 1024 * 1024,
  onError: (error) => showMessage(error.message),
});

<RichTextEditor
  editable
  extensions={[...TextExtensions, LinkExtension, ImagesExtension, MarkdownExtension]}
  toolbar="bubble"
  slashMenu
/>;
```

- **Adding images.** With `upload`, the slash menu has an "Image" block (and
  the toolbar an Image button) that opens the file picker; pasting or dropping
  image files uploads them too. Each shows a placeholder with its progress
  where it goes, while the text can still be edited; a failed upload loses only
  its placeholder and goes to `onError` (default: `console.error`). Text pasted
  with a picture of it (e.g. from a word processor) pastes as text. Only
  `accept` types are uploaded: PNG, JPEG, GIF and WebP by default (no SVG: it
  can carry scripts); files over `maxSize` go to `onError`.
- **Only images from allowed sources.** Showing an image loads it from its
  host, telling it who's looking. Only images whose `src` passes `allowSrc` are
  shown as images, also read-only; by default those on the app's own origin
  (`/…`, see `sameOriginPath`). Others show as links to them ("Image: alt
  text") and keep their Markdown; pasted HTML drops them.
- **Alt text.** A selected image (click it, or reach it with the arrow keys)
  gets a bubble with its alt text; the button, or Enter, asks for it. The
  rendered `<img>` always has an `alt`.
- **Width.** A selected image has a handle on its right edge: drag it to
  resize the image (no narrower than 48 pixels, no wider than its line), or
  reach it with Alt+F10 and use the arrow keys (Shift: larger steps; Home and
  End: narrowest and widest); a double click gives the image its own size
  back. The width is kept in Markdown as the fragment of the image's `src`,
  `![alt](/images/1#width=480)`, which other Markdown ignores and browsers
  don't send when loading it; `allowSrc` and `upload` see the `src` without
  it. Read-only, it's the `<img>`'s `width`.

The extension's `nodeBubble` is what makes the bubble: an extension of an
app's own can give its selected nodes buttons the same way.

### Widgets

`@huuma/tiptap/nodes/widget` adds blocks the app fills itself, e.g. a
project's tasks: a widget is a type and its settings (JSON), kept in Markdown
as a fenced block, which other Markdown readers show as code:

````md
```widget tasks
{"project":"p1","column":"open"}
```
````

```tsx
import { splitWidgets, WidgetExtension } from "@huuma/tiptap/nodes/widget";

const Widgets = WidgetExtension({
  widgets: [
    {
      type: "tasks",
      label: "Tasks",
      icon: ListChecksIcon,
      initial: () => ({ column: "open" }),
      // What the widget's card says while it's edited.
      describe: (config) => `${config.projectName} · open tasks`,
    },
  ],
  // Ask for the settings, e.g. in a dialog; `update` saves them.
  onEdit: (widget, { update, remove, added }) => openSettings(widget, update, remove, added),
});
```

- **Adding.** Each type is a block in the slash menu; picking it inserts the
  widget with its `initial` settings and calls `onEdit` with `added: true`
  (an app can `remove` it again if its settings are cancelled).
- **Editing.** In the editor a widget is a card with its `label` and
  `describe`; a selected one has a Settings button in its bubble, and a
  double click opens its settings too. `update` and `remove` act on that
  widget wherever it is by then, and do nothing once it's gone.
- **Showing it live.** Read-only, a widget is the same card. To show widgets
  as the app's own components, split the document with
  `splitWidgets(markdownToJSON(text, extensions))`: the widgets alone, and the
  blocks between them, each rendered with `RichTextEditor` (`content` takes
  their JSON). A type the extension doesn't know shows as "Not available
  here" and keeps its Markdown; settings that aren't a JSON object are `{}`.

## Theming

The registered stylesheet is token-driven: toolbar buttons, active states, code,
tables, borders, and the focus outline all read `--color-primary-*` design
tokens (with light-mode fallbacks), so apps that define those tokens re-theme
the editor automatically.

Dark mode is opt-in via the Tailwind class convention: apps that toggle a `dark`
class on `<html>` (or any ancestor of the editor) get a dark editor surface
(`rgb(20 24 29)`) automatically. The dark rule is wrapped in
`:where(.dark, .dark *)`, which contributes no specificity, so app-level
overrides (e.g. `.dark .rich-text-editor { … }`) always win. Apps without a
`dark` class keep the original white surface.

To customize the editor in either mode, set CSS variables (here with their
defaults):

```css
:root {
  --rich-text-editor-bg-color: white;
  --rich-text-editor-border: 1px solid var(--color-primary-100);
  --rich-text-editor-radius: 0.25rem;
  --rich-text-editor-padding: 0.5rem;
  --rich-text-editor-placeholder-color: rgb(0 0 0 / 0.4);
}
```

They can also be set on one editor through its `class`, e.g. a borderless one
with `--rich-text-editor-border: none`.

## Extensions

### Nodes

- `@huuma/tiptap/nodes/text` — Document, Paragraph, and Text (required); also
  `HardBreakExtension` for line breaks within a paragraph
- `@huuma/tiptap/nodes/heading` — Headings (levels 1–3 by default, configurable
  via `HeadingExtension.configure([1, 2])`)
- `@huuma/tiptap/nodes/extension-list` — Bullet list and list item (default
  export); also `OrderedListExtension` for numbered lists and
  `TaskListExtensions` for task lists (`- [x] done`)
- `@huuma/tiptap/nodes/code-block` — Fenced code blocks
- `@huuma/tiptap/nodes/blockquote` — Blockquotes
- `@huuma/tiptap/nodes/table` — Table, table row, table cell, and table header,
  edited as in Slack's canvases: the cell the cursor is in is outlined; a
  handle on the top edge of its column and one on the left edge of its row
  select the column or the row and open its menu (insert, move, delete;
  delete the table), and dragged, move it (a line shows where it lands);
  dots on the edges beside the cell turn into a + on hover and insert a
  column or a row there. From the keyboard: Alt+F10 to
  the handles, Enter opens a menu, the arrows move in it, Escape goes back. A
  first row of header cells stays first, as Markdown tables need it. Also
  exports `tableActions(state)`, `moveRow(by)`, `moveColumn(by)`,
  `selectRow()` and `selectColumn()`
- `@huuma/tiptap/nodes/horizontal-rule` — Dividers (`---`)
- `@huuma/tiptap/nodes/image` — Images, uploaded by the app (`ImageExtension({ upload, allowSrc })`, see [Images](#images))
- `@huuma/tiptap/nodes/widget` — Blocks the app fills itself, kept as
  ```` ```widget <type> ```` fenced blocks (`WidgetExtension({ widgets, onEdit })`,
  see [Widgets](#widgets))

### Marks

- `@huuma/tiptap/marks/bold` — Bold
- `@huuma/tiptap/marks/italic` — Italic
- `@huuma/tiptap/marks/link` — Link
- `@huuma/tiptap/marks/code` — Inline code
- `@huuma/tiptap/marks/strike` — Strikethrough

### Other

- `@huuma/tiptap/markdown` — Enables Markdown as the content format; also
  `markdownToJSON` and `jsonToMarkdown`
- `@huuma/tiptap/schema` — Validation schema for Tiptap document JSON
  (integrates with `@huuma/validate`)
- `@huuma/tiptap/pattern-link` — Text matching a pattern shown as a link while
  it's edited, e.g. wiki links (`[[Page title]]`) or issue numbers; the text
  stays as it is. `PatternLinkExtension({ pattern, link })`, and
  `refreshPatternLinks(editor)` when where they go changes

## Upgrading from 0.13

Nothing has to change: 0.14 adds widgets (see [Widgets](#widgets)). Without
the widget extension, a ```` ```widget ```` block stays a code block.

## Upgrading from 0.12

Nothing has to change: 0.13 adds resizing images (see Width under
[Images](#images)), kept in Markdown as `#width=480` at the end of their
`src`. `allowSrc` still sees the `src` without it. Several `contextOverlay`s
now show at once when the cursor is in their nodes (an image in a table).

## Upgrading from 0.11

Nothing has to change: 0.12 edits tables as Slack's canvases do, with
handles on the table (click for a menu, drag to move) instead of the toolbar under it (see the table under
[Nodes](#nodes)), and adds `contextOverlay` for extensions' own controls
over a node. Apps that styled `.rich-text-editor__context` for the table can
drop that; `contextToolbar` stays for extensions that use it.

## Upgrading from 0.11.0

Nothing has to change: 0.11.1 puts a task's text beside its checkbox in the
editor too (it was on the line under it).

## Upgrading from 0.10

Nothing has to change: 0.11 adds a toolbar under the table the cursor is in
(rows and columns: insert, move, delete) and `contextToolbar` for
extensions' own.

## Upgrading from 0.9

Nothing has to change: 0.10 adds `@huuma/tiptap/nodes/image` and the
`nodeBubble` of extensions. Without the image extension, images stay links to
them, as before. One fix: a Markdown image alone in its paragraph now stays in
that paragraph (as a link without the image extension); before, its text was
put outside any paragraph and lost its link.

## Upgrading from 0.8

Nothing has to change: 0.9 adds the bubble toolbar (`toolbar="bubble"`), the
slash menu, trigger menus, the + inserter, `linePlaceholder` and
`@huuma/tiptap/pattern-link`. Extensions may declare `blocks` and `bubble`.

## Upgrading from 0.6

Nothing has to change: 0.7 adds `focusable` for read-only content.

## Upgrading from 0.5

Nothing has to change for most apps:

- **Read-only without a DOM.** Static HTML (read-only, and `Editor.generateHTML`)
  is now rendered by `@tiptap/static-renderer` instead of `@tiptap/html`, so it
  works on the server without `happy-dom`, e.g. in Cloudflare Workers. The
  HTML is the same. Parsing HTML (`Editor.generateJSON`, HTML string content)
  still needs a DOM.
- **Styled read-only content.** The read-only `<div>` now has the class
  `rich-text-content` and gets the editor's text styles. Apps that styled it
  themselves through `class` may want to check it.
- **Tighter paragraphs in table cells and list items**, in the editor too.
- **New extensions:** task lists, dividers and hard breaks.

## Upgrading from 0.4

Nothing has to change. 0.5 only adds props, exports and extensions:

- **Same defaults.** The hidden input still holds HTML by default, string
  content without the Markdown extension is still HTML, and the extensions'
  default exports are unchanged.
- **Labelled toolbar.** Toolbar buttons now carry `aria-label`, `title` and
  `aria-pressed`, and the toolbar is a `role="toolbar"`.
- **Toolbar keeps the editor's focus.** Clicking a toolbar button no longer
  takes the focus from the editor.
- **One fix.** With the Markdown extension, a Markdown string is now rendered
  read-only as formatted HTML instead of as its literal text.

## Development

Install [Vite+](https://viteplus.dev/guide/) and use the pinned Node.js and pnpm versions:

```sh
vp install
vp check
vp test
```

`vp check` checks formatting, lint rules, and TypeScript types; `vp test` runs the tests with Vitest.

## Publishing

The package is published as TypeScript source to [JSR](https://jsr.io/@huuma/tiptap). Package metadata, exports, and the publishing file list are defined in `jsr.json`; `package.json` configures dependencies and development commands. No build step is required.

```sh
vp run publish:check
vp run release
```

`publish:check` validates the package without uploading it. To release a new version, update `version` in `jsr.json`. CI runs checks, tests, and a publishing dry run for pull requests and pushes to `main`, then publishes pushes to `main` using JSR's GitHub OIDC authentication.

## License

MIT
