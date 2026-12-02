// First visit with no household: name it, confirm its time zone, say who's in the family.
// One short screen, so the first event can be added straight after. Notifications and
// inviting the other parent come later, once the board has something on it.

const el = () => document.getElementById("fts-gate");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/**
 * Shows the set-up form. Resolves with {name, timezone, kids: [names], myName}
 * or {sample: true} if the person would rather start from the sample family.
 */
export function askForHousehold(user) {
  const first = String(user.displayName || "").split(" ")[0];
  const last = String(user.displayName || "").split(" ").slice(1).join(" ");
  const detected = Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Stockholm";
  const zones = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [detected];
  if (!zones.includes(detected)) zones.unshift(detected);
  const kids = [];

  return new Promise((resolve) => {
    const g = el();
    g.innerHTML = `
      <form class="fts-gate-card fts-setup" novalidate>
        <span class="fts-mark" aria-hidden="true"><i></i><i></i></span>
        <h1>Set up your family</h1>
        <p>Takes a minute. You can change all of it later in Settings.</p>
        <label class="fts-field">Household name
          <input name="name" required maxlength="60" value="${esc(last ? `The ${last}s` : first ? `${first}'s family` : "")}" placeholder="e.g. The Lindqvists" autocomplete="off">
        </label>
        <label class="fts-field">Time zone
          <select name="timezone">${zones.map((z) => `<option${z === detected ? " selected" : ""}>${esc(z)}</option>`).join("")}</select>
        </label>
        <fieldset class="fts-field">
          <legend>Kids</legend>
          <ul class="fts-kids" aria-live="polite"></ul>
          <div class="fts-row">
            <input name="kid" maxlength="40" placeholder="A child's first name" autocomplete="off" aria-label="Child's first name">
            <button type="button" class="fts-btn fts-btn-2" data-add>Add</button>
          </div>
        </fieldset>
        <label class="fts-field">Your name on the board
          <input name="me" maxlength="40" value="${esc(first)}" placeholder="Your first name" autocomplete="off">
        </label>
        <p class="fts-error" role="alert" hidden></p>
        <button type="submit" class="fts-btn">Create our board</button>
        <p class="fts-small"><a href="#" data-sample>Start with a sample family instead</a> · <a href="/?demo">Look around first (nothing saved)</a></p>
      </form>`;
    g.hidden = false;
    const form = g.querySelector("form");
    const list = g.querySelector(".fts-kids");
    const kidInput = form.elements.kid;
    const error = (msg) => {
      const p = g.querySelector(".fts-error");
      p.textContent = msg;
      p.hidden = !msg;
    };
    const draw = () => {
      list.innerHTML = kids
        .map((k, i) => `<li><span>${esc(k)}</span><button type="button" data-remove="${i}" aria-label="Remove ${esc(k)}">×</button></li>`)
        .join("");
    };
    const addKid = () => {
      const name = kidInput.value.trim();
      if (!name) return false;
      if (kids.length >= 8) return error("Up to 8 kids for now."), false;
      kids.push(name);
      kidInput.value = "";
      error("");
      draw();
      return true;
    };
    g.querySelector("[data-add]").addEventListener("click", () => {
      addKid();
      kidInput.focus();
    });
    kidInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addKid();
      }
    });
    list.addEventListener("click", (e) => {
      const i = e.target.closest("[data-remove]")?.dataset.remove;
      if (i != null) {
        kids.splice(Number(i), 1);
        draw();
      }
    });
    g.querySelector("[data-sample]").addEventListener("click", (e) => {
      e.preventDefault();
      resolve({ sample: true });
    });
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      addKid(); // a name typed but not yet added counts
      const name = form.elements.name.value.trim();
      if (!name) return error("Give your household a name.");
      if (!kids.length) return error("Add at least one child.");
      form.querySelector("[type=submit]").disabled = true;
      resolve({ name, timezone: form.elements.timezone.value, kids: kids.slice(), myName: form.elements.me.value.trim() });
    });
  });
}
