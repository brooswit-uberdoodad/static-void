// Copy and download for the Playtester Goals report. Both run only when the
// tester presses the panel's button; nothing is sent anywhere.
mergeInto(LibraryManager.library, {
  StaticVoidPlaytest_Copy: function (text) {
    var value = UTF8ToString(text);
    function fallback() {
      var area = document.createElement('textarea');
      area.value = value;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      try { document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(area);
    }
    if (navigator.clipboard && navigator.clipboard.writeText)
      navigator.clipboard.writeText(value).catch(fallback);
    else fallback();
  },
  StaticVoidPlaytest_Download: function (name, text) {
    var blob = new Blob([UTF8ToString(text)], { type: 'text/markdown' });
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = UTF8ToString(name);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
});
