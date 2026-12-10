import { Newsreader, IBM_Plex_Sans, IBM_Plex_Mono } from "next/font/google";
import styles from "./cv.module.css";

// The recruiter page has its own type and palette, shared with the upcoming
// birding home page: Newsreader for names and headings, Plex Sans for reading,
// Plex Mono for specimen-label details.
const serif = Newsreader({ subsets: ["latin"], variable: "--cv-serif", weight: ["400", "600"], style: ["normal", "italic"] });
const sans = IBM_Plex_Sans({ subsets: ["latin"], variable: "--cv-sans", weight: ["400", "500", "600"] });
const mono = IBM_Plex_Mono({ subsets: ["latin"], variable: "--cv-mono", weight: ["400", "500"] });

export default function CvLayout({ children }) {
  return <div className={`${serif.variable} ${sans.variable} ${mono.variable} ${styles.page}`}>{children}</div>;
}
