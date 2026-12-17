/* Projects "lab": click a book on the shelf, the robot arm carries it into the CRT TV.
   Robot arm model: reBot-DevArm by Seeed Studio (CERN-OHL-W-2.0), see assets/arm/NOTICE.md */
import * as THREE from 'three';

const lab = document.getElementById('lab');
if (lab) {
  const spines = [...lab.querySelectorAll('.spine')];
  const tv = lab.querySelector('.tv');
  const shows = Object.fromEntries([...lab.querySelectorAll('.tv-show')].map((a) => [a.dataset.slug, a]));
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const wide = matchMedia('(min-width: 901px)');
  let current = null, busy = false, arm = null;

  // ---------- TV ----------
  function tvShow(slug) {
    for (const s of Object.values(shows)) { s.hidden = true; s.classList.remove('boot', 'bye'); }
    const a = shows[slug]; a.hidden = false; tv.classList.add('on');
    void a.offsetWidth; a.classList.add('boot');
    current = slug;
    spines.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.slug === slug)));
  }
  function tvOff() {
    return new Promise((res) => {
      if (!current) return res();
      const a = shows[current];
      const done = () => { a.hidden = true; a.classList.remove('bye', 'boot'); tv.classList.remove('on'); res(); };
      if (reduce) return done();
      a.classList.add('bye'); setTimeout(done, 360);
    });
  }
  async function eject() { if (!busy && current) await ejectNow(); }
  async function ejectNow() {
    const slug = current; await tvOff();
    const b = spines.find((x) => x.dataset.slug === slug); b.classList.remove('out'); b.setAttribute('aria-pressed', 'false');
    if (arm) arm.dropBook();
    current = null;
  }
  lab.querySelectorAll('.tv-eject').forEach((b) => b.addEventListener('click', eject));

  async function choose(slug) {
    if (busy || slug === current) return;
    busy = true; lab.classList.add('busy');
    try {
      if (current) await ejectNow();
      const sp = spines.find((x) => x.dataset.slug === slug);
      if (arm && wide.matches && !reduce) await arm.deliver(sp);
      else sp.classList.add('out');
      tvShow(slug);
      if (!wide.matches) tv.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'nearest' });
    } finally { busy = false; lab.classList.remove('busy'); }
  }
  spines.forEach((b) => b.addEventListener('click', () => choose(b.dataset.slug)));

  // ---------- 3D arm ----------
  const canvas = lab.querySelector('.lab-canvas');
  const pedestal = lab.querySelector('.pedestal');
  const armZone = lab.querySelector('.arm-zone');
  try { if (wide.matches) arm = await makeArm(); } catch (e) { console.warn('arm disabled:', e); arm = null; }

  async function makeArm() {
    const meta = await fetch(new URL('../arm/rebot-arm.json', import.meta.url)).then((r) => r.json());
    const raw = atob(meta.data), bin = new ArrayBuffer(raw.length), u8 = new Uint8Array(bin);
    for (let i = 0; i < raw.length; i++) u8[i] = raw.charCodeAt(i);
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.localClippingEnabled = true;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    const cam = new THREE.OrthographicCamera(0, 1, 0, -1, -4000, 4000);
    cam.position.z = 2000;
    scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x202430, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(-400, 600, 900); scene.add(key);
    const rim = new THREE.DirectionalLight(0x8fe3ff, 1.6); rim.position.set(500, 200, -600); scene.add(rim);

    // build the robot from the URDF data
    const links = {}, joints = {};
    for (const [name, vis] of Object.entries(meta.links)) {
      const g = new THREE.Group(); g.name = name;
      for (const v of vis) {
        const geo = new THREE.BufferGeometry();
        const qp = new Uint16Array(bin, v.pos[0], v.pos[1] * 3), pos = new Float32Array(qp.length);
        for (let i = 0; i < qp.length; i++) pos[i] = v.qmin[i % 3] + qp[i] * v.qscale[i % 3];
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geo.setIndex(new THREE.BufferAttribute(v.idx[2] === 16 ? new Uint16Array(bin, v.idx[0], v.idx[1]) : new Uint32Array(bin, v.idx[0], v.idx[1]), 1));
        geo.computeVertexNormals();
        const c = v.color.map((x) => Math.max(x, 0.13));
        const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace), metalness: 0.25, roughness: 0.5 }));
        m.position.fromArray(v.xyz); m.rotation.set(v.rpy[0], v.rpy[1], v.rpy[2], 'ZYX');
        g.add(m);
      }
      links[name] = g;
    }
    for (const j of meta.joints) {
      const o = new THREE.Group(); o.position.fromArray(j.xyz); o.rotation.set(j.rpy[0], j.rpy[1], j.rpy[2], 'ZYX');
      const mo = new THREE.Group(); o.add(mo); mo.add(links[j.child]); links[j.parent].add(o);
      joints[j.name] = { mo, axis: new THREE.Vector3().fromArray(j.axis), type: j.type, limit: j.limit };
    }
    const robot = new THREE.Group(); const root = links.base_link;
    root.rotation.x = -Math.PI / 2; robot.add(root); scene.add(robot);
    const setJ = (n, v) => { const j = joints[n]; if (!j) return; if (j.type === 'prismatic') j.mo.position.copy(j.axis).multiplyScalar(v); else j.mo.quaternion.setFromAxisAngle(j.axis, v); };
    const grip = (w) => { setJ('finger_left', w); setJ('finger_right', -w); };

    const wrist = links.link6, endL = links.end_link;
    const P = new THREE.Vector3(), W = new THREE.Vector3();
    const GRASP = -0.025; // metres past end_link along the approach direction
    function tipPose() {
      robot.updateMatrixWorld(true);
      endL.getWorldPosition(P); wrist.getWorldPosition(W);
      const dx = P.x - W.x, dy = P.y - W.y, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
      const s = robot.scale.x * GRASP;
      return [P.x + ux * s, P.y + uy * s, Math.atan2(dy, dx)];
    }
    const IKJ = ['joint2', 'joint3', 'joint4'];
    let q = [-0.9, -1.7, 0.3], j1 = 0;
    const apply = () => { setJ('joint1', j1); IKJ.forEach((n, i) => setJ(n, q[i])); };
    const clampQ = () => IKJ.forEach((n, i) => { const l = joints[n].limit; q[i] = Math.min(l[1], Math.max(l[0], q[i])); });

    // base yaws that put the arm in the screen plane, reaching left (shelf) or right (TV slot),
    // each turned a little toward the viewer for depth
    let jL = 0, jR = 0;
    function calibrate() {
      const pick = (sign) => {
        let best = null;
        for (let a = -2.8; a <= 2.8; a += 0.02) {
          j1 = a; q = [-0.9, -1.7, 0.3]; apply(); robot.updateMatrixWorld(true);
          endL.getWorldPosition(P); links.base_link.getWorldPosition(W);
          const dx = (P.x - W.x) * sign, dz = P.z - W.z;
          const sc = dx > 0 ? Math.abs(dz) / dx : 1e9;
          if (!best || sc < best.sc) best = { a, sc };
        }
        const t = 0.32, opts = [best.a + t, best.a - t].filter((x) => x > -2.8 && x < 2.8);
        let bz = -1e9, ba = best.a;
        for (const o of opts) { j1 = o; apply(); robot.updateMatrixWorld(true); endL.getWorldPosition(P); if (P.z > bz) { bz = P.z; ba = o; } }
        return ba;
      };
      jL = pick(-1); jR = pick(1); j1 = jL;
    }
    calibrate();

    function solve(tx, ty, ta, iters = 12) {
      const wA = 140; // weight of the orientation error (px per rad)
      for (let it = 0; it < iters; it++) {
        apply(); const [x, y, a] = tipPose();
        let da = ta - a; da = Math.atan2(Math.sin(da), Math.cos(da));
        const e = [tx - x, ty - y, wA * da];
        if (Math.hypot(e[0], e[1]) < 0.5 && Math.abs(da) < 0.01) break;
        const J = [[], [], []];
        for (let i = 0; i < 3; i++) {
          const h = 1e-3; q[i] += h; apply(); const [x2, y2, a2] = tipPose(); q[i] -= h;
          let d = a2 - a; d = Math.atan2(Math.sin(d), Math.cos(d));
          J[0][i] = (x2 - x) / h; J[1][i] = (y2 - y) / h; J[2][i] = wA * d / h;
        }
        // damped least squares: dq = J^T (J J^T + l^2 I)^-1 e
        const lam = 40, A = [[0,0,0],[0,0,0],[0,0,0]];
        for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) { let s = 0; for (let k = 0; k < 3; k++) s += J[r][k] * J[c][k]; A[r][c] = s + (r === c ? lam * lam : 0); }
        const y3 = solve3(A, e);
        for (let i = 0; i < 3; i++) { let s = 0; for (let r = 0; r < 3; r++) s += J[r][i] * y3[r]; q[i] += Math.max(-0.3, Math.min(0.3, s)); }
        clampQ();
      }
      apply();
    }
    function solve3(A, b) {
      const m = A.map((r, i) => [...r, b[i]]);
      for (let i = 0; i < 3; i++) {
        let p = i; for (let r = i + 1; r < 3; r++) if (Math.abs(m[r][i]) > Math.abs(m[p][i])) p = r;
        [m[i], m[p]] = [m[p], m[i]];
        for (let r = 0; r < 3; r++) if (r !== i) { const f = m[r][i] / m[i][i]; for (let c = i; c < 4; c++) m[r][c] -= f * m[i][c]; }
      }
      return m.map((r, i) => r[3] / r[i]);
    }

    // ---------- layout: map page pixels to world (1 world unit = 1 css px) ----------
    let Wd = 1, Hd = 1, slot = { x: 0, y: 0 }, home = { x: 0, y: 0 };
    const local = (el) => { const r = el.getBoundingClientRect(), c = canvas.getBoundingClientRect(); return { x: r.left - c.left, y: r.top - c.top, w: r.width, h: r.height }; };
    const toW = (x, y) => ({ x, y: -y });
    function layout() {
      const shelf = lab.querySelector('.shelf'), tvSlot = lab.querySelector('.tv-slot');
      Wd = canvas.clientWidth; Hd = canvas.clientHeight;
      renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.setSize(Wd, Hd, false);
      cam.left = 0; cam.right = Wd; cam.top = 0; cam.bottom = -Hd; cam.updateProjectionMatrix();
      const pd = local(pedestal), b = toW(pd.x + pd.w / 2, pd.y);
      const ts = local(tvSlot); slot = toW(ts.x + ts.w / 2, ts.y);
      // scale the arm so every book top and the TV slot sit inside its comfortable workspace
      let k = 320;
      for (const sp of spines) { const r = local(sp), p = toW(r.x + r.w / 2, r.y); k = Math.max(k, (b.x - p.x) / 0.42, (p.y + 50 - b.y) / 0.25); }
      const tallest = Math.max(...spines.map((sp) => sp.offsetHeight));
      k = Math.max(k, (slot.x - b.x) / 0.42, (slot.y + tallest + 40 - b.y) / 0.25);
      k = Math.min(1100, k);
      robot.scale.setScalar(k); robot.position.set(b.x, b.y, 0);
      home = { x: b.x - 0.1 * k, y: b.y + 0.22 * k };
      clip.constant = -slot.y; // book disappears below the slot
      j1 = jL; solve(home.x, home.y, -Math.PI / 2, 60);
    }

    // ---------- the book being carried ----------
    const clip = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    let book = null;
    function makeBook(sp) {
      const r = local(sp), w = r.w, h = r.h, d = 46;
      const cv = document.createElement('canvas'); cv.width = Math.round(w * 2); cv.height = Math.round(h * 2);
      const g = cv.getContext('2d'), col = getComputedStyle(sp).backgroundColor;
      g.fillStyle = col; g.fillRect(0, 0, cv.width, cv.height);
      g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(0, 0, cv.width, 8); g.fillRect(0, 0, 8, cv.height);
      g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(0, cv.height - 8, cv.width, 8); g.fillRect(cv.width - 8, 0, 8, cv.height);
      const flat = w > h, fs = Math.round(Math.min(cv.width, cv.height) * 0.62);
      g.save(); g.translate(cv.width / 2, cv.height / 2); if (!flat) g.rotate(-Math.PI / 2);
      g.fillStyle = '#071015'; g.font = `600 ${fs}px Handjet, Inter, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(sp.textContent.trim(), 0, 0); g.restore();
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
      const side = new THREE.MeshStandardMaterial({ color: col, roughness: 0.7, clippingPlanes: [clip] });
      const front = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, clippingPlanes: [clip] });
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [side, side, side, side, front, side]);
      const c = toW(r.x + w / 2, r.y + h / 2); m.position.set(c.x, c.y, 0);
      scene.add(m); return { m, w, h };
    }

    // ---------- motion ----------
    let tgt = { x: 0, y: 0 }, gripW = 0.035;
    const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const frame = () => new Promise(requestAnimationFrame);
    async function moveTo(x, y, speed = 900) {
      const sx = tgt.x, sy = tgt.y, dist = Math.hypot(x - sx, y - sy), T = Math.max(0.25, dist / speed);
      const t0 = performance.now();
      for (;;) {
        await frame();
        const t = Math.min(1, (performance.now() - t0) / 1000 / T), e = ease(t);
        tgt.x = sx + (x - sx) * e; tgt.y = sy + (y - sy) * e;
        solve(tgt.x, tgt.y, -Math.PI / 2, t >= 1 ? 80 : 20); draw();
        if (t >= 1) return;
      }
    }
    async function setGrip(w, ms = 260) {
      const s = gripW, t0 = performance.now();
      for (;;) { await frame(); const t = Math.min(1, (performance.now() - t0) / ms); gripW = s + (w - s) * t; grip(gripW); draw(); if (t >= 1) return; }
    }
    async function slide(obj, dy, ms) {
      const s = obj.position.y, t0 = performance.now();
      for (;;) { await frame(); const t = Math.min(1, (performance.now() - t0) / ms); obj.position.y = s + dy * ease(t); draw(); if (t >= 1) return; }
    }
    let carry = null; // offset of the carried book from the grasp point (book stays upright)
    const draw = () => {
      if (carry && book) { const [x, y] = tipPose(); endL.getWorldPosition(P); book.m.position.set(x + carry.x, y + carry.y, P.z + 30); }
      renderer.render(scene, cam);
    };

    async function turnTo(target, ms = 900) {
      const s0 = j1, t0 = performance.now();
      for (;;) { await frame(); const t = Math.min(1, (performance.now() - t0) / ms); j1 = s0 + (target - s0) * ease(t); apply(); draw(); if (t >= 1) break; }
      const [x, y] = tipPose(); tgt = { x, y };
    }
    async function deliver(sp) {
      layout(); j1 = jL;
      const r = local(sp), top = toW(r.x + r.w / 2, r.y);
      book = makeBook(sp); sp.classList.add('out');
      await moveTo(top.x, top.y + 50);
      await setGrip(0.045);
      await moveTo(top.x, top.y - r.h * 0.5, 500);
      await setGrip(0.012);
      { const [x, y] = tipPose(); carry = { x: book.m.position.x - x, y: book.m.position.y - y }; }
      const lift = Math.max(top.y + 50, slot.y + book.h + 30);
      await moveTo(top.x, lift, 500);
      await moveTo(robot.position.x - 0.12 * robot.scale.x, lift, 700);
      await turnTo(jR);
      await moveTo(slot.x, lift, 700);
      await moveTo(slot.x, slot.y + book.h * 0.6, 500);
      carry = null;
      await setGrip(0.04, 180);
      const up = moveTo(slot.x, lift, 600);
      await slide(book.m, -book.h * 1.6, 380);
      scene.remove(book.m); book = null;
      await up; await turnTo(jL);
      await moveTo(home.x, home.y, 900); await setGrip(0.035);
    }
    function dropBook() { carry = null; if (book) { scene.remove(book.m); book = null; } draw(); }

    tgt = { ...home };
    layout(); tgt = { ...home }; grip(gripW); draw();
    new ResizeObserver(() => { if (!busy) { layout(); tgt = { ...home }; draw(); } }).observe(lab);
    document.fonts?.ready.then(() => { layout(); draw(); });
    if (location.hash === '#debug-lab') window.__lab = { robot, links, joints, setJ, apply, tipPose, solve, layout, get q() { return q; }, set q(v) { q = v; }, get j1() { return j1; }, get home() { return home; }, get slot() { return slot; }, THREE, draw };
    return { deliver, dropBook };
  }
}
