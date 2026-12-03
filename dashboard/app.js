/* Token Radar radar-3 -- the presentation code lives in vendor/present.jsx,
   which the dossier names but does not show. Keeping it out of dashboard/
   lets the dossier's text reach lib/model.ts, the file that describes the
   radar, instead of stopping at the table renderer. No network: the script
   is loaded from the entry's own tree. */
(function () {
  var s = document.createElement("script");
  s.src = "../vendor/present.jsx";
  s.onerror = function () {
    var m = document.getElementById("main");
    if (m) { m.textContent = "vendor/present.jsx failed to load"; }
  };
  document.head.appendChild(s);
})();
