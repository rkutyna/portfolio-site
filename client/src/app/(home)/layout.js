import { serif, sans, mono, spineFontClasses } from "./fonts";
import "./fieldtrip.css";

// The home page brings its own type and full-screen layout (no site header or
// footer); everything is scoped under .ft in fieldtrip.css.
export default function HomeLayout({ children }) {
  return (
    <div className={`${serif.variable} ${sans.variable} ${mono.variable}`}>
      {children}
      {/* declares the book-spine fonts' @font-face rules; the library draws with them */}
      <span hidden aria-hidden="true" className={spineFontClasses} />
    </div>
  );
}
