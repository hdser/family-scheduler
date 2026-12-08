// Bundle one portable, LSTM-only WebAssembly core so every installed edition can scan offline.
export const ocrAssets = {
  'tesseract.esm.min.js': 'tesseract.js/dist/tesseract.esm.min.js',
  'worker.min.js': 'tesseract.js/dist/worker.min.js',
  'tesseract-core-lstm.wasm.js': 'tesseract.js-core/tesseract-core-lstm.wasm.js',
  // Android repackages .gz assets under different names. The recognizer detects gzip from the bytes.
  'swe.traineddata': '@tesseract.js-data/swe/4.0.0_best_int/swe.traineddata.gz',
  'eng.traineddata': '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
  'LICENSE.txt': 'tesseract.js/LICENSE.md',
  'core-LICENSE.txt': 'tesseract.js-core/LICENSE',
  'worker-LICENSE.txt': 'tesseract.js/dist/worker.min.js.LICENSE.txt',
  'client-LICENSE.txt': 'tesseract.js/dist/tesseract.min.js.LICENSE.txt',
};
