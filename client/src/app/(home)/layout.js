import { preconnect } from "react-dom";
import { serif, sans, mono, lazyFontClasses } from "./fonts";
import "./fieldtrip.css";

// Book covers (and the page-view log) come from the API's origin, which is
// another host in production (api.rogerkutyna.com). Open that connection while
// the HTML is still parsing rather than when the library first asks for a
// cover. The library loads covers with crossOrigin="anonymous", so the hint
// must be anonymous too or the browser cannot reuse the connection.
function apiOrigin() {
  try {
    const api = new URL(process.env.NEXT_PUBLIC_API_URL);
    const app = process.env.NEXT_PUBLIC_APP_URL && new URL(process.env.NEXT_PUBLIC_APP_URL);
    return app && app.origin === api.origin ? null : api.origin;
  } catch {
    return null;
  }
}

// The home page brings its own type and full-screen layout (no site header or
// footer); everything is scoped under .ft in fieldtrip.css.
export default function HomeLayout({ children }) {
  const origin = apiOrigin();
  if (origin) preconnect(origin, { crossOrigin: "anonymous" });
  return (
    <div className={`${serif.variable} ${sans.variable} ${mono.variable}`}>
      {children}
      {/* declares the non-preloaded faces: Newsreader italic and the book-spine
          fonts the library draws with */}
      <span hidden aria-hidden="true" className={lazyFontClasses} />
    </div>
  );
}
