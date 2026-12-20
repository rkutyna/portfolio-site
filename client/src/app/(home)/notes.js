// The notice board's notes, in one order shared by the server-rendered board
// sheet (FieldTrip.js) and the 3D board (engine): a note's index is its id.
export const BOARD_PROJECTS = 6; // how many project notes fit on the 3D board
export const BOARD_POSTS = 4;
export const SHELF_BOOKS = 16; // how many books fit in the little library

export function noteItems(data) {
  return [
    ...data.projects.map((p) => ({ kind: "project", p })),
    ...data.posts.map((p) => ({ kind: "post", p })),
    { kind: "resume" },
    { kind: "contact" },
  ];
}

// "The State of the Art" by "Iain M. Banks" -> "Iain M. Banks"; series label
export const seriesLabel = (b) =>
  b.series ? `${b.series}${b.series_index ? ` #${Number(b.series_index) % 1 ? b.series_index : Math.round(b.series_index)}` : ""}` : "";
