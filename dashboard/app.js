/* Boot only: this file clears the busy state and then loads board.js,
   which is the renderer that actually draws the board. */
(function () {
  'use strict';

  var main = document.getElementById('main');
  if (main) {
    main.setAttribute('aria-busy', 'false');
  }

  var s = document.createElement('script');
  s.src = 'board.js';
  s.onerror = function () {
    if (main) {
      main.className = 'error';
      main.innerHTML = '';
      var p = document.createElement('p');
      p.className = 'error';
      p.appendChild(document.createTextNode('board.js failed to load'));
      main.appendChild(p);
    }
  };
  document.head.appendChild(s);
})();
