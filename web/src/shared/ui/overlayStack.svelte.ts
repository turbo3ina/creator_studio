type CloseHandler = () => void;

const entries: Array<{ id: symbol; close: CloseHandler }> = [];
let count = $state(0);

/**
 * Tracks active modal/subpage overlays so WB Chat native BackButton
 * closes the topmost overlay before returning to the main editor tab.
 */
export const overlayStack = {
  get size(): number {
    return count;
  },
  push(close: CloseHandler): () => void {
    const id = Symbol("overlay");
    entries.push({ id, close });
    count = entries.length;
    return () => {
      const idx = entries.findIndex((entry) => entry.id === id);
      if (idx !== -1) {
        entries.splice(idx, 1);
        count = entries.length;
      }
    };
  },
  closeTop(): boolean {
    const top = entries[entries.length - 1];
    if (!top) return false;
    top.close();
    return true;
  },
};
