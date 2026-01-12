// ==========================================
// RTS MÉDIÉVAL - SERVEUR OPTIMISÉ v2
// ==========================================
// Installation: npm install express socket.io
// Lancement: node server.js

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: { origin: "*", methods: ["GET", "POST"] },
    // Configuration anti-déconnexion
    pingInterval: 25000,      // Ping toutes les 25 secondes
    pingTimeout: 60000,       // Timeout après 60 secondes sans réponse
    transports: ['websocket', 'polling'],
    allowUpgrades: true,
    perMessageDeflate: false, // Désactiver la compression pour réduire la latence
});

app.use(express.static(path.join(__dirname)));

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// ==========================================
// CONFIGURATION
// ==========================================
const CONFIG = {
    MAP_WIDTH: 4000,
    MAP_HEIGHT: 3000,
    TICK_RATE: 50,
    NETWORK_RATE: 100,
};

const PLAYER_COLORS = ['#4a90d9', '#d94a4a', '#4ad94a', '#d9d94a', '#d94ad9', '#4ad9d9'];
const PLAYER_SPAWN_POSITIONS = [
    { x: 400, y: 400 },
    { x: 3600, y: 2600 },
    { x: 3600, y: 400 },
    { x: 400, y: 2600 }
];

const BUILDINGS = {
    townhall: { name: 'Centre-ville', size: 70, hp: 10000, cost: {}, units: ['villager'], icon: '🏰' },
    house: { name: 'Maison', size: 45, hp: 300, cost: { wood: 50 }, popBonus: 5, icon: '🏠' },
    barracks: { name: 'Caserne', size: 55, hp: 800, cost: { wood: 100, gold: 50 }, units: ['soldier', 'archer', 'knight'], icon: '⚔️' },
    tower: { name: 'Tour', size: 40, hp: 600, cost: { wood: 75, gold: 25 }, attackRange: 200, attackDamage: 25, attackSpeed: 1000, icon: '🗼' },
    farm: { name: 'Ferme', size: 50, hp: 200, cost: { wood: 60 }, foodBonus: 100, icon: '🌾' },
    market: { name: 'Marché', size: 50, hp: 400, cost: { wood: 80, gold: 40 }, icon: '🏪' },
    cave: { name: 'Grotte', size: 60, hp: 9999, cost: {}, icon: '⛰️' }
};

// Taux d'échange pour le marché
const TRADE_RATES = {
    wood_to_gold: { from: 'wood', fromAmount: 100, to: 'gold', toAmount: 50 },
    wood_to_food: { from: 'wood', fromAmount: 100, to: 'food', toAmount: 80 },
    food_to_gold: { from: 'food', fromAmount: 100, to: 'gold', toAmount: 40 },
    food_to_wood: { from: 'food', fromAmount: 100, to: 'wood', toAmount: 80 },
    gold_to_wood: { from: 'gold', fromAmount: 50, to: 'wood', toAmount: 100 },
    gold_to_food: { from: 'gold', fromAmount: 50, to: 'food', toAmount: 100 }
};

const UNITS = {
    villager: { name: 'Villageois', cost: { food: 50 }, hp: 40, speed: 5, size: 12, attackDamage: 3, attackRange: 20, attackSpeed: 1000, gatherRate: 20, canBuild: true, trainTime: 2000, icon: '👷' },
    soldier: { name: 'Fantassin', cost: { food: 60, gold: 20 }, hp: 80, speed: 7, size: 14, attackDamage: 12, attackRange: 25, attackSpeed: 600, trainTime: 3000, icon: '⚔️' },
    archer: { name: 'Archer', cost: { wood: 30, gold: 40 }, hp: 50, speed: 8, size: 12, attackDamage: 10, attackRange: 120, attackSpeed: 800, trainTime: 4000, icon: '🏹' },
    knight: { name: 'Chevalier', cost: { food: 100, gold: 80 }, hp: 150, speed: 11, size: 16, attackDamage: 20, attackRange: 30, attackSpeed: 600, trainTime: 6000, icon: '🐴' },
    goblin: { name: 'Gobelin', cost: {}, hp: 35, speed: 9, size: 10, attackDamage: 8, attackRange: 20, attackSpeed: 700, icon: '👹' }
};

const RESOURCE_TYPES = {
    tree: { name: 'Bois', key: 'wood' },
    gold: { name: 'Or', key: 'gold' },
    berry: { name: 'Nourriture', key: 'food' }
};

const WAVE_INTERVAL = 180000; // 3 minutes

const MAP_CONFIGS = {
    classic: { name: 'Classique', trees: 30, gold: 15, berries: 6 },
    forest: { name: 'Forêt Dense', trees: 60, gold: 10, berries: 8 },
    goldRush: { name: 'Ruée vers l\'Or', trees: 20, gold: 35, berries: 5, goldCenter: true },
    islands: { name: 'Archipel', trees: 25, gold: 15, berries: 8, isolated: true },
    arena: { name: 'Arène', trees: 15, gold: 20, berries: 10, small: true }
};

// ==========================================
// GESTION DES ROOMS
// ==========================================
const rooms = new Map();

function generateRoomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 5; i++) {
        code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
}

function createRoom(hostSocket, playerName, mapType = 'classic') {
    let code;
    do { code = generateRoomCode(); } while (rooms.has(code));

    const room = {
        code,
        hostId: hostSocket.id,
        players: [],
        gameState: null,
        gameLoop: null,
        networkLoop: null,
        started: false,
        mapType: mapType,
        pendingProjectiles: [], // Projectiles à envoyer aux clients
        tick: 0
    };

    const player = {
        id: hostSocket.id,
        name: playerName,
        color: PLAYER_COLORS[0],
        ready: false,
        isHost: true,
        lastActivity: Date.now()
    };

    room.players.push(player);
    rooms.set(code, room);
    hostSocket.join(code);

    console.log(`[ROOM] Créée: ${code} par ${playerName} (Map: ${mapType})`);
    return { room, player };
}

function joinRoom(socket, roomCode, playerName) {
    const room = rooms.get(roomCode);
    if (!room) return { error: 'Room introuvable!' };
    if (room.started) return { error: 'Partie déjà en cours!' };
    if (room.players.length >= 4) return { error: 'Room pleine! (max 4)' };

    const player = {
        id: socket.id,
        name: playerName,
        color: PLAYER_COLORS[room.players.length],
        ready: false,
        isHost: false,
        lastActivity: Date.now()
    };

    room.players.push(player);
    socket.join(roomCode);

    console.log(`[ROOM ${roomCode}] ${playerName} a rejoint (${room.players.length} joueurs)`);
    return { room, player };
}

function leaveRoom(socket) {
    for (const [code, room] of rooms) {
        const playerIndex = room.players.findIndex(p => p.id === socket.id);
        if (playerIndex !== -1) {
            const player = room.players[playerIndex];
            room.players.splice(playerIndex, 1);
            socket.leave(code);

            console.log(`[ROOM ${code}] ${player.name} a quitté`);

            if (room.players.length === 0) {
                if (room.gameLoop) clearInterval(room.gameLoop);
                if (room.networkLoop) clearInterval(room.networkLoop);
                rooms.delete(code);
                console.log(`[ROOM ${code}] Supprimée`);
            } else {
                if (player.isHost && room.players.length > 0) {
                    room.players[0].isHost = true;
                    room.hostId = room.players[0].id;
                }
                io.to(code).emit('lobbyUpdate', { players: room.players, hostId: room.hostId });
                io.to(code).emit('playerLeft', { playerName: player.name });
            }
            return;
        }
    }
}

// ==========================================
// INITIALISATION DE LA PARTIE
// ==========================================
function initGameState(room) {
    const gameState = {
        entities: [],
        resources: [],
        players: room.players.map((p, index) => ({
            id: p.id,
            name: p.name,
            color: p.color,
            resources: { wood: 200, food: 200, gold: 100 },
            popCurrent: 0,
            popMax: 10,
            alive: true,
            isAI: false
        })),
        entityIdCounter: 1,
        tick: 0,
        waveCount: 0,
        nextWaveTime: WAVE_INTERVAL
    };

    // Bases
    gameState.players.forEach((player, index) => {
        const spawn = PLAYER_SPAWN_POSITIONS[index];
        createBuilding(gameState, 'townhall', spawn.x, spawn.y, player.id);
        
        // Ajouter une grotte près de chaque base
        const caveAngle = Math.random() * Math.PI * 2;
        createBuilding(gameState, 'cave', spawn.x + Math.cos(caveAngle) * 450, spawn.y + Math.sin(caveAngle) * 450, 'neutral');

        for (let i = 0; i < 3; i++) {
            createUnit(gameState, 'villager', spawn.x + 50 + i * 30, spawn.y + 80, player.id);
        }
    });

    generateResources(gameState, room.mapType, gameState.players.length);
    return gameState;
}

function createBuilding(gameState, type, x, y, playerId) {
    const def = BUILDINGS[type];
    const building = {
        id: gameState.entityIdCounter++,
        type: 'building',
        buildingType: type,
        playerId,
        x, y,
        hp: def.hp,
        maxHp: def.hp,
        size: def.size,
        units: def.units ? [...def.units] : [],
        trainingQueue: [],
        attackRange: def.attackRange || 0,
        attackDamage: def.attackDamage || 0,
        attackSpeed: def.attackSpeed || 0,
        lastAttack: 0
    };
    gameState.entities.push(building);
    
    const player = gameState.players.find(p => p.id === playerId);
    if (player && def.popBonus) player.popMax += def.popBonus;
    if (player && def.foodBonus) player.resources.food += def.foodBonus;
    
    return building;
}

function createUnit(gameState, type, x, y, playerId) {
    const def = UNITS[type];
    const unit = {
        id: gameState.entityIdCounter++,
        type: 'unit',
        unitType: type,
        playerId,
        x, y,
        hp: def.hp,
        maxHp: def.hp,
        size: def.size,
        speed: def.speed,
        attackDamage: def.attackDamage,
        attackRange: def.attackRange,
        attackSpeed: def.attackSpeed,
        lastAttack: 0,
        gatherRate: def.gatherRate || 0,
        canBuild: def.canBuild || false,
        target: null,
        state: 'idle',
        carrying: null,
        carryCapacity: 20
    };
    gameState.entities.push(unit);
    
    const player = gameState.players.find(p => p.id === playerId);
    if (player) player.popCurrent++;
    
    return unit;
}

function generateResources(gameState, mapType = 'classic', numPlayers = 2) {
    const config = MAP_CONFIGS[mapType] || MAP_CONFIGS.classic;
    
    // Arbres
    for (let g = 0; g < config.trees; g++) {
        const gx = 200 + Math.random() * (CONFIG.MAP_WIDTH - 400);
        const gy = 200 + Math.random() * (CONFIG.MAP_HEIGHT - 400);
        
        let tooClose = PLAYER_SPAWN_POSITIONS.slice(0, numPlayers).some(sp => Math.hypot(gx - sp.x, gy - sp.y) < 200);
        if (tooClose) continue;
        
        const treeCount = mapType === 'forest' ? 10 + Math.random() * 6 : 6 + Math.random() * 4;
        for (let i = 0; i < treeCount; i++) {
            const x = gx + (Math.random() - 0.5) * 120;
            const y = gy + (Math.random() - 0.5) * 120;
            if (x > 50 && x < CONFIG.MAP_WIDTH - 50 && y > 50 && y < CONFIG.MAP_HEIGHT - 50) {
                gameState.resources.push({
                    id: gameState.entityIdCounter++,
                    type: 'tree',
                    x, y,
                    amount: 150 + Math.random() * 100,
                    size: 18 + Math.random() * 8
                });
            }
        }
    }

    // Or au centre pour "Ruée vers l'Or"
    if (config.goldCenter) {
        const centerX = CONFIG.MAP_WIDTH / 2;
        const centerY = CONFIG.MAP_HEIGHT / 2;
        for (let i = 0; i < 8; i++) {
            const angle = (i / 8) * Math.PI * 2;
            const dist = 50 + Math.random() * 100;
            gameState.resources.push({
                id: gameState.entityIdCounter++,
                type: 'gold',
                x: centerX + Math.cos(angle) * dist,
                y: centerY + Math.sin(angle) * dist,
                amount: 800 + Math.random() * 400,
                size: 28
            });
        }
    }

    // Or dispersé
    for (let i = 0; i < config.gold; i++) {
        let x, y, valid = false;
        for (let attempt = 0; attempt < 20 && !valid; attempt++) {
            x = 150 + Math.random() * (CONFIG.MAP_WIDTH - 300);
            y = 150 + Math.random() * (CONFIG.MAP_HEIGHT - 300);
            valid = !PLAYER_SPAWN_POSITIONS.slice(0, numPlayers).some(sp => Math.hypot(x - sp.x, y - sp.y) < 200);
        }
        if (valid) {
            gameState.resources.push({
                id: gameState.entityIdCounter++,
                type: 'gold',
                x, y,
                amount: 500 + Math.random() * 300,
                size: 25
            });
        }
    }

    // Baies près des spawns
    PLAYER_SPAWN_POSITIONS.slice(0, numPlayers).forEach((spawn) => {
        for (let i = 0; i < config.berries; i++) {
            const angle = Math.random() * Math.PI * 2;
            const dist = 100 + Math.random() * 60;
            gameState.resources.push({
                id: gameState.entityIdCounter++,
                type: 'berry',
                x: spawn.x + Math.cos(angle) * dist,
                y: spawn.y + Math.sin(angle) * dist,
                amount: 200 + Math.random() * 100,
                size: 20
            });
        }
    });
}

// ==========================================
// BOUCLE DE JEU
// ==========================================
function startGameLoop(room) {
    const gameState = room.gameState;
    let lastTime = Date.now();

    room.gameLoop = setInterval(() => {
        const now = Date.now();
        const deltaTime = now - lastTime;
        lastTime = now;
        gameState.tick++;

        updateGame(room, gameState, deltaTime);
        checkGameOver(room);
    }, CONFIG.TICK_RATE);

    room.networkLoop = setInterval(() => {
        sendOptimizedState(room);
    }, CONFIG.NETWORK_RATE);
}

function sendOptimizedState(room) {
    const state = room.gameState;
    
    const compressedState = {
        tick: state.tick,
        players: state.players.map(p => ({
            id: p.id,
            name: p.name,
            color: p.color,
            res: p.resources,
            pop: p.popCurrent,
            popMax: p.popMax,
            alive: p.alive
        })),
        entities: state.entities.map(e => {
            const base = {
                id: e.id,
                t: e.type === 'building' ? 'b' : 'u',
                pid: e.playerId,
                x: Math.round(e.x),
                y: Math.round(e.y),
                hp: Math.round(e.hp),
                mhp: e.maxHp,
                sz: e.size
            };
            
            if (e.type === 'building') {
                base.bt = e.buildingType;
                base.units = e.units;
                base.tq = e.trainingQueue.map(q => ({
                    ut: q.unitType,
                    p: Math.round(q.progress),
                    tt: q.trainTime
                }));
            } else {
                base.ut = e.unitType;
                base.st = e.state;
                base.gr = e.gatherRate;
                if (e.carrying) base.carry = e.carrying;
                if (e.target) base.tgt = e.target;
            }
            return base;
        }),
        resources: state.resources.filter(r => r.amount > 0).map(r => ({
            id: r.id,
            t: r.type,
            x: Math.round(r.x),
            y: Math.round(r.y),
            a: Math.round(r.amount),
            sz: r.size
        }))
    };

    io.to(room.code).emit('gs', compressedState);
    
    // Envoyer les projectiles en attente
    if (room.pendingProjectiles.length > 0) {
        room.pendingProjectiles.forEach(p => {
            io.to(room.code).emit('projectile', p);
        });
        room.pendingProjectiles = [];
    }
}

function updateGame(room, gameState, deltaTime) {
    const dt = deltaTime / 1000;
    
    // Facteur de vitesse pour synchroniser avec le client (le serveur tourne à 50ms = 20 FPS)
    // Le client tourne à ~60 FPS, donc on multiplie par un facteur pour égaliser
    const speedFactor = dt * 60; // Normaliser à 60 FPS

    // GESTION DES VAGUES DE GOBELINS
    gameState.nextWaveTime -= deltaTime;
    if (gameState.nextWaveTime <= 0) {
        gameState.waveCount++;
        gameState.nextWaveTime = WAVE_INTERVAL;
        io.to(room.code).emit('chat', { playerId: 'system', playerName: '⚠️ SYSTEM', message: `VAGUE ${gameState.waveCount} : DES GOBELINS SORTENT !` });
        
        const caves = gameState.entities.filter(e => e.buildingType === 'cave');
        caves.forEach(cave => {
            const count = 10 + gameState.waveCount * 10; // Vague 1: 20, Vague 2: 30, etc.
            for (let i = 0; i < count; i++) {
                const angle = Math.random() * Math.PI * 2;
                const dist = 40 + Math.random() * 20;
                const gob = createUnit(gameState, 'goblin', cave.x + Math.cos(angle) * dist, cave.y + Math.sin(angle) * dist, 'neutral');
                
                // Cibler bâtiment proche (priorité centre-ville)
                const targets = gameState.entities.filter(e => e.type === 'building' && e.playerId !== 'neutral');
                if (targets.length > 0) {
                    const townhalls = targets.filter(b => b.buildingType === 'townhall');
                    const targetList = townhalls.length > 0 ? townhalls : targets;
                    const nearest = targetList.sort((a, b) => Math.hypot(a.x - gob.x, a.y - gob.y) - Math.hypot(b.x - gob.x, b.y - gob.y))[0];
                    gob.target = { type: 'attack', entityId: nearest.id };
                    gob.state = 'attacking';
                }
            }
        });
    }

    // AUTO-ATTAQUE (Soldats)
    gameState.entities.forEach(unit => {
        if (unit.type !== 'unit' || unit.state !== 'idle') return;

        if (['soldier', 'archer', 'knight'].includes(unit.unitType)) {
            const aggroRange = unit.unitType === 'archer' ? 250 : 150;
            const nearestEnemy = gameState.entities.find(e => 
                e.playerId !== unit.playerId && 
                Math.hypot(e.x - unit.x, e.y - unit.y) < aggroRange
            );
            if (nearestEnemy) {
                unit.target = { type: 'attack', entityId: nearestEnemy.id };
                unit.state = 'attacking';
            }
        }
    });
    
    // ==========================================
    // IA DES GOBELINS - ILS ATTAQUENT LES CHÂTEAUX
    // ==========================================
    gameState.entities.forEach(unit => {
        if (unit.type !== 'unit' || unit.unitType !== 'goblin') return;
        
        // Si le gobelin n'a pas de cible ou sa cible n'existe plus, en trouver une nouvelle
        let needsNewTarget = false;
        if (!unit.target) {
            needsNewTarget = true;
        } else if (unit.target.type === 'attack') {
            const currentTarget = gameState.entities.find(e => e.id === unit.target.entityId);
            if (!currentTarget || currentTarget.hp <= 0) {
                needsNewTarget = true;
            }
        }
        
        if (needsNewTarget) {
            // Chercher le centre-ville le plus proche
            const targets = gameState.entities.filter(e => e.type === 'building' && e.playerId !== 'neutral' && e.buildingType !== 'cave');
            if (targets.length > 0) {
                // Priorité aux Centres-villes
                const townhalls = targets.filter(b => b.buildingType === 'townhall');
                const targetList = townhalls.length > 0 ? townhalls : targets;
                const target = targetList.sort((a, b) => Math.hypot(a.x - unit.x, a.y - unit.y) - Math.hypot(b.x - unit.x, b.y - unit.y))[0];
                
                unit.target = { type: 'attack', entityId: target.id };
                unit.state = 'attacking';
            }
        }
        
        // FORCER LE MOUVEMENT DES GOBELINS VERS LEUR CIBLE
        if (unit.target && unit.target.type === 'attack') {
            const tgt = gameState.entities.find(e => e.id === unit.target.entityId);
            if (tgt && tgt.hp > 0) {
                const dist = Math.hypot(tgt.x - unit.x, tgt.y - unit.y);
                const moveSpeed = unit.speed * speedFactor;
                
                // Si pas à portée, se déplacer
                if (dist > unit.attackRange + (tgt.size || 20)) {
                    unit.x += (tgt.x - unit.x) / dist * moveSpeed;
                    unit.y += (tgt.y - unit.y) / dist * moveSpeed;
                } else {
                    // À portée : attaquer
                    const now = Date.now();
                    if (now - unit.lastAttack >= unit.attackSpeed) {
                        if (tgt.buildingType !== 'cave') {
                            tgt.hp -= unit.attackDamage;
                        }
                        unit.lastAttack = now;
                        
                        // Cible morte ?
                        if (tgt.hp <= 0) {
                            gameState.entities = gameState.entities.filter(e => e.id !== tgt.id);
                            unit.target = null; // Chercher nouvelle cible au prochain tick
                        }
                    }
                }
            } else {
                unit.target = null; // Cible disparue
            }
        }
    });

    // Tours - attaque avec projectiles
    gameState.entities.forEach(entity => {
        if (entity.type === 'building' && entity.attackRange > 0) {
            const now = Date.now();
            if (now - entity.lastAttack >= entity.attackSpeed) {
                const enemies = gameState.entities.filter(e => 
                    e.playerId !== entity.playerId && 
                    Math.hypot(e.x - entity.x, e.y - entity.y) < entity.attackRange
                );
                if (enemies.length > 0) {
                    const target = enemies[0];
                    if (target.buildingType !== 'cave') {
                        target.hp -= entity.attackDamage;
                    }
                    entity.lastAttack = now;
                    
                    // Ajouter le projectile pour les clients
                    room.pendingProjectiles.push({
                        fx: entity.x,
                        fy: entity.y - 20,
                        tx: target.x,
                        ty: target.y,
                        targetId: target.id,
                        damage: entity.attackDamage,
                        shooterId: entity.id
                    });
                }
            }
        }
    });

    // Entraînement
    gameState.entities.forEach(entity => {
        if (entity.type === 'building' && entity.trainingQueue?.length > 0) {
            const current = entity.trainingQueue[0];
            current.progress += deltaTime;

            if (current.progress >= current.trainTime) {
                const def = UNITS[current.unitType];
                const angle = Math.random() * Math.PI * 2;
                const dist = entity.size / 2 + 30;
                createUnit(gameState, current.unitType, 
                    entity.x + Math.cos(angle) * dist,
                    entity.y + Math.sin(angle) * dist,
                    entity.playerId
                );
                entity.trainingQueue.shift();
            }
        }
    });

    // Unités
    gameState.entities.forEach(entity => {
        if (entity.type !== 'unit') return;
        
        const player = gameState.players.find(p => p.id === entity.playerId);
        if (!player) return;
        
        // Vitesse normalisée (même sensation qu'en solo)
        const moveSpeed = entity.speed * speedFactor;

        // Déplacement
        if (entity.state === 'moving' && entity.target?.type === 'move') {
            const dx = entity.target.x - entity.x;
            const dy = entity.target.y - entity.y;
            const dist = Math.hypot(dx, dy);

            if (dist > 5) {
                entity.x += (dx / dist) * moveSpeed;
                entity.y += (dy / dist) * moveSpeed;
            } else {
                entity.state = 'idle';
                entity.target = null;
            }
        }

        // Récolte
        if (entity.state === 'gathering' && entity.target?.type === 'gather') {
            const resource = gameState.resources.find(r => r.id === entity.target.resourceId);
            
            if (!resource || resource.amount <= 0) {
                const sameType = gameState.resources
                    .filter(r => r.type === (resource?.type || 'tree') && r.amount > 0)
                    .sort((a, b) => Math.hypot(a.x - entity.x, a.y - entity.y) - Math.hypot(b.x - entity.x, b.y - entity.y))[0];
                
                if (sameType) {
                    entity.target = { type: 'gather', resourceId: sameType.id };
                } else {
                    entity.state = 'idle';
                    entity.target = null;
                }
                return;
            }

            const dist = Math.hypot(resource.x - entity.x, resource.y - entity.y);

            if (entity.carrying && entity.carrying.amount >= entity.carryCapacity) {
                const townhall = gameState.entities.find(e => e.buildingType === 'townhall' && e.playerId === entity.playerId);
                if (townhall) {
                    const thDist = Math.hypot(townhall.x - entity.x, townhall.y - entity.y);
                    if (thDist > townhall.size / 2 + 20) {
                        const dx = townhall.x - entity.x;
                        const dy = townhall.y - entity.y;
                        entity.x += (dx / thDist) * moveSpeed;
                        entity.y += (dy / thDist) * moveSpeed;
                    } else {
                        const resKey = RESOURCE_TYPES[entity.carrying.type].key;
                        player.resources[resKey] += entity.carrying.amount;
                        entity.carrying = null;
                    }
                }
            } else if (dist > resource.size + 15) {
                const dx = resource.x - entity.x;
                const dy = resource.y - entity.y;
                entity.x += (dx / dist) * moveSpeed;
                entity.y += (dy / dist) * moveSpeed;
            } else {
                const gatherAmount = Math.min(entity.gatherRate * dt, resource.amount);
                resource.amount -= gatherAmount;
                if (!entity.carrying) entity.carrying = { type: resource.type, amount: 0 };
                entity.carrying.amount += gatherAmount;
            }
        }

        // Combat
        if (entity.state === 'attacking' && entity.target?.type === 'attack') {
            const target = gameState.entities.find(e => e.id === entity.target.entityId);
            
            if (!target || target.hp <= 0) {
                entity.state = 'idle';
                entity.target = null;
                return;
            }

            const dist = Math.hypot(target.x - entity.x, target.y - entity.y);

            if (dist > entity.attackRange) {
                const dx = target.x - entity.x;
                const dy = target.y - entity.y;
                entity.x += (dx / dist) * moveSpeed;
                entity.y += (dy / dist) * moveSpeed;
            } else {
                const now = Date.now();
                if (now - entity.lastAttack >= entity.attackSpeed) {
                    if (target.buildingType !== 'cave') {
                        target.hp -= entity.attackDamage;
                    }
                    entity.lastAttack = now;

                    if (target.hp <= 0) {
                        const targetPlayer = gameState.players.find(p => p.id === target.playerId);
                        if (targetPlayer && target.type === 'unit') {
                            targetPlayer.popCurrent--;
                        }
                        // Récompense Gobelin
                        if (target.unitType === 'goblin') {
                            player.resources.gold += 5;
                        }
                        gameState.entities = gameState.entities.filter(e => e.id !== target.id);
                        entity.state = 'idle';
                        entity.target = null;
                    }
                }
            }
        }
    });

    // Nettoyer les entités mortes
    gameState.entities = gameState.entities.filter(e => e.hp > 0);
}

function checkGameOver(room) {
    const gameState = room.gameState;
    
    gameState.players.forEach(player => {
        if (!player.alive) return;
        const hasTownhall = gameState.entities.some(e => e.playerId === player.id && e.buildingType === 'townhall');
        if (!hasTownhall) {
            player.alive = false;
            io.to(room.code).emit('playerEliminated', { playerId: player.id, playerName: player.name });
        }
    });

    const alivePlayers = gameState.players.filter(p => p.alive);
    if (alivePlayers.length === 1) {
        io.to(room.code).emit('gameOver', { winnerId: alivePlayers[0].id, winnerName: alivePlayers[0].name });
        if (room.gameLoop) clearInterval(room.gameLoop);
        if (room.networkLoop) clearInterval(room.networkLoop);
    }
}

// ==========================================
// GESTION DES COMMANDES
// ==========================================
function handleCommand(room, playerId, command) {
    const gameState = room.gameState;
    if (!gameState) return;

    const player = gameState.players.find(p => p.id === playerId);
    if (!player || !player.alive) return;

    // Mettre à jour l'activité du joueur
    const roomPlayer = room.players.find(p => p.id === playerId);
    if (roomPlayer) roomPlayer.lastActivity = Date.now();

    switch (command.type) {
        case 'move':
            command.unitIds.forEach(id => {
                const unit = gameState.entities.find(e => e.id === id && e.type === 'unit' && e.playerId === playerId);
                if (unit) {
                    unit.target = { type: 'move', x: command.x, y: command.y };
                    unit.state = 'moving';
                }
            });
            io.to(playerId).emit('cmdAck', { cmd: 'move', ids: command.unitIds });
            break;

        case 'attack':
            const attackTarget = gameState.entities.find(e => e.id === command.targetId);
            // Empêcher d'attaquer les grottes
            if (attackTarget && attackTarget.playerId !== playerId) {
                if (attackTarget.buildingType === 'cave') {
                    // Si c'est une grotte, on se déplace juste vers elle
                    command.unitIds.forEach(id => {
                        const unit = gameState.entities.find(e => e.id === id && e.type === 'unit' && e.playerId === playerId);
                        if (unit) {
                            unit.target = { type: 'move', x: attackTarget.x, y: attackTarget.y };
                            unit.state = 'moving';
                        }
                    });
                } else {
                    command.unitIds.forEach(id => {
                        const unit = gameState.entities.find(e => e.id === id && e.type === 'unit' && e.playerId === playerId);
                        if (unit) {
                            unit.target = { type: 'attack', entityId: command.targetId };
                            unit.state = 'attacking';
                        }
                    });
                }
            }
            break;

        case 'gather':
            const resource = gameState.resources.find(r => r.id === command.resourceId);
            if (resource && resource.amount > 0) {
                command.unitIds.forEach(id => {
                    const unit = gameState.entities.find(e => e.id === id && e.type === 'unit' && e.playerId === playerId);
                    if (unit && unit.gatherRate > 0) {
                        unit.target = { type: 'gather', resourceId: command.resourceId };
                        unit.state = 'gathering';
                    }
                });
            }
            break;

        case 'gatherNearest':
            command.unitIds.forEach(id => {
                const unit = gameState.entities.find(e => e.id === id && e.type === 'unit' && e.playerId === playerId);
                if (unit && unit.gatherRate > 0) {
                    const nearest = gameState.resources
                        .filter(r => r.type === command.resourceType && r.amount > 0)
                        .sort((a, b) => Math.hypot(a.x - unit.x, a.y - unit.y) - Math.hypot(b.x - unit.x, b.y - unit.y))[0];
                    if (nearest) {
                        unit.target = { type: 'gather', resourceId: nearest.id };
                        unit.state = 'gathering';
                    }
                }
            });
            break;

        case 'build':
            const buildingDef = BUILDINGS[command.buildingType];
            if (!buildingDef) return;

            for (const [res, amount] of Object.entries(buildingDef.cost)) {
                if (player.resources[res] < amount) return;
            }

            const halfSize = buildingDef.size / 2 + 10;
            const blocked = gameState.entities.some(e => 
                Math.hypot(e.x - command.x, e.y - command.y) < (e.size || 20) + halfSize
            );
            if (blocked) return;

            for (const [res, amount] of Object.entries(buildingDef.cost)) {
                player.resources[res] -= amount;
            }

            createBuilding(gameState, command.buildingType, command.x, command.y, playerId);
            io.to(playerId).emit('cmdAck', { cmd: 'build', success: true });
            break;

        case 'train':
            const building = gameState.entities.find(e => e.id === command.buildingId && e.playerId === playerId);
            if (!building || !building.units?.includes(command.unitType)) return;

            const unitDef = UNITS[command.unitType];
            if (!unitDef) return;

            if (player.popCurrent >= player.popMax) return;

            for (const [res, amount] of Object.entries(unitDef.cost)) {
                if (player.resources[res] < amount) return;
            }

            for (const [res, amount] of Object.entries(unitDef.cost)) {
                player.resources[res] -= amount;
            }

            building.trainingQueue.push({
                unitType: command.unitType,
                trainTime: unitDef.trainTime,
                progress: 0
            });
            
            io.to(playerId).emit('cmdAck', { cmd: 'train', unitType: command.unitType });
            break;

        case 'trade':
            const tradeKey = `${command.from}_to_${command.to}`;
            const rate = TRADE_RATES[tradeKey];
            if (!rate) return;

            // Vérifier que le joueur possède au moins un marché
            const hasMarket = gameState.entities.some(e => e.buildingType === 'market' && e.playerId === playerId);
            if (!hasMarket) return;

            // Vérifier les ressources
            if (player.resources[rate.from] >= rate.fromAmount) {
                player.resources[rate.from] -= rate.fromAmount;
                player.resources[rate.to] += rate.toAmount;
                io.to(playerId).emit('cmdAck', { cmd: 'trade', success: true });
            }
            break;
    }
}

// ==========================================
// ÉVÉNEMENTS SOCKET
// ==========================================
io.on('connection', (socket) => {
    console.log(`[+] ${socket.id}`);

    // Répondre aux pings pour garder la connexion active
    socket.on('ping', () => {
        socket.emit('pong');
    });

    socket.on('createRoom', (data) => {
        const { room, player } = createRoom(socket, data.playerName, data.mapType || 'classic');
        socket.emit('roomCreated', { roomCode: room.code, playerId: player.id, isHost: true });
        io.to(room.code).emit('lobbyUpdate', { players: room.players, hostId: room.hostId });
    });

    socket.on('joinRoom', (data) => {
        const result = joinRoom(socket, data.roomCode.toUpperCase(), data.playerName);
        if (result.error) {
            socket.emit('error', { message: result.error });
            return;
        }
        socket.emit('roomJoined', { 
            roomCode: result.room.code, 
            playerId: result.player.id, 
            isHost: false,
            mapType: result.room.mapType 
        });
        io.to(result.room.code).emit('lobbyUpdate', { players: result.room.players, hostId: result.room.hostId });
    });

    socket.on('playerReady', () => {
        for (const [code, room] of rooms) {
            const player = room.players.find(p => p.id === socket.id);
            if (player) {
                player.ready = !player.ready;
                player.lastActivity = Date.now();
                io.to(code).emit('lobbyUpdate', { players: room.players, hostId: room.hostId });
                break;
            }
        }
    });

    socket.on('startGame', () => {
        for (const [code, room] of rooms) {
            if (room.hostId === socket.id && !room.started) {
                const allReady = room.players.every(p => p.isHost || p.ready);
                if (!allReady && room.players.length > 1) {
                    socket.emit('error', { message: 'Tous les joueurs doivent être prêts!' });
                    return;
                }
                if (room.players.length < 2) {
                    socket.emit('error', { message: 'Il faut au moins 2 joueurs!' });
                    return;
                }

                room.started = true;
                room.gameState = initGameState(room);
                io.to(code).emit('gameStarted', { gameState: room.gameState });
                startGameLoop(room);
                console.log(`[GAME] ${code} démarré avec ${room.players.length} joueurs (Map: ${room.mapType})`);
                break;
            }
        }
    });

    socket.on('cmd', (command) => {
        for (const [code, room] of rooms) {
            if (room.players.some(p => p.id === socket.id) && room.started) {
                handleCommand(room, socket.id, command);
                break;
            }
        }
    });

    socket.on('chat', (message) => {
        for (const [code, room] of rooms) {
            const player = room.players.find(p => p.id === socket.id);
            if (player) {
                player.lastActivity = Date.now();
                io.to(code).emit('chat', { playerId: socket.id, playerName: player.name, message });
                break;
            }
        }
    });

    socket.on('disconnect', () => {
        console.log(`[-] ${socket.id}`);
        leaveRoom(socket);
    });
});

// ==========================================
// DÉMARRAGE
// ==========================================
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log('==========================================');
    console.log('   🏰 RTS MÉDIÉVAL - SERVEUR v2');
    console.log('==========================================');
    console.log(`   🌐 http://localhost:${PORT}`);
    console.log('   ⚡ Anti-déconnexion activé');
    console.log('   🗺️ 5 Maps disponibles');
    console.log('   🏹 Projectiles des tours activés');
    console.log('==========================================');
});