import { Geist, Geist_Mono } from "next/font/google";
import Header from "@/app/components/Header";
import Footer from "@/app/components/Footer";
import { getContent } from "@/lib/content";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// The classic site: every page except /cv. The route group adds no URL segment.
export default async function SiteLayout({ children }) {
  const content = await getContent();
  return (
    <div
      className={`${geistSans.variable} ${geistMono.variable} text-slate-100 flex flex-col min-h-screen bg-gradient-to-b from-sky-950 via-indigo-950 to-slate-950`}
    >
      <Header brandName={content.brand_name} />
      <main className="flex-grow max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8">{children}</main>
      <Footer content={content} />
    </div>
  );
}
