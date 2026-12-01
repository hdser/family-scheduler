// "Fill in from a message" and "Read a timetable": the board's `sample` capability,
// answered by the readMessage function (Claude on the server, with a monthly cap per household).
// The board still builds its own prompt (for the sample board); the app sends only what to
// read ({kind, text, person, slotKind} and the images).

export const IMAGE_LIMITS = { maxCount: 4, mediaTypes: ["image/png", "image/jpeg", "image/webp", "image/gif"] };
const MAX_EDGE = 1568; // larger images are scaled down by the model anyway

export function serverSample(readMessage, notify) {
  return {
    limits: () => Promise.resolve({ images: IMAGE_LIMITS }),
    async json(prompt, opts = {}) {
      if (!navigator.onLine) {
        notify("You're offline. What you added stays in the form; try again when you're back online.");
        throw { code: "cancelled" };
      }
      // Only what to read goes to the server; it writes the instructions itself.
      const input = opts.input || { kind: /"slots"\s*:/.test(prompt) ? "slots" : "events", text: "" };
      const images = await Promise.all((opts.images || []).slice(0, IMAGE_LIMITS.maxCount).map(toImagePart));
      try {
        const { data } = await readMessage({ input, images });
        if (typeof data.remaining === "number" && data.remaining <= 5) {
          notify(data.remaining === 0 ? "That was this month's last read." : `${data.remaining} reads left this month.`);
        }
        return data.result;
      } catch (e) {
        throw explain(e, notify);
      }
    },
  };
}

/** The sample board has no server; say so instead of pretending. */
export function offlineSample(notify) {
  return {
    limits: () => Promise.resolve({ images: IMAGE_LIMITS }),
    json() {
      notify("Reading messages needs an account. On the sample board, fill in the form yourself.");
      return Promise.reject({ code: "cancelled" });
    },
  };
}

// Turns a function error into a code the board already has a message for,
// or shows our own message and returns "cancelled" (which the board stays quiet about).
function explain(e, notify) {
  const code = String(e?.code || "").replace("functions/", "");
  const detail = e?.details?.code;
  if (code === "resource-exhausted") {
    const limit = e?.details?.limit;
    notify(`This household has used ${limit ? `all ${limit} reads` : "its reads"} for this month. You can still fill in the form yourself.`);
    return { code: "cancelled" };
  }
  if (code === "permission-denied") {
    notify("Reading messages isn't switched on for this account yet.");
    return { code: "cancelled" };
  }
  if (detail) return { code: detail };
  if (code === "unavailable" || code === "deadline-exceeded") return { code: "rate_limited" };
  return { code: "error" };
}

async function toImagePart(file) {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.85));
    return { mediaType: "image/jpeg", data: await base64(blob) };
  } catch {
    return { mediaType: file.type, data: await base64(file) };
  }
}

function base64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] || "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
