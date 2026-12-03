/* Token Radar radar-3 -- board.js renders the table, the heat map and the fitted
   scatter from data.js; this file only boots it. No network at runtime. */
(function () {
  var m = document.getElementById("main");
  if (m) { m.setAttribute("aria-busy", "false"); m.innerHTML = ""; }
  var s = document.createElement("script");
  s.src = "board.js";
  s.onerror = function () {
    var d = document.getElementById("main");
    if (d) { d.textContent = "board.js failed to load"; }
  };
  document.head.appendChild(s);
})();
