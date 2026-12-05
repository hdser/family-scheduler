// The screen shown before the board: sign in, setting up, or a problem.

const el = () => document.getElementById("fts-gate");
const MARK = '<span class="fts-mark" aria-hidden="true"><i></i><i></i></span>';

export function showGate({ title, body = "", action = null, busy = false, foot = "" }) {
  const g = el();
  g.innerHTML =
    `<div class="fts-gate-card">${MARK}<h1>${title}</h1>` +
    (body ? `<p>${body}</p>` : "") +
    (busy ? '<div class="fts-spin" aria-label="Loading"></div>' : "") +
    (action ? `<button type="button" class="fts-btn" data-gate>${action.label}</button>` : "") +
    '<p class="fts-error" role="alert" hidden></p>' +
    (foot ? `<p class="fts-foot">${foot}</p>` : "") +
    "</div>";
  g.hidden = false;
  if (action) g.querySelector("[data-gate]").addEventListener("click", action.onClick);
}

export function gateError(message) {
  const p = el().querySelector(".fts-error");
  if (p) {
    p.textContent = message;
    p.hidden = !message;
  }
}

export function hideGate() {
  el().hidden = true;
  el().innerHTML = "";
}

export function showSignIn(onSignIn, message) {
  showGate({
    title: "Team Sheet",
    body: message || "Matches, trainings, school and to-dos for the whole family, on every parent's phone.",
    foot: 'By continuing you agree to the <a href="/terms.html">terms</a>. <a href="/privacy.html">Privacy</a>',
    action: {
      label: "Continue with Google",
      onClick: async (ev) => {
        const button = ev.currentTarget; // gone from the event once we await
        button.disabled = true;
        gateError("");
        try {
          await onSignIn();
        } catch (e) {
          console.error("sign-in", e);
          button.disabled = false;
          if (e?.code !== "auth/popup-closed-by-user" && e?.code !== "auth/cancelled-popup-request") {
            gateError("Couldn't sign in. Check your connection and try again.");
          }
        }
      },
    },
  });
}
