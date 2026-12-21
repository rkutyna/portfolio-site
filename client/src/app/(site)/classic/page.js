// Classic home page (/classic). The field-trip scene is the home page now; this
// is the original single-page portfolio, kept reachable from the header and the
// scene.
//
// Rendered on the server so the copy, projects and blog list arrive with the
// HTML instead of appearing after a round of client-side fetches.
//
// Cached for an hour, and flushed on demand: the API server calls
// /api/revalidate after every admin write, so a new post appears on the next
// visit. A short time-based window alone served the pre-publish page to the
// first visits after publishing (stale while revalidating), which made new
// posts look missing. The hour is only a backstop in case that call fails.
import Hero from "@/app/components/Hero";
import About from "@/app/components/About";
import Contact from "@/app/components/Contact";
import LatestPhotos from "@/app/components/LatestPhotos";
import Projects from "@/app/components/Projects";
import Blogs from "@/app/components/Blogs";
import { getContent } from "@/lib/content";
import { getList } from "@/lib/api";

export const revalidate = 3600;

export default async function Home() {
  const [content, projects, blogs] = await Promise.all([
    getContent(),
    getList("/projects"),
    getList("/blogs"),
  ]);

  return (
    <>
      <Hero content={content} />
      <About content={content} />
      <Projects projects={projects} heading={content.projects_heading} />
      <Blogs blogs={blogs} heading={content.blogs_heading} />
      <Contact content={content} />
      <LatestPhotos />
    </>
  );
}
