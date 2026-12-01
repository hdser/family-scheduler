// The account button and its sheet: who is signed in, notifications, the widget,
// installing the app, and signing out. (Step 2 folds the board's own appearance
// switch into this, as one profile control.)

import { firebaseConfig, installed } from "./config.js";

let installEvent = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installEvent = e;
});

export function setupAccount(board, ctx) {
  const btn = document.getElementById("fts-account");
  const name = ctx.user?.displayName || ctx.user?.email || "";
  const initial = name.trim()[0];
  if (initial) btn.textContent = initial.toUpperCase();
  else btn.innerHTML = PERSON;
  btn.title = name ? `${name} · settings` : "Settings";
  btn.hidden = false;
  btn.addEventListener("click", () => open(board, ctx));
}

function open(board, ctx) {
  const esc = board.esc;
  const sections = [];
  if (ctx.mode === "demo") {
    sections.push(
      section(
        "Sample board",
        "<p>This is a sample family's board. Try anything: changes stay until you reload, and nothing is sent anywhere.</p>" +
          (firebaseConfig ? '<p><a class="btn primary" href="/">Sign in to start your own</a></p>' : ""),
      ),
    );
  } else {
    const hh = ctx.household;
    sections.push(
      section(
        "Account",
        `<p><b>${esc(ctx.user.displayName || ctx.user.email || "Signed in")}</b><br><span class="note">${esc(ctx.user.email || "")}</span></p>` +
          `<p>Household: <b>${esc(hh.family.name || "")}</b> · ${esc(roleName(hh.role))}${hh.family.sample ? " · sample data" : ""}</p>`,
      ),
    );
    const perm = ctx.pushPermission();
    sections.push(
      section(
        "Notifications",
        perm === "granted"
          ? '<p>Notifications are on for this phone.</p><p><button type="button" class="btn" data-fts="test-push">Send a test notification</button></p>'
          : perm === "unsupported"
            ? "<p>This browser can't show notifications. Use the installed app.</p>"
            : '<p>Get reminders before matches and trainings, and a note when plans change.</p><p><button type="button" class="btn primary" data-fts="enable-push">Turn on notifications</button></p>',
      ),
    );
  }
  sections.push(
    section(
      "Home-screen widget",
      "<p>With the Team Sheet app from Google Play: touch and hold your home screen, choose <b>Widgets</b>, then <b>Team Sheet</b>. It asks you to connect once and then shows what's next.</p>",
    ),
  );
  if (!installed && installEvent) {
    sections.push(section("Install", '<p><button type="button" class="btn" data-fts="install">Add Team Sheet to the home screen</button></p>'));
  }
  if (ctx.mode !== "demo") {
    sections.push(
      section("Sign out", '<p class="note">Removes this household\'s data from this phone.</p><p><button type="button" class="btn" data-fts="sign-out">Sign out</button></p>'),
    );
  }
  board.showDrawer("Settings", `<div class="fts-sheet">${sections.join("")}</div>`);
  const root = document.getElementById("drawerRoot");
  root.querySelectorAll("[data-fts]").forEach((b) => b.addEventListener("click", () => act(b, board, ctx)));
}

async function act(button, board, ctx) {
  const what = button.dataset.fts;
  button.disabled = true;
  try {
    if (what === "enable-push") {
      await ctx.enablePush();
      board.toast("Notifications are on");
      open(board, ctx);
    } else if (what === "test-push") {
      const res = await ctx.sendTestPush();
      board.toast(res.sent ? "Sent. It should arrive in a few seconds." : "No phone to send to. Turn notifications on again.");
    } else if (what === "install") {
      await installEvent.prompt();
      installEvent = null;
      board.closeDrawer();
    } else if (what === "sign-out") {
      await ctx.signOut();
    }
  } catch (e) {
    board.toast(e?.message || "That didn't work. Try again.");
  } finally {
    button.disabled = false;
  }
}

const PERSON =
  '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>';
const section = (title, body) => `<section class="fts-sec"><h3>${title}</h3>${body}</section>`;
const roleName = (r) => ({ owner: "owner", adult: "parent", viewer: "can view" })[r] || r;
