(() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  let width = canvas.width = window.innerWidth;
  let height = canvas.height = window.innerHeight;

  const nameInput = document.getElementById('name');
  const playBtn = document.getElementById('playBtn');
  const menu = document.getElementById('menu');
  const hud = document.getElementById('hud');
  const leaderboardEl = document.getElementById('leaderboard');
  const statsEl = document.getElementById('stats');

  const mobileStick = document.getElementById('mobileStick');
  const stickBase = document.getElementById('stickBase');
  const stickDot = document.getElementById('stickDot');
  const mobileButtons = document.getElementById('mobileButtons');
  const btnSplit = document.getElementById('btnSplit');
  const btnFeed = document.getElementById('btnFeed');

  window.addEventListener('resize', () => {
    width = canvas.width = window.innerWidth;
    height = canvas.height = window.innerHeight;
  });

  let ws;
  let myId = null;
  let worldSize = 4200;
  let seq = 0;

  const state = { now: 0, me: null, players: [], foods: [], ejects: [], leaderboard: [] };

  function connect() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = proto + '//' + location.host.replace(/\/$/, '');
    ws = new WebSocket(url);

    ws.addEventListener('message', (ev) => {
      const { t, d } = JSON.parse(ev.data);
      if (t === 'hello') { myId = d.id; worldSize = d.worldSize; }
      else if (t === 'state') {
        state.now = d.now; state.me = d.me; state.players = d.players; state.foods = d.foods;
        state.ejects = d.ejects || []; state.leaderboard = d.leaderboard; worldSize = d.worldSize;
      }
    });
    ws.addEventListener('close', () => { setTimeout(() => location.reload(), 1000); });
  }
  connect();

  let mouseX = 0, mouseY = 0;
  let targetWorldX = 0, targetWorldY = 0;
  let cameraX = 0, cameraY = 0, viewScale = 1;

  function send(type, data) { if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify({ t: type, d: data })); }

  function screenToWorld(sx, sy) {
    const scale = viewScale;
    return { x: cameraX + (sx - width/2) / scale, y: cameraY + (sy - height/2) / scale };
  }

  canvas.addEventListener('mousemove', (e) => { mouseX = e.clientX; mouseY = e.clientY; });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') send('split', {});
    else if (e.key.toLowerCase() === 'w') send('feed', {});
  });

  function enableMobileUI() {
    mobileStick.classList.remove('hidden');
    mobileButtons.classList.remove('hidden');

    const baseRect = () => stickBase.getBoundingClientRect();
    let stickCenter = null;
    function updateStickCenter() {
      const rect = baseRect();
      stickCenter = { x: rect.left + rect.width/2, y: rect.top + rect.height/2 };
    }
    updateStickCenter(); window.addEventListener('resize', updateStickCenter);

    function handleTouch(e) {
      e.preventDefault();
      const t = e.changedTouches[0]; if (!t) return;
      const dx = t.clientX - stickCenter.x; const dy = t.clientY - stickCenter.y;
      const mag = Math.hypot(dx, dy);
      const maxR = 50; const clampedR = Math.min(maxR, mag);
      const nx = (dx / (mag || 1)) * clampedR; const ny = (dy / (mag || 1)) * clampedR;
      stickDot.style.transform = `translate(${nx}px, ${ny}px)`;
      const world = screenToWorld(width/2 + nx*8, height/2 + ny*8);
      targetWorldX = world.x; targetWorldY = world.y;
      seq++; send('input', { x: targetWorldX, y: targetWorldY, seq });
    }
    mobileStick.addEventListener('touchstart', handleTouch, { passive: false });
    mobileStick.addEventListener('touchmove', handleTouch, { passive: false });
    mobileStick.addEventListener('touchend', () => { stickDot.style.transform = `translate(0px, 0px)`; }, { passive: false });

    btnSplit.addEventListener('touchstart', (e) => { e.preventDefault(); send('split', {}); }, { passive: false });
    btnFeed.addEventListener('touchstart', (e) => { e.preventDefault(); send('feed', {}); }, { passive: false });
    btnSplit.addEventListener('click', () => send('split', {}));
    btnFeed.addEventListener('click', () => send('feed', {}));
  }
  if (/Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)) enableMobileUI();

  playBtn.addEventListener('click', () => {
    menu.classList.add('hidden'); hud.classList.remove('hidden');
    const name = (nameInput.value || 'Guest').slice(0, 16); send('join', { name });
  });

  function drawGrid() {
    const gridSize = 50;
    const startX = Math.floor((cameraX - width/2 / viewScale) / gridSize) * gridSize;
    const endX = Math.floor((cameraX + width/2 / viewScale) / gridSize) * gridSize;
    const startY = Math.floor((cameraY - height/2 / viewScale) / gridSize) * gridSize;
    const endY = Math.floor((cameraY + height/2 / viewScale) / gridSize) * gridSize;
    ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(255,255,255,0.03)';
    for (let x = startX; x <= endX; x += gridSize) { const sx = (x - cameraX) * viewScale + width/2; ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, height); ctx.stroke(); }
    for (let y = startY; y <= endY; y += gridSize) { const sy = (y - cameraY) * viewScale + height/2; ctx.beginPath(); ctx.moveTo(0, sy); ctx.lineTo(width, sy); ctx.stroke(); }
  }

  function drawCircle(x, y, r, fill, stroke) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI*2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.stroke(); }
  }

  function tick() {
    requestAnimationFrame(tick);

    if (state.me) {
      viewScale = (state.me.viewScale || 1);
      cameraX += (state.me.x - cameraX) * 0.15;
      cameraY += (state.me.y - cameraY) * 0.15;
      if (!/Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)) {
        const world = screenToWorld(mouseX, mouseY);
        targetWorldX = world.x; targetWorldY = world.y; seq++;
        send('input', { x: targetWorldX, y: targetWorldY, seq });
      }
    }

    ctx.clearRect(0, 0, width, height);
    drawGrid();
    if (!state.me) return;

    const half = state.worldSize / 2;
    const left = ( -half - cameraX) * viewScale + width/2;
    const top  = ( -half - cameraY) * viewScale + height/2;
    const boxSize = state.worldSize * viewScale;
    ctx.strokeStyle = 'rgba(255,255,255,0.15)'; ctx.lineWidth = 2; ctx.strokeRect(left, top, boxSize, boxSize);

    for (const f of state.foods) {
      const sx = (f.x - cameraX) * viewScale + width/2;
      const sy = (f.y - cameraY) * viewScale + height/2;
      drawCircle(sx, sy, 2.5 * viewScale, 'rgba(255,255,255,0.6)');
    }

    for (const e of state.ejects) {
      const sx = (e.x - cameraX) * viewScale + width/2;
      const sy = (e.y - cameraY) * viewScale + height/2;
      const r = Math.max(3, Math.sqrt(e.mass) * 2) * viewScale;
      drawCircle(sx, sy, r, 'rgba(255,255,255,0.35)');
    }

    for (const p of state.players) {
      const sx = (p.x - cameraX) * viewScale + width/2;
      const sy = (p.y - cameraY) * viewScale + height/2;
      const r = Math.sqrt(p.mass) * 4 * viewScale;
      ctx.lineWidth = 2;
      drawCircle(sx, sy, r, `hsl(${p.hue} 70% 55% / 0.9)`, 'rgba(0,0,0,0.25)');
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.font = `${Math.max(10, r*0.4)}px sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(p.name, sx, sy);
    }

    leaderboardEl.innerHTML = `<h3>Leaderboard</h3>` + state.leaderboard.map((l, i) => `<div>${i+1}. ${l.name} — ${l.score}</div>`).join('');
    statsEl.innerHTML = `Mass: ${state.me ? Math.floor(state.me.mass) : 0}`;
  }
  tick();
})();