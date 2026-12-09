// Recruiter page: everything that matters, as plain server-rendered text, in
// one fast column. No images, no scripts beyond Next's own.
//
// Cached and flushed the same way as the home page (see (site)/page.js).
import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { getContent } from "@/lib/content";
import { getList } from "@/lib/api";
import { normalizeMarkdown } from "@/lib/markdown";
import { projectSummary } from "@/lib/summary";
import { formatDate } from "@/lib/dates";
import styles from "./cv.module.css";

export const revalidate = 3600;

// "ML and applied AI engineer. M.Sc. …" -> "ML and applied AI engineer"
const roleOf = (content) => (content.hero_subtitle || "").split(/\.\s/)[0].replace(/\.$/, "");

export async function generateMetadata() {
  const content = await getContent();
  const title = `${content.brand_name}: ${roleOf(content)}`;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  return {
    title,
    description: content.cv_summary,
    alternates: appUrl ? { canonical: `${appUrl}/cv` } : undefined,
    openGraph: { title, description: content.cv_summary, type: "profile", url: appUrl ? `${appUrl}/cv` : undefined },
  };
}

function ExternalLink({ href, children }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

export default async function CvPage() {
  const [content, projects, blogs] = await Promise.all([getContent(), getList("/projects"), getList("/blogs")]);
  const shown = projects.filter((p) => p.show_on_cv !== false);
  const resumePdf = `${process.env.NEXT_PUBLIC_API_URL}/resume`;
  const email = content.contact_email;

  return (
    <article className={styles.sheet}>
      <header className={styles.head}>
        <h1 className={styles.name}>{content.hero_title || content.brand_name}</h1>
        <p className={styles.role}>{content.hero_subtitle}</p>
        {content.cv_summary && <p className={styles.summary}>{content.cv_summary}</p>}
        <nav aria-label="Contact and links" className={styles.links}>
          <a href={`mailto:${email}`}>{email}</a>
          <Link href="/resume">Résumé</Link>
          <ExternalLink href={resumePdf}>PDF</ExternalLink>
          {content.github_url && <ExternalLink href={content.github_url}>GitHub</ExternalLink>}
          {content.linkedin_url && <ExternalLink href={content.linkedin_url}>LinkedIn</ExternalLink>}
        </nav>
      </header>

      <section aria-labelledby="cv-projects" className={styles.section}>
        <h2 id="cv-projects">{content.projects_heading}</h2>
        {shown.length === 0 ? (
          <p className={styles.empty}>Projects are loading. Try again in a moment.</p>
        ) : (
          <ol className={styles.projects}>
            {shown.map((p) => (
              <li key={p.id} className={styles.project}>
                <h3>
                  <Link href={`/projects/${p.id}`}>{p.title}</Link>
                </h3>
                <p>{projectSummary(p)}</p>
                <p className={styles.meta}>
                  <Link href={`/projects/${p.id}`}>Full write-up</Link>
                  {p.project_url && <ExternalLink href={p.project_url}>Project link</ExternalLink>}
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>

      {blogs.length > 0 && (
        <section aria-labelledby="cv-writing" className={styles.section}>
          <h2 id="cv-writing">Writing</h2>
          <ul className={styles.posts}>
            {blogs.map((b) => (
              <li key={b.id}>
                <Link href={`/blogs/${b.id}`}>{b.title}</Link>
                {b.date && <time dateTime={new Date(b.date).toISOString()}>{formatDate(b.date)}</time>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="cv-about" className={styles.section}>
        <h2 id="cv-about">{content.about_heading}</h2>
        <div className={`markdown-body ${styles.prose}`}>
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{normalizeMarkdown(content.about_body)}</ReactMarkdown>
        </div>
      </section>

      <section aria-labelledby="cv-contact" className={styles.section}>
        <h2 id="cv-contact">{content.contact_heading}</h2>
        <div className={`markdown-body ${styles.prose}`}>
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{normalizeMarkdown(content.contact_body)}</ReactMarkdown>
        </div>
        <p className={styles.email}>
          <a href={`mailto:${email}`}>{email}</a>
        </p>
      </section>

      <footer className={styles.foot}>
        <Link href="/">Visit the full site</Link>
        <span>
          © {new Date().getFullYear()} {content.brand_name}
        </span>
      </footer>
    </article>
  );
}
