/**
 * Links made from text that matches a pattern, in the editor: e.g. wiki
 * links (`[[Page title]]`) or issue numbers (`#123`). The text stays as it
 * is (Markdown keeps `[[Page title]]`); while it's edited, it looks like a
 * link, and clicking it goes there (with Ctrl or ⌘: in a new tab).
 *
 * ```ts
 * import { PatternLinkExtension } from "@huuma/tiptap/pattern-link";
 *
 * const WikiLinks = PatternLinkExtension({
 *   pattern: /\[\[([^[\]|\n]+)(?:\|[^[\]\n]+)?\]\]/g,
 *   link: (match) => ({ href: `/wiki?title=${encodeURIComponent(match[1]!)}` }),
 * });
 * ```
 *
 * When what `link` returns changes without the text changing (e.g. a page
 * now exists), call {@linkcode refreshPatternLinks}.
 *
 * Read-only content (`RichTextEditor` without `editable`) isn't changed:
 * turn the text into Markdown links before rendering it.
 *
 * @module
 */

import { Extension, type Editor as Tiptap } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { EditorExtension } from "./editor/mod.ts";

/** Where a matching text goes, and how it looks. */
export interface PatternLink {
  href: string;
  /** Classes besides `rich-text-editor__pattern-link`, e.g. for a page that doesn't exist yet. */
  class?: string;
  /** Its tooltip. */
  title?: string;
}

/** Options of {@linkcode PatternLinkExtension}. */
export interface PatternLinkOptions {
  /** What's a link: a global (`g`) regular expression. */
  pattern: RegExp;
  /** Where a match goes; null leaves it plain text. */
  link: (match: RegExpExecArray) => PatternLink | null;
  /** The extension's name, when an editor has several. Defaults to "patternLink". */
  name?: string;
}

const REFRESH = "refreshPatternLinks";

/** The links in the text blocks of `doc` that aren't code. */
export function patternLinks(doc: ProseMirrorNode, options: PatternLinkOptions): DecorationSet {
  const found: Decoration[] = [];
  const pattern = new RegExp(
    options.pattern.source,
    options.pattern.flags.includes("g") ? options.pattern.flags : `${options.pattern.flags}g`,
  );
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    if (node.type.spec.code) return false;
    // Inline nodes other than text count as one character, as in positions.
    const text = node.textBetween(0, node.content.size, undefined, "￼");
    for (const match of text.matchAll(pattern)) {
      const from = pos + 1 + match.index;
      const to = from + match[0].length;
      // Not in inline code.
      let coded = false;
      doc.nodesBetween(from, to, (child) => {
        if (child.marks.some((mark) => mark.type.spec.code)) coded = true;
      });
      if (coded) continue;
      const link = options.link(match as RegExpExecArray);
      if (!link) continue;
      found.push(
        Decoration.inline(from, to, {
          nodeName: "a",
          href: link.href,
          class: ["rich-text-editor__pattern-link", link.class].filter(Boolean).join(" "),
          ...(link.title && { title: link.title }),
          "data-pattern-link": "",
        }),
      );
    }
    return false;
  });
  return DecorationSet.create(doc, found);
}

/** An extension that shows text matching `pattern` as links, and follows them on click. */
export function PatternLinkExtension(options: PatternLinkOptions): EditorExtension<Extension> {
  const key = new PluginKey<DecorationSet>(options.name ?? "patternLink");
  return {
    extension: Extension.create({
      name: options.name ?? "patternLink",
      addProseMirrorPlugins() {
        return [
          new Plugin<DecorationSet>({
            key,
            state: {
              init: (_, state) => patternLinks(state.doc, options),
              apply: (tr, old) =>
                tr.docChanged || tr.getMeta(REFRESH)
                  ? patternLinks(tr.doc, options)
                  : old.map(tr.mapping, tr.doc),
            },
            props: {
              decorations: (state) => key.getState(state),
              handleDOMEvents: {
                click: (view, event) => {
                  const target = event.target as Element | null;
                  const anchor = target?.closest?.("a[data-pattern-link]");
                  if (!anchor || event.button !== 0) return false;
                  // A click that ends a selection selects; it doesn't follow.
                  if (!view.state.selection.empty) return false;
                  const href = anchor.getAttribute("href");
                  if (!href) return false;
                  event.preventDefault();
                  if (event.metaKey || event.ctrlKey) {
                    globalThis.open(href, "_blank", "noopener");
                  } else {
                    globalThis.location.assign(href);
                  }
                  return true;
                },
              },
            },
          }),
        ];
      },
    }),
  };
}

/** Works the links out again, e.g. after what `link` returns changed. */
export function refreshPatternLinks(editor: Tiptap): void {
  if (editor.isDestroyed) return;
  editor.view.dispatch(editor.state.tr.setMeta(REFRESH, true));
}
