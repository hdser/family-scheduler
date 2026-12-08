// Keep the worker, recognizer, language data and image pixels on the same device.
const folder = '/ocr/';
export async function readImageText(files, progress) {
  const { default: Tesseract } = await import(folder + 'tesseract.esm.min.js');
  let worker, timer, finished = false;
  let rejectJob;
  const failure = new Promise((_, reject) => { rejectJob = reject; });
  function resetTimeout() {
    clearTimeout(timer);
    timer = setTimeout(() => rejectJob(Error('Reader timed out.')), 60000);
  }
  const results = [];
  try {
    resetTimeout();
    await Promise.race([failure, Tesseract.createWorker(['swe', 'eng'], 1, {
      workerPath: folder + 'worker.min.js',
      corePath: folder + 'tesseract-core-lstm.wasm.js',
      langPath: location.origin + folder.slice(0, -1),
      workerBlobURL: false, cacheMethod: 'none', gzip: false,
      errorHandler: rejectJob,
    }).then(started => {
      if (finished) return started.terminate();
      worker = started;
    })]);
    await Promise.race([failure, worker.setParameters({ tessedit_pageseg_mode: Tesseract.PSM.SPARSE_TEXT })]);
    for (const [index, file] of files.entries()) {
      resetTimeout();
      progress(index);
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      try {
        // Keep screenshot glyphs at native resolution to preserve dots and accents.
        const scale = Math.min(1, 3200 / Math.max(bitmap.width, bitmap.height),
          Math.sqrt(6000000 / (bitmap.width * bitmap.height)));
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const { data } = await Promise.race([failure, worker.recognize(canvas)]);
        results.push(data.text);
      } finally {
        bitmap.close();
        canvas.width = canvas.height = 0;
      }
    }
  } finally {
    finished = true;
    clearTimeout(timer);
    await worker?.terminate();
  }
  return results;
}
