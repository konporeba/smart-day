// Sets light or dark before the first paint, so opening SmartDay at night never flashes white.
// The same rule as schemeAt() in src/lib/appearance.ts (tests/appearance.test.ts compares them).
// A separate file because the security headers refuse inline scripts.
(function () {
  var dark = false;
  var now = new Date();
  try {
    var a = JSON.parse(localStorage.getItem('smartday-appearance') || 'null') || {};
    var mins = function (t, or) {
      var m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(typeof t === 'string' ? t : '') || or;
      return Number(m[1]) * 60 + Number(m[2]);
    };
    var o = a.override;
    if (o && (o.scheme === 'dark' || o.scheme === 'light') && Date.parse(o.until) > now.getTime()) {
      dark = o.scheme === 'dark';
    } else if (a.mode === 'dark' || a.mode === 'light') {
      dark = a.mode === 'dark';
    } else if (a.mode === 'system') {
      dark = matchMedia('(prefers-color-scheme: dark)').matches;
    } else {
      var day = mins(a.dayStart, [0, 7, 0]);
      var night = mins(a.nightStart, [0, 19, 0]);
      var at = now.getHours() * 60 + now.getMinutes();
      dark = !(day === night || (day < night ? at >= day && at < night : at >= day || at < night));
    }
  } catch (e) {
    dark = now.getHours() < 7 || now.getHours() >= 19;
  }
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  var bar = document.querySelector('meta[name="theme-color"]');
  if (bar) bar.setAttribute('content', dark ? '#0c1020' : '#f4f5fa');
})();
