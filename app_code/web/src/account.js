// The account button and its sheet: the household (name, time zone, people), who can see
// it and invitations, notifications, the widget, installing the app, your data (download,
// delete), and signing out.

import { firebaseConfig, installed } from "./config.js";

let installEvent = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installEvent = e;
});

const ROLE = { owner: "owner", adult: "parent", viewer: "can view" };

/** What the board shows on its account button (an initial, or a person icon). */
export function accountLabel(user) {
  const initial = String(user?.displayName || user?.email || "").trim()[0];
  return { initial: initial ? initial.toUpperCase() : "" };
}

/** Returns the function that opens the settings sheet (the board's account button calls it). */
export function setupAccount(board, ctx) {
  return () => open(board, ctx);
}

const canEdit = (ctx) => ["owner", "adult"].includes(ctx.household?.role);
const section = (title, body) => `<section class="fts-sec"><h3>${title}</h3>${body}</section>`;

async function open(board, ctx) {
  const esc = board.esc;
  const parts = [];
  if (ctx.mode === "demo") {
    parts.push(
      section(
        "Sample board",
        (ctx.native
          ? "<p>This is a sample family's board. Try anything: your changes stay on this phone, and nothing is sent anywhere.</p><p><button type=\"button\" class=\"btn\" data-fts=\"reset-demo\">Start over with the sample family</button></p>"
          : "<p>This is a sample family's board. Try anything: changes stay until you reload, and nothing is sent anywhere.</p>") +
          (firebaseConfig ? '<p><a class="btn primary" href="/">Sign in to start your own</a></p>' : ""),
      ),
    );
  } else {
    const hh = ctx.household;
    const edit = canEdit(ctx);
    parts.push(
      section(
        "Account",
        `<p><b>${esc(ctx.user.displayName || ctx.user.email || "Signed in")}</b><br><span class="note">${esc(ctx.user.email || "")}</span></p>`,
      ),
    );
    parts.push(
      section(
        "Household",
        edit
          ? `<label class="fts-field">Name<input data-f="name" maxlength="60" value="${esc(hh.house.name || "")}"></label>` +
              `<label class="fts-field">Time zone<select data-f="timezone">${zoneOptions(hh.house.timezone)}</select></label>` +
              '<p><button type="button" class="btn" data-fts="save-household">Save</button></p>'
          : `<p><b>${esc(hh.house.name || "")}</b> · ${esc(hh.house.timezone || "")}</p>`,
      ),
    );
    parts.push(section("People on the board", peopleHtml(board, ctx)));
    parts.push(section("Who can see it", '<div data-members><p class="note">Loading…</p></div>' + (edit ? inviteHtml() : "")));
    if (edit) parts.push(section("Email", emailHtml(board, ctx)));
    if (edit) parts.push(section("Calendar apps", feedsHtml(board, ctx)));
    parts.push(notificationsHtml(ctx));
  }
  parts.push(section("Appearance", `<p>${board.themeSeg()}</p>`));
  parts.push(
    section(
      "Home-screen widget",
      "<p>With the Team Sheet app from Google Play: touch and hold your home screen, choose <b>Widgets</b>, then <b>Team Sheet</b>. It asks you to connect once and then shows what's next.</p>",
    ),
  );
  if (!installed && installEvent) {
    parts.push(section("Install", '<p><button type="button" class="btn" data-fts="install">Add Team Sheet to the home screen</button></p>'));
  }
  if (ctx.mode !== "demo") {
    parts.push(section("Your data", dataHtml(ctx)));
    parts.push(
      section("Sign out", '<p class="note">Removes this household\'s data from this phone.</p><p><button type="button" class="btn" data-fts="sign-out">Sign out</button></p>'),
    );
  } else {
    parts.push(section("About", LEGAL));
  }
  board.showDrawer("Settings", `<div class="fts-sheet">${parts.join("")}</div>`);
  wire(board, ctx);
  if (ctx.mode !== "demo") {
    loadMembers(board, ctx);
    if (canEdit(ctx)) {
      loadFeeds(board, ctx);
      loadGmailConfirm(board, ctx);
    }
  }
}

const LEGAL = '<p class="note"><a href="/privacy.html" target="_blank" rel="noopener">Privacy</a> · <a href="/terms.html" target="_blank" rel="noopener">Terms</a></p>';

function dataHtml(ctx) {
  const owner = ctx.household?.role === "owner";
  return (
    (canEdit(ctx)
      ? "<p>Download everything kept about this household: the board, its people, who can see it, and what came in by email.</p>" +
        '<p><button type="button" class="btn" data-fts="export">Download everything</button></p>'
      : "") +
    '<div class="fts-actions">' +
    (owner ? '<button type="button" class="btn danger" data-fts="delete-household">Delete the household</button>' : "") +
    '<button type="button" class="btn danger" data-fts="delete-account">Delete my account</button></div>' +
    '<div data-danger hidden></div>' +
    LEGAL
  );
}

/** The confirmation under "Your data", with its own buttons. */
function showDanger(root, html, board, ctx) {
  const box = root.querySelector("[data-danger]");
  box.innerHTML = html;
  box.hidden = false;
  box.querySelectorAll("[data-fts]").forEach((b) => b.addEventListener("click", () => act(b, board, ctx)));
  box.querySelector("input, button")?.focus();
}

function downloadJson(filename, value) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function emailHtml(board, ctx) {
  const esc = board.esc;
  const address = ctx.household.house.forwardAddress;
  const trusted = (ctx.household.family?.trustedSenders || []).join(", ");
  return (
    (address
      ? `<p>Forward club, school and party emails to your household's own address. Clear ones from people you trust go straight on the board; the rest wait for you under “From email”.</p><p class="fts-link" data-forward>${esc(address)}</p>` +
        `<div class="fts-actions"><button type="button" class="btn" data-copy="${esc(address)}">Copy</button><button type="button" class="btn" data-fts="rotate-inbox">New address</button></div>`
      : '<p>Get a private address to forward club, school and party emails to. Team Sheet reads them and puts them on the board.</p><div class="fts-actions"><button type="button" class="btn primary" data-fts="rotate-inbox">Get an address</button></div>') +
    '<div data-gmail></div>' +
    `<label class="fts-field">Trusted senders<input data-trusted value="${esc(trusted)}" placeholder="coach@club.se, @club.se"></label>` +
    '<p class="note">Email from these (and from the parents here) is added by itself when it\'s clear. Separate with commas; "@club.se" trusts everyone at that club.</p>' +
    '<p><button type="button" class="btn" data-fts="save-trusted">Save trusted senders</button></p>' +
    '<p class="note">To forward automatically from Gmail: on a computer, open Gmail → Settings → Forwarding and POP/IMAP → Add a forwarding address, and paste the address above. Gmail sends a confirmation here first (it appears in this section). Then make a filter for your club\'s sender with “Forward it to” this address.</p>'
  );
}

async function loadGmailConfirm(board, ctx) {
  const box = document.querySelector("#drawerRoot [data-gmail]");
  if (!box) return;
  try {
    const { doc, getDoc } = await import("firebase/firestore");
    const g = (await getDoc(doc(ctx.fb.db, "families", ctx.household.fid, "meta", "intake"))).get("gmailConfirm");
    if (!g) return;
    box.innerHTML =
      `<div class="alert"><div><b>Gmail asks you to confirm forwarding.</b> ` +
      (g.code ? `Code: <span class="mono">${board.esc(g.code)}</span>. ` : "") +
      (g.link ? `<a href="${board.esc(g.link)}" target="_blank" rel="noopener">Confirm in Gmail</a>` : "") +
      "</div></div>";
  } catch {}
}

function feedsHtml(board, ctx) {
  const adults = (ctx.household.house.people || []).filter((p) => p.kind === "adult");
  return (
    "<p>Show the family's plans in Google Calendar or your phone's calendar. It updates by itself every few hours; reminders still come from Team Sheet.</p>" +
    '<div data-feeds><p class="note">Loading…</p></div>' +
    '<div class="fts-actions"><button type="button" class="btn" data-fts="feed" data-kind="family">Add the family calendar</button>' +
    adults.map((a) => `<button type="button" class="btn" data-fts="feed" data-kind="work" data-person="${board.esc(a.id)}">Add ${board.esc(a.name)}'s work calendar</button>`).join("") +
    "</div>" +
    '<div data-feed-link hidden></div>'
  );
}

async function loadFeeds(board, ctx) {
  const box = document.querySelector("#drawerRoot [data-feeds]");
  if (!box) return;
  try {
    const { collection, getDocs } = await import("firebase/firestore");
    const snap = await getDocs(collection(ctx.fb.db, "families", ctx.household.fid, "feeds"));
    box.innerHTML = snap.empty
      ? ""
      : '<ul class="fts-members">' +
        snap.docs
          .map((d) => `<li><b>${board.esc(d.data().label || "Calendar")}</b> <span class="note">shared</span> <button type="button" class="btn sm" data-fts="stop-feed" data-id="${d.id}">Stop sharing</button></li>`)
          .join("") +
        "</ul>";
    box.querySelectorAll("[data-fts]").forEach((b) => b.addEventListener("click", () => act(b, board, ctx)));
  } catch {
    box.innerHTML = "";
  }
}

/** After the first event: reminders, then the other parent. Shown once, in context. */
export function offerNextSteps(board, ctx) {
  const parts = [];
  if (ctx.pushPermission() === "default") {
    parts.push(section("Reminders", "<p>Get a reminder the evening before and an hour before, and a note when plans change.</p><p><button type=\"button\" class=\"btn primary\" data-fts=\"enable-push\">Turn on reminders</button></p>"));
  }
  parts.push(section("The other parent", "<p>Send them a link to join; they'll see and change the same board.</p>" + inviteHtml()));
  board.showDrawer("It's on the board", `<div class="fts-sheet">${parts.join("")}<p><button type="button" class="btn" data-act="close">Not now</button></p></div>`);
  wire(board, ctx);
}

function notificationsHtml(ctx) {
  const perm = ctx.pushPermission();
  const n = ctx.notify || {};
  const viewer = ctx.household?.role === "viewer";
  const on = (k) => (viewer ? n[k] === true : n[k] !== false);
  const prefs =
    `<label class="check"><input type="checkbox" data-notify="reminders"${on("reminders") ? " checked" : ""}>Reminders: the evening before and an hour before</label>` +
    `<label class="check"><input type="checkbox" data-notify="changes"${on("changes") ? " checked" : ""}>When plans change or are cancelled (quiet 21:00–07:00 unless it's today)</label>`;
  return section(
    "Notifications",
    perm === "granted"
      ? '<p>Notifications are on for this phone.</p>' + prefs + '<p><button type="button" class="btn" data-fts="test-push">Send a test notification</button></p>'
      : perm === "unsupported"
        ? "<p>This browser can't show notifications. Use the installed app.</p>"
        : '<p>Get reminders before matches and trainings, and a note when plans change.</p><p><button type="button" class="btn primary" data-fts="enable-push">Turn on notifications</button></p>',
  );
}

function inviteHtml() {
  return (
    '<div class="fts-actions"><button type="button" class="btn" data-fts="invite" data-role="adult">Invite a parent</button>' +
    '<button type="button" class="btn" data-fts="invite" data-role="viewer">Invite someone to view</button></div>' +
    '<p class="note">A link works once, for 7 days. Parents can change the board; viewers (grandparents, a nanny) can only see it.</p>' +
    '<p class="fts-link" data-invite-link hidden></p>'
  );
}

function peopleHtml(board, ctx) {
  const esc = board.esc;
  const people = ctx.household.house.people || [];
  const rows = people
    .map(
      (p) =>
        `<li data-pid="${esc(p.id)}"><input data-name maxlength="40" value="${esc(p.name)}" aria-label="Name"${canEdit(ctx) ? "" : " disabled"}>` +
        `<span class="note">${p.kind === "kid" ? "child" : "adult"}</span>` +
        (canEdit(ctx) ? `<button type="button" class="fts-x" data-fts="remove-person" aria-label="Remove ${esc(p.name)}">×</button>` : "") +
        "</li>",
    )
    .join("");
  if (!canEdit(ctx)) return `<ul class="fts-people">${rows}</ul>`;
  return (
    `<ul class="fts-people">${rows}</ul>` +
    '<div class="fts-row"><input data-new-name maxlength="40" placeholder="Name" aria-label="New person\'s name">' +
    '<select data-new-kind aria-label="Child or adult"><option value="kid">Child</option><option value="adult">Adult</option></select>' +
    '<button type="button" class="btn" data-fts="add-person">Add</button></div>' +
    '<p><button type="button" class="btn" data-fts="save-people">Save names</button></p>'
  );
}

function zoneOptions(current) {
  const zones = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  if (current && !zones.includes(current)) zones.unshift(current);
  return zones.map((z) => `<option${z === current ? " selected" : ""}>${z}</option>`).join("");
}

async function loadMembers(board, ctx) {
  const box = document.querySelector("#drawerRoot [data-members]");
  if (!box) return;
  try {
    const { collection, getDocs } = await import("firebase/firestore");
    const snap = await getDocs(collection(ctx.fb.db, "families", ctx.household.fid, "members"));
    box.innerHTML =
      '<ul class="fts-members">' +
      snap.docs
        .map((d) => {
          const m = d.data();
          const you = d.id === ctx.user.uid ? " (you)" : "";
          return `<li><b>${board.esc(m.name || m.email || "Someone")}${you}</b> <span class="note">${board.esc(ROLE[m.role] || m.role)}</span></li>`;
        })
        .join("") +
      "</ul>";
  } catch {
    box.innerHTML = '<p class="note">Couldn\'t load this right now.</p>';
  }
}

function wire(board, ctx) {
  document.querySelectorAll("#drawerRoot [data-fts]").forEach((b) => b.addEventListener("click", () => act(b, board, ctx)));
  document.querySelectorAll("#drawerRoot [data-notify]").forEach((c) =>
    c.addEventListener("change", async () => {
      ctx.notify = { ...(ctx.notify || {}), [c.dataset.notify]: c.checked };
      try {
        const { doc, setDoc } = await import("firebase/firestore");
        await setDoc(doc(ctx.fb.db, "users", ctx.user.uid), { notify: ctx.notify }, { merge: true });
        board.toast("Saved");
      } catch {
        board.toast("Couldn't save that.");
      }
    }),
  );
}

async function act(button, board, ctx) {
  const what = button.dataset.fts;
  const root = document.getElementById("drawerRoot");
  button.disabled = true;
  try {
    if (what === "enable-push") {
      await ctx.enablePush();
      board.toast("Notifications are on");
      board.closeDrawer();
    } else if (what === "test-push") {
      const res = await ctx.sendTestPush();
      board.toast(res.sent ? "Sent. It should arrive in a few seconds." : "No phone to send to. Turn notifications on again.");
    } else if (what === "install") {
      await installEvent.prompt();
      installEvent = null;
      board.closeDrawer();
    } else if (what === "sign-out") {
      await ctx.signOut();
    } else if (what === "export") {
      const { data } = await ctx.fb.call("exportHousehold")({});
      const slug = String(ctx.household.house.name || "household").toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "household";
      downloadJson(`team-sheet-${slug}-${data.exportedAt.slice(0, 10)}.json`, data);
      board.toast("Downloaded");
    } else if (what === "delete-household") {
      const name = ctx.household.house.name || "";
      showDanger(
        root,
        `<div class="alert"><div><b>This deletes ${board.esc(name)} for everyone</b>: the board, its people, the email address and calendar links. It can't be undone. Download everything first if you might want it.</div></div>` +
          `<label class="fts-field">Type the household's name to confirm<input data-confirm-name autocomplete="off" placeholder="${board.esc(name)}"></label>` +
          '<div class="fts-actions"><button type="button" class="btn danger" data-fts="delete-household-now">Delete for everyone</button><button type="button" class="btn" data-fts="cancel-danger">Cancel</button></div>',
        board,
        ctx,
      );
    } else if (what === "delete-household-now") {
      const confirm = root.querySelector("[data-confirm-name]").value;
      await ctx.fb.call("deleteHousehold")({ confirm });
      board.toast("The household is deleted");
      setTimeout(() => ctx.forget(), 800);
    } else if (what === "delete-account") {
      const { data } = await ctx.fb.call("deleteAccount")({});
      const says = {
        leave: (h) => `You leave ${board.esc(h.name)}; its board stays for the others.`,
        "hand-over": (h) => `${board.esc(h.name)} passes to ${board.esc(h.toName)}, who becomes its owner.`,
        delete: (h) => `${board.esc(h.name)} is deleted with everything on it, as no other parent can take it over.`,
      };
      showDanger(
        root,
        `<div class="alert"><div><b>Delete your account?</b> Your sign-in, phones and notification settings are removed. It can't be undone.` +
          (data.households.length ? `<ul>${data.households.map((h) => `<li>${(says[h.action] || (() => ""))(h)}</li>`).join("")}</ul>` : "") +
          "</div></div>" +
          '<div class="fts-actions"><button type="button" class="btn danger" data-fts="delete-account-now">Delete my account</button><button type="button" class="btn" data-fts="cancel-danger">Cancel</button></div>',
        board,
        ctx,
      );
    } else if (what === "delete-account-now") {
      await ctx.fb.call("deleteAccount")({ confirm: true });
      board.toast("Your account is deleted");
      setTimeout(() => ctx.signOut(), 800);
    } else if (what === "cancel-danger") {
      const box = root.querySelector("[data-danger]");
      box.hidden = true;
      box.innerHTML = "";
    } else if (what === "reset-demo") {
      ctx.resetDemo();
    } else if (what === "rotate-inbox") {
      if (ctx.household.house.forwardAddress && button.dataset.confirm !== "1") {
        button.dataset.confirm = "1";
        button.textContent = "The old address stops working. Tap again";
        return;
      }
      const { data } = await ctx.fb.call("rotateInbox")({});
      ctx.household.house.forwardAddress = data.address;
      reloadWith(board, "Your address is ready");
    } else if (what === "save-trusted") {
      const list = root.querySelector("[data-trusted]").value.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
      const { doc, updateDoc } = await import("firebase/firestore");
      await updateDoc(doc(ctx.fb.db, "families", ctx.household.fid), { trustedSenders: list });
      ctx.household.family.trustedSenders = list;
      board.toast("Saved");
    } else if (what === "feed") {
      const { data } = await ctx.fb.call("createFeed")({ kind: button.dataset.kind, personId: button.dataset.person || null });
      const url = data.url.startsWith("http") ? data.url : `${location.origin}${data.url}`;
      const webcal = url.replace(/^https?:/, "webcal:");
      const box = root.querySelector("[data-feed-link]");
      box.innerHTML =
        `<p><b>${board.esc(data.label)}</b>: keep this link private; anyone with it can see the calendar.</p>` +
        `<p class="fts-link">${board.esc(url)}</p>` +
        '<div class="fts-actions">' +
        `<a class="btn primary" href="https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}" target="_blank" rel="noopener">Add to Google Calendar</a>` +
        `<a class="btn" href="${board.esc(webcal)}">Open in calendar app</a>` +
        "</div>";
      box.hidden = false;
      try {
        await navigator.clipboard.writeText(url);
        board.toast("Link copied");
      } catch {}
      loadFeeds(board, ctx);
    } else if (what === "stop-feed") {
      await ctx.fb.call("revokeFeed")({ id: button.dataset.id });
      board.toast("Stopped. Calendar apps will drop it at their next refresh.");
      loadFeeds(board, ctx);
    } else if (what === "invite") {
      await invite(button.dataset.role, root, board, ctx);
    } else if (what === "save-household") {
      const name = root.querySelector('[data-f="name"]').value.trim();
      const timezone = root.querySelector('[data-f="timezone"]').value;
      if (!name) throw new Error("Give your household a name.");
      const { doc, updateDoc } = await import("firebase/firestore");
      await updateDoc(doc(ctx.fb.db, "families", ctx.household.fid), { name, timezone });
      reloadWith(board, "Saved");
    } else if (what === "save-people") {
      const { doc, updateDoc } = await import("firebase/firestore");
      const people = ctx.household.house.people || [];
      const changes = [...root.querySelectorAll("[data-pid]")]
        .map((li) => ({ p: people.find((x) => x.id === li.dataset.pid), name: li.querySelector("[data-name]").value.trim() }))
        .filter((c) => c.p && c.name && c.name !== c.p.name);
      for (const c of changes) {
        await updateDoc(doc(ctx.fb.db, "families", ctx.household.fid, "people", c.p.id), { name: c.name, initial: c.name[0].toUpperCase() });
      }
      reloadWith(board, changes.length ? "Saved" : "Nothing changed");
    } else if (what === "add-person") {
      const name = root.querySelector("[data-new-name]").value.trim();
      const kind = root.querySelector("[data-new-kind]").value;
      if (!name) throw new Error("Type a name first.");
      const { personIdFor } = await import("@teamsheet/shared/people");
      const { doc, setDoc } = await import("firebase/firestore");
      const people = ctx.household.house.people || [];
      const id = personIdFor(name, people.map((p) => p.id));
      const order = kind === "kid" ? Math.max(0, ...people.filter((p) => p.kind === "kid").map((p) => p.order || 0)) + 1 : 10 + people.filter((p) => p.kind === "adult").length;
      await setDoc(doc(ctx.fb.db, "families", ctx.household.fid, "people", id), { kind, name, initial: name[0].toUpperCase(), order });
      reloadWith(board, `${name} added`);
    } else if (what === "remove-person") {
      const li = button.closest("[data-pid]");
      const id = li.dataset.pid;
      const S = board.S;
      const uses =
        S.events.filter((e) => e.kid === id).length +
        S.routine.filter((r) => r.kid === id).length +
        S.todos.filter((t) => t.kid === id).length +
        S.timetable.filter((t) => t.person === id).length;
      if (uses) throw new Error(`Still on the board ${uses} time${uses > 1 ? "s" : ""}. Remove or change those first.`);
      if (button.dataset.confirm !== "1") {
        button.dataset.confirm = "1";
        button.textContent = "Remove?";
        return;
      }
      const { deleteDoc, doc } = await import("firebase/firestore");
      await deleteDoc(doc(ctx.fb.db, "families", ctx.household.fid, "people", id));
      reloadWith(board, "Removed");
    }
  } catch (e) {
    board.toast(e?.message || "That didn't work. Try again.");
  } finally {
    button.disabled = false;
  }
}

async function invite(role, root, board, ctx) {
  const { data } = await ctx.fb.call("createInvite")({ role });
  const url = data.url.startsWith("http") ? data.url : `${location.origin}${data.url}`;
  const who = role === "viewer" ? "see" : "share";
  const text = `Join ${ctx.household.house.name || "our family"} on Team Sheet to ${who} the kids' matches, trainings and plans:`;
  if (navigator.share) {
    try {
      await navigator.share({ title: "Team Sheet", text, url });
      board.toast("Invitation sent");
      return;
    } catch (e) {
      if (e?.name === "AbortError") return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    board.toast("Link copied");
  } catch {}
  const p = root.querySelector("[data-invite-link]");
  if (p) {
    p.textContent = url;
    p.hidden = false;
  }
}

// The board is drawn for a fixed set of people, so changes to people and settings restart it.
function reloadWith(board, message) {
  board.toast(message);
  setTimeout(() => location.reload(), 600);
}
