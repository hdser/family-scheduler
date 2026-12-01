// "Needs review": what came in by email that wasn't applied by itself (a cancellation, an
// unclear date or child, a sender the household doesn't trust yet). The status line says how
// many are waiting; the sheet shows each with Apply and Dismiss.

import { collection, onSnapshot } from "firebase/firestore";
import { set as setBanner } from "./banner.js";

let items = [];

export function watchReview(board, ctx) {
  const canEdit = ["owner", "adult"].includes(ctx.household.role);
  if (!canEdit) return;
  onSnapshot(
    collection(ctx.fb.db, "families", ctx.household.fid, "review"),
    (snap) => {
      items = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.at).localeCompare(String(b.at)));
      setBanner({ review: items.length, onReview: items.length ? () => openReview(board, ctx) : null });
      if (document.querySelector("#drawerRoot [data-review-sheet]")) {
        if (items.length) openReview(board, ctx);
        else board.closeDrawer(); // everything handled
      }
    },
    () => {}, // signed out, or no longer a member
  );
}

function describe(board, r) {
  const esc = board.esc;
  if (r.kind !== "item") {
    return `<b>${esc(r.subject || "An email")}</b><span class="note">${esc(r.why || "")}</span>`;
  }
  const it = r.item;
  const op = { add: "Add", update: "Change", cancel: "Cancel" }[it.op] || "Add";
  const target = it.target ? board.S.events.find((e) => e.id === it.target) : null;
  const whoName = it.kid === "both" ? "Family" : nameOf(it.kid);
  const when = [it.date, it.meet ? `meet ${it.meet}` : "", it.start ? `starts ${it.start}` : ""].filter(Boolean).join(" · ");
  return (
    `<b>${esc(op)}: ${esc(target ? target.title : it.title)}</b>` +
    `<span>${esc([whoName, when, it.place].filter(Boolean).join(" · "))}</span>` +
    (it.notes ? `<span class="note">${esc(it.notes)}</span>` : "") +
    `<span class="note">Why it waits: ${esc(r.why || "")}${r.from ? ` · from ${esc(r.from)}` : ""}</span>`
  );
}

let names = {};
const nameOf = (id) => names[id] || id || "";

export function openReview(board, ctx) {
  names = Object.fromEntries((ctx.household.house.people || []).map((p) => [p.id, p.name]));
  const rows = items
    .map(
      (r) =>
        `<li class="fts-review" data-id="${board.esc(r.id)}"><div>${describe(board, r)}</div><div class="fts-actions">` +
        (r.kind === "item" ? '<button type="button" class="btn primary" data-review="apply">Apply</button>' : "") +
        `<button type="button" class="btn" data-review="dismiss">${r.kind === "item" ? "Dismiss" : "OK"}</button></div></li>`,
    )
    .join("");
  board.showDrawer(
    "From email",
    `<div class="fts-sheet" data-review-sheet>${rows ? `<ul class="fts-members">${rows}</ul>` : '<p class="note">Nothing waiting.</p>'}</div>`,
  );
  document.querySelectorAll("#drawerRoot [data-review]").forEach((b) =>
    b.addEventListener("click", async () => {
      const id = b.closest("[data-id]").dataset.id;
      b.disabled = true;
      try {
        if (b.dataset.review === "apply") {
          const { data } = await ctx.fb.call("applyReview")({ id });
          board.toast(data.line || "Done");
        } else {
          await ctx.fb.call("dismissReview")({ id });
        }
      } catch (e) {
        board.toast(e?.message || "That didn't work. Try again.");
        b.disabled = false;
      }
    }),
  );
}
