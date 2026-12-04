/* Boot only: this file clears the busy state and then loads two scripts in
   order — first method.js (defines window.METHOD), then board.js, which is the
   renderer that actually draws the board. The two loads are sequential, and a
   failure of method.js never prevents board.js from being loaded. */
(function () {
  'use strict';

  var main = document.getElementById('main');
  if (main) {
    main.setAttribute('aria-busy', 'false');
  }

  function fail(msg) {
    if (main) {
      main.className = 'error';
      main.innerHTML = '';
      var p = document.createElement('p');
      p.className = 'error';
      p.appendChild(document.createTextNode(msg));
      main.appendChild(p);
    }
  }

  /* Load board.js. Always runs, whether or not method.js succeeded. */
  function loadBoard() {
    var b = document.createElement('script');
    b.src = 'board.js';
    b.onerror = function () { fail('board.js failed to load'); };
    document.head.appendChild(b);
  }

  var s = document.createElement('script');
  s.src = 'method.js';
  s.onerror = function () { fail('method.js failed to load'); };
  s.onload = loadBoard;
  document.head.appendChild(s);
})();
