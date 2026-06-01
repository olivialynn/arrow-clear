'use strict';

const COLORS = [
  '#e74c3c','#3498db','#2ecc71','#f1c40f',
  '#9b59b6','#1abc9c','#e67e22','#e91e63',
  '#00bcd4','#ff5722','#8bc34a','#ff9800',
];

const DIRS = {
  up:    {dx:  0, dy: -1},
  down:  {dx:  0, dy:  1},
  left:  {dx: -1, dy:  0},
  right: {dx:  1, dy:  0},
};
const DIR_KEYS = ['up', 'down', 'left', 'right'];
const OPPOSITE = {up: 'down', down: 'up', left: 'right', right: 'left'};

// ── State ─────────────────────────────────────────────────────────────────────
let boardW = 10, boardH = 10;
let grid  = [];     // grid[y][x] = arrowId | null
let arrows = {};    // id → Arrow
let won    = false;
let gen    = 0;     // increments each new game; lets stale anim frames bail early
let hintId = null;  // id of the arrow currently being hinted, or null

// ── Canvas ────────────────────────────────────────────────────────────────────
const canvas = document.getElementById('canvas');
const ctx    = canvas.getContext('2d');
let cellSize = 60;

function sizeCanvas() {
  const ui     = document.getElementById('ui');
  const pad    = 20;
  const availW = window.innerWidth  - pad;
  const availH = window.innerHeight - ui.offsetHeight - pad * 2;
  const aspect = boardW / boardH;
  let w, h;
  if (availW / availH <= aspect) {
    w = availW; h = w / aspect;
  } else {
    h = availH; w = h * aspect;
  }
  const dp = window.devicePixelRatio || 1;
  canvas.style.width  = Math.round(w) + 'px';
  canvas.style.height = Math.round(h) + 'px';
  canvas.width  = Math.round(w * dp);
  canvas.height = Math.round(h * dp);
  cellSize = canvas.width / boardW;
}

function resize() {
  sizeCanvas();
  render();
}

// ── New game ──────────────────────────────────────────────────────────────────
function newGame() {
  won    = false;
  gen++;
  hintId = null;
  buildBoard();
  resize();
}

// ── Board generation (constructive — always solvable by design) ───────────────
// Place arrows one at a time. Each arrow's forward path must be clear in the
// current grid at placement time. Arrow N is placed last → clearable first;
// arrow 1 is placed first → clearable last. Clearing order: N, N-1, …, 1.
// Body cells are also forbidden from entering the forward path, which would
// otherwise make the arrow block itself.
function buildBoard() {
  grid   = Array.from({length: boardH}, () => Array(boardW).fill(null));
  arrows = {};
  let id = 1;
  let a;
  while ((a = constructArrow(id)) !== null) {
    arrows[id] = a;
    for (const c of a.cells) grid[c.y][c.x] = id;
    id++;
  }
}

function constructArrow(id) {
  const maxLen = Math.max(3, Math.min(10, Math.floor(Math.min(boardW, boardH) * 0.6)));

  const empty = [];
  for (let y = 0; y < boardH; y++)
    for (let x = 0; x < boardW; x++)
      if (!grid[y][x]) empty.push({x, y});
  if (!empty.length) return null;

  // Shrink max arrow length as the board fills up so later arrows still fit.
  const emptyRatio = empty.length / (boardW * boardH);
  const capLen = emptyRatio >= 0.45
    ? maxLen
    : Math.max(2, Math.ceil(maxLen * emptyRatio * 2.5));
  const goalLen = 2 + rnd(Math.max(1, capLen - 1));

  for (const head of shuffle(empty)) {
    for (const headDir of shuffle([...DIR_KEYS])) {
      const {dx, dy} = DIRS[headDir];

      // The cell directly behind the head must be empty so the arrowhead
      // never appears at a bend.
      const prevX = head.x - dx, prevY = head.y - dy;
      if (prevX < 0 || prevY < 0 || prevX >= boardW || prevY >= boardH) continue;
      if (grid[prevY][prevX] !== null) continue;

      // Forward path must be entirely clear in the current grid
      const fwdSet = new Set();
      let ok = true;
      let fx = head.x + dx, fy = head.y + dy;
      while (fx >= 0 && fy >= 0 && fx < boardW && fy < boardH) {
        if (grid[fy][fx] !== null) { ok = false; break; }
        fwdSet.add(`${fx},${fy}`);
        fx += dx; fy += dy;
      }
      if (!ok) continue;

      // Body: mandatory straight segment (prev → head), then snake freely
      const cells   = [{...head}, {x: prevX, y: prevY}];
      const seen    = new Set([`${head.x},${head.y}`, `${prevX},${prevY}`]);
      let lastDir   = OPPOSITE[headDir];

      for (let s = 2; s < goalLen; s++) {
        const cur  = cells[cells.length - 1];
        const opts = shuffle([lastDir, lastDir, lastDir, ...DIR_KEYS]);
        let moved  = false;
        for (const d of opts) {
          const {dx: bx, dy: by} = DIRS[d];
          const nx = cur.x + bx, ny = cur.y + by;
          if (nx >= 0 && ny >= 0 && nx < boardW && ny < boardH
              && !grid[ny][nx]
              && !seen.has(`${nx},${ny}`)
              && !fwdSet.has(`${nx},${ny}`)) {
            cells.push({x: nx, y: ny});
            seen.add(`${nx},${ny}`);
            lastDir = d;
            moved   = true;
            break;
          }
        }
        if (!moved) break;
      }

      // Reverse so cells[0]=tail, cells[last]=head
      cells.reverse();

      return {
        id,
        cells,
        headPos:  cells[cells.length - 1],
        headDir,
        color:    COLORS[(id - 1) % COLORS.length],
        cleared:  false,
        opacity:  1.0,
        flash:    false,
        crawling: false,
        crawlPos: 0,
        crawlLen: 0,
      };
    }
  }
  return null;
}

// ── Clearability ──────────────────────────────────────────────────────────────
function pathFree(arrow, g) {
  let {x, y}    = arrow.headPos;
  const {dx, dy} = DIRS[arrow.headDir];
  x += dx; y += dy;
  while (x >= 0 && y >= 0 && x < boardW && y < boardH) {
    if (g[y][x]) return false;
    x += dx; y += dy;
  }
  return true;
}

function isClearable(arrow) {
  return !arrow.cleared && pathFree(arrow, grid);
}

// ── Interaction ───────────────────────────────────────────────────────────────
function tap(px, py) {
  if (won) { newGame(); return; }
  hintId = null; // any tap dismisses the hint

  const gx = Math.floor(px / cellSize);
  const gy = Math.floor(py / cellSize);
  if (gx < 0 || gy < 0 || gx >= boardW || gy >= boardH) return;

  const id = grid[gy][gx];
  if (!id) return;
  const arrow = arrows[id];

  if (!isClearable(arrow)) {
    flashBad(arrow);
    return;
  }

  // Remove from grid immediately so subsequent arrows see it as free
  for (const c of arrow.cells) grid[c.y][c.x] = null;
  slideOut(arrow, gen);
}

function flashBad(arrow) {
  arrow.flash = true;
  render();
  setTimeout(() => { arrow.flash = false; render(); }, 200);
}

function slideOut(arrow, g) {
  // Count how many cells from head to board edge (in headDir)
  const {dx, dy} = DIRS[arrow.headDir];
  let {x, y} = arrow.headPos;
  let exitCells = 1; // need at least 1 step beyond head to fully clear
  x += dx; y += dy;
  while (x >= 0 && y >= 0 && x < boardW && y < boardH) {
    exitCells++;
    x += dx; y += dy;
  }

  const crawlLen   = Math.max(0, arrow.cells.length - 1);
  const totalCells = crawlLen + exitCells;

  arrow.crawling = true;
  arrow.crawlPos = 0;
  arrow.crawlLen = crawlLen;

  const t0  = performance.now();
  const dur = Math.min(650, Math.max(260, totalCells * 60));

  function frame(now) {
    if (gen !== g) return;
    const p = Math.min(1, (now - t0) / dur);
    arrow.crawlPos = p * totalCells;
    render();
    if (p < 1) {
      requestAnimationFrame(frame);
    } else {
      arrow.cleared  = true;
      arrow.crawling = false;
      render();
      checkWin();
    }
  }
  requestAnimationFrame(frame);
}

// ── Hint ──────────────────────────────────────────────────────────────────────
function showHint() {
  if (won) return;
  const clearable = Object.values(arrows).filter(isClearable);
  if (!clearable.length) return;

  // Pick a random clearable arrow (re-roll if same as current hint)
  let pick = clearable[rnd(clearable.length)];
  if (clearable.length > 1 && pick.id === hintId)
    pick = clearable[(clearable.indexOf(pick) + 1) % clearable.length];

  hintId = pick.id;
  pulseHint();
}

function pulseHint() {
  if (!hintId) return;
  render();
  requestAnimationFrame(pulseHint);
}

function checkWin() {
  if (Object.values(arrows).every(a => a.cleared)) {
    won = true;
    render();
  }
}

// ── Rendering ─────────────────────────────────────────────────────────────────
function render() {
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth   = 1;
  for (let i = 0; i <= boardW; i++) {
    const p = i * cellSize;
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, H); ctx.stroke();
  }
  for (let i = 0; i <= boardH; i++) {
    const p = i * cellSize;
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(W, p); ctx.stroke();
  }

  for (const a of Object.values(arrows)) {
    if (!a.cleared) drawArrow(a);
  }

  if (won) drawWin();
}

function drawArrow(a) {
  const col    = a.flash ? '#ff3a3a' : a.color;
  const hinted = a.id === hintId;

  ctx.save();
  ctx.globalAlpha = a.opacity;
  ctx.strokeStyle = col;
  ctx.fillStyle   = col;
  ctx.lineCap     = 'round';
  ctx.lineJoin    = 'round';
  ctx.lineWidth   = cellSize * 0.15;

  if (hinted) {
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.007);
    ctx.shadowColor = col;
    ctx.shadowBlur  = cellSize * 0.6 * pulse;
  }

  if (a.crawling) {
    drawCrawling(a);
  } else {
    drawBody(a);
    drawHead(a.headPos.x * cellSize + cellSize / 2,
             a.headPos.y * cellSize + cellSize / 2,
             a.headDir);
  }

  ctx.restore();
}

// Static (non-animating) body
function drawBody(a) {
  if (a.cells.length === 1) {
    const cx = a.cells[0].x * cellSize + cellSize / 2;
    const cy = a.cells[0].y * cellSize + cellSize / 2;
    ctx.beginPath();
    ctx.arc(cx, cy, cellSize * 0.1, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    for (let i = 0; i < a.cells.length; i++) {
      const cx = a.cells[i].x * cellSize + cellSize / 2;
      const cy = a.cells[i].y * cellSize + cellSize / 2;
      i === 0 ? ctx.moveTo(cx, cy) : ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }
}

// Crawl animation: draw only the arc-length window [tailS, headS] of the
// extended path. Both ends advance at the same speed, so bends straighten
// naturally as the tail traces them.
function drawCrawling(a) {
  const pts  = buildCrawlPath(a);
  const lens = arcLengths(pts);
  const tailS = a.crawlPos * cellSize;
  const headS = (a.crawlPos + a.crawlLen) * cellSize;
  const maxS  = lens[lens.length - 1];

  if (tailS >= maxS) return;
  const clampHead = Math.min(headS, maxS);

  const headPt = ptAtArc(pts, lens, clampHead);

  if (clampHead - tailS < 1) {
    ctx.beginPath();
    ctx.arc(headPt.x, headPt.y, cellSize * 0.1, 0, Math.PI * 2);
    ctx.fill();
  } else {
    drawArcSegment(pts, lens, tailS, clampHead);
  }

  drawHead(headPt.x, headPt.y, a.headDir);
}

// Full path for crawl: original cell centers + long extension in headDir
function buildCrawlPath(a) {
  const pts = a.cells.map(c => ({
    x: c.x * cellSize + cellSize / 2,
    y: c.y * cellSize + cellSize / 2,
  }));
  const {dx, dy} = DIRS[a.headDir];
  const last = pts[pts.length - 1];
  const ext = (Math.max(boardW, boardH) + 2) * cellSize;
  pts.push({
    x: last.x + dx * ext,
    y: last.y + dy * ext,
  });
  return pts;
}

function arcLengths(pts) {
  const lens = [0];
  for (let i = 1; i < pts.length; i++) {
    const ex = pts[i].x - pts[i-1].x, ey = pts[i].y - pts[i-1].y;
    lens.push(lens[i-1] + Math.sqrt(ex*ex + ey*ey));
  }
  return lens;
}

function ptAtArc(pts, lens, s) {
  if (s <= 0) return {...pts[0]};
  if (s >= lens[lens.length - 1]) return {...pts[pts.length - 1]};
  for (let i = 1; i < lens.length; i++) {
    if (s <= lens[i]) {
      const t = (s - lens[i-1]) / (lens[i] - lens[i-1]);
      return {
        x: pts[i-1].x + t * (pts[i].x - pts[i-1].x),
        y: pts[i-1].y + t * (pts[i].y - pts[i-1].y),
      };
    }
  }
  return {...pts[pts.length - 1]};
}

function drawArcSegment(pts, lens, s0, s1) {
  const start = ptAtArc(pts, lens, s0);
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  for (let i = 1; i < pts.length; i++) {
    if (lens[i] <= s0) continue;
    if (lens[i-1] >= s1) break;
    if (lens[i] >= s1) {
      const end = ptAtArc(pts, lens, s1);
      ctx.lineTo(end.x, end.y);
      break;
    }
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.stroke();
}

function drawHead(hx, hy, dir) {
  const {dx, dy} = DIRS[dir];
  const tip = cellSize * 0.43;
  const wid = cellSize * 0.22;
  const bak = cellSize * 0.16;
  ctx.beginPath();
  ctx.moveTo(hx + dx * tip,            hy + dy * tip);
  ctx.lineTo(hx - dy * wid - dx * bak, hy + dx * wid - dy * bak);
  ctx.lineTo(hx + dy * wid - dx * bak, hy - dx * wid - dy * bak);
  ctx.closePath();
  ctx.fill();
}

function drawWin() {
  const W  = canvas.width, H = canvas.height;
  const fs = cellSize * 0.9;

  ctx.fillStyle = 'rgba(0,0,0,0.72)';
  ctx.fillRect(0, 0, W, H);

  ctx.textAlign    = 'center';
  ctx.textBaseline = 'middle';

  ctx.font      = `${fs}px sans-serif`;
  ctx.fillStyle = '#fff';
  ctx.fillText('🎉', W / 2, H / 2 - fs * 0.55);

  ctx.font      = `bold ${fs * 0.46}px system-ui, sans-serif`;
  ctx.fillText('Cleared!', W / 2, H / 2 + fs * 0.1);

  ctx.font      = `${fs * 0.28}px system-ui, sans-serif`;
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.fillText('tap to play again', W / 2, H / 2 + fs * 0.68);
}

// ── Canvas sizing ─────────────────────────────────────────────────────────────
function getCanvasPos(clientX, clientY) {
  const r  = canvas.getBoundingClientRect();
  const sx = canvas.width  / r.width;
  const sy = canvas.height / r.height;
  return [(clientX - r.left) * sx, (clientY - r.top) * sy];
}

// ── Events ────────────────────────────────────────────────────────────────────
canvas.addEventListener('touchstart', e => {
  e.preventDefault();
  const t = e.touches[0];
  const [px, py] = getCanvasPos(t.clientX, t.clientY);
  tap(px, py);
}, {passive: false});

canvas.addEventListener('click', e => {
  const [px, py] = getCanvasPos(e.clientX, e.clientY);
  tap(px, py);
});

window.addEventListener('resize', resize);

document.querySelectorAll('.sz').forEach(b => {
  b.addEventListener('click', () => {
    document.querySelectorAll('.sz').forEach(x => x.classList.remove('on'));
    b.classList.add('on');
    boardW = +b.dataset.w;
    boardH = +b.dataset.h;
    newGame();
  });
});

document.getElementById('btn-new').addEventListener('click', newGame);
document.getElementById('btn-hint').addEventListener('click', showHint);

// ── Utilities ─────────────────────────────────────────────────────────────────
function rnd(n) { return Math.floor(Math.random() * n); }
function cellKey({x, y}) { return `${x},${y}`; }

function shuffle(a) {
  a = [...a];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rnd(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ── PWA ───────────────────────────────────────────────────────────────────────
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

// ── Boot ──────────────────────────────────────────────────────────────────────
newGame();
