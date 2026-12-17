/* Falling-block hero animation + "drop in" scroll effects. */
{
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- scroll reveal ----------
  const io = new IntersectionObserver((es) => {
    for (const e of es) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
  }, { threshold: 0.15 });
  document.querySelectorAll('.drop, .divider').forEach((el) => io.observe(el));

  // ---------- page-wide playfield ----------
  // A fixed canvas behind everything. The board is as tall as the whole page;
  // only the rows currently on screen are drawn. Several pieces fall at once,
  // all the way down to the stack at the bottom of the page.
  const cv = document.getElementById('blocks');
  if (cv) {
    const ctx = cv.getContext('2d');
    const css = getComputedStyle(document.documentElement);
    const COLORS = ['--b1', '--b2', '--b3', '--b4', '--b5'].map((v) => css.getPropertyValue(v).trim());
    const SHAPES = [
      [[0,0],[1,0],[2,0],[3,0]], [[0,0],[1,0],[0,1],[1,1]], [[0,0],[1,0],[2,0],[1,1]],
      [[0,0],[1,0],[2,0],[2,1]], [[0,0],[1,0],[2,0],[0,1]], [[1,0],[2,0],[0,1],[1,1]], [[0,0],[1,0],[1,1],[2,1]],
    ];
    const rot = (s) => { const r = s.map(([x, y]) => [-y, x]); const mx = Math.min(...r.map((c) => c[0])), my = Math.min(...r.map((c) => c[1])); return r.map(([x, y]) => [x - mx, y - my]); };
    const ROTS = SHAPES.map((s) => { const a = [s]; for (let i = 0; i < 3; i++) a.push(rot(a[a.length - 1])); return a; });

    let S, cols, rows, board, pieces = [], flash = [], dpr, ox = 0, vw = 0, vh = 0;
    const fits = (cells, px, py) => cells.every(([x, y]) => { const X = px + x, Y = py + y; return X >= 0 && X < cols && Y < rows && (Y < 0 || !board[Y][X]); });
    const foot = document.querySelector('.site-footer');
    // the stack rests on top of the footer
    const pageH = () => Math.max(document.documentElement.scrollHeight, document.body.scrollHeight) - (foot ? foot.offsetHeight : 0);

    function size() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      S = parseInt(css.getPropertyValue('--cell')) || 28;
      vw = cv.clientWidth; vh = cv.clientHeight;
      cv.width = vw * dpr; cv.height = vh * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.max(4, Math.floor(vw / S)); rows = Math.ceil(pageH() / S); ox = Math.floor((vw - cols * S) / 2);
      board = Array.from({ length: rows }, () => Array(cols).fill(null));
      pieces = []; flash = [];
    }

    // pick a landing spot: low, few holes, a bit random (a tiny auto-player)
    function spawn(y0 = -3) {
      const k = Math.floor(Math.random() * ROTS.length), color = COLORS[Math.floor(Math.random() * COLORS.length)];
      let best = null;
      ROTS[k].forEach((cells) => {
        const wdt = Math.max(...cells.map((c) => c[0])) + 1;
        for (let x = 0; x <= cols - wdt; x++) {
          if (!fits(cells, x, Math.max(y0, -2))) continue;
          let y = Math.max(y0, -2);
          while (fits(cells, x, y + 1)) y++;
          let holes = 0;
          cells.forEach(([cx, cy]) => { const Y = y + cy + 1; if (Y < rows && !board[Y][x + cx] && !cells.some(([a, b]) => a === cx && b === cy + 1)) holes++; });
          const score = (y + Math.max(...cells.map((c) => c[1]))) * 2 - holes * 6 + Math.random() * 8;
          if (!best || score > best.score) best = { cells, x, score };
        }
      });
      if (best) pieces.push({ cells: best.cells, x: best.x, y: y0, color });
    }

    function lock(p) {
      // another piece may have landed in our way this tick: back up until free
      while (p.y > -4 && !p.cells.every(([x, y]) => p.y + y < 0 || !board[p.y + y][p.x + x])) p.y--;
      p.cells.forEach(([x, y]) => { const Y = p.y + y; if (Y >= 0) board[Y][p.x + x] = p.color; });
      for (let y = rows - 1; y >= 0; y--) if (board[y].every(Boolean)) {
        board.splice(y, 1); board.unshift(Array(cols).fill(null)); flash.push({ y, t: 8 }); y++;
      }
      // stack reached the content above the empty strip at the bottom: start over
      if (board[Math.max(0, rows - 10)].some(Boolean)) board.forEach((r) => r.fill(null));
    }

    function step() {
      pieces = pieces.filter((p) => {
        if (fits(p.cells, p.x, p.y + 1)) { p.y++; return true; }
        lock(p); return false;
      });
      flash = flash.filter((f) => --f.t > 0);
    }

    function cell(px, py, c) {
      ctx.fillStyle = c; ctx.fillRect(px + 1, py + 1, S - 2, S - 2);
      ctx.fillStyle = 'rgba(255,255,255,.45)'; ctx.fillRect(px + 1, py + 1, S - 2, 3); ctx.fillRect(px + 1, py + 1, 3, S - 2);
      ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(px + 1, py + S - 4, S - 2, 3); ctx.fillRect(px + S - 4, py + 1, 3, S - 2);
    }

    function draw() {
      const top = window.scrollY, r0 = Math.max(0, Math.floor(top / S)), r1 = Math.min(rows - 1, Math.ceil((top + vh) / S));
      ctx.clearRect(0, 0, vw, vh);
      for (let y = r0; y <= r1; y++) for (let x = 0; x < cols; x++) if (board[y][x]) cell(ox + x * S, y * S - top, board[y][x]);
      pieces.forEach((p) => p.cells.forEach(([x, y]) => { const Y = p.y + y; if (Y >= r0 - 1 && Y <= r1) cell(ox + (p.x + x) * S, Y * S - top, p.color); }));
      flash.forEach((f) => { if (f.y >= r0 && f.y <= r1) { ctx.fillStyle = `rgba(255,255,255,${f.t / 10})`; ctx.fillRect(ox, f.y * S - top, cols * S, S); } });
    }

    // start with a low stack at the bottom of the page and pieces already mid-fall
    function prefill() {
      for (let i = 0; i < 4000 && !board[rows - 5].every(Boolean) && !board[rows - 8].some(Boolean); i++) {
        spawn(rows - 12); while (pieces.length) step();
      }
      const n = Math.max(4, Math.round(rows / 18));
      for (let i = 0; i < n; i++) spawn(Math.floor(Math.random() * (rows - 16)));
    }

    function reset() { size(); prefill(); draw(); }
    reset();
    let lastH = pageH(), lastW = innerWidth;
    const recheck = () => { const h = pageH(); if (Math.abs(h - lastH) > S * 2 || innerWidth !== lastW) { lastH = h; lastW = innerWidth; reset(); } };
    new ResizeObserver(recheck).observe(document.body);
    addEventListener('resize', recheck);
    addEventListener('scroll', () => requestAnimationFrame(draw), { passive: true });
    if (!reduce) {
      let last = 0, sinceSpawn = 0;
      const every = () => Math.max(6, Math.round(60 / Math.max(1, rows / 40))); // more pieces on longer pages
      const loop = (t) => {
        if (t - last > 55) {
          last = t; step();
          if (++sinceSpawn >= every()) { sinceSpawn = 0; spawn(); }
          if (!document.hidden) draw();
        }
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    }
  }
}

// Contact form: send with fetch so the visitor stays on the page
(function () {
  var f = document.getElementById('contact-form');
  if (!f) return;
  var st = f.querySelector('.form-status'), btn = f.querySelector('button[type=submit]');
  f.addEventListener('submit', function (e) {
    e.preventDefault();
    if (f.botcheck && f.botcheck.checked) return;
    btn.disabled = true; st.className = 'form-status'; st.textContent = 'Sending…';
    fetch(f.action, { method: 'POST', headers: { 'Accept': 'application/json' }, body: new FormData(f) })
      .then(function (r) { return r.json().then(function (j) { return r.ok && j.success; }); })
      .then(function (ok) {
        st.className = 'form-status ' + (ok ? 'ok' : 'err');
        st.textContent = ok ? f.dataset.ok : f.dataset.err;
        if (ok) f.reset();
      })
      .catch(function () { st.className = 'form-status err'; st.textContent = f.dataset.err; })
      .then(function () { btn.disabled = false; });
  });
})();
