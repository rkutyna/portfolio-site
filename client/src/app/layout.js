import "./globals.css";
import LoggerInit from "./components/LoggerInit";
// Ensure logger runs in browser bundle and exposes window.logger
import "../utils/logger";
import { getContent } from "../lib/content";

// The root layout is deliberately bare: the classic pages get their header,
// footer and dark theme from (site)/layout.js, while /cv brings its own look.

// Title and description are admin-editable, so metadata is generated per
// request rather than being a static export.
export async function generateMetadata() {
  const content = await getContent();
  return {
    title: content.site_title,
    description: content.site_description,
  };
}

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className="antialiased bg-slate-950">
        {/* Initialize client-side logger */}
        <LoggerInit />
        {children}
      </body>
    </html>
  );
}
