import type { Node as PMNode, Mark as PMMark } from "@tiptap/pm/model";
import type { WbMessageEntity } from "../types/studio";

export const MAX_TEXT_UTF16 = 4096;

export function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function markToEntityKey(
  mark: PMMark,
): { type: WbMessageEntity["type"]; url?: string } | null {
  switch (mark.type.name) {
    case "bold":
      return { type: "bold" };
    case "italic":
      return { type: "italic" };
    case "underline":
      return { type: "underline" };
    case "strike":
      return { type: "strikethrough" };
    case "spoiler":
      return { type: "spoiler" };
    case "code":
      return { type: "code" };
    case "link": {
      const href = String(mark.attrs?.href || "").trim();
      return isSafeHttpUrl(href) ? { type: "text_link", url: href } : null;
    }
    default:
      return null;
  }
}

/**
 * Serialize a ProseMirror / TipTap document directly into WB Chat Bot API v3
 * `{ text, entities, utf16Length }` with exact UTF-16 code-unit offsets.
 *
 * Adjacent identical inline marks are coalesced cleanly so WB Chat receives
 * minimal, canonical `MessageEntity[]` spans without any HTML escaping issues.
 */
export function serializeDocToWb(doc: PMNode): {
  text: string;
  entities: WbMessageEntity[];
  utf16Length: number;
} {
  let text = "";
  const entities: WbMessageEntity[] = [];

  function walkBlockChildren(parent: PMNode) {
    parent.forEach((child, _offset, index) => {
      if (index > 0) {
        text += "\n";
      }

      if (child.type.name === "paragraph") {
        appendInlineContent(child);
      } else if (child.type.name === "blockquote") {
        const start = text.length;
        walkBlockChildren(child);
        const len = text.length - start;
        if (len > 0) {
          entities.push({ type: "blockquote", offset: start, length: len });
        }
      } else if (child.type.name === "codeBlock") {
        const start = text.length;
        const codeText = child.textContent;
        text += codeText;
        const len = text.length - start;
        if (len > 0) {
          const lang = String(child.attrs?.language || "").trim();
          entities.push({
            type: "pre",
            offset: start,
            length: len,
            ...(lang ? { language: lang } : {}),
          });
        }
      } else if (child.isTextblock) {
        appendInlineContent(child);
      } else if (child.childCount > 0) {
        walkBlockChildren(child);
      }
    });
  }

  function appendInlineContent(node: PMNode) {
    // Track open inline marks across consecutive text nodes so we merge adjacent spans
    const openSpans = new Map<
      string,
      { type: WbMessageEntity["type"]; offset: number; url?: string }
    >();

    const flushClosed = (activeKeys: Set<string>) => {
      for (const [key, span] of [...openSpans.entries()]) {
        if (!activeKeys.has(key)) {
          const length = text.length - span.offset;
          if (length > 0) {
            entities.push({
              type: span.type,
              offset: span.offset,
              length,
              ...(span.url ? { url: span.url } : {}),
            });
          }
          openSpans.delete(key);
        }
      }
    };

    node.forEach((child) => {
      if (child.type.name === "hardBreak") {
        flushClosed(new Set());
        text += "\n";
        return;
      }

      if (child.isText && child.text) {
        const activeKeys = new Set<string>();
        const mappedMarks: Array<{
          key: string;
          type: WbMessageEntity["type"];
          url?: string;
        }> = [];

        for (const m of child.marks) {
          const mapped = markToEntityKey(m);
          if (!mapped) continue;
          const key = mapped.url ? `${mapped.type}:${mapped.url}` : mapped.type;
          activeKeys.add(key);
          mappedMarks.push({ key, ...mapped });
        }

        flushClosed(activeKeys);

        for (const m of mappedMarks) {
          if (!openSpans.has(m.key)) {
            openSpans.set(m.key, {
              type: m.type,
              offset: text.length,
              url: m.url,
            });
          }
        }

        text += child.text;
      }
    });

    flushClosed(new Set());
  }

  walkBlockChildren(doc);

  // Trim trailing empty newlines? Keep author spacing, just sort entities canonically
  entities.sort((a, b) => a.offset - b.offset || b.length - a.length);

  return {
    text,
    entities,
    utf16Length: text.length,
  };
}

/**
 * Render WB Chat `{ text, entities }` into safe HTML matching WB Chat's post bubble rendering.
 */
export function renderEntitiesToHtml(
  text = "",
  entities: WbMessageEntity[] = [],
): string {
  const events = new Map<
    number,
    Array<{ kind: "open" | "close"; html: string; priority: number }>
  >();
  const addEvent = (
    pos: number,
    kind: "open" | "close",
    html: string,
    priority: number,
  ) => {
    let list = events.get(pos);
    if (!list) {
      list = [];
      events.set(pos, list);
    }
    list.push({ kind, html, priority });
  };

  entities.forEach((ent, idx) => {
    const start = Math.max(0, Math.min(text.length, ent.offset));
    const end = Math.max(start, Math.min(text.length, ent.offset + ent.length));
    if (end <= start) return;

    let open = "";
    let close = "";
    switch (ent.type) {
      case "bold":
        open = "<strong>";
        close = "</strong>";
        break;
      case "italic":
        open = "<em>";
        close = "</em>";
        break;
      case "underline":
        open = "<u>";
        close = "</u>";
        break;
      case "strikethrough":
        open = "<s>";
        close = "</s>";
        break;
      case "spoiler":
        open =
          '<span class="wb-spoiler" data-spoiler="1" title="Нажмите, чтобы показать">';
        close = "</span>";
        break;
      case "code":
        open = '<code class="wb-code">';
        close = "</code>";
        break;
      case "pre":
        open = `<pre class="wb-pre"${ent.language ? ` data-lang="${escapeHtml(ent.language)}"` : ""}><code>`;
        close = "</code></pre>";
        break;
      case "blockquote":
      case "expandable_blockquote":
        open = `<blockquote class="wb-quote${ent.type === "expandable_blockquote" ? " wb-quote-exp" : ""}">`;
        close = "</blockquote>";
        break;
      case "text_link":
        if (ent.url && isSafeHttpUrl(ent.url)) {
          open = `<a class="wb-link" href="${escapeHtml(ent.url)}" target="_blank" rel="noopener noreferrer">`;
          close = "</a>";
        }
        break;
      default:
        return;
    }

    if (!open) return;
    addEvent(start, "open", open, idx);
    addEvent(end, "close", close, -idx);
  });

  const positions = [...new Set([0, text.length, ...events.keys()])].sort(
    (a, b) => a - b,
  );
  let out = "";
  for (let i = 0; i < positions.length; i++) {
    const pos = positions[i];
    const list = events.get(pos);
    if (list) {
      list.sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === "close" ? -1 : 1;
        return a.priority - b.priority;
      });
      for (const ev of list) out += ev.html;
    }
    if (i + 1 < positions.length) {
      const slice = text.slice(pos, positions[i + 1]);
      out += escapeHtml(slice).replace(/\n/g, "<br>");
    }
  }
  return out;
}

/**
 * Convert `{ text, entities }` into WB Chat legacy Markdown (`ParseMode: "Markdown"`)
 * used by the current Go backend's `POST /publish` (`SendMessage`).
 */
export function serializeEntitiesToMarkdown(
  text = "",
  entities: WbMessageEntity[] = [],
): string {
  if (!entities.length) return text;

  const events = new Map<
    number,
    Array<{ kind: "open" | "close"; token: string; priority: number }>
  >();
  const addEvent = (
    pos: number,
    kind: "open" | "close",
    token: string,
    priority: number,
  ) => {
    let list = events.get(pos);
    if (!list) {
      list = [];
      events.set(pos, list);
    }
    list.push({ kind, token, priority });
  };

  entities.forEach((ent, idx) => {
    const start = Math.max(0, Math.min(text.length, ent.offset));
    const end = Math.max(start, Math.min(text.length, ent.offset + ent.length));
    if (end <= start) return;

    let open = "";
    let close = "";
    switch (ent.type) {
      case "bold":
        open = "*";
        close = "*";
        break;
      case "italic":
        open = "_";
        close = "_";
        break;
      case "code":
        open = "`";
        close = "`";
        break;
      case "pre":
        open = `\`\`\`${ent.language ? ent.language : ""}\n`;
        close = "\n```";
        break;
      case "text_link":
        if (ent.url && isSafeHttpUrl(ent.url)) {
          open = "[";
          close = `](${ent.url})`;
        }
        break;
      default:
        // underline, strikethrough, spoiler, blockquote have no Markdown v1 syntax;
        // keep their plain text until the Go backend sends MessageEntity[] directly.
        return;
    }

    if (!open) return;
    addEvent(start, "open", open, idx);
    addEvent(end, "close", close, -idx);
  });

  const positions = [...new Set([0, text.length, ...events.keys()])].sort(
    (a, b) => a - b,
  );
  let out = "";
  for (let i = 0; i < positions.length; i++) {
    const pos = positions[i];
    const list = events.get(pos);
    if (list) {
      list.sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === "close" ? -1 : 1;
        return a.priority - b.priority;
      });
      for (const ev of list) out += ev.token;
    }
    if (i + 1 < positions.length) {
      out += text.slice(pos, positions[i + 1]);
    }
  }
  return out;
}

/** Rebuild the editor JSON from stored WB text and UTF-16 entity ranges. */
export function editorDocFromEntities(text: string, entities: WbMessageEntity[] = []): Record<string, unknown> {
  const valid = (entities || []).filter(e => Number.isInteger(e.offset) && Number.isInteger(e.length) && e.offset >= 0 && e.length > 0 && e.offset + e.length <= text.length);
  type Node = { type: string; text?: string; marks?: {type:string; attrs?:Record<string,unknown>}[]; content?: Node[]; attrs?: Record<string,unknown> };
  const block = valid.filter(e => ["blockquote", "expandable_blockquote", "pre"].includes(e.type) &&
    (e.offset === 0 || text[e.offset-1] === "\n") &&
    (e.offset+e.length === text.length || text[e.offset+e.length] === "\n"));
  const inline = valid.filter(e => !["blockquote", "expandable_blockquote", "pre"].includes(e.type));
  function paragraph(start:number,end:number): Node {
    const active = inline.filter(e => e.offset < end && e.offset+e.length > start);
    const points = [...new Set([start,end,...active.flatMap(e => [Math.max(start,e.offset),Math.min(end,e.offset+e.length)])])].sort((a,b)=>a-b);
    const content:Node[] = [];
    for(let i=0;i<points.length-1;i++){
      const left=points[i],right=points[i+1];
      const marks: NonNullable<Node["marks"]> = [];
      for(const e of active) {
        if(e.offset>left || e.offset+e.length<right) continue;
        if(e.type==="text_link") { if(e.url && isSafeHttpUrl(e.url)) marks.push({type:"link",attrs:{href:e.url}}); }
        else if(["bold","italic","underline","strikethrough","spoiler","code"].includes(e.type)) marks.push({type:e.type==="strikethrough"?"strike":e.type});
      }
      content.push({type:"text",text:text.slice(left,right),...(marks.length?{marks}: {})});
    }
    return {type:"paragraph",...(content.length?{content}:{})};
  }
  function blocks(start:number,end:number,remaining:WbMessageEntity[]):Node[] {
    const out:Node[]=[];
    let pos=start;
    while(pos<=end){
      const chosen=remaining.filter(e=>e.offset===pos&&e.offset+e.length<=end).sort((a,b)=>b.length-a.length)[0];
      if(chosen){
        const stop=pos+chosen.length;
        if(chosen.type==="pre") out.push({type:"codeBlock",...(chosen.language?{attrs:{language:chosen.language}}:{}),content:[{type:"text",text:text.slice(pos,stop)}]});
        else out.push({type:"blockquote",content:blocks(pos,stop,remaining.filter(e=>e!==chosen))});
        pos=stop;
        if(pos===end) break;
      } else {
        const nl=text.indexOf("\n",pos), stop=nl<0||nl>end?end:nl;
        out.push(paragraph(pos,stop));
        if(stop===end)break;
        pos=stop;
      }
      pos++;
    }
    return out;
  }
  return {type:"doc",content:blocks(0,text.length,block)};
}
