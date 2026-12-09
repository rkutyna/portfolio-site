// Server-side list fetching shared by the server-rendered pages.

// Inside Docker, SSR talks to the API container directly instead of going out
// through Cloudflare and back.
export const apiBase = () =>
  process.env.INTERNAL_API_URL || process.env.NEXT_PUBLIC_API_URL || "http://server:3001/api";

export async function getList(pathname) {
  try {
    const res = await fetch(`${apiBase()}${pathname}`, { next: { revalidate: 3600 } });
    if (!res.ok) throw new Error(`${pathname} responded ${res.status}`);
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  } catch (err) {
    // The builder may not reach the API; prerender empty lists and let the
    // boot-time flush (src/instrumentation.js) replace them.
    if (process.env.NEXT_PHASE === "phase-production-build") {
      console.error(`Failed to load ${pathname} at build time:`, err.message);
      return [];
    }
    // At runtime, fail the render rather than cache an empty list for the
    // next hour: Next.js keeps serving the last good page when a
    // regeneration throws.
    throw err;
  }
}
