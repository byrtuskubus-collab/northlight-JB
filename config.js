(function (root) {
  'use strict';

  // Settings for the Northlight pages. Nothing private belongs here: this file is public.
  var config = Object.freeze({
    appId: 'northlight-studio',
    appName: 'Northlight Studio',
    // Name, version and build date of the running site (see health.json).
    healthUrl: 'health.json',
    // "Export all data" settings.
    export: Object.freeze({
      filePrefix: 'northlight-export',
      indent: 2
    })
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = config;
  } else {
    root.NorthlightConfig = config;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
