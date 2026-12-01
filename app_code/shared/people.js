// People in a household. Their ids are used as CSS class names on the board, so they are
// lower-case letters and digits, start with a letter, and are unique in the household.

export const PERSON_ID = /^[a-z][a-z0-9_-]{0,39}$/;

/** A safe, unique person id made from a name ("Åsa Öberg" -> "asaoberg"). */
export function personIdFor(name, taken = []) {
  const base =
    String(name)
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "")
      .slice(0, 16) || "p";
  const start = /^[a-z]/.test(base) ? base : `p${base}`;
  let id = start;
  for (let n = 2; taken.includes(id); n++) id = `${start}${n}`;
  return id;
}
