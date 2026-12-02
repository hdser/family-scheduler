const demoOrigin = 'https://appassets.androidplatform.net';
let saving = false;
let androidPort;
if (typeof window !== 'undefined' && location.origin === demoOrigin) {
  window.addEventListener('message', (event) => {
    if (event.data === 'team-sheet-export' && event.ports[0] && (!event.source || event.source === window)) {
      androidPort = event.ports[0];
    }
  });
}

function send(port, message) {
  return new Promise((resolve, reject) => {
    port.onmessage = ({ data }) => {
      if (data === 'error') reject(new Error('Could not save this file. Check the destination and try again.'));
      else resolve(data);
    };
    port.onmessageerror = () => reject(new Error('The Android file transfer was interrupted. Try again.'));
    port.postMessage(message);
  });
}

function base64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
    reader.onerror = () => reject(new Error('Could not read the file to export.'));
    reader.readAsDataURL(blob);
  });
}

export async function saveFile(blob, filename) {
  if (location.origin !== demoOrigin) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return true;
  }
  if (saving) throw new Error('Finish saving the current file first.');
  if (!androidPort) throw new Error('Android file saving is starting. Try again.');
  saving = true;
  const port = androidPort;
  try {
    await send(port, JSON.stringify({ filename, size: blob.size }));
    // Keep each WebView message small regardless of the total archive size.
    const chunkSize = 48 * 1024;
    for (let offset = 0; offset < blob.size; offset += chunkSize) {
      const chunk = await base64(blob.slice(offset, offset + chunkSize));
      await send(port, '+' + chunk);
    }
    return (await send(port, 'save')) === 'saved';
  } catch (error) {
    port.postMessage('abort');
    throw error;
  } finally {
    saving = false;
  }
}
