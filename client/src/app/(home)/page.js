// Home page: the field trip (see FieldTrip.js). The original single-page
// portfolio lives at /classic, and the recruiter page at /cv.
//
// Cached for an hour and flushed on demand like the other server-rendered
// pages: the API calls /api/revalidate after admin writes, and
// scripts/publish-books.sh after a Kobo sync.
import FieldTrip from "./FieldTrip";
import { getFieldTripData } from "@/lib/fieldtrip";
import { getContent } from "@/lib/content";
import { canvasFonts } from "./fonts";

export const revalidate = 3600;

export async function generateMetadata() {
  const content = await getContent();
  const role = (content.hero_subtitle || "").split(/\.\s/)[0].replace(/\.$/, "");
  const title = `${content.brand_name}: ${role}`;
  const description = content.cv_summary || content.site_description;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  return {
    title,
    description,
    alternates: appUrl ? { canonical: `${appUrl}/` } : undefined,
    openGraph: { title, description, type: "profile", url: appUrl ? `${appUrl}/` : undefined },
  };
}

export default async function Home() {
  const data = await getFieldTripData();
  return <FieldTrip data={data} fonts={canvasFonts} />;
}
