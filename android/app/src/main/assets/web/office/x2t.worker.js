/* Classic Web Worker for ONLYOFFICE x2t WASM document conversion (DOCX/XLSX/PPTX/PDF <-> Editor.bin) */
var BASE_URL = self.location.origin + '/office/x2t-3/';
var _x2t = null;
var initPromise = null;

var AVS_FILE_CROSSPLATFORM_PDFA = 0x0209;
var AVS_FILE_DOCUMENT_DOC = 0x0042;
var AVS_FILE_SPREADSHEET_CSV = 0x0104;

function getX2t() {
  if (!_x2t) throw new Error('x2t module not initialized');
  return _x2t;
}

function initX2t() {
  if (_x2t) return Promise.resolve();
  var scriptUrl = BASE_URL + 'x2t.js';
  self.__filename = BASE_URL;

  var REMOTE_WASM_URL = 'https://office.ziziyi.com/x2t-3/x2t.wasm';
  var siteFetch = self.fetch.bind(self);

  function ensureValidWasm(resp) {
    if (!resp.ok) return Promise.reject(new Error('HTTP ' + resp.status));
    return resp.clone().arrayBuffer().then(function (buf) {
      var u8 = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
      var isWasm = u8.length === 4 && u8[0] === 0x00 && u8[1] === 0x61 && u8[2] === 0x73 && u8[3] === 0x6d;
      if (isWasm) return resp;
      return Promise.reject(new Error('Invalid WASM header (missing Content-Encoding: br)'));
    });
  }

  self.fetch = function (input, init) {
    var url = input instanceof Request ? input.url : String(input);
    if (!/\.wasm(\?|$)/.test(url)) return siteFetch(input, init);
    return siteFetch(input, Object.assign({}, init, { credentials: 'omit' }))
      .then(ensureValidWasm)
      .catch(function () {
        // Fallback to office.ziziyi.com which always serves Content-Encoding: br + CORS + immutable
        return siteFetch(REMOTE_WASM_URL, { mode: 'cors', credentials: 'omit' });
      });
  };

  importScripts(scriptUrl);
  _x2t = self.Module;
  var x2t = getX2t();

  return new Promise(function (resolve) {
    x2t.onRuntimeInitialized = function () {
      try { x2t.FS.mkdir('/working'); } catch (_) {}
      try { x2t.FS.mkdir('/working/media'); } catch (_) {}
      try { x2t.FS.mkdir('/working/fonts'); } catch (_) {}
      try { x2t.FS.mkdir('/working/themes'); } catch (_) {}
      resolve();
    };
  });
}

function ensureInit() {
  if (!initPromise) {
    initPromise = initX2t();
  }
  return initPromise;
}

var XML_PATH = '/working/params.xml';
var FONT_DIR = '/working/fonts/';
var PDF_BIN_PATH = '/working/pdf.bin';
var CHANGES_DIR = '/working/changes';
var CHANGES_PATH = CHANGES_DIR + '/changes0.json';

function removeFile(path) {
  var x2t = getX2t();
  try {
    if (x2t.FS.analyzePath(path).exists) x2t.FS.unlink(path);
  } catch (_) {}
}

function cleanMedia() {
  var x2t = getX2t();
  try {
    var items = x2t.FS.readdir('/working/media/');
    for (var i = 0; i < items.length; i++) {
      if (items[i] !== '.' && items[i] !== '..') {
        removeFile('/working/media/' + items[i]);
      }
    }
  } catch (_) {}
}

function readMedia() {
  var x2t = getX2t();
  var media = {};
  try {
    var items = x2t.FS.readdir('/working/media/');
    for (var i = 0; i < items.length; i++) {
      var name = items[i];
      if (name !== '.' && name !== '..') {
        media[name] = x2t.FS.readFile('/working/media/' + name, { encoding: 'binary' });
      }
    }
  } catch (_) {}
  return media;
}

function writeFonts(fonts) {
  var x2t = getX2t();
  try {
    var items = x2t.FS.readdir(FONT_DIR);
    for (var i = 0; i < items.length; i++) {
      if (items[i] !== '.' && items[i] !== '..') removeFile(FONT_DIR + items[i]);
    }
  } catch (_) {}
  if (!fonts) return;
  var keys = Object.keys(fonts);
  for (var j = 0; j < keys.length; j++) {
    try {
      x2t.FS.writeFile(FONT_DIR + keys[j], fonts[keys[j]]);
    } catch (_) {}
  }
}

function writeInputs(opts) {
  var params = {
    m_sFileFrom: opts.fileFrom,
    m_sThemeDir: '/working/themes',
    m_sFileTo: opts.fileTo,
    m_nFormatFrom: opts.formatFrom,
    m_nFormatTo: opts.formatTo,
    m_bIsPDFA: opts.formatTo === AVS_FILE_CROSSPLATFORM_PDFA,
    m_bIsNoBase64: !!opts.noBase64,
    m_bFromChanges: !!(opts.changes && opts.changes.byteLength),
    m_sFontDir: FONT_DIR,
  };
  var content = '';
  var keys = Object.keys(params);
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    if (params[k]) content += '<' + k + '>' + params[k] + '</' + k + '>\n';
  }
  var xml =
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<TaskQueueDataConvert xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">' +
    content +
    '</TaskQueueDataConvert>';
  var x2t = getX2t();
  x2t.FS.writeFile(XML_PATH, xml);
  if (opts.data) {
    x2t.FS.writeFile(opts.fileFrom, new Uint8Array(opts.data));
  }
  if (opts.media) {
    cleanMedia();
    var mKeys = Object.keys(opts.media);
    for (var j = 0; j < mKeys.length; j++) {
      var mk = mKeys[j];
      try {
        x2t.FS.writeFile('/working/' + mk, opts.media[mk]);
      } catch (_) {}
    }
  }
}

function convert(payload) {
  var fromPath = '/working/' + payload.fileFrom;
  var toPath = '/working/' + payload.fileTo;
  var cleanupList = [fromPath, toPath, XML_PATH];
  var x2t = getX2t();

  writeFonts(payload.fonts);
  removeFile(PDF_BIN_PATH);
  if (payload.pdfBin && payload.pdfBin.byteLength) {
    x2t.FS.writeFile(PDF_BIN_PATH, payload.pdfBin);
  }
  removeFile(CHANGES_PATH);
  if (payload.changes && payload.changes.byteLength) {
    try {
      if (!x2t.FS.analyzePath(CHANGES_DIR).exists) x2t.FS.mkdir(CHANGES_DIR);
    } catch (_) {}
    x2t.FS.writeFile(CHANGES_PATH, payload.changes);
  }

  writeInputs({
    fileFrom: fromPath,
    fileTo: toPath,
    formatFrom: payload.formatFrom,
    formatTo: payload.formatTo,
    data: payload.data,
    media: payload.media,
    noBase64: payload.noBase64,
    changes: payload.changes,
  });

  if (payload.fileFrom.endsWith('.doc') || payload.formatFrom === AVS_FILE_DOCUMENT_DOC) {
    var viaDoc = fromPath + '.docx';
    writeInputs({ fileFrom: fromPath, fileTo: viaDoc, data: null });
    x2t.ccall('main1', ['number'], ['string'], [XML_PATH]);
    writeInputs({ fileFrom: viaDoc, fileTo: toPath, data: null });
    cleanupList.push(viaDoc);
  }

  if (payload.fileFrom.endsWith('.csv') || payload.formatFrom === AVS_FILE_SPREADSHEET_CSV) {
    var viaXlsx = fromPath + '.xlsx';
    writeInputs({ fileFrom: fromPath, fileTo: viaXlsx, data: null });
    x2t.ccall('main1', ['number'], ['string'], [XML_PATH]);
    writeInputs({ fileFrom: viaXlsx, fileTo: toPath, data: null });
    cleanupList.push(viaXlsx);
  }

  removeFile(toPath);
  x2t.ccall('main1', ['number'], ['string'], [XML_PATH]);

  var output = null;
  try {
    output = x2t.FS.readFile(toPath);
  } catch (e) {
    console.error('[x2t.worker] readFile failed:', e);
  }

  writeFonts(null);
  removeFile(PDF_BIN_PATH);
  removeFile(CHANGES_PATH);
  var outputMedia = readMedia();

  setTimeout(function () {
    for (var i = 0; i < cleanupList.length; i++) removeFile(cleanupList[i]);
    cleanMedia();
  }, 0);

  return { output: output, media: outputMedia };
}

self.onmessage = function (event) {
  var msg = event.data || {};
  if (msg.type === 'init') {
    if (!initPromise && msg.payload && msg.payload.base) {
      BASE_URL = new URL(msg.payload.base, self.location.origin).href;
    }
    ensureInit().catch(function (err) {
      console.error('[x2t.worker] Init failed:', err);
    });
    return;
  }
  if (msg.type === 'convert') {
    ensureInit()
      .then(function () {
        var result = convert(msg.payload);
        var transferables = [];
        if (result.output && result.output.buffer) {
          transferables.push(result.output.buffer);
        }
        var mKeys = Object.keys(result.media || {});
        for (var i = 0; i < mKeys.length; i++) {
          var buf = result.media[mKeys[i]] && result.media[mKeys[i]].buffer;
          if (buf) transferables.push(buf);
        }
        self.postMessage(
          { id: msg.id, type: 'convert:done', payload: result },
          transferables
        );
      })
      .catch(function (err) {
        self.postMessage({
          id: msg.id,
          type: 'error',
          error: err && err.message ? err.message : String(err),
        });
      });
  }
};

self.postMessage({ type: 'ready' });
