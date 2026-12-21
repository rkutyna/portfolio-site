// Type for the field-trip home page.
//
// Newsreader, Plex Sans and Plex Mono are the same faces as /cv. The rest are
// stand-ins for the macOS fonts the book spines were designed with (the Kobo
// export names them by key); they are only drawn into canvas textures, so they
// are not preloaded and download when the library first draws.
import {
  Newsreader, IBM_Plex_Sans, IBM_Plex_Mono,
  Oswald, Jost, Nunito_Sans, Anton, Roboto_Slab, Bungee_Inline, Source_Serif_4, Cabin,
} from "next/font/google";

// Newsreader's italic is a second call so that it is not preloaded: only the
// Latin names on bird cards use it, and preloading it put 64 KB on every first
// visit's critical path. Next 15 keeps Google's family name, so both calls
// declare faces of the one family "Newsreader" (the same @font-face rules
// Google serves) and text renders exactly as with a single call. FieldTrip.js
// fetches the italic once the page has loaded, before any card can open.
export const serif = Newsreader({ subsets: ["latin"], variable: "--ft-serif", weight: ["400", "600"], style: ["normal"] });
const serifItalic = Newsreader({ subsets: ["latin"], preload: false, weight: ["400", "600"], style: ["italic"] });
export const sans = IBM_Plex_Sans({ subsets: ["latin"], variable: "--ft-sans", weight: ["400", "500", "600"] });
export const mono = IBM_Plex_Mono({ subsets: ["latin"], variable: "--ft-mono", weight: ["400", "500"] });

const din = Oswald({ subsets: ["latin"], preload: false, weight: ["500", "600"] });
const futura = Jost({ subsets: ["latin"], preload: false, weight: ["500", "600"] });
const avenir = Nunito_Sans({ subsets: ["latin"], preload: false, weight: ["600", "800"] });
const impact = Anton({ subsets: ["latin"], preload: false, weight: "400" });
const rockwell = Roboto_Slab({ subsets: ["latin"], preload: false, weight: ["600", "700"] });
const phosphate = Bungee_Inline({ subsets: ["latin"], preload: false, weight: "400" });
const charter = Source_Serif_4({ subsets: ["latin"], preload: false, weight: ["600"] });
const gill = Cabin({ subsets: ["latin"], preload: false, weight: ["600"] });

// font-family strings for canvas drawing (next/font renames the families)
export const canvasFonts = {
  serif: serif.style.fontFamily,
  sans: sans.style.fontFamily,
  mono: mono.style.fontFamily,
  spine: {
    din: din.style.fontFamily, futura: futura.style.fontFamily, avenir: avenir.style.fontFamily,
    impact: impact.style.fontFamily, rockwell: rockwell.style.fontFamily, phosphate: phosphate.style.fontFamily,
    charter: charter.style.fontFamily, gill: gill.style.fontFamily,
  },
};
// the italic's and the spine fonts' @font-face rules only exist where their
// classes are used (layout.js puts them on a hidden span)
export const lazyFontClasses = [serifItalic, din, futura, avenir, impact, rockwell, phosphate, charter, gill].map((f) => f.className).join(" ");
