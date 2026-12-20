// Plain-text summaries of author-written Markdown, for places that show a
// sentence or two instead of the whole write-up (the /cv page).
import { normalizeMarkdown } from "./markdown";

// Markdown to readable plain text: drop headings, images, code fences and
// emphasis markers, keep link text.
export function markdownToText(md) {
  return normalizeMarkdown(md)
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/^#{1,6}\s+.*$/gm, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_`~>]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// The first sentences of a text, up to roughly maxLen characters, ending on a
// sentence boundary where one is available.
export function firstSentences(text, maxLen = 280) {
  if (text.length <= maxLen) return text;
  // A sentence ends at . ! or ? followed by whitespace, so "5.5", "github.com"
  // and "M.Sc." stay inside their sentence.
  const sentences = text.split(/(?<=[.!?])\s+/);
  let out = "";
  for (const s of sentences) {
    const next = out ? `${out} ${s}` : s;
    if (next.length > maxLen) break;
    out = next;
  }
  if (out.trim() && /[.!?]$/.test(out)) return out.trim();
  return `${text.slice(0, maxLen).replace(/\s+\S*$/, "")}…`;
}

// A project's summary for /cv: the author's own summary if set, otherwise the
// opening of its description.
export function projectSummary(project) {
  if (project?.summary && project.summary.trim()) return project.summary.trim();
  return firstSentences(markdownToText(project?.description || ""));
}
