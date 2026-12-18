mergeInto(LibraryManager.library, {
  SVSurveyOpen: function (host) {
    var bridge = globalThis['staticVoidSurveyV1'];
    if (!bridge) return 0;
    return bridge['open'](host, function (object, method, payload) {
      SendMessage(object, method, payload);
    });
  },
  SVSurveyMove: function (joinId, sequence, dx, dy) {
    var bridge = globalThis['staticVoidSurveyV1'];
    if (!bridge || !joinId) return 0;
    return bridge['move'](UTF8ToString(joinId), sequence >>> 0, dx, dy);
  },
  SVSurveyClose: function () {
    var bridge = globalThis['staticVoidSurveyV1'];
    if (bridge) bridge['close']();
  }
});
