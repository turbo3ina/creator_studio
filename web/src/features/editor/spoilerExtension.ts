import { Mark, mergeAttributes } from "@tiptap/core";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    spoiler: {
      setSpoiler: () => ReturnType;
      toggleSpoiler: () => ReturnType;
      unsetSpoiler: () => ReturnType;
    };
  }
}

/**
 * Custom TipTap Mark representing WB Chat `MessageEntity` type `spoiler`.
 * Renders visually with a subtle dotted/tinted pill in the editor so authors
 * can still read and edit hidden text comfortably, while the Reader Preview
 * renders it fully obscured until clicked.
 */
export const SpoilerMark = Mark.create({
  name: "spoiler",

  parseHTML() {
    return [
      { tag: "spoiler" },
      { tag: "tg-spoiler" },
      { tag: 'span[data-spoiler="true"]' },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "span",
      mergeAttributes(HTMLAttributes, {
        "data-spoiler": "true",
        class: "tiptap-spoiler",
      }),
      0,
    ];
  },

  addCommands() {
    return {
      setSpoiler:
        () =>
        ({ commands }) =>
          commands.setMark(this.name),
      toggleSpoiler:
        () =>
        ({ commands }) =>
          commands.toggleMark(this.name),
      unsetSpoiler:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name),
    };
  },

  addKeyboardShortcuts() {
    return {
      "Mod-Shift-p": () => this.editor.commands.toggleSpoiler(),
    };
  },
});
