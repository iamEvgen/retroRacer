// Retro Racer - Game Boy Style Racing Game
// ==========================================

// Game Boy Color Palette
const COLORS = {
    darkest: '#0f380f',
    dark: '#306230',
    light: '#8bac0f',
    lightest: '#9bbc0f'
};

// Canvas setup
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

// Game constants
const LANE_COUNT = 3;
const LANE_WIDTH = canvas.width / LANE_COUNT;
const CUBE_SIZE = 20;
const PLAYER_Y = canvas.height - 100;

// Hitbox sizes for each object type (accurate collision detection)
const HITBOXES = {
    player: { width: 50, height: 70 },
    car: { width: 50, height: 70 }
};

// Debug mode - set to true to see hitboxes
const DEBUG = false;

// Calculate object X position based on lane and object width
function getObjectX(lane, width) {
    return lane * LANE_WIDTH + (LANE_WIDTH - width) / 2;
}

// Universal AABB collision detection
function checkCollision(a, b) {
    return !(a.x > b.x + b.width ||
             a.x + a.width < b.x ||
             a.y > b.y + b.height ||
             a.y + a.height < b.y);
}

// Car shape (8 cubes in Tetris style, symmetric about center axis)
// Row 0:   □    (1 cube - center)
// Row 1: □□□   (3 cubes)
// Row 2:   □    (1 cube - center)
// Row 3: □□□   (3 cubes)
const CAR_SHAPE = [
    { x: 1, y: 0 },  // Top center
    { x: 0, y: 1 },  // Row 2 left
    { x: 1, y: 1 },  // Row 2 center
    { x: 2, y: 1 },  // Row 2 right
    { x: 1, y: 2 },  // Row 3 center
    { x: 0, y: 3 },  // Row 4 left
    { x: 1, y: 3 },  // Row 4 center
    { x: 2, y: 3 }   // Row 4 right
];

// Game state
let gameState = {
    running: false,
    paused: false,
    score: 0,
    highScore: 0,
    lives: 3,
    combo: 0,
    comboMultiplier: 1,
    comboTimer: 0,
    speed: 1,
    baseSpeed: 1,
    distance: 0,
    nextWaveScore: 500,
    boostActive: false
};

// Player
let player = {
    lane: 1,  // 0, 1, 2
    x: 0,
    targetX: 0,
    y: PLAYER_Y,
    width: HITBOXES.player.width,
    height: HITBOXES.player.height,
    invincible: false,
    invincibleTimer: 0
};

// Game objects
let obstacles = [];
let particles = [];

// Audio context
let audioCtx = null;

// Boost key tracking (for keyboard and touch)
let activeBoostKeys = new Set();

// Initialize audio
function initAudio() {
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
}

// 8-bit sound effects
function playSound(type) {
    if (!audioCtx) return;
    
    const oscillator = audioCtx.createOscillator();
    const gainNode = audioCtx.createGain();
    
    oscillator.connect(gainNode);
    gainNode.connect(audioCtx.destination);
    
    switch (type) {
        case 'bonus':
            oscillator.type = 'square';
            oscillator.frequency.setValueAtTime(880, audioCtx.currentTime);
            oscillator.frequency.setValueAtTime(1174, audioCtx.currentTime + 0.1);
            gainNode.gain.setValueAtTime(0.1, audioCtx.currentTime);
            gainNode.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.2);
            oscillator.start(audioCtx.currentTime);
            oscillator.stop(audioCtx.currentTime + 0.2);
            break;
            
        case 'collision':
            oscillator.type = 'sawtooth';
            oscillator.frequency.setValueAtTime(150, audioCtx.currentTime);
            oscillator.frequency.exponentialRampToValueAtTime(50, audioCtx.currentTime + 0.3);
            gainNode.gain.setValueAtTime(0.2, audioCtx.currentTime);
            gainNode.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.3);
            oscillator.start(audioCtx.currentTime);
            oscillator.stop(audioCtx.currentTime + 0.3);
            break;

        case 'life':
            oscillator.type = 'sine';
            oscillator.frequency.setValueAtTime(523, audioCtx.currentTime);
            oscillator.frequency.setValueAtTime(659, audioCtx.currentTime + 0.15);
            gainNode.gain.setValueAtTime(0.1, audioCtx.currentTime);
            gainNode.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.3);
            oscillator.start(audioCtx.currentTime);
            oscillator.stop(audioCtx.currentTime + 0.3);
            break;
    }
}

// Initialize player position
function initPlayer() {
    player.lane = 1;
    player.targetX = getObjectX(player.lane, player.width);
    player.x = player.targetX;
    player.y = PLAYER_Y;
    player.invincible = false;
    player.invincibleTimer = 0;
}

// Reset game state
function resetGame() {
    gameState = {
        running: true,
        paused: false,
        score: 0,
        highScore: gameState.highScore,
        lives: 3,
        combo: 0,
        comboMultiplier: 1,
        comboTimer: 0,
        speed: 1,
        baseSpeed: 1,
        distance: 0,
        nextWaveScore: 500,
        boostActive: false
    };
    obstacles = [];
    particles = [];
    initPlayer();
}

// Spawn obstacle - only cars, guaranteed 1 free lane
function spawnObstacle() {
    // Count active cars on screen
    const activeCars = obstacles.filter(o => o.y < canvas.height + 100).length;
    
    // Maximum 2 cars at once (guarantees 1 free lane out of 3)
    if (activeCars >= 2) {
        return;
    }
    
    // Get occupied lanes
    const occupiedLanes = obstacles
        .filter(o => o.y < canvas.height && o.y > -100)
        .map(o => o.lane);
    
    // Get free lanes
    const freeLanes = [];
    for (let lane = 0; lane < LANE_COUNT; lane++) {
        if (!occupiedLanes.includes(lane)) {
            freeLanes.push(lane);
        }
    }
    
    // Need at least 1 free lane after spawn
    if (freeLanes.length <= 1) {
        return;  // Would block all lanes
    }
    
    // Pick a random free lane
    const lane = freeLanes[Math.floor(Math.random() * freeLanes.length)];
    const hitbox = HITBOXES.car;

    obstacles.push({
        lane: lane,
        x: getObjectX(lane, hitbox.width),
        y: -50,
        width: hitbox.width,
        height: hitbox.height,
        type: 'car',
        passed: false
    });
}

// Create particle effect
function createParticles(x, y, color, count = 5) {
    for (let i = 0; i < count; i++) {
        particles.push({
            x: x,
            y: y,
            vx: (Math.random() - 0.5) * 5,
            vy: (Math.random() - 0.5) * 5,
            life: 1,
            color: color
        });
    }
}

// Update particles
function updateParticles() {
    for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.life -= 0.05;
        if (p.life <= 0) {
            particles.splice(i, 1);
        }
    }
}

// Draw particles
function drawParticles() {
    for (const p of particles) {
        ctx.globalAlpha = p.life;
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x, p.y, 4, 4);
    }
    ctx.globalAlpha = 1;
}

// Draw car (8 cubes in Tetris style)
function drawCar(x, y, color, isPlayer = false) {
    ctx.fillStyle = color;

    for (const cube of CAR_SHAPE) {
        const cubeX = x + cube.x * CUBE_SIZE;
        const cubeY = y + cube.y * CUBE_SIZE;

        // Draw cube with border
        ctx.fillRect(cubeX, cubeY, CUBE_SIZE - 1, CUBE_SIZE - 1);

        // Add highlight for 3D effect
        ctx.fillStyle = COLORS.lightest;
        ctx.fillRect(cubeX + 2, cubeY + 2, CUBE_SIZE - 6, CUBE_SIZE - 6);
        ctx.fillStyle = color;
    }
    // Player indicator removed - no green border
}

// Draw obstacle
function drawObstacle(obstacle) {
    const x = obstacle.x;
    const y = obstacle.y;

    switch (obstacle.type) {
        case 'car':
            // Center the car drawing within the hitbox
            const carOffsetX = (obstacle.width - CUBE_SIZE * 3) / 2;
            drawCar(x + carOffsetX, y, COLORS.dark, false);
            break;
        case 'rock':
            ctx.fillStyle = COLORS.dark;
            ctx.beginPath();
            ctx.arc(x + obstacle.width / 2, y + obstacle.height / 2, obstacle.width / 2, 0, Math.PI * 2);
            ctx.fill();
            break;
        case 'barrel':
            ctx.fillStyle = COLORS.darkest;
            ctx.fillRect(x + obstacle.width * 0.1, y, obstacle.width * 0.8, obstacle.height);
            ctx.fillStyle = COLORS.light;
            ctx.fillRect(x + obstacle.width * 0.25, y + obstacle.height * 0.2, obstacle.width * 0.5, obstacle.height * 0.6);
            break;
    }
}
// Draw road
function drawRoad() {
    // Road background
    ctx.fillStyle = COLORS.dark;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    
    // Lane markers
    ctx.fillStyle = COLORS.light;
    for (let i = 1; i < LANE_COUNT; i++) {
        const x = i * LANE_WIDTH - 2;
        for (let y = 0; y < canvas.height; y += 40) {
            ctx.fillRect(x, y + (gameState.distance % 40), 4, 20);
        }
    }
    
    // Road borders
    ctx.fillStyle = COLORS.lightest;
    ctx.fillRect(0, 0, 5, canvas.height);
    ctx.fillRect(canvas.width - 5, 0, 5, canvas.height);
}

// Draw UI
function drawUI() {
    ctx.fillStyle = '#000000';
    ctx.font = 'bold 10px "Press Start 2P", monospace';

    // High Score
    ctx.fillText(`HI: ${gameState.highScore}`, 10, 15);

    // Score
    ctx.fillText(`SCORE: ${gameState.score}`, 10, 28);

    // Lives
    let livesStr = 'LIVES: ';
    for (let i = 0; i < gameState.lives; i++) {
        livesStr += '♥';
    }
    ctx.fillText(livesStr, canvas.width - 90, 15);

    // Speed
    ctx.fillText(`SPEED: ${Math.floor(gameState.baseSpeed)}`, canvas.width - 90, 28);
}

// Add score with combo
function addScore(points) {
    gameState.combo++;
    gameState.comboTimer = 180;  // 3 seconds at 60fps

    // Calculate multiplier
    if (gameState.combo >= 10) gameState.comboMultiplier = 5;
    else if (gameState.combo >= 7) gameState.comboMultiplier = 3;
    else if (gameState.combo >= 4) gameState.comboMultiplier = 2;
    else gameState.comboMultiplier = 1;

    const totalPoints = points * gameState.comboMultiplier;
    gameState.score += totalPoints;

    // Update high score
    if (gameState.score > gameState.highScore) {
        gameState.highScore = gameState.score;
    }

    // Check for wave progression
    if (gameState.score >= gameState.nextWaveScore) {
        gameState.baseSpeed = Math.min(gameState.baseSpeed + 0.5, 8);
        gameState.speed = gameState.baseSpeed;
        gameState.nextWaveScore += 500;
    }
}

// Update game
function update() {
    if (!gameState.running || gameState.paused) return;

    // Smooth player movement
    player.x += (player.targetX - player.x) * 0.2;

    // Update invincibility
    if (player.invincible) {
        player.invincibleTimer--;
        if (player.invincibleTimer <= 0) {
            player.invincible = false;
        }
    }

    // Update combo timer
    if (gameState.comboTimer > 0) {
        gameState.comboTimer--;
        if (gameState.comboTimer <= 0) {
            gameState.combo = 0;
            gameState.comboMultiplier = 1;
        }
    }

    // Update boost
    if (!gameState.boostActive) {
        gameState.speed = gameState.baseSpeed;
    }

    // Update distance
    gameState.distance += gameState.speed;

    // Spawn obstacles - only cars
    const spawnChance = 0.02 * (1 + gameState.baseSpeed * 0.2);
    if (Math.random() < spawnChance) {
        spawnObstacle();
    }

    // Update obstacles
    for (let i = obstacles.length - 1; i >= 0; i--) {
        const obs = obstacles[i];
        obs.y += gameState.speed;
        // Update x position based on lane
        obs.x = getObjectX(obs.lane, obs.width);

        // Check collision with player (obstacles cause damage)
        if (!player.invincible && checkCollision(player, obs)) {
            gameState.lives--;
            player.invincible = true;
            player.invincibleTimer = 120;  // 2 seconds
            playSound('collision');
            createParticles(player.x + player.width / 2, player.y + player.height / 2, COLORS.dark, 10);

            if (gameState.lives <= 0) {
                gameState.running = false;
                playSound('collision');
            } else {
                playSound('life');
            }
        }

        // Check if passed
        if (!obs.passed && obs.y > canvas.height) {
            obs.passed = true;
            if (obs.type === 'car') {
                addScore(100);  // Overtake bonus
            }
        }

        // Remove off-screen obstacles
        if (obs.y > canvas.height + 50) {
            obstacles.splice(i, 1);
        }
    }

    // Update particles
    updateParticles();
}

// Draw game
function draw() {
    // Clear canvas
    ctx.fillStyle = COLORS.lightest;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    drawRoad();

    // Draw obstacles
    for (const obstacle of obstacles) {
        drawObstacle(obstacle);
    }

    // Draw player
    const playerOffsetX = (player.width - CUBE_SIZE * 3) / 2;
    if (player.invincible && Math.floor(player.invincibleTimer / 5) % 2 === 0) {
        // Blink when invincible
        drawCar(player.x + playerOffsetX, PLAYER_Y, COLORS.light, true);
    } else {
        drawCar(player.x + playerOffsetX, PLAYER_Y, COLORS.darkest, true);
    }

    // Draw particles
    drawParticles();

    // Draw UI
    drawUI();

    // Draw pause indicator
    if (gameState.paused) {
        ctx.fillStyle = 'rgba(15, 56, 15, 0.7)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = COLORS.lightest;
        ctx.font = 'bold 20px "Press Start 2P", monospace';
        ctx.textAlign = 'center';
        ctx.fillText('PAUSED', canvas.width / 2, canvas.height / 2);
        ctx.font = 'bold 12px "Press Start 2P", monospace';
        ctx.fillText('Press SELECT to resume', canvas.width / 2, canvas.height / 2 + 30);
        ctx.textAlign = 'left';
    }

    // Debug: draw hitboxes
    if (DEBUG) {
        drawHitboxes();
    }
}

// Draw hitboxes for debugging
function drawHitboxes() {
    // Player hitbox (blue)
    ctx.strokeStyle = '#0000ff';
    ctx.lineWidth = 2;
    ctx.strokeRect(player.x, player.y, player.width, player.height);

    // Obstacle hitboxes (red)
    ctx.strokeStyle = '#ff0000';
    for (const obs of obstacles) {
        ctx.strokeRect(obs.x, obs.y, obs.width, obs.height);
    }
}

// Game loop
function gameLoop() {
    update();
    draw();
    requestAnimationFrame(gameLoop);
}

// Move player left
function moveLeft() {
    if (player.lane > 0) {
        player.lane--;
        player.targetX = getObjectX(player.lane, player.width);
    }
}

// Move player right
function moveRight() {
    if (player.lane < LANE_COUNT - 1) {
        player.lane++;
        player.targetX = getObjectX(player.lane, player.width);
    }
}

// Boost (accelerate)
function activateBoost() {
    if (!gameState.running || gameState.paused) return;
    gameState.boostActive = true;
    gameState.speed = gameState.baseSpeed * 2;
}

// Release boost
function releaseBoost() {
    gameState.boostActive = false;
    gameState.speed = gameState.baseSpeed;
}

// Toggle pause
function togglePause() {
    if (!gameState.running) return;
    gameState.paused = !gameState.paused;
}

// Start game
function startGame() {
    initAudio();
    resetGame();

    // Hide start screen
    const startScreen = document.querySelector('.start-screen');
    if (startScreen) {
        startScreen.classList.add('hidden');
    }

    // Remove game over if exists
    const gameOver = document.querySelector('.game-over');
    if (gameOver) {
        gameOver.remove();
    }
}

// Keyboard controls
document.addEventListener('keydown', (e) => {
    if (!gameState.running && e.code === 'Enter') {
        startGame();
        return;
    }

    if (!gameState.running) return;

    switch (e.code) {
        case 'ArrowLeft':
        case 'KeyA':
            moveLeft();
            break;
        case 'ArrowRight':
        case 'KeyD':
            moveRight();
            break;
        case 'ArrowUp':
        case 'KeyW':
            // Add key to active set and activate boost only if this is the first key
            if (activeBoostKeys.size === 0) {
                activateBoost();
            }
            activeBoostKeys.add(e.code);
            break;
        case 'Space':
            togglePause();
            break;
    }
});

document.addEventListener('keyup', (e) => {
    if (e.code === 'ArrowUp' || e.code === 'KeyW') {
        activeBoostKeys.delete(e.code);
        // Release boost only when all boost keys are released
        if (activeBoostKeys.size === 0) {
            releaseBoost();
        }
    }
});

// Button controls
document.getElementById('btnLeft').addEventListener('click', () => {
    if (gameState.running) moveLeft();
});

document.getElementById('btnRight').addEventListener('click', () => {
    if (gameState.running) moveRight();
});

// btnUp uses touchstart/touchend for proper boost control (see touch controls section below)

document.getElementById('btnDown').addEventListener('click', () => {
    // Arrow down does nothing
});

document.getElementById('btnStart').addEventListener('click', () => {
    startGame();
});

document.getElementById('btnSelect').addEventListener('click', () => {
    togglePause();
});

document.getElementById('btnA').addEventListener('click', () => {
    if (gameState.running) moveLeft();
});

document.getElementById('btnB').addEventListener('click', () => {
    if (gameState.running) moveRight();
});

// Touch controls for buttons
const buttons = ['btnLeft', 'btnRight', 'btnUp', 'btnDown', 'btnStart', 'btnSelect', 'btnA', 'btnB'];
buttons.forEach(id => {
    const btn = document.getElementById(id);
    btn.addEventListener('touchstart', (e) => {
        e.preventDefault();
        btn.classList.add('pressed');
        if (id === 'btnStart') startGame();
        else if (id === 'btnSelect') togglePause();
        else if (id === 'btnLeft' && gameState.running) moveLeft();
        else if (id === 'btnRight' && gameState.running) moveRight();
        else if (id === 'btnA' && gameState.running) moveLeft();
        else if (id === 'btnB' && gameState.running) moveRight();
        else if (id === 'btnUp' && gameState.running) {
            // Add touch identifier to active set and activate boost only if this is the first touch
            if (activeBoostKeys.size === 0) {
                activateBoost();
            }
            activeBoostKeys.add('touch-' + id);
        }
        // btnDown does nothing
    });
    btn.addEventListener('touchend', (e) => {
        e.preventDefault();
        btn.classList.remove('pressed');
        if (id === 'btnUp') {
            activeBoostKeys.delete('touch-' + id);
            // Release boost only when all boost keys are released
            if (activeBoostKeys.size === 0) {
                releaseBoost();
            }
        }
    });
    btn.addEventListener('touchcancel', (e) => {
        e.preventDefault();
        btn.classList.remove('pressed');
        if (id === 'btnUp') {
            activeBoostKeys.delete('touch-' + id);
            // Release boost only when all boost keys are released
            if (activeBoostKeys.size === 0) {
                releaseBoost();
            }
        }
    });
});

// Show start screen
function showStartScreen() {
    const startScreen = document.createElement('div');
    startScreen.className = 'start-screen';
    startScreen.innerHTML = `
        <h1>RETRO RACER</h1>
        <p>← → to move</p>
        <p>Avoid obstacles!</p>
        <p>Collect coins for combo!</p>
        <p style="margin-top: 30px;">PRESS START</p>
    `;
    document.querySelector('.screen-container').appendChild(startScreen);
}

// Responsive scaling - maintain aspect ratio with 20px padding
function updateScale() {
    const consoleBody = document.querySelector('.console-body');
    const wrapper = document.querySelector('.game-wrapper');
    
    if (!consoleBody || !wrapper) return;
    
    // Get actual dimensions
    const wrapperWidth = wrapper.clientWidth;
    const wrapperHeight = wrapper.clientHeight;
    
    // Base console width (fixed in CSS)
    const baseWidth = 400;
    // Get actual height of console body
    const baseHeight = consoleBody.offsetHeight;
    
    if (baseHeight === 0) return;
    
    const aspectRatio = baseWidth / baseHeight;
    
    let scale = 1;
    
    // Calculate scale to fit wrapper
    if (wrapperWidth / wrapperHeight > aspectRatio) {
        // Height is limiting factor
        scale = wrapperHeight / baseHeight;
    } else {
        // Width is limiting factor
        scale = wrapperWidth / baseWidth;
    }
    
    consoleBody.style.transform = `scale(${scale})`;
}

// Update scale after DOM is ready and on resize
showStartScreen();
gameLoop();

requestAnimationFrame(() => {
    updateScale();
});
window.addEventListener('resize', updateScale);
