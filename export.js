(function (root) {
  'use strict';

  // "Export all data": downloads every localStorage record of this site as one JSON file.
  // Nothing leaves the browser: the file is built here and saved by the browser itself.

  var isNode = typeof module !== 'undefined' && module.exports;
  var config = isNode ? require('./config.js') : root.NorthlightConfig;

  function readKeys(storage) {
    var keys = [];
    for (var i = 0; i < storage.length; i++) keys.push(storage.key(i));
    return keys.sort();
  }

  // meta: { name, version, buildDate, healthSource }. Returns the object that becomes the file.
  // Each value is kept as { type: 'json', value } when it parses, otherwise { type: 'text', value }.
  function buildExport(storage, meta, now) {
    var data = {};
    var count = 0;
    readKeys(storage).forEach(function (key) {
      var raw = storage.getItem(key);
      if (raw === null) return;
      try {
        data[key] = { type: 'json', value: JSON.parse(raw) };
      } catch (e) {
        data[key] = { type: 'text', value: raw };
      }
      count++;
    });
    return {
      export: {
        app: meta.name,
        version: meta.version,
        buildDate: meta.buildDate,
        healthSource: meta.healthSource,
        exportedAt: new Date(now).toISOString(),
        recordCount: count
      },
      data: data
    };
  }

  // northlight-export-2026-11-27T12-00-00.json (UTC, safe characters only)
  function fileName(prefix, now) {
    return prefix + '-' + new Date(now).toISOString().slice(0, 19).replace(/:/g, '-') + '.json';
  }

  var api = { buildExport: buildExport, fileName: fileName };

  if (isNode) {
    module.exports = api;
    return;
  }
  root.NorthlightExport = api;

  // ---------------------------------------------------------------- user interface

  if (typeof document === 'undefined' || !document.getElementById('export-data')) return;

  function $(id) { return document.getElementById(id); }

  var healthPromise = null;
  // Reads health.json. If it cannot be loaded (for example on a file:// page) the export still works.
  function loadHealth() {
    if (!healthPromise) {
      healthPromise = (typeof root.fetch === 'function' ? root.fetch(config.healthUrl, { cache: 'no-store' }) : Promise.reject(new Error('no fetch')))
        .then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); })
        .then(function (h) { return { name: h.name, version: h.version, buildDate: h.buildDate, healthSource: 'health.json' }; })
        .catch(function () { return { name: config.appId, version: 'unknown', buildDate: 'unknown', healthSource: 'unavailable' }; });
    }
    return healthPromise;
  }

  function download(text, name) {
    var blob = new Blob([text], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  $('export-data').addEventListener('click', async function () {
    var status = $('export-status');
    var meta = await loadHealth();
    var now = Date.now();
    var result;
    try {
      result = buildExport(root.localStorage, meta, now);
    } catch (e) {
      status.textContent = 'This browser is blocking storage, so there is nothing to export.';
      return;
    }
    if (result.export.recordCount === 0) {
      status.textContent = 'Nothing to export yet: this browser has no saved data for this site.';
      return;
    }
    var name = fileName(config.export.filePrefix, now);
    download(JSON.stringify(result, null, config.export.indent), name);
    status.textContent = 'Exported ' + result.export.recordCount + (result.export.recordCount === 1 ? ' record' : ' records') + ' to ' + name + '.';
  });

  // Show the version in the footer.
  var versionEl = $('app-version');
  if (versionEl) {
    loadHealth().then(function (h) {
      if (h.healthSource !== 'health.json') return;
      versionEl.textContent = 'Version ' + h.version + ' (built ' + h.buildDate + ')';
      versionEl.hidden = false;
    });
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
