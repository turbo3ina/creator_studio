/**
 * Lightweight, zero-dependency word-level & line-level LCS diff engine
 * for comparing Original vs Adapted (cross-platform paste or AI rewrite) text.
 */

export interface DiffSegment {
  type: "equal" | "added" | "removed";
  value: string;
}

export interface DiffResult {
  segments: DiffSegment[];
  addedWords: number;
  removedWords: number;
  originalLength: number;
  adaptedLength: number;
  hasChanges: boolean;
}

function tokenize(text: string): string[] {
  // Preserve words, newlines, and whitespace so inline diff reads naturally
  return text.match(/\S+|\n|[ \t]+/g) || [];
}

/**
 * Compute word-level diff between `original` and `adapted`.
 * Uses classic DP LCS for texts up to ~1200 tokens and falls back to
 * line-level LCS for very large pastes so UI stays instant (<10ms).
 */
export function computeTextDiff(original: string, adapted: string): DiffResult {
  const orig = String(original || "").replace(/\r\n/g, "\n");
  const next = String(adapted || "").replace(/\r\n/g, "\n");

  if (orig === next) {
    return {
      segments: orig ? [{ type: "equal", value: orig }] : [],
      addedWords: 0,
      removedWords: 0,
      originalLength: orig.length,
      adaptedLength: next.length,
      hasChanges: false,
    };
  }

  let a = tokenize(orig);
  let b = tokenize(next);

  // Fallback to line tokens if huge paste to keep O(N*M) tiny
  if (a.length * b.length > 350_000) {
    a = orig.split(/(\n)/);
    b = next.split(/(\n)/);
  }

  const n = a.length;
  const m = b.length;
  const dp = new Uint32Array((n + 1) * (m + 1));
  const stride = m + 1;

  for (let i = n - 1; i >= 0; i--) {
    const row = i * stride;
    const nextRow = (i + 1) * stride;
    for (let j = m - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[row + j] = dp[nextRow + j + 1] + 1;
      } else {
        const down = dp[nextRow + j];
        const right = dp[row + j + 1];
        dp[row + j] = down >= right ? down : right;
      }
    }
  }

  const raw: DiffSegment[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      raw.push({ type: "equal", value: a[i] });
      i++;
      j++;
    } else if (dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) {
      raw.push({ type: "removed", value: a[i] });
      i++;
    } else {
      raw.push({ type: "added", value: b[j] });
      j++;
    }
  }
  while (i < n) raw.push({ type: "removed", value: a[i++] });
  while (j < m) raw.push({ type: "added", value: b[j++] });

  // Merge adjacent segments of the same type
  const segments: DiffSegment[] = [];
  let addedWords = 0;
  let removedWords = 0;

  for (const seg of raw) {
    if (seg.type === "added" && /\S/.test(seg.value)) {
      addedWords += (seg.value.match(/\S+/g) || []).length;
    } else if (seg.type === "removed" && /\S/.test(seg.value)) {
      removedWords += (seg.value.match(/\S+/g) || []).length;
    }

    const prev = segments[segments.length - 1];
    if (prev && prev.type === seg.type) {
      prev.value += seg.value;
    } else {
      segments.push({ ...seg });
    }
  }

  return {
    segments,
    addedWords,
    removedWords,
    originalLength: orig.length,
    adaptedLength: next.length,
    hasChanges: true,
  };
}
