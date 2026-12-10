"use client";
import { useEffect } from "react";
import Link from "next/link";
import logger from "../utils/logger";

export default function NotFound() {
  useEffect(() => {
    logger.warn("404 - page not found", window.location.pathname);
  }, []);

  return (
    <div className="flex flex-col items-center justify-center h-screen text-slate-100 px-4 text-center">
      <h1 className="text-3xl font-bold mb-4">404 - Page Not Found</h1>
      <p className="text-lg mb-6">The page you are looking for does not exist.</p>
      <Link href="/" className="text-sky-300 underline underline-offset-4">Go to the home page</Link>
    </div>
  );
}
