"use client";
// The field-trip home page: a first-person salt marsh where visitors photograph
// birds to read about Roger's work, with a notice board of projects and posts
// and a little free library of recently finished books.
//
// Everything readable is rendered here, on the server, so it arrives with the
// HTML: the intro, the board sheet, the bookshelf and the full text version.
// The 3D scene and all the interactive behaviour (cards, life list, focus
// handling) are started by the engine after hydration and drive this markup
// directly; React never re-renders it, so the two don't fight.
import { useEffect, useRef } from "react";
import { noteItems, seriesLabel } from "./notes";

const ext = { target: "_blank", rel: "noopener noreferrer" };
const A = ({ l }) => (l.ext ? <a href={l.h} {...ext}>{l.l} →</a> : <a href={l.h}>{l.l} →</a>);
const tilt = (i) => ["-1.2deg", ".8deg", ".5deg", "-.7deg", "1deg", "-.4deg"][i % 6];

export default function FieldTrip({ data, fonts }) {
  const root = useRef(null);
  const { site } = data;
  const notes = noteItems(data);

  useEffect(() => {
    let stop = null, cancelled = false;
    import("./engine/main").then(({ start }) => {
      if (cancelled) return;
      stop = start(root.current, data, fonts);
    });
    return () => { cancelled = true; stop?.(); };
    // the page is static for its lifetime; data and fonts never change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Newsreader italic (the Latin names on bird cards) is not preloaded, so it
  // stays off the first paint's critical path (fonts.js). Fetch it as soon as
  // the page has loaded, well before a visitor can photograph a bird.
  useEffect(() => {
    const warm = () => { document.fonts?.load(`italic 400 16px ${fonts.serif}`).catch(() => {}); };
    if (document.readyState === "complete") warm();
    else window.addEventListener("load", warm, { once: true });
    return () => window.removeEventListener("load", warm);
    // fonts never change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const note = (n, i) => {
    const idx = notes.indexOf(n);
    if (n.kind === "project")
      return (
        <button key={idx} className="note" data-note={idx} style={{ "--r": tilt(i) }}>
          <span className="k">Project</span><b>{n.p.title}</b><span className="s">{n.p.summary}</span>
          <span className="go" aria-hidden="true">Read more →</span>
        </button>
      );
    if (n.kind === "post")
      return (
        <button key={idx} className="note" data-note={idx} style={{ "--r": tilt(i + 2), "--nc": "#f6ecc4" }}>
          <span className="k">{n.p.date}</span><b>{n.p.title}</b><span className="go" aria-hidden="true">Read →</span>
        </button>
      );
    if (n.kind === "resume")
      return (
        <button key={idx} className="note" data-note={idx} style={{ "--r": "-.8deg", "--nc": "#dfe9f1" }}>
          <span className="k">Résumé</span><b>{site.name}</b><span className="s">{[site.role, ...site.details.slice(0, 1)].join(" · ")}</span>
          <span className="go" aria-hidden="true">Open →</span>
        </button>
      );
    return (
      <button key={idx} className="note" data-note={idx} style={{ "--r": ".9deg", "--nc": "#e1ecd9" }}>
        <span className="k">Contact</span><b>Let&apos;s talk</b><span className="s">{site.email}</span>
        <span className="go" aria-hidden="true">Open →</span>
      </button>
    );
  };
  const group = (label, items) =>
    items.length ? (
      <>
        <h3 className="tape">{label}</h3>
        <div className="notes">{items.map(note)}</div>
      </>
    ) : null;

  return (
    <div className="ft" ref={root}>
      <div id="stage" tabIndex={0} role="application" aria-roledescription="3D scene"
        aria-label="Marsh viewfinder. Arrow keys look around, N finds the next bird, Enter takes a photo, B raises binoculars, P opens the notice board of projects, writing and books, T opens the text version." />
      <svg id="binos" aria-hidden="true">
        <defs>
          <mask id="bm"><rect id="bmr" fill="#fff" /><circle id="bc1" fill="#000" filter="url(#bblur)" /><circle id="bc2" fill="#000" filter="url(#bblur)" /></mask>
          <filter id="bblur" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="16" /></filter>
        </defs>
        <rect id="bdark" fill="#050807" mask="url(#bm)" />
      </svg>
      <div id="flash" />
      <div id="marker" /><div id="arrow" />

      <div className="hud tl"><div className="brand"><b>{site.name}</b><span>{site.role}</span></div></div>
      <div className="hud tr">
        <button className="chip" id="soundBtn" aria-pressed="false" aria-label="Sound">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" /><path id="soundWave" d="M16 9l5 6M21 9l-5 6" /></svg>
          <span className="long">Sound</span>
        </button>
        <button className="chip" id="textBtn">Text version</button>
      </div>
      <div className="hud bl">
        <button className="chip" id="listBtn">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z" /><path d="M5 17a3 3 0 0 1 3-3h11" /></svg>
          <span><span className="long">Life list </span><b id="count">0</b>/7</span>
        </button>
        <button className="chip" id="boardBtn">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="5" width="18" height="13" rx="1" /><path d="M8 18v3M16 18v3M7 9h4M7 12h6M15 9h2" /></svg>
          <span className="long">Notice board</span><span className="short">Board</span>
        </button>
      </div>
      <div className="hud br">
        <button className="chip" id="hintBtn">Hint</button>
        <button className="chip" id="binoBtn" aria-pressed="false" aria-label="Binoculars">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="7" cy="15" r="4" /><circle cx="17" cy="15" r="4" /><path d="M5 11l2-6h3l1 6M19 11l-2-6h-3l-1 6M11 14h2" /></svg>
          <span className="long">Binoculars</span>
        </button>
      </div>
      <div id="tip" role="status" aria-live="polite" />

      <div id="intro" role="dialog" aria-modal="true" aria-labelledby="introTitle">
        <div className="introcard">
          <h1 id="introTitle">{site.name}</h1>
          <p className="role">{[site.role, ...site.details].join(" · ")}</p>
          <p className="pitch" id="pitch">
            Seven birds are hiding around this marsh. Photograph them with my binoculars and camera; each one carries part of my story. My projects, writing and recent reading are on the boardwalk beside you.
          </p>
          <div className="btns">
            <button className="btn primary" id="goBtn" disabled>Loading the marsh…</button>
            <button className="btn" id="introText">Text version</button>
          </div>
          <div className="links">
            <a href="/resume">Résumé</a>
            {site.github && <a href={site.github} {...ext}>GitHub</a>}
            {site.linkedin && <a href={site.linkedin} {...ext}>LinkedIn</a>}
            <a href={`mailto:${site.email}`}>{site.email}</a>
            <a href="/classic">Classic site</a>
          </div>
          <div className="proto" id="howto">Drag to look, right-click or B for binoculars, click a bird to photograph it. Keys: arrows look, N next bird, Enter photo, P notice board, T text version.</div>
        </div>
      </div>

      <aside id="card" aria-labelledby="cardTitle" tabIndex={-1} inert />

      <div id="journal" role="dialog" aria-modal="true" aria-labelledby="jTitle">
        <div className="jbook">
          <button className="panelclose" data-close="journal" aria-label="Close life list">×</button>
          <h2 id="jTitle">Life list</h2>
          <p className="sub">Every bird here is a species I have photographed. Each one carries part of my portfolio.</p>
          <div className="slots" id="slots" />
          <div className="finale" id="finale">
            <p><b>Life list complete.</b> Thanks for walking the marsh. Everything is also on one page, and I would love to hear from you.</p>
            <div className="btns">
              <a className="btn primary" href={`mailto:${site.email}`}>Email me</a>
              <a className="btn" href="/resume">Résumé</a>
              {site.github && <a className="btn" href={site.github} {...ext}>GitHub</a>}
              <button className="btn" data-textv>Text version</button>
            </div>
            <button className="linkbtn" id="resetList">Reset life list</button>
          </div>
        </div>
      </div>

      <div id="boardv" role="dialog" aria-modal="true" aria-labelledby="bTitle">
        <div className="corkboard">
          <button className="panelclose" data-close="boardv" aria-label="Close notice board">×</button>
          <h2 id="bTitle">Projects, writing &amp; reading</h2>
          <p className="sub">Pinned to the notice board beside the boardwalk. Pick a note to read it.</p>
          {group("Projects", notes.filter((n) => n.kind === "project"))}
          {group("Writing", notes.filter((n) => n.kind === "post"))}
          {data.books.length > 0 && (
            <>
              <h3 className="tape" id="booksTape">Recently read · little free library</h3>
              <div className="bookgrid">
                {data.books.map((b, i) => (
                  <button key={b.id} className="booknote" data-book={i} style={{ "--r": tilt(i + 1) }}>
                    {b.cover_url
                      ? <img className="cov" src={b.cover_url} alt="" loading="lazy" />
                      : <span className="cov" aria-hidden="true" style={{ "--sb": b.spine?.bg, "--si": b.spine?.ink }}>{b.title}</span>}
                    <b>{b.title}</b>
                    <small>{b.author}{b.finishedLabel ? ` · finished ${b.finishedLabel}` : ""}</small>
                  </button>
                ))}
              </div>
            </>
          )}
          {group("Résumé · contact", notes.filter((n) => n.kind === "resume" || n.kind === "contact"))}
        </div>
      </div>

      <div id="textv" role="dialog" aria-modal="true" aria-label="Text version">
        <article className="cv" id="cv">
          <button className="panelclose" data-close="textv" aria-label="Close text version">×</button>
          <h1>{site.name}</h1>
          <p className="role">{[site.role, ...site.details.slice(0, 1)].join(" · ")}</p>
          {site.summary && <p>{site.summary}</p>}
          <p className="cvl">
            <a href="/resume">Résumé</a>
            {site.github && <a href={site.github} {...ext}>GitHub</a>}
            {site.linkedin && <a href={site.linkedin} {...ext}>LinkedIn</a>}
            <a href={`mailto:${site.email}`}>{site.email}</a>
            <a href="/cv">Open as a page</a>
          </p>
          <h2>Projects</h2>
          {data.projects.map((p) => (
            <div key={p.id}>
              <h3>{p.title}</h3>
              <p>{p.summary}</p>
              {p.highlights.length > 0 && <ul className="hl">{p.highlights.map((h) => <li key={h}>{h}</li>)}</ul>}
              <p className="cvl">{p.links.map((l) => <A key={l.h} l={l} />)}</p>
            </div>
          ))}
          <h2>Writing</h2>
          <ul className="posts">
            {data.posts.map((p) => (
              <li key={p.id}><a href={`/blogs/${p.id}`}>{p.title}</a> <span className="date">{p.date}</span></li>
            ))}
          </ul>
          <h2>About</h2>
          {data.about.map((t, i) => <p key={i}>{t}</p>)}
          {data.books.length > 0 && (
            <>
              <h2>Recently read</h2>
              <ul className="books">
                {data.books.map((b) => (
                  <li key={b.id}><i>{b.title}</i>, {b.author}{seriesLabel(b) ? ` (${seriesLabel(b)})` : ""}</li>
                ))}
              </ul>
            </>
          )}
          <h2>Contact</h2>
          {data.contact.map((t, i) => <p key={i}>{t}</p>)}
          <p><a href={`mailto:${site.email}`}>{site.email}</a></p>
          <p className="cvnote">The same page without the marsh: <a href="/cv">/cv</a>. The original site: <a href="/classic">/classic</a>.</p>
        </article>
      </div>
    </div>
  );
}
