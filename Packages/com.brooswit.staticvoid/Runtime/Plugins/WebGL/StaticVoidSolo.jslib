mergeInto(LibraryManager.library, {
  StaticVoidSolo_Connect: function (ptr) {
    var name = UTF8ToString(ptr);
    var pending = globalThis.StaticVoidPending || (globalThis.StaticVoidPending = new Map());
    var fail = function () { SendMessage(name, 'StaticVoidSession_OnError', 'Local session unavailable'); };
    var start = function () {
      if (location.href !== 'staticvoid://app/index.html?solo=1' || !globalThis.staticVoidSolo)
        throw Error('Desktop only');
      return globalThis.staticVoidSolo.start();
    };
    if (pending.has(name)) return;
    pending.set(name, start);
    Promise.all([globalThis.StaticVoidNetworkReady, Promise.resolve().then(start)]).then(function (values) {
      if (pending.get(name) !== start) return;
      var database = values[1];
      if (typeof database !== 'string' || !/^[a-z0-9-]{1,64}$/.test(database)) throw Error('Local database');
      globalThis.StaticVoidSpacetimeBridge.connect({
        gameObject: name, uri: 'ws://127.0.0.1:3000', database: database, onlineAction: 'host',
        onConnected: function (info) { SendMessage(name, 'StaticVoidSession_OnConnected', JSON.stringify(info)); },
        onSnapshot: function (state) { SendMessage(name, 'StaticVoidSession_OnSnapshot', JSON.stringify(state)); },
        onDisconnected: function () { SendMessage(name, 'StaticVoidSession_OnDisconnected', ''); },
        onError: fail
      });
      pending.delete(name);
    }).catch(function () {
      if (pending.get(name) === start) { pending.delete(name); fail(); }
    });
  }
});
