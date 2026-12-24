mergeInto(LibraryManager.library, {
  StaticVoidSession_Connect: function (gameObjectPtr, uriPtr, databasePtr, templatePtr) {
    var gameObject = UTF8ToString(gameObjectPtr);
    var uri = UTF8ToString(uriPtr), database = UTF8ToString(databasePtr);
    var pageTemplate = UTF8ToString(templatePtr);
    var pending = globalThis.StaticVoidPending || (globalThis.StaticVoidPending = new Map());
    var action;
    var connect = function () {
      if (pending.get(gameObject) !== connect) return;
      pending.delete(gameObject);
      var adapter = globalThis.StaticVoidSpacetimeBridge;
      if (!adapter || typeof adapter.connect !== 'function') {
        SendMessage(gameObject, 'StaticVoidSession_OnError', 'StaticVoidSpacetimeBridge adapter is not installed');
        return;
      }
      try {
        adapter.connect({
          gameObject: gameObject,
          uri: uri,
          database: database,
          onlineAction: action,
          pageTemplate: pageTemplate,
          onDisconnected: function () { SendMessage(gameObject, 'StaticVoidSession_OnDisconnected', ''); },
          onConnected: function (info) { SendMessage(gameObject, 'StaticVoidSession_OnConnected', JSON.stringify(info || {})); },
          onSnapshot: function (snapshot) { SendMessage(gameObject, 'StaticVoidSession_OnSnapshot', JSON.stringify(snapshot || {})); },
          onMotion: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnMotion', JSON.stringify(frame || {})); },
          onShots: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnShots', JSON.stringify(frame || {})); },
          onNpcs: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnNpcs', JSON.stringify(frame || {})); },
          onWindow: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnWindow', String(frame)); },
          onClearWorld: function () { SendMessage(gameObject, 'StaticVoidSession_OnClearWorld', ''); },
          onItems: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnItems', JSON.stringify(frame || {})); },
          onHits: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnHits', JSON.stringify(frame || {})); },
          onSwings: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnSwings', JSON.stringify(frame || {})); },
          onBlocks: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnBlocks', JSON.stringify(frame || {})); },
          onStrikes: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnStrikes', JSON.stringify(frame || {})); },
          onAttacks: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnAttacks', JSON.stringify(frame || {})); },
          onGear: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnGear', JSON.stringify(frame || {})); },
          onBlows: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnBlows', JSON.stringify(frame || {})); },
          onMeleeTimings: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnMeleeTimings', JSON.stringify(frame || {})); },
          onSprint: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnSprint', JSON.stringify(frame || {})); },
          onWallrun: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnWallrun', JSON.stringify(frame || {})); },
          onFeather: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnFeather', JSON.stringify(frame || {})); },
          onFall: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnFall', JSON.stringify(frame || {})); },
          onLoading: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnLoading', JSON.stringify(frame || {})); },
          onCharges: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnCharges', JSON.stringify(frame || {})); },
          onUseAnswer: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnUseAnswer', JSON.stringify(frame || {})); },
          onUses: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnUses', JSON.stringify(frame || {})); },
          onLikenesses: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnLikenesses', JSON.stringify(frame || {})); },
          onConditions: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnConditions', JSON.stringify(frame || {})); },
          onTraps: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnTraps', JSON.stringify(frame || {})); },
          onFields: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnFields', JSON.stringify(frame || {})); },
          onTies: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnTies', JSON.stringify(frame || {})); },
          onRidables: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnRidables', JSON.stringify(frame || {})); },
          onLand: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnLand', String(frame)); },
          onDistantWorks: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnDistantWorks', String(frame)); },
          onTowns: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnTowns', String(frame)); },
          onTrade: function (frame) { SendMessage(gameObject, 'StaticVoidSession_OnTrade', JSON.stringify(frame || {})); },
          onError: function (error) { SendMessage(gameObject, 'StaticVoidSession_OnError', String(error || 'session error')); }
        });
      } catch (error) { SendMessage(gameObject, 'StaticVoidSession_OnError', String(error)); }
    };
    pending.set(gameObject, connect);
    var ready = globalThis.StaticVoidNetworkReady;
    {
      ready = Promise.all([ready, Promise.resolve().then(function () {
        // The desktop app's page names the server its menu chose (see BrowserSessionAddress).
        if (location.protocol === 'staticvoid:') {
          var desktop = /^\?online=(host|join)&server=([a-z0-9.-]+:[1-9][0-9]{0,4})&database=([a-z0-9-]{1,64})$/.exec(location.search);
          if (location.host !== 'app' || location.pathname !== '/index.html' || location.hash || !desktop ||
              uri !== 'ws://' + desktop[2] || database !== desktop[3]) throw Error('Invalid desktop session');
          action = desktop[1];
          return;
        }
        var parts = pageTemplate.split('{revision}');
        var revision = location.pathname.slice(parts[0].length, parts[0].length + 40);
        if (location.protocol !== 'https:' || location.port ||
            parts.length !== 2 || !/^[0-9a-f]{40}$/.test(revision) ||
            location.pathname !== parts[0] + revision + parts[1] ||
            location.hash || location.username || location.password ||
            uri !== 'wss://' + location.host || !/^[a-z0-9-]+$/.test(database) ||
            !/^\?online=(host|join|playtest)$/.test(location.search)) throw Error('Invalid online session');
        action = location.search.slice(8);
        return fetch(new URL('./online.route', location.href), {
          mode: 'same-origin', credentials: 'omit', cache: 'no-store', redirect: 'error'
        }).then(function (response) {
          if (response.status !== 200) throw Error('Missing route');
          return response.text();
        }).then(function (route) {
          if (route !== '/v1/database/' + database + '/subscribe') throw Error('Invalid route');
        });
      })]);
    }
    if (ready) Promise.resolve(ready).then(connect, function () {
      if (pending.get(gameObject) !== connect) return;
      pending.delete(gameObject);
      SendMessage(gameObject, 'StaticVoidSession_OnError', 'Room loader failed');
    });
    else connect();
  },
  StaticVoidSession_JoinRoom: function (gameObjectPtr, roomPtr) {
    var adapter = globalThis.StaticVoidSpacetimeBridge;
    if (adapter && typeof adapter.joinRoom === 'function') adapter.joinRoom(UTF8ToString(gameObjectPtr), UTF8ToString(roomPtr));
  },
  StaticVoidSession_MoveIntent: function (gameObjectPtr, dx, dy) {
    var adapter = globalThis.StaticVoidSpacetimeBridge;
    if (adapter && typeof adapter.moveIntent === 'function') adapter.moveIntent(UTF8ToString(gameObjectPtr), dx, dy);
  },
  StaticVoidSession_Walk: function (gameObjectPtr, sequence, mx, mz) {
    var adapter = globalThis.StaticVoidSpacetimeBridge;
    if (adapter && typeof adapter.walkIntent === 'function') adapter.walkIntent(UTF8ToString(gameObjectPtr), sequence >>> 0, mx | 0, mz | 0);
  },
  StaticVoidSession_Step: function (gameObjectPtr, sequence, mx, mz, act) {
    var adapter = globalThis.StaticVoidSpacetimeBridge;
    if (adapter && typeof adapter.stepIntent === 'function') adapter.stepIntent(UTF8ToString(gameObjectPtr), sequence >>> 0, mx | 0, mz | 0, act | 0);
  },
  StaticVoidSession_ActionIntent: function (gameObjectPtr, sequence, choice) {
    var adapter = globalThis.StaticVoidSpacetimeBridge;
    if (adapter) adapter.actionIntent(UTF8ToString(gameObjectPtr), sequence >>> 0, choice >>> 0);
  },
  StaticVoidSession_PickUp: function (gameObjectPtr, idPtr) {
    var adapter = globalThis.StaticVoidSpacetimeBridge;
    if (adapter && typeof adapter.pickUp === 'function') adapter.pickUp(UTF8ToString(gameObjectPtr), UTF8ToString(idPtr));
  },
  StaticVoidSession_MoveItem: function (gameObjectPtr, idPtr, toPtr) {
    var adapter = globalThis.StaticVoidSpacetimeBridge;
    if (adapter && typeof adapter.moveItem === 'function') adapter.moveItem(UTF8ToString(gameObjectPtr), UTF8ToString(idPtr), UTF8ToString(toPtr));
  },
  StaticVoidSession_DropItem: function (gameObjectPtr, idPtr) {
    var adapter = globalThis.StaticVoidSpacetimeBridge;
    if (adapter && typeof adapter.dropItem === 'function') adapter.dropItem(UTF8ToString(gameObjectPtr), UTF8ToString(idPtr));
  },
  StaticVoidSession_SetKit: function (gameObjectPtr, kit) {
    var adapter = globalThis.StaticVoidSpacetimeBridge;
    if (adapter && typeof adapter.setKit === 'function') adapter.setKit(UTF8ToString(gameObjectPtr), kit | 0);
  },
  StaticVoidSession_SetViewDistance: function (gameObjectPtr, cells) {
    var adapter = globalThis.StaticVoidSpacetimeBridge;
    if (adapter && typeof adapter.setViewDistance === 'function') adapter.setViewDistance(UTF8ToString(gameObjectPtr), cells);
  },
  StaticVoidSession_SetDrawn: function (gameObjectPtr, drawn) {
    var adapter = globalThis.StaticVoidSpacetimeBridge;
    if (adapter && typeof adapter.setDrawn === 'function') adapter.setDrawn(UTF8ToString(gameObjectPtr), !!drawn);
  },
  StaticVoidSession_SetGrip: function (gameObjectPtr, twoHanded) {
    var adapter = globalThis.StaticVoidSpacetimeBridge;
    if (adapter && typeof adapter.setGrip === 'function') adapter.setGrip(UTF8ToString(gameObjectPtr), !!twoHanded);
  },
  StaticVoidSession_Shoot: function (gameObjectPtr, sequence, ax, ay, az) {
    var adapter = globalThis.StaticVoidSpacetimeBridge;
    if (adapter && typeof adapter.shootIntent === 'function') adapter.shootIntent(UTF8ToString(gameObjectPtr), sequence >>> 0, ax | 0, ay | 0, az | 0);
  },
  StaticVoidSession_Use: function (gameObjectPtr, sequence, slot, itemPtr, ax, ay, az) {
    var adapter = globalThis.StaticVoidSpacetimeBridge;
    if (adapter && typeof adapter.useIntent === 'function') adapter.useIntent(UTF8ToString(gameObjectPtr), sequence >>> 0, slot | 0, UTF8ToString(itemPtr), ax | 0, ay | 0, az | 0);
  },
  StaticVoidSession_Mount: function (gameObjectPtr, sequence, ridablePtr) {
    var adapter = globalThis.StaticVoidSpacetimeBridge;
    if (adapter && typeof adapter.mountIntent === 'function') adapter.mountIntent(UTF8ToString(gameObjectPtr), sequence >>> 0, UTF8ToString(ridablePtr));
  },
  StaticVoidSession_Dismount: function (gameObjectPtr, sequence) {
    var adapter = globalThis.StaticVoidSpacetimeBridge;
    if (adapter && typeof adapter.dismountIntent === 'function') adapter.dismountIntent(UTF8ToString(gameObjectPtr), sequence >>> 0);
  },
  StaticVoidSession_Gather: function (gameObjectPtr, sequence, ax, az) {
    var adapter = globalThis.StaticVoidSpacetimeBridge;
    if (adapter && typeof adapter.gatherIntent === 'function') adapter.gatherIntent(UTF8ToString(gameObjectPtr), sequence >>> 0, ax | 0, az | 0);
  },
  StaticVoidSession_TradeWith: function (gameObjectPtr, sequence, traderPtr) {
    var adapter = globalThis.StaticVoidSpacetimeBridge;
    if (adapter && typeof adapter.tradeWith === 'function') adapter.tradeWith(UTF8ToString(gameObjectPtr), sequence >>> 0, UTF8ToString(traderPtr));
  },
  StaticVoidSession_Trade: function (gameObjectPtr, sequence, whatPtr, sidePtr, n, gold) {
    var adapter = globalThis.StaticVoidSpacetimeBridge;
    if (adapter && typeof adapter.tradeIntent === 'function') adapter.tradeIntent(UTF8ToString(gameObjectPtr), sequence >>> 0, UTF8ToString(whatPtr), UTF8ToString(sidePtr), n >>> 0, gold >>> 0);
  },
  StaticVoidSession_Bash: function (gameObjectPtr, sequence, ax, az) {
    var adapter = globalThis.StaticVoidSpacetimeBridge;
    if (adapter && typeof adapter.bashIntent === 'function') adapter.bashIntent(UTF8ToString(gameObjectPtr), sequence >>> 0, ax | 0, az | 0);
  },
  StaticVoidSession_Swing: function (gameObjectPtr, sequence, ax, az, strafe) {
    var adapter = globalThis.StaticVoidSpacetimeBridge;
    if (adapter && typeof adapter.swingIntent === 'function') adapter.swingIntent(UTF8ToString(gameObjectPtr), sequence >>> 0, ax | 0, az | 0, strafe | 0);
  },
  StaticVoidSession_WindUp: function (gameObjectPtr, sequence, ax, az, strafe) {
    var adapter = globalThis.StaticVoidSpacetimeBridge;
    if (adapter && typeof adapter.windUp === 'function') adapter.windUp(UTF8ToString(gameObjectPtr), sequence >>> 0, ax | 0, az | 0, strafe | 0);
  },
  StaticVoidSession_ReleaseAttack: function (gameObjectPtr, sequence, ax, az, strafe) {
    var adapter = globalThis.StaticVoidSpacetimeBridge;
    if (adapter && typeof adapter.releaseAttack === 'function') adapter.releaseAttack(UTF8ToString(gameObjectPtr), sequence >>> 0, ax | 0, az | 0, strafe | 0);
    else if (adapter && typeof adapter.swingIntent === 'function') adapter.swingIntent(UTF8ToString(gameObjectPtr), sequence >>> 0, ax | 0, az | 0, strafe | 0);
  },
  StaticVoidSession_CancelAttack: function (gameObjectPtr) {
    var adapter = globalThis.StaticVoidSpacetimeBridge;
    if (adapter && typeof adapter.cancelAttack === 'function') adapter.cancelAttack(UTF8ToString(gameObjectPtr));
  },
  StaticVoidSession_SetBlocking: function (gameObjectPtr, blocking, ax, az) {
    var adapter = globalThis.StaticVoidSpacetimeBridge;
    if (adapter && typeof adapter.setBlocking === 'function') adapter.setBlocking(UTF8ToString(gameObjectPtr), !!blocking, ax | 0, az | 0);
  },
  StaticVoidSession_Disconnect: function (gameObjectPtr) {
    if (globalThis.StaticVoidPending) globalThis.StaticVoidPending.delete(UTF8ToString(gameObjectPtr));
    var adapter = globalThis.StaticVoidSpacetimeBridge;
    if (adapter && typeof adapter.disconnect === 'function') adapter.disconnect(UTF8ToString(gameObjectPtr));
  }
});
