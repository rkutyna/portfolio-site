// The seven field-trip birds (mirrors FIELD_BIRDS in server/fieldTrip.js).
// Each bird carries at most one project and has at most one print (photo);
// the API moves a bird off its previous project or photo when it is reassigned.
export const FIELD_BIRDS = [
  { key: "rwbl", name: "Red-winged Blackbird" },
  { key: "baea", name: "Bald Eagle" },
  { key: "hard", name: "Harlequin Duck" },
  { key: "amro", name: "American Robin" },
  { key: "nomo", name: "Northern Mockingbird" },
  { key: "sosp", name: "Song Sparrow" },
  { key: "cago", name: "Canada Goose" },
];

// Only these four carry projects (mirrors PROJECT_BIRDS in server/fieldTrip.js);
// the blackbird, sparrow and geese show About, Contact and Writing.
export const PROJECT_BIRDS = FIELD_BIRDS.filter((b) => ["baea", "hard", "amro", "nomo"].includes(b.key));

export const birdName = (key) => FIELD_BIRDS.find((b) => b.key === key)?.name || null;
