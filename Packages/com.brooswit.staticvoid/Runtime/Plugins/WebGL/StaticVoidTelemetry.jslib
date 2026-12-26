// What TelemetryHost.cs needs of the page. Nothing here runs unless telemetry is
// on, but for the one look at whether it is. See telemetry/README.md.
mergeInto(LibraryManager.library, {
  $StaticVoidTelemetry: {state: 0}, // TelemetrySent: idle, busy, done, failed
  // The desktop app's settings (preload.cjs), else this browser's own.
  StaticVoidTelemetry_Settings: function () {
    var text = '';
    try {
      text = window.staticVoidTelemetry || window.localStorage.getItem('staticVoid.telemetry') || '';
      if (typeof text !== 'string' || text.length > 1024) text = '';
    } catch (e) { text = ''; }
    var size = lengthBytesUTF8(text) + 1, at = _malloc(size);
    stringToUTF8(text, at, size);
    return at;
  },
  StaticVoidTelemetry_Desktop: function () { return window.location.protocol === 'staticvoid:' ? 1 : 0; },
  StaticVoidTelemetry_State: function () { return StaticVoidTelemetry.state; },
  StaticVoidTelemetry_State__deps: ['$StaticVoidTelemetry'],
  StaticVoidTelemetry_Send: function (url, body) {
    var stop = new AbortController(), timer = setTimeout(function () { stop.abort(); }, 4000);
    StaticVoidTelemetry.state = 1;
    function end(ok) { clearTimeout(timer); StaticVoidTelemetry.state = ok ? 2 : 3; }
    try {
      fetch(UTF8ToString(url), {method: 'POST', headers: {'Content-Type': 'application/json'}, body: UTF8ToString(body), mode: 'cors',
        credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer', signal: stop.signal})
        .then(function (response) { end(response.ok); }, function () { end(false); });
    } catch (e) { end(false); }
  },
  StaticVoidTelemetry_Send__deps: ['$StaticVoidTelemetry']
});
