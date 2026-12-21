// Data for the field-trip home page, shaped on the server.
//
// Everything a visitor can read in the scene comes from the same sources as
// the rest of the site: projects and posts from the API, About/Contact copy
// from site_content, bird prints from the gallery (photos.field_bird), and the
// little library's books from the Kobo export (GET /api/books). The bird
// species themselves (names, hints, 3D models) live in the engine.
import { getContent } from "./content";
import { apiBase, getList } from "./api";
import { projectSummary, markdownToText, firstSentences } from "./summary";
import { normalizeMarkdown } from "./markdown";

const TIME_ZONE = "America/New_York";
const monthYear = (v) => {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: TIME_ZONE });
};
const shortDate = (v) => {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: TIME_ZONE });
};
// a finished date from the Kobo export is a plain local date: don't shift it through UTC
const plainDate = (ymd) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || "");
  if (!m) return "";
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
};

// The newer endpoints are optional: the page still renders (without prints or
// books) if they are missing or failing.
async function getOptional(pathname, fallback) {
  try {
    const res = await fetch(`${apiBase()}${pathname}`, { next: { revalidate: 3600 } });
    if (!res.ok) return fallback;
    return await res.json();
  } catch {
    return fallback;
  }
}

const paragraphs = (md) =>
  normalizeMarkdown(md || "")
    .split(/\n\s*\n/)
    .map((p) => markdownToText(p))
    .filter(Boolean);

// "ML engineer. M.Sc. Information Technology. Bird photographer." -> its phrases,
// without splitting an abbreviation such as "M.Sc." from the words after it
export function phrases(text) {
  const out = [];
  for (const t of (text || "").split(/\.\s+/)) {
    const prev = out[out.length - 1];
    if (prev && /\.[A-Za-z]{1,4}$/.test(prev)) out[out.length - 1] = `${prev}. ${t}`;
    else out.push(t);
  }
  return out.map((x) => x.replace(/\.$/, "").trim()).filter(Boolean);
}

const isExternal = (href) => /^https?:\/\//.test(href);
const link = (l, h) => ({ l, h, ext: isExternal(h) });

export async function getFieldTripData() {
  const [content, projects, blogs, prints, books] = await Promise.all([
    getContent(),
    getList("/projects"),
    getList("/blogs"),
    getOptional("/field-trip/prints", []),
    getOptional("/books", { updated: null, books: [] }),
  ]);

  const [role = "", ...details] = phrases(content.hero_subtitle);
  const email = content.contact_email;
  const name = content.hero_title || content.brand_name;

  const view = (p) => ({
    id: p.id,
    title: p.title,
    summary: projectSummary(p),
    highlights: (p.highlights || "").split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 3),
    bird: p.field_bird || null,
    links: [
      link("Read the write-up", `/projects/${p.id}`),
      ...(p.project_url ? [link(/github\.com/.test(p.project_url) ? "Code on GitHub" : "Project link", p.project_url)] : []),
    ],
  });
  const shownProjects = projects.filter((p) => p.show_on_cv !== false).map(view);
  // a bird can carry a project that is hidden from the board (e.g. a second write-up)
  const birdProjects = projects.filter((p) => p.field_bird).map((p) => shownProjects.find((s) => s.id === p.id) || view(p));

  const posts = blogs.map((b) => ({
    id: b.id,
    title: (b.title || "").replace(/^Blog\s*#\d+\s*:\s*/i, ""),
    date: shortDate(b.date),
    excerpt: firstSentences(markdownToText(b.content || ""), 220),
  }));

  const printMap = {};
  for (const p of Array.isArray(prints) ? prints : []) {
    if (!p?.bird || printMap[p.bird]) continue;
    printMap[p.bird] = {
      thumb: p.thumb_url || p.display_url || p.image_url,
      display: p.display_url || p.image_url || p.thumb_url,
      caption: [p.title, monthYear(p.created_at)].filter(Boolean).join(" · "),
      id: p.photo_id,
    };
  }

  const bookList = (books?.books || []).map((b) => ({ ...b, finishedLabel: plainDate(b.finished) }));

  return {
    site: {
      name,
      firstName: (name || "").split(" ")[0],
      role,
      details,
      summary: content.cv_summary,
      email,
      github: content.github_url,
      linkedin: content.linkedin_url,
    },
    about: paragraphs(content.about_body),
    contact: paragraphs(content.contact_body),
    projects: shownProjects,
    birdProjects,
    posts,
    prints: printMap,
    books: bookList,
    booksUpdated: books?.updated || null,
  };
}
