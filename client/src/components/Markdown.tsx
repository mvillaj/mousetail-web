import type { ReactNode } from 'react';

// A deliberate subset: **bold**, *italic*, `code`, [links](https://…), "- " lists, paragraphs.
// Builds React elements, never HTML, so text can't inject markup; anything else stays literal.

const INLINE =
  /\*\*(.+?)\*\*|\*([^*\s](?:[^*]*[^*\s])?)\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;

const LIST_ITEM = /^\s*[-*]\s+(.*)$/;

export function MarkdownInline({ text }: { text: string }) {
  return <>{inline(text)}</>;
}

export default function Markdown({ text }: { text: string }) {
  return (
    <>
      {text
        .trim()
        .split(/\n\s*\n/)
        .flatMap((block, b) =>
          runs(block.split('\n')).map((run, r) => blockNode(run, `${b}-${r}`)),
        )}
    </>
  );
}

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index;
    if (at > last) out.push(text.slice(last, at));
    const [whole, bold, italic, code, label, href] = m;
    const key = `${at}`;
    if (bold != null) out.push(<strong key={key}>{inline(bold)}</strong>);
    else if (italic != null) out.push(<em key={key}>{inline(italic)}</em>);
    else if (code != null) out.push(<code key={key}>{code}</code>);
    else
      out.push(
        <a key={key} href={href} target="_blank" rel="noopener noreferrer" className="link">
          {inline(label)}
        </a>,
      );
    last = at + whole.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

type Run = { list: boolean; lines: string[] };

// Consecutive list lines become one list; the lines around them stay a paragraph.
function runs(lines: string[]): Run[] {
  const out: Run[] = [];
  for (const line of lines) {
    const item = LIST_ITEM.exec(line);
    const list = item != null;
    const prev = out[out.length - 1];
    if (prev && prev.list === list) prev.lines.push(item ? item[1] : line);
    else out.push({ list, lines: [item ? item[1] : line] });
  }
  return out;
}

function blockNode(run: Run, key: string) {
  if (run.list)
    return (
      <ul key={key}>
        {run.lines.map((line, i) => (
          <li key={i}>{inline(line)}</li>
        ))}
      </ul>
    );
  return <p key={key}>{inline(run.lines.join('\n'))}</p>;
}
