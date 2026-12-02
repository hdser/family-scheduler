// The board was written for the claude.ai artifact runtime: it asks `window.claude.use(name)`
// for "db", "user", "downloads", "assets" and "sample". This gives it the same surface
// backed by this app instead, so the board's 2,500 lines run unchanged.

export function makeClaude({ db, canWrite, sample }) {
  const caps = {
    db,
    user: { can: (permission) => Promise.resolve(permission === "data.write" ? Boolean(canWrite) : false) },
    downloads: { save: saveFile },
    assets: null, // screenshots are read, never stored
    sample,
  };
  return { use: (name) => Promise.resolve(name in caps ? caps[name] : null) };
}

function saveFile({ filename, data }) {
  const url = URL.createObjectURL(data);
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return Promise.resolve();
}
