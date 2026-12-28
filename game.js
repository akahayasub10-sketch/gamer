(() => {
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');

  // UI Elements
  const hud = document.getElementById('hud');
  const cashValue = document.getElementById('cashValue');
  const deliveriesValue = document.getElementById('deliveriesValue');
  const comboValue = document.getElementById('comboValue');
  const timerValue = document.getElementById('timerValue');
  const timerCard = document.getElementById('timerCard');
  const missionBanner = document.getElementById('missionBanner');
  const missionText = document.getElementById('missionText');
  const speedValue = document.getElementById('speedValue');
  const boostBar = document.getElementById('boostBar');
  const toastEl = document.getElementById('toast');
  const muteBtn = document.getElementById('muteBtn');

  const startScreen = document.getElementById('startScreen');
  const pauseScreen = document.getElementById('pauseScreen');
  const gameOverScreen = document.getElementById('gameOverScreen');

  const startBtn = document.getElementById('startBtn');
  const resumeBtn = document.getElementById('resumeBtn');
  const restartPauseBtn = document.getElementById('restartPauseBtn');
  const restartBtn = document.getElementById('restartBtn');

  const finalCash = document.getElementById('finalCash');
  const finalDeliveries = document.getElementById('finalDeliveries');
  const finalCombo = document.getElementById('finalCombo');
  const highScoreEl = document.getElementById('highScore');

  // Audio Context (synthesized arcade SFX)
  let audioCtx = null;
  let muted = false;

  function ensureAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  }

  function playTone(freq, duration, type = 'sine', volume = 0.12, slideTo = null) {
    if (muted || !audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    }
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  function playPickupSfx() {
    playTone(520, 0.09, 'triangle', 0.15);
    setTimeout(() => playTone(780, 0.14, 'triangle', 0.15), 70);
  }

  function playDropoffSfx() {
    playTone(587, 0.08, 'sine', 0.16);
    setTimeout(() => playTone(880, 0.1, 'sine', 0.16), 70);
    setTimeout(() => playTone(1174, 0.2, 'sine', 0.16), 140);
  }

  function playCrashSfx() {
    playTone(130, 0.18, 'sawtooth', 0.18, 45);
  }

  function playHornSfx() {
    playTone(340, 0.16, 'sawtooth', 0.09);
    playTone(425, 0.16, 'sawtooth', 0.08);
  }

  // World & City Grid Constants
  const BLOCK_SIZE = 280;
  const ROAD_WIDTH = 130;
  const CELL_SIZE = BLOCK_SIZE + ROAD_WIDTH; // 410
  const GRID_COLS = 7;
  const GRID_ROWS = 7;
  const WORLD_W = GRID_COLS * CELL_SIZE + ROAD_WIDTH;
  const WORLD_H = GRID_ROWS * CELL_SIZE + ROAD_WIDTH;

  const BUILDING_COLORS = ['#2b313c', '#353d4b', '#242933', '#3d4554', '#2f3640'];
  const TRAFFIC_COLORS = ['#e056fd', '#686de0', '#30336b', '#eb4d4b', '#22a6b3', '#f0932b', '#badc58'];

  // Game State
  let state = 'start'; // 'start' | 'playing' | 'paused' | 'gameover'
  let keys = {};
  let buildings = [];
  let roadSpots = [];
  let traffic = [];
  let particles = [];
  let skidMarks = [];

  let cash = 0;
  let deliveries = 0;
  let combo = 1;
  let bestCombo = 1;
  let timeLeft = 60;
  let highScore = Number(localStorage.getItem('taxi_rush_highscore') || 0);

  let toastTimeout = null;
  let lastBeepSecond = -1;

  // Player Taxi
  const player = {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    angle: 0,
    width: 26,
    height: 48,
    boost: 100,
    boosting: false,
    hasPassenger: false,
    missionStartTime: 0,
  };

  // Current Mission Target
  let mission = {
    type: 'pickup', // 'pickup' | 'dropoff'
    x: 0,
    y: 0,
    radius: 42,
    reward: 0,
    passengerColor: '#38bdf8',
  };

  function resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }
  window.addEventListener('resize', resize);
  resize();

  function buildCity() {
    buildings = [];
    roadSpots = [];

    for (let r = 0; r < GRID_ROWS; r++) {
      for (let c = 0; c < GRID_COLS; c++) {
        const bx = ROAD_WIDTH + c * CELL_SIZE;
        const by = ROAD_WIDTH + r * CELL_SIZE;
        const isPark = (r === 3 && c === 3) || (r === 1 && c === 5) || (r === 5 && c === 1);
        buildings.push({
          x: bx,
          y: by,
          w: BLOCK_SIZE,
          h: BLOCK_SIZE,
          isPark,
          color: BUILDING_COLORS[(r * 3 + c) % BUILDING_COLORS.length],
          roofColor: '#1b2028',
        });
      }
    }

    // Valid pickup/dropoff spots along roads near intersections
    for (let r = 0; r <= GRID_ROWS; r++) {
      for (let c = 0; c <= GRID_COLS; c++) {
        const ix = c * CELL_SIZE + ROAD_WIDTH / 2;
        const iy = r * CELL_SIZE + ROAD_WIDTH / 2;
        if (c < GRID_COLS) {
          roadSpots.push({ x: ix + CELL_SIZE * 0.5, y: iy });
        }
        if (r < GRID_ROWS) {
          roadSpots.push({ x: ix, y: iy + CELL_SIZE * 0.5 });
        }
      }
    }
  }

  function spawnTraffic() {
    traffic = [];
    const count = 18;
    for (let i = 0; i < count; i++) {
      const horizontal = i % 2 === 0;
      const laneOffset = 28;
      if (horizontal) {
        const row = Math.floor(Math.random() * (GRID_ROWS + 1));
        const dir = Math.random() < 0.5 ? 1 : -1;
        const y = row * CELL_SIZE + ROAD_WIDTH / 2 + dir * laneOffset;
        const x = Math.random() * WORLD_W;
        traffic.push({
          x,
          y,
          angle: dir === 1 ? 0 : Math.PI,
          speed: 110 + Math.random() * 80,
          dir,
          horizontal: true,
          w: 44,
          h: 24,
          color: TRAFFIC_COLORS[i % TRAFFIC_COLORS.length],
        });
      } else {
        const col = Math.floor(Math.random() * (GRID_COLS + 1));
        const dir = Math.random() < 0.5 ? 1 : -1;
        const x = col * CELL_SIZE + ROAD_WIDTH / 2 - dir * laneOffset;
        const y = Math.random() * WORLD_H;
        traffic.push({
          x,
          y,
          angle: dir === 1 ? Math.PI / 2 : -Math.PI / 2,
          speed: 110 + Math.random() * 80,
          dir,
          horizontal: false,
          w: 44,
          h: 24,
          color: TRAFFIC_COLORS[i % TRAFFIC_COLORS.length],
        });
      }
    }
  }

  function pickSpotFarFrom(x, y, minDist) {
    let candidates = roadSpots.filter((s) => Math.hypot(s.x - x, s.y - y) >= minDist);
    if (candidates.length === 0) candidates = roadSpots;
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  function spawnPickup() {
    const spot = pickSpotFarFrom(player.x, player.y, 450);
    mission = {
      type: 'pickup',
      x: spot.x,
      y: spot.y,
      radius: 44,
      reward: 0,
      passengerColor: TRAFFIC_COLORS[Math.floor(Math.random() * TRAFFIC_COLORS.length)],
    };
    missionBanner.classList.remove('dropoff');
    missionText.textContent = 'PICK UP PASSENGER';
  }

  function spawnDropoff() {
    const spot = pickSpotFarFrom(player.x, player.y, 750);
    const dist = Math.hypot(spot.x - player.x, spot.y - player.y);
    mission = {
      type: 'dropoff',
      x: spot.x,
      y: spot.y,
      radius: 48,
      reward: Math.round(45 + dist * 0.06),
      passengerColor: mission.passengerColor,
    };
    player.missionStartTime = performance.now();
    missionBanner.classList.add('dropoff');
    missionText.textContent = `DROP OFF (+$${mission.reward})`;
  }

  function showToast(msg, color = '#10b981') {
    toastEl.textContent = msg;
    toastEl.style.background = color;
    toastEl.classList.remove('hidden');
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
      toastEl.classList.add('hidden');
    }, 1700);
  }

  function resetGame() {
    buildCity();
    spawnTraffic();
    particles = [];
    skidMarks = [];

    player.x = 3 * CELL_SIZE + ROAD_WIDTH / 2;
    player.y = 3 * CELL_SIZE + ROAD_WIDTH / 2;
    player.vx = 0;
    player.vy = 0;
    player.angle = -Math.PI / 2;
    player.boost = 100;
    player.boosting = false;
    player.hasPassenger = false;

    cash = 0;
    deliveries = 0;
    combo = 1;
    bestCombo = 1;
    timeLeft = 60;
    lastBeepSecond = -1;

    spawnPickup();
    updateHUD();
  }

  function startGame() {
    ensureAudio();
    resetGame();
    state = 'playing';
    startScreen.classList.add('hidden');
    pauseScreen.classList.add('hidden');
    gameOverScreen.classList.add('hidden');
    hud.classList.remove('hidden');
  }

  function endGame() {
    state = 'gameover';
    hud.classList.add('hidden');
    gameOverScreen.classList.remove('hidden');
    if (cash > highScore) {
      highScore = cash;
      localStorage.setItem('taxi_rush_highscore', String(highScore));
    }
    finalCash.textContent = `$${cash}`;
    finalDeliveries.textContent = String(deliveries);
    finalCombo.textContent = `x${bestCombo}`;
    highScoreEl.textContent = `$${highScore}`;
  }

  function togglePause() {
    if (state === 'playing') {
      state = 'paused';
      pauseScreen.classList.remove('hidden');
    } else if (state === 'paused') {
      state = 'playing';
      pauseScreen.classList.add('hidden');
    }
  }

  // Input
  window.addEventListener('keydown', (e) => {
    const code = e.code;
    keys[code] = true;

    if (code === 'KeyP' || code === 'Escape') {
      if (state === 'playing' || state === 'paused') togglePause();
    }
    if (code === 'KeyM') {
      muted = !muted;
      muteBtn.textContent = muted ? '🔇' : '🔊';
    }
    if (code === 'KeyH' && state === 'playing') {
      ensureAudio();
      playHornSfx();
    }
  });

  window.addEventListener('keyup', (e) => {
    keys[e.code] = false;
  });

  muteBtn.addEventListener('click', () => {
    muted = !muted;
    muteBtn.textContent = muted ? '🔇' : '🔊';
  });

  startBtn.addEventListener('click', startGame);
  restartBtn.addEventListener('click', startGame);
  restartPauseBtn.addEventListener('click', startGame);
  resumeBtn.addEventListener('click', togglePause);

  function addParticles(x, y, color, count = 8) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 40 + Math.random() * 140;
      particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.35 + Math.random() * 0.25,
        maxLife: 0.6,
        color,
        size: 3 + Math.random() * 3,
      });
    }
  }

  function circleRectCollide(cx, cy, cr, rx, ry, rw, rh) {
    const closestX = Math.max(rx, Math.min(cx, rx + rw));
    const closestY = Math.max(ry, Math.min(cy, ry + rh));
    const dx = cx - closestX;
    const dy = cy - closestY;
    return dx * dx + dy * dy < cr * cr;
  }

  function update(dt) {
    if (state !== 'playing') return;

    // Timer
    timeLeft -= dt;
    if (timeLeft <= 0) {
      timeLeft = 0;
      updateHUD();
      endGame();
      return;
    }

    if (timeLeft <= 10) {
      const sec = Math.ceil(timeLeft);
      if (sec !== lastBeepSecond) {
        lastBeepSecond = sec;
        playTone(880, 0.08, 'square', 0.06);
      }
    }

    // Driving Controls
    const up = keys['KeyW'] || keys['ArrowUp'];
    const down = keys['KeyS'] || keys['ArrowDown'];
    const left = keys['KeyA'] || keys['ArrowLeft'];
    const right = keys['KeyD'] || keys['ArrowRight'];
    const handbrake = keys['Space'];
    const wantBoost = keys['ShiftLeft'] || keys['ShiftRight'];

    player.boosting = wantBoost && player.boost > 2 && up;
    if (player.boosting) {
      player.boost = Math.max(0, player.boost - 38 * dt);
      if (Math.random() < 0.6) {
        addParticles(
          player.x - Math.cos(player.angle) * 24,
          player.y - Math.sin(player.angle) * 24,
          '#38bdf8',
          1
        );
      }
    } else {
      player.boost = Math.min(100, player.boost + 14 * dt);
    }

    const accel = player.boosting ? 920 : 620;
    const reverseAccel = 380;
    const forwardX = Math.cos(player.angle);
    const forwardY = Math.sin(player.angle);

    if (up) {
      player.vx += forwardX * accel * dt;
      player.vy += forwardY * accel * dt;
    }
    if (down) {
      player.vx -= forwardX * reverseAccel * dt;
      player.vy -= forwardY * reverseAccel * dt;
    }

    // Speed & steering
    const speed = Math.hypot(player.vx, player.vy);
    const forwardSpeed = player.vx * forwardX + player.vy * forwardY;
    const steerStrength = Math.min(1, speed / 120) * (handbrake ? 4.4 : 3.2);
    const steerDir = forwardSpeed >= -10 ? 1 : -1;

    if (left) player.angle -= steerStrength * dt * steerDir;
    if (right) player.angle += steerStrength * dt * steerDir;

    // Lateral grip (drift when handbrake)
    const rightX = -Math.sin(player.angle);
    const rightY = Math.cos(player.angle);
    const lateralVel = player.vx * rightX + player.vy * rightY;
    const grip = handbrake ? 0.92 : 0.78;
    player.vx -= rightX * lateralVel * (1 - grip);
    player.vy -= rightY * lateralVel * (1 - grip);

    if (handbrake && speed > 140) {
      skidMarks.push({
        x: player.x - forwardX * 16,
        y: player.y - forwardY * 16,
        life: 3.5,
      });
      if (skidMarks.length > 220) skidMarks.shift();
    }

    // Drag
    const drag = handbrake ? 0.975 : 0.985;
    player.vx *= Math.pow(drag, dt * 60);
    player.vy *= Math.pow(drag, dt * 60);

    // Max speed cap
    const maxSpeed = player.boosting ? 560 : 410;
    if (speed > maxSpeed) {
      const scale = maxSpeed / speed;
      player.vx *= scale;
      player.vy *= scale;
    }

    // Move & Collide with buildings
    const prevX = player.x;
    const prevY = player.y;
    player.x += player.vx * dt;
    player.y += player.vy * dt;

    // World bounds
    const margin = 22;
    if (player.x < margin) { player.x = margin; player.vx *= -0.4; }
    if (player.x > WORLD_W - margin) { player.x = WORLD_W - margin; player.vx *= -0.4; }
    if (player.y < margin) { player.y = margin; player.vy *= -0.4; }
    if (player.y > WORLD_H - margin) { player.y = WORLD_H - margin; player.vy *= -0.4; }

    // Building collisions
    const carRadius = 17;
    for (const b of buildings) {
      if (circleRectCollide(player.x, player.y, carRadius, b.x, b.y, b.w, b.h)) {
        player.x = prevX;
        player.y = prevY;
        player.vx *= -0.35;
        player.vy *= -0.35;
        if (speed > 130) {
          playCrashSfx();
          addParticles(player.x, player.y, '#f7b928', 6);
        }
        break;
      }
    }

    // Traffic update & collision
    for (const t of traffic) {
      if (t.horizontal) {
        t.x += t.dir * t.speed * dt;
        if (t.x > WORLD_W + 60) t.x = -60;
        if (t.x < -60) t.x = WORLD_W + 60;
      } else {
        t.y += t.dir * t.speed * dt;
        if (t.y > WORLD_H + 60) t.y = -60;
        if (t.y < -60) t.y = WORLD_H + 60;
      }

      const dist = Math.hypot(player.x - t.x, player.y - t.y);
      if (dist < 32) {
        const nx = (player.x - t.x) / (dist || 1);
        const ny = (player.y - t.y) / (dist || 1);
        player.x += nx * (32 - dist);
        player.y += ny * (32 - dist);
        player.vx = nx * 160;
        player.vy = ny * 160;
        playCrashSfx();
        addParticles((player.x + t.x) / 2, (player.y + t.y) / 2, '#f85149', 8);
      }
    }

    // Mission check
    const distToMission = Math.hypot(player.x - mission.x, player.y - mission.y);
    if (distToMission < mission.radius && speed < 260) {
      if (mission.type === 'pickup') {
        player.hasPassenger = true;
        playPickupSfx();
        addParticles(mission.x, mission.y, '#3fb950', 14);
        showToast('Passenger aboard! Follow the cyan arrow!', '#38bdf8');
        spawnDropoff();
      } else {
        player.hasPassenger = false;
        const elapsed = (performance.now() - player.missionStartTime) / 1000;
        const speedBonus = elapsed < 10 ? 25 : elapsed < 16 ? 10 : 0;
        const earned = (mission.reward + speedBonus) * combo;
        cash += earned;
        deliveries += 1;
        combo = Math.min(5, combo + 1);
        bestCombo = Math.max(bestCombo, combo);
        const timeBonus = 10 + (speedBonus > 0 ? 4 : 0);
        timeLeft = Math.min(99, timeLeft + timeBonus);

        playDropoffSfx();
        addParticles(mission.x, mission.y, '#f7b928', 18);
        showToast(`+$${earned}  (+${timeBonus}s)${speedBonus > 0 ? ' ⚡ FAST!' : ''}`, '#3fb950');
        spawnPickup();
      }
    }

    // Particles & Skid marks
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }

    for (let i = skidMarks.length - 1; i >= 0; i--) {
      skidMarks[i].life -= dt;
      if (skidMarks[i].life <= 0) skidMarks.splice(i, 1);
    }

    updateHUD();
  }

  function updateHUD() {
    cashValue.textContent = `$${cash}`;
    deliveriesValue.textContent = String(deliveries);
    comboValue.textContent = `x${combo}`;
    timerValue.textContent = timeLeft.toFixed(1);
    timerCard.classList.toggle('urgent', timeLeft <= 10);

    const mph = Math.round(Math.hypot(player.vx, player.vy) * 0.22);
    speedValue.textContent = `${mph} MPH`;
    boostBar.style.width = `${Math.round(player.boost)}%`;
  }

  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const camX = player.x - canvas.width / 2;
    const camY = player.y - canvas.height / 2;

    ctx.save();
    ctx.translate(-camX, -camY);

    // Asphalt background
    ctx.fillStyle = '#22272e';
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // Road dashed center lines
    ctx.strokeStyle = 'rgba(247, 185, 40, 0.38)';
    ctx.lineWidth = 3;
    ctx.setLineDash([22, 22]);
    for (let r = 0; r <= GRID_ROWS; r++) {
      const y = r * CELL_SIZE + ROAD_WIDTH / 2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(WORLD_W, y);
      ctx.stroke();
    }
    for (let c = 0; c <= GRID_COLS; c++) {
      const x = c * CELL_SIZE + ROAD_WIDTH / 2;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, WORLD_H);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Skid marks
    for (const s of skidMarks) {
      ctx.fillStyle = `rgba(10, 10, 10, ${Math.min(0.45, s.life * 0.15)})`;
      ctx.fillRect(s.x - 3, s.y - 3, 6, 6);
    }

    // Buildings & Parks
    for (const b of buildings) {
      // Sidewalk
      ctx.fillStyle = '#484f58';
      ctx.fillRect(b.x - 8, b.y - 8, b.w + 16, b.h + 16);

      if (b.isPark) {
        ctx.fillStyle = '#238636';
        ctx.fillRect(b.x, b.y, b.w, b.h);
        // Trees
        ctx.fillStyle = '#2ea043';
        for (let tx = 45; tx < b.w; tx += 75) {
          for (let ty = 45; ty < b.h; ty += 75) {
            ctx.beginPath();
            ctx.arc(b.x + tx, b.y + ty, 20, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else {
        ctx.fillStyle = b.color;
        ctx.fillRect(b.x, b.y, b.w, b.h);
        ctx.fillStyle = b.roofColor;
        ctx.fillRect(b.x + 18, b.y + 18, b.w - 36, b.h - 36);
      }
    }

    // Mission Zone
    const pulse = 1 + Math.sin(performance.now() * 0.006) * 0.1;
    const zoneColor = mission.type === 'pickup' ? '63, 185, 80' : '56, 189, 248';
    ctx.beginPath();
    ctx.arc(mission.x, mission.y, mission.radius * pulse, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${zoneColor}, 0.22)`;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = `rgba(${zoneColor}, 0.95)`;
    ctx.stroke();

    if (mission.type === 'pickup') {
      // Passenger icon
      ctx.fillStyle = mission.passengerColor;
      ctx.beginPath();
      ctx.arc(mission.x, mission.y, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('TAXI!', mission.x, mission.y - 16);
    } else {
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('DROP OFF', mission.x, mission.y + 4);
    }

    // Traffic Cars
    for (const t of traffic) {
      ctx.save();
      ctx.translate(t.x, t.y);
      ctx.rotate(t.angle);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(-t.w / 2 + 3, -t.h / 2 + 3, t.w, t.h);
      ctx.fillStyle = t.color;
      ctx.fillRect(-t.w / 2, -t.h / 2, t.w, t.h);
      // Windshield
      ctx.fillStyle = '#111827';
      ctx.fillRect(4, -t.h / 2 + 3, 10, t.h - 6);
      ctx.restore();
    }

    // Particles
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;

    // Player Yellow Taxi
    ctx.save();
    ctx.translate(player.x, player.y);
    ctx.rotate(player.angle);

    // Shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.fillRect(-22, -11, 48, 26);

    // Body
    ctx.fillStyle = '#f7b928';
    ctx.fillRect(-24, -13, 48, 26);

    // Checkered stripe
    ctx.fillStyle = '#111';
    for (let sx = -18; sx < 14; sx += 8) {
      ctx.fillRect(sx, -13, 4, 3);
      ctx.fillRect(sx + 4, 10, 4, 3);
    }

    // Windshield & rear window
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(6, -10, 10, 20);
    ctx.fillRect(-18, -10, 7, 20);

    // Roof TAXI sign
    ctx.fillStyle = player.hasPassenger ? '#38bdf8' : '#fef08a';
    ctx.fillRect(-4, -6, 8, 12);

    // Headlights
    ctx.fillStyle = '#fef9c3';
    ctx.fillRect(22, -11, 3, 5);
    ctx.fillRect(22, 6, 3, 5);

    ctx.restore();

    // Directional Arrow around Taxi pointing to Mission
    const ang = Math.atan2(mission.y - player.y, mission.x - player.x);
    const arrowDist = 58;
    const ax = player.x + Math.cos(ang) * arrowDist;
    const ay = player.y + Math.sin(ang) * arrowDist;
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(ang);
    ctx.fillStyle = mission.type === 'pickup' ? '#3fb950' : '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(12, 0);
    ctx.lineTo(-7, -7);
    ctx.lineTo(-4, 0);
    ctx.lineTo(-7, 7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.restore();

    // Minimap (bottom-right)
    if (state === 'playing' || state === 'paused') {
      drawMinimap();
    }
  }

  function drawMinimap() {
    const size = 148;
    const pad = 16;
    const mx = canvas.width - size - pad;
    const my = canvas.height - size - pad;
    const scale = size / WORLD_W;

    ctx.save();
    ctx.fillStyle = 'rgba(13, 17, 23, 0.85)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.lineWidth = 2;
    ctx.fillRect(mx, my, size, size);
    ctx.strokeRect(mx, my, size, size);

    // Blocks
    ctx.fillStyle = '#30363d';
    for (const b of buildings) {
      ctx.fillRect(mx + b.x * scale, my + b.y * scale, b.w * scale, b.h * scale);
    }

    // Target
    ctx.fillStyle = mission.type === 'pickup' ? '#3fb950' : '#38bdf8';
    ctx.beginPath();
    ctx.arc(mx + mission.x * scale, my + mission.y * scale, 4.5, 0, Math.PI * 2);
    ctx.fill();

    // Player
    ctx.fillStyle = '#f7b928';
    ctx.beginPath();
    ctx.arc(mx + player.x * scale, my + player.y * scale, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Main Loop
  let lastTime = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    update(dt);
    draw();
    requestAnimationFrame(loop);
  }

  // Initialize background city for start screen
  buildCity();
  spawnTraffic();
  player.x = 3 * CELL_SIZE + ROAD_WIDTH / 2;
  player.y = 3 * CELL_SIZE + ROAD_WIDTH / 2;
  requestAnimationFrame(loop);
})();
