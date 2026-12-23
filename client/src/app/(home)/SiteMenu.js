"use client";
// The bar across the top of the field trip: name, links to the site's other
// pages, and the sound and text-version controls (the engine wires up those two
// by id). It stays usable over the intro; the engine makes it inert only while
// a full-screen panel is open. Below 960px the links fold into a "Menu" button.
//
// Plain <a> links on purpose: /motorcycles/ is a separate site behind the same
// domain (its own container, routed by the Cloudflare tunnel), so next/link
// would 404 on it, and a full page load also frees the 3D scene.
import { useEffect, useRef, useState } from "react";

const LINKS = [
  ["Projects", "/classic#projects"],
  ["Posts", "/classic#blogs"],
  ["Photos", "/photos"],
  ["Résumé", "/resume"],
  ["Motorcycles", "/motorcycles/"],
  ["Contact", "/classic#contact"],
];

export default function SiteMenu({ site }) {
  const [open, setOpen] = useState(false);
  const nav = useRef(null), button = useRef(null);

  useEffect(() => {
    if (!open) return;
    // Capture phase, so Escape closes the menu before the engine's own Escape
    // handling (cards, binoculars) sees it.
    const key = (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
    };
    const outside = (e) => { if (!nav.current?.contains(e.target)) setOpen(false); };
    document.addEventListener("keydown", key, true);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);

  return (
    <header className="topbar" id="topbar">
      <div className="brand"><b>{site.name}</b><span>{site.role}</span></div>
      <nav ref={nav} aria-label="Site pages">
        <button ref={button} className="chip menubtn" aria-expanded={open} aria-controls="siteLinks" onClick={() => setOpen((v) => !v)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          Menu
        </button>
        <ul id="siteLinks" className={open ? "open" : undefined}>
          {LINKS.map(([label, href]) => <li key={href}><a href={href} onClick={() => setOpen(false)}>{label}</a></li>)}
        </ul>
      </nav>
      <div className="tools">
        <button className="chip" id="soundBtn" aria-pressed="false" aria-label="Sound">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" /><path id="soundWave" d="M16 9l5 6M21 9l-5 6" /></svg>
          <span className="long">Sound</span>
        </button>
        <button className="chip" id="textBtn" aria-label="Text version">Text<span className="long">version</span></button>
      </div>
    </header>
  );
}
