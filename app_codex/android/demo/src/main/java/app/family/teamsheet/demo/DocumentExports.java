package app.family.teamsheet.demo;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebView;
import android.widget.Toast;

import org.json.JSONObject;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

final class DocumentExports {
    static final int CREATE_DOCUMENT = 32;
    private static final String PENDING_FILE = "teamSheet.pendingExport";
    private final Activity activity;
    private final ExecutorService files = Executors.newSingleThreadExecutor();
    private Transfer current;
    private WebMessagePort session;
    private boolean choosing;

    private static final class Transfer {
        final WebMessagePort port;
        File file;
        FileOutputStream output;
        long expected;
        long size;
        String name;
        String type;
        Transfer(WebMessagePort port) { this.port = port; }
    }

    DocumentExports(Activity activity, Bundle state) {
        this.activity = activity;
        String cached = state == null ? null : state.getString(PENDING_FILE);
        if (cached != null && cached.matches("export-[0-9]+\\.tmp")) {
            File source = new File(activity.getCacheDir(), cached);
            if (source.isFile()) {
                current = new Transfer(null);
                current.file = source;
                choosing = true;
            }
        }
    }

    void connect(WebView board) {
        if (session != null) return;
        WebMessagePort[] ports = board.createWebMessageChannel();
        session = ports[0];
        ports[0].setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort sender, WebMessage message) {
                if (sender != session) return;
                if (choosing) {
                    sender.postMessage(new WebMessage("error"));
                    return;
                }
                if ("abort".equals(message.getData()) && current == null) return;
                if (current == null) current = new Transfer(sender);
                Transfer transfer = current;
                files.execute(() -> receive(transfer, message.getData()));
            }
        });
        board.postWebMessage(new WebMessage("team-sheet-export", new WebMessagePort[]{ports[1]}),
            Uri.parse(BundledSite.ORIGIN));
    }

    private static String typeFor(String name) throws IOException {
        switch (name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT)) {
            case "ics": return "text/calendar";
            case "json": return "application/json";
            case "zip": return "application/zip";
            case "png": return "image/png";
            case "jpg": case "jpeg": return "image/jpeg";
            case "webp": return "image/webp";
            default: throw new IOException("Unknown export format");
        }
    }

    private void receive(Transfer t, String message) {
        try {
            if (message == null || "abort".equals(message)) {
                finish(t, "cancelled");
                return;
            }
            if (t.file == null) {
                JSONObject header = new JSONObject(message);
                t.name = header.getString("filename");
                if (t.name.isEmpty() || t.name.contains("/") || t.name.contains("\\") ||
                        t.name.chars().anyMatch(Character::isISOControl)) throw new IOException("Invalid filename");
                t.type = typeFor(t.name);
                t.expected = header.getLong("size");
                if (t.expected < 0) throw new IOException("Invalid file length");
                t.file = File.createTempFile("export-", ".tmp", activity.getCacheDir());
                t.output = new FileOutputStream(t.file);
            } else if (message.startsWith("+") && message.length() <= 65537 && t.output != null) {
                byte[] bytes = Base64.decode(message.substring(1), Base64.NO_WRAP);
                t.size += bytes.length;
                if (t.size > t.expected) throw new IOException("Unexpected file length");
                t.output.write(bytes);
            } else if ("save".equals(message) && t.size == t.expected && t.output != null) {
                t.output.close();
                t.output = null;
                activity.runOnUiThread(() -> choose(t));
                return;
            } else throw new IOException("Unexpected export message");
            activity.runOnUiThread(() -> {
                if (current == t) t.port.postMessage(new WebMessage("ready"));
            });
        } catch (Exception failure) {
            finish(t, "error");
        }
    }

    private void choose(Transfer t) {
        if (current != t) return;
        choosing = true;
        Intent pick = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
        pick.setType(t.type).putExtra(Intent.EXTRA_TITLE, t.name);
        try {
            activity.startActivityForResult(pick, CREATE_DOCUMENT);
        } catch (ActivityNotFoundException unavailable) {
            files.execute(() -> finish(t, "error"));
        }
    }

    void result(Uri destination) {
        Transfer t = current;
        if (t == null || !choosing) return;
        choosing = false;
        files.execute(() -> {
            if (destination == null) {
                finish(t, "cancelled");
                return;
            }
            try (FileInputStream input = new FileInputStream(t.file);
                 OutputStream output = activity.getContentResolver().openOutputStream(destination, "wt")) {
                if (output == null) throw new IOException("Unavailable destination");
                byte[] buffer = new byte[32768];
                int count;
                while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
            } catch (Exception failure) {
                finish(t, "error");
                return;
            }
            finish(t, "saved");
        });
    }

    private static void discard(Transfer t) {
        try { if (t.output != null) t.output.close(); } catch (IOException ignored) { }
        if (t.file != null) t.file.delete();
    }

    private void finish(Transfer t, String status) {
        discard(t);
        activity.runOnUiThread(() -> {
            if (current != t) return;
            choosing = false;
            current = null;
            if (t.port != null && t.port == session) {
                t.port.postMessage(new WebMessage(status));
            } else if (!"cancelled".equals(status)) {
                Toast.makeText(activity, "saved".equals(status) ? "File saved" : "Could not save the file",
                    Toast.LENGTH_SHORT).show();
            }
        });
    }

    void saveState(Bundle state) {
        if (choosing && current != null) state.putString(PENDING_FILE, current.file.getName());
    }

    void pageChanged() {
        if (session != null) {
            session.close();
            session = null;
        }
        if (!choosing) disconnect(false);
    }

    private void disconnect(boolean keepFile) {
        Transfer t = current;
        current = null;
        if (t != null) {
            if (!keepFile) files.execute(() -> discard(t));
        }
    }

    void close() {
        if (session != null) session.close();
        disconnect(choosing && !activity.isFinishing());
        files.shutdown();
    }
}
