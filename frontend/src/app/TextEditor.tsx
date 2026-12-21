import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type UIEvent } from "react";
import { Braces, ChevronDown, ChevronUp, Replace, X } from "lucide-react";

type Props = {
  value: string;
  onChange: (value: string) => void;
  label: string;
  className?: string;
  minRows?: number;
  readOnly?: boolean;
  spellCheck?: boolean;
  placeholder?: string;
};

export function TextEditor({
  value,
  onChange,
  label,
  className = "",
  minRows = 8,
  readOnly = false,
  spellCheck = true,
  placeholder,
}: Props) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [panel, setPanel] = useState<"find" | "replace" | null>(null);
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [matchIndex, setMatchIndex] = useState(0);
  const lines = useMemo(() => value.split("\n").length, [value]);
  const autoHeight = Math.max(minRows * 22, Math.min(760, lines * 21 + 22));
  useLayoutEffect(() => {
    if (!textarea.current || textarea.current.closest(".story-dialog, .project-artifact-workspace")) return;
    textarea.current.style.height = `${autoHeight}px`;
  }, [autoHeight, lines]);
  const matches = useMemo(() => {
    if (!query) return [];
    const found: number[] = [];
    let from = 0;
    const haystack = value.toLocaleLowerCase();
    const needle = query.toLocaleLowerCase();
    while (from <= haystack.length) {
      const index = haystack.indexOf(needle, from);
      if (index < 0) break;
      found.push(index);
      from = index + Math.max(needle.length, 1);
    }
    return found;
  }, [query, value]);

  const selectMatch = (offset = 0) => {
    if (!matches.length) return;
    const index = (matchIndex + offset + matches.length) % matches.length;
    setMatchIndex(index);
    textarea.current?.focus();
    textarea.current?.setSelectionRange(matches[index], matches[index] + query.length);
  };

  const replaceOne = () => {
    const at = matches[matchIndex];
    if (at === undefined) return;
    onChange(value.slice(0, at) + replacement + value.slice(at + query.length));
    requestAnimationFrame(() => selectMatch());
  };

  const replaceAll = () => {
    if (!query) return;
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    onChange(value.replace(new RegExp(escaped, "gi"), replacement));
    setMatchIndex(0);
  };

  const prettify = () => {
    try {
      onChange(JSON.stringify(JSON.parse(value), null, 2));
      return;
    } catch {
      // JavaScript is formatted below without trying to reinterpret its syntax.
    }
    const output: string[] = [];
    let quote = "";
    let escaped = false;
    let line = "";
    let lineComment = false;
    let blockComment = false;
    const flush = () => {
      if (line.trim()) output.push(line.trim());
      line = "";
    };
    for (let index = 0; index < value.length; index += 1) {
      const character = value[index];
      const next = value[index + 1];
      if (lineComment) {
        if (character === "\n") { lineComment = false; flush(); }
        else line += character;
        continue;
      }
      if (blockComment) {
        line += character;
        if (character === "*" && next === "/") { line += next; index += 1; blockComment = false; }
        continue;
      }
      if (quote) {
        line += character;
        if (escaped) escaped = false;
        else if (character === "\\") escaped = true;
        else if (character === quote) quote = "";
        continue;
      }
      if (character === "'" || character === '"' || character === "`") { quote = character; line += character; continue; }
      if (character === "/" && next === "/") { lineComment = true; line += character + next; index += 1; continue; }
      if (character === "/" && next === "*") { blockComment = true; line += character + next; index += 1; continue; }
      if (character === "{") { line = `${line.trimEnd()} `.trimStart(); flush(); output.push("{"); continue; }
      if (character === "}") { flush(); output.push("}"); continue; }
      if (character === ";") { line += character; flush(); continue; }
      if (character === "\n") {
        if (line.trim()) flush();
        continue;
      }
      line += character;
    }
    flush();
    let depth = 0;
    onChange(output.map((raw) => {
      const text = raw.trim();
      if (!text) return "";
      if (/^}/.test(text)) depth = Math.max(0, depth - 1);
      const formatted = `${"  ".repeat(depth)}${text}`;
      if (text === "{") depth += 1;
      return formatted;
    }).join("\n"));
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
      event.preventDefault();
      setPanel("find");
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "h") {
      event.preventDefault();
      if (!readOnly) setPanel("replace");
    } else if (panel && event.key === "Enter") {
      event.preventDefault();
      selectMatch(event.shiftKey ? -1 : 1);
    } else if (panel === "replace" && event.key === "Escape") {
      setPanel(null);
    }
  };

  const syncScroll = (event: UIEvent<HTMLTextAreaElement>) => {
    const gutter = event.currentTarget.previousElementSibling as HTMLElement | null;
    if (gutter) gutter.scrollTop = event.currentTarget.scrollTop;
  };

  return (
    <div className={`film-text-editor ${className}`}>
      {panel && (
        <div className="editor-find" role="search">
          <input
            autoFocus
            aria-label={`Find in ${label}`}
            placeholder="Find"
            value={query}
            onChange={(event) => { setQuery(event.target.value); setMatchIndex(0); }}
            onKeyDown={(event) => {
              if (event.key === "Enter") { event.preventDefault(); selectMatch(event.shiftKey ? -1 : 1); }
              if (event.key === "Escape") setPanel(null);
            }}
          />
          <span>{matches.length ? `${matchIndex + 1}/${matches.length}` : "0"}</span>
          <button type="button" title="Previous match" onClick={() => selectMatch(-1)}><ChevronUp size={15} /></button>
          <button type="button" title="Next match" onClick={() => selectMatch(1)}><ChevronDown size={15} /></button>
          {!readOnly && <button type="button" title="Replace" onClick={() => setPanel(panel === "replace" ? "find" : "replace")}><Replace size={15} /></button>}
          <button type="button" title="Close" onClick={() => setPanel(null)}><X size={15} /></button>
          {panel === "replace" && (
            <>
              <input aria-label={`Replace in ${label}`} placeholder="Replace" value={replacement} onChange={(event) => setReplacement(event.target.value)} />
              <button type="button" onClick={replaceOne}>Replace</button>
              <button type="button" onClick={replaceAll}>All</button>
            </>
          )}
        </div>
      )}
      <div className="editor-body" style={{ minHeight: `${minRows * 22}px` }}>
        <pre className="editor-lines" aria-hidden="true">{Array.from({ length: lines }, (_, index) => index + 1).join("\n")}</pre>
        <textarea
          ref={textarea}
          aria-label={label}
          value={value}
          readOnly={readOnly}
          spellCheck={spellCheck}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
          onScroll={syncScroll}
        />
        {!readOnly && <button className="editor-prettify" type="button" title="Prettify JSON or JavaScript formatting" onClick={prettify}><Braces size={14} /> Prettify</button>}
      </div>
    </div>
  );
}
