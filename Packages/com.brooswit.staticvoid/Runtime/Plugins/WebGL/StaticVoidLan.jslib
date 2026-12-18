mergeInto(LibraryManager.library, {
  StaticVoid_LanMenu: function (actionPtr, hostPtr) {
    var action = UTF8ToString(actionPtr), host = UTF8ToString(hostPtr);
    var name = 'StaticVoidPrivateMenu';
    var reply = function (value) { SendMessage(name, 'LocalReply', value); };
    var api = globalThis.staticVoidLocal;
    if (location.href !== 'staticvoid://app/index.html?privateMenu=1' || !api) {
      reply(action === 'stop' ? 'stop-error' : 'error');
      return;
    }
    if (action === 'interfaces') {
      api.interfaces().then(function (list) { reply('interfaces:' + list.join(',')); })
        .catch(function () { reply('interfaces:'); });
      return;
    }
    if (action === 'stop') {
      api.stop().then(function () { reply('stopped'); }, function () { reply('stop-error'); });
      return;
    }
    // Bound only by the reviewed offline LAN builder. Unbound games cannot
    // start a child or select any database, even via an older preload.
    var database = null; /* STATIC_VOID_LAN_DATABASE */
    if (!database) { reply('error'); return; }
    // Only the role-gated Electron main may accept a peer or start a child.
    // Capture the strings synchronously; don't retain WebAssembly pointers.
    var pending = globalThis.StaticVoidPending || (globalThis.StaticVoidPending = new Map());
    var start = function () {
      if (pending.get(name) !== start) return;
      if (action === 'host') return api.hostLan(host);
      if (action === 'join') return api.joinLan(host);
      throw Error('Invalid LAN action');
    };
    if (pending.has(name)) return;
    pending.set(name, start);
    Promise.all([globalThis.StaticVoidNetworkReady, Promise.resolve().then(start)]).then(function (values) {
      if (pending.get(name) !== start) return;
      var approved = values[1];
      if (!approved || approved.port !== 3000 || approved.host !== host)
        throw Error('Invalid LAN selection');
      reply('ready:' + host);
      if (pending.get(name) !== start) return;
      globalThis.StaticVoidSpacetimeBridge.connect({
        gameObject: name, uri: 'ws://' + host + ':3000',
        database: database, onlineAction: action,
        onConnected: function (info) { SendMessage(name, 'StaticVoidSession_OnConnected', JSON.stringify(info)); },
        onSnapshot: function (state) { SendMessage(name, 'StaticVoidSession_OnSnapshot', JSON.stringify(state)); },
        onDisconnected: function () { SendMessage(name, 'StaticVoidSession_OnDisconnected', ''); },
        onError: function () { SendMessage(name, 'StaticVoidSession_OnError', 'LAN unavailable'); }
      });
      pending.delete(name);
    }).catch(function () {
      if (pending.get(name) === start) { pending.delete(name); reply('error'); }
    });
  }
});
