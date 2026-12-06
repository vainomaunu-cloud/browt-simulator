'use strict';
/* ==========================================================================
   BROWT SIMULATOR
   Lobby (lobby.png) -> GAME -> valitse parkour:
     PARKOUR 1 (helppo) = +25 kolikkoa
     PARKOUR 2 (vaikea) = +50 kolikkoa, viholliset GECKU ja POMBO
       (geckun voi litistää hyppäämällä sen päälle, pomboon ei saa koskea)
   Lobbyn kaupasta (SHOP) saa COSMIC BROWTin (50) ja ANGRY BROWTin (75).
   Lobbyn JOULUKALENTERISTA saa joka päivä luukusta 50 kolikkoa (1.-24.12.)
   ja luukusta 24 CHRISTMAS BROWTin.
   Kaikki on 48x48 pikselin kokoista: browt, viholliset, ruudut ja kuvat.
   ========================================================================== */

// ---------------- Perusasetukset (näitä voi muuttaa) ----------------
const W = 1024, H = 576;   // pelin oma resoluutio, skaalautuu ikkunan kokoon
const TILE = 48;           // ruudun ja browtin koko (48x48)
const PRICES = { cosmic: 50, angry: 75, exotic: 100, litwick: 150, killer: 200 };   // kaupan hinnat kolikkoina
const ADVENT = { days: 24, coins: 50, prizeDay: 24, prize: 'christmas' };   // joulukalenteri: joka luukusta 50 kolikkoa, luukusta 24 christmas browt
const STEP = 1 / 120;      // fysiikan aika-askel sekunteina

// viholliset (parkour 2)
const ENEMY = {
  geckuSpeed: 120,   // geckun kävelynopeus (browt juoksee 280)
  geckuSees: 12,     // monenko ruudun päästä gecku huomaa browtin
  pomboEvery: 3.0,   // pombo ampuu tulta näin monen sekunnin välein
  pomboWarn: 0.6,    // pombo tärisee näin kauan ennen tulta (varoitus)
  fireSpeed: 210,    // tulipallon nopeus
  fireRange: 5,      // monenko ruudun päähän tuli lentää
};
const POMBO_HP = 3;   // pombo kestää 3 lumipalloa (possu tekee 2 vahinkoa)

const PHYS = {
  runSpeed: 280,                       // juoksunopeus
  accelGround: 2600, accelAir: 1800,   // kiihtyvyys maassa / ilmassa
  decelGround: 3200, decelAir: 900,    // jarrutus
  gravityUp: 2000, gravityDown: 2400,  // painovoima ylös / alas
  maxFall: 1000,                       // suurin putoamisnopeus
  jumpVel: 720,                        // hypyn voima
  padVel: 1200,                        // hyppytyynyn voima
  coyote: 0.1,                         // reunalta ehtii vielä hypätä hetken
  jumpBuffer: 0.12,                    // hyppynappi "muistetaan" hetken
};

// ---------------- Canvas ----------------
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
function fitCanvas() {
  const s = Math.min(window.innerWidth / W, window.innerHeight / H);
  canvas.style.width = Math.floor(W * s) + 'px';
  canvas.style.height = Math.floor(H * s) + 'px';
}
window.addEventListener('resize', fitCanvas);
fitCanvas();

// ---------------- Apufunktiot ----------------
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const approach = (v, t, d) => (v < t ? Math.min(v + d, t) : Math.max(v - d, t));
const overlap = (ax, ay, aw, ah, bx, by, bw, bh) => ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
function hash(a, b) {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}
function rng(seed) {
  return function () {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function mix(a, b, t) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const ch = (s) => Math.round(((pa >> s) & 255) + (((pb >> s) & 255) - ((pa >> s) & 255)) * t);
  return 'rgb(' + ch(16) + ',' + ch(8) + ',' + ch(0) + ')';
}
function formatTime(s) {
  if (s == null) return '-:--.--';
  const t = Math.floor(s * 100) / 100, m = Math.floor(t / 60), r = t - m * 60;
  return m + ':' + r.toFixed(2).padStart(5, '0');
}
function makeCanvas(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  draw(g);
  return c;
}

// ---------------- Skinit (browtit) ----------------
// drop = montako pikseliä kuvaa lasketaan, jotta jalat osuvat maahan
const SKINS = {
  browt: {
    name: 'BROWT', short: 'BROWT', price: 0, front: 'browtFront', side: 'browtSide', back: 'browtBack',
    drop: { front: 0, side: 1, back: 0 }, colors: ['#ECF31F', '#6AD73C', '#272727', '#ffffff'], theme: 'meadow', trail: null,
    fill: '#eaf6da', border: '#58713C', text: '#5B5834', btn: null,
  },
  cosmic: {
    name: 'COSMIC BROWT', short: 'COSMIC', price: PRICES.cosmic, front: 'cosmicFront', side: 'cosmicSide', back: 'cosmicBack',
    drop: { front: 0, side: 0, back: 0 }, colors: ['#8B59DC', '#D5C1F6', '#F7FF03', '#5B2EA4'], theme: 'cosmic',
    gravity: 0.8, power: { kind: 'gravity', text: 'LOW GRAVITY', hint: 'LOW GRAVITY!' },   // voima: vähemmän painovoimaa
    trail: { colors: ['#ffffff', '#ffffff', '#F7FF03', '#D5C1F6', '#8B59DC'], vy: 0, g: 0 },   // tähtipölyä
    fill: '#efe6ff', border: '#5B2EA4', text: '#5B2EA4',
    btn: { fill: '#b892f2', hover: '#cdb0f7', border: '#3c1f73', text: '#ffffff', shadow: '#3c1f73' },
  },
  angry: {
    name: 'ANGRY BROWT', short: 'ANGRY', price: PRICES.angry, front: 'angryFront', side: 'angrySide', back: 'angryBack',
    drop: { front: 0, side: 0, back: 2 }, colors: ['#FF1100', '#000000', '#ffffff', '#ff7a1a'], theme: 'fire',
    power: { kind: 'pig', text: 'THROWS GREEN PIGS', hint: 'X = THROW PIG' },              // voima: heittää vihreitä possuja
    trail: { colors: ['#FF1100', '#ff7a1a', '#ffd21f', '#3a3a3a'], vy: -50, g: -40 },          // kipinöitä
    fill: '#ffe6e0', border: '#8a1c1c', text: '#8a1c1c',
    btn: { fill: '#f07a6a', hover: '#f7a194', border: '#6a1010', text: '#ffffff', shadow: '#6a1010' },
  },
  exotic: {
    name: 'EXOTIC BROWT', short: 'EXOTIC', price: PRICES.exotic, front: 'exoticFront', side: 'exoticSide', back: 'exoticBack',
    drop: { front: 0, side: 0, back: 0 }, colors: ['#6FE8B8', '#FFB23C', '#4FD0E0', '#FFE14D'], theme: 'tropic',
    power: { kind: 'blast', text: 'EXPLODES NEARBY', hint: 'X = EXPLODE' },                // voima: räjäyttää pienen alueen ympäriltään
    trail: { colors: ['#6FE8B8', '#FFB23C', '#4FD0E0', '#FFE14D'], vy: -20, g: 0 },               // värikkäitä kipinöitä
    fill: '#e6fff4', border: '#1f6a55', text: '#1f6a55',
    btn: { fill: '#3fbf94', hover: '#6fd9b3', border: '#14513f', text: '#ffffff', shadow: '#14513f' },
  },
  litwick: {
    name: 'LITWICK BROWT', short: 'LITWICK', price: PRICES.litwick, front: 'litwickFront', side: 'litwickSide', back: 'litwickBack',
    drop: { front: 0, side: 0, back: 0 }, colors: ['#A171DE', '#DEA6EF', '#EFEFEF', '#7B7B7B'], theme: 'candle',
    power: { kind: 'ghost', text: 'SHOOTS GHOST FIRE', hint: 'X = GHOST FIRE' },          // voima: aaveliekki menee vihollisten läpi
    trail: { colors: ['#A171DE', '#DEA6EF', '#c78bff', '#ffffff'], vy: -60, g: -40 },              // violetteja liekkejä
    fill: '#f3eaff', border: '#4a2a7a', text: '#4a2a7a',
    btn: { fill: '#a171de', hover: '#c39af0', border: '#3a1f63', text: '#ffffff', shadow: '#3a1f63' },
  },
  killer: {
    name: 'KILLER BROWT', short: 'KILLER', price: PRICES.killer, front: 'killerFront', side: 'killerSide', back: 'killerBack',
    drop: { front: 0, side: 0, back: 0 }, colors: ['#FFDD00', '#7BD839', '#ADADAD', '#535353'], theme: 'night',
    power: { kind: 'knife', text: 'STABS WITH A KNIFE', hint: 'X = STAB' },               // voima: lyö veitsellä edessä olevia
    trail: null,
    fill: '#f2f7e6', border: '#2a2a2a', text: '#2a2a2a',
    btn: { fill: '#5a5a5a', hover: '#7a7a7a', border: '#1a1a1a', text: '#FFDD00', shadow: '#1a1a1a' },
  },
  // joulukalenterin luukusta 24 (ei myydä kaupassa)
  christmas: {
    name: 'CHRISTMAS BROWT', short: 'CHRISTMAS', price: 0, calendar: true, front: 'christmasFront', side: 'christmasSide', back: 'christmasBack',
    drop: { front: 0, side: 1, back: 0 }, colors: ['#e8483a', '#ffffff', '#ECF31F', '#3f9a4a'], theme: 'snow',
    power: { kind: 'snow', text: 'THROWS SNOWBALLS', hint: 'X = THROW SNOW' },             // voima: heittää lumipalloja
    trail: { colors: ['#ffffff', '#ffffff', '#d8ecff', '#a8d8ff'], vy: 20, g: 40 },              // lumihiutaleita
    fill: '#fff1ee', border: '#1f5a2a', text: '#b8302a',
    btn: { fill: '#e8483a', hover: '#f27c6e', border: '#1f5a2a', text: '#ffffff', shadow: '#8a1c1c' },
  },
};
const SKIN_ORDER = ['browt', 'cosmic', 'angry', 'exotic', 'litwick', 'killer', 'christmas'];   // järjestys Skins-ruudulla
const SHOP_ITEMS = ['cosmic', 'angry', 'exotic', 'litwick', 'killer'];          // mitä kaupassa myydään

// ---------------- Parkour-kentät (level.js ja level2.js) ----------------
const LEVELS = [
  { id: 'p1', name: 'PARKOUR 1', diff: 'EASY', reward: 25, theme: 'day',
    map: typeof LEVEL_MAP !== 'undefined' ? LEVEL_MAP : null, signs: typeof LEVEL_SIGNS !== 'undefined' ? LEVEL_SIGNS : [] },
  { id: 'p2', name: 'PARKOUR 2', diff: 'HARD', reward: 50, theme: 'sunset',
    map: typeof LEVEL2_MAP !== 'undefined' ? LEVEL2_MAP : null, signs: typeof LEVEL2_SIGNS !== 'undefined' ? LEVEL2_SIGNS : [] },
];

// ---------------- Tallennus (kolikot ja skinit säilyvät) ----------------
const SAVE_KEY = 'browtSimulator.save.v1';
function defaultSave() {
  return { coins: 0, owned: { browt: true, cosmic: false, angry: false, exotic: false, litwick: false, killer: false, christmas: false }, skin: 'browt', bests: { p1: null, p2: null }, completions: 0, muted: false,
    advent: { year: 0, opened: [] } };   // advent = joulukalenterin avatut luukut
}
function loadSave() {
  const s = defaultSave();
  const okTime = (v) => (typeof v === 'number' && v > 0 ? v : null);
  try {
    const d = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (d && typeof d === 'object') {
      s.coins = Math.max(0, Math.floor(Number(d.coins) || 0));
      for (const id of SKIN_ORDER) if (id !== 'browt') s.owned[id] = !!(d.owned && d.owned[id]);
      s.skin = SKINS[d.skin] && s.owned[d.skin] ? d.skin : 'browt';
      if (d.bests && typeof d.bests === 'object') for (const lv of LEVELS) s.bests[lv.id] = okTime(d.bests[lv.id]);
      if (s.bests.p1 === null) s.bests.p1 = okTime(d.best);   // vanha tallennus: best = parkour 1
      s.completions = Math.max(0, Math.floor(Number(d.completions) || 0));
      s.muted = !!d.muted;
      if (d.advent && typeof d.advent === 'object') {
        s.advent.year = Math.floor(Number(d.advent.year)) || 0;
        const op = Array.isArray(d.advent.opened) ? d.advent.opened : [];
        s.advent.opened = [...new Set(op.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= ADVENT.days))].sort((a, b) => a - b);
      }
    }
  } catch (e) { /* ei tallennusta vielä */ }
  return s;
}
let save = loadSave();
function writeSave() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* ei haittaa */ }
}

// ---------------- Kuvat (kansiosta) ----------------
// Jos tiedostolle on monta nimeä, kokeillaan niitä järjestyksessä
const IMAGE_FILES = {
  lobby: 'lobby.png',
  browtFront: 'browt front.png', browtSide: 'browt side.png', browtBack: 'browt back.png',
  cosmicFront: 'cosmic browt front.png', cosmicSide: 'cosmic browt side.png', cosmicBack: 'cosmic browt back.png',
  angryFront: 'angry browt front.png', angrySide: ['angry browt side.png', 'angry bort side.png'], angryBack: 'angry browt back.png',
  gecku: ['geckua.png', 'gecku.png'], pombo: ['pombon.png', 'pombo.png'],   // viholliset (katsovat vasemmalle)
  // christmas browt: jos näitä kuvia ei ole kansiossa, peli piirtää browtille joulupipon
  christmasFront: ['christmas browt front.png', 'christmas browt  front.png', 'chistmas browt front.png', 'christams browt front.png'],
  christmasSide: ['christmas browt side.png', 'christams browt side.png', 'chistmas browt side.png'],
  christmasBack: ['christmas browt back.png', 'christams browt back.png', 'chistmas browt back.png'],
  exoticFront: ['exotic browt front.png', 'exotic browt.png'], exoticSide: 'exotic browt side.png', exoticBack: 'exotic browt back.png',
  litwickFront: 'litwick browt front.png', litwickSide: 'litwick browt side.png', litwickBack: 'litwick browt back.png',
  killerFront: ['killer browt.png', 'killer browt front.png'], killerSide: 'killer browt side.png', killerBack: 'killer browt back.png',
  knife: ['KNIFE.png', 'knife.png'],   // killer browtin veitsi
  // kahvila: kuva 1 vasemmalle (myyjä ja tiski), kuva 2 oikealle (nojatuoli)
  cafe1: ['restaraunt 1.png', 'restaurant 1.png'], cafe2: ['restARAUNT 2.png', 'restaraunt 2.png', 'restaurant 2.png'],
  couch: 'couch.png', lamp: 'lamp.png',   // kahvilan sohva ja kattolamppu
};
const OPTIONAL_IMAGES = ['christmasFront', 'christmasSide', 'christmasBack'];
const IMG = {};
function loadImages(done) {
  const names = Object.keys(IMAGE_FILES);
  let left = names.length;
  const finish = () => { if (--left === 0) done(); };
  for (const n of names) {
    const files = [].concat(IMAGE_FILES[n]);
    const img = new Image();
    let k = 0;
    img.onload = finish;
    img.onerror = () => {
      k++;
      if (k < files.length) img.src = encodeURIComponent(files[k]);
      else { if (!OPTIONAL_IMAGES.includes(n)) console.warn('Kuvaa ei löytynyt: ' + files.join(' / ')); finish(); }
    };
    img.src = encodeURIComponent(files[0]);
    IMG[n] = img;
  }
}
const imgOk = (img) => !!img && (img instanceof HTMLCanvasElement || (img.complete && img.naturalWidth > 0));   // kuva tai koodilla piirretty
const skinImg = (skin, view) => IMG[SKINS[skin][view]];

// piirtää 48x48 kuvan: x,y = vasen yläkulma, s = suurennos, flip = peilaus
function drawSprite(img, x, y, s, flip) {
  const size = TILE * (s || 1);
  if (!imgOk(img)) { ctx.fillStyle = '#ff00ff'; ctx.fillRect(x, y, size, size); return; }
  if (flip) {
    ctx.save(); ctx.translate(x + size, y); ctx.scale(-1, 1);
    ctx.drawImage(img, 0, 0, size, size);
    ctx.restore();
  } else ctx.drawImage(img, x, y, size, size);
}

// ---------------- Näppäimistö ja hiiri ----------------
const keys = {}, pressed = {};
const NO_SCROLL = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'];
window.addEventListener('keydown', (e) => {
  if (NO_SCROLL.includes(e.code)) e.preventDefault();
  Sound.unlock();
  if (!e.repeat) pressed[e.code] = true;
  keys[e.code] = true;
  if (e.code === 'KeyM' && !e.repeat) toggleMute();
  if (e.code === 'KeyF' && !e.repeat) toggleFullscreen();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
window.addEventListener('blur', () => {
  for (const k in keys) keys[k] = false;
  if (state === 'play' && P && !P.won) P.paused = true;
});
// puhelimen näyttönapit painavat "omia näppäimiään", jotka toimivat kuin nämä näppäimet
const TOUCH_KEY = { ArrowLeft: 'TouchLeft', ArrowRight: 'TouchRight', Space: 'TouchJump', KeyX: 'TouchPower', Escape: 'TouchPause' };
const isDown = (...c) => c.some((k) => keys[k] || (TOUCH_KEY[k] && keys[TOUCH_KEY[k]]));
const wasPressed = (...c) => c.some((k) => pressed[k] || (TOUCH_KEY[k] && pressed[TOUCH_KEY[k]]));

const mouse = { x: -1, y: -1, down: false, clicked: false, touchUp: false };
function toGame(e) {
  const r = canvas.getBoundingClientRect();
  mouse.x = ((e.clientX - r.left) * W) / r.width;
  mouse.y = ((e.clientY - r.top) * H) / r.height;
}
canvas.addEventListener('pointermove', toGame);
canvas.addEventListener('pointerdown', (e) => { toGame(e); mouse.down = true; mouse.clicked = true; mouse.touchUp = false; Sound.unlock(); canvas.focus(); });
window.addEventListener('pointerup', (e) => { mouse.down = false; if (e.pointerType === 'touch') mouse.touchUp = true; });
// sormella napautus: kohta unohdetaan vasta ruudun piirron jälkeen, ettei nopea napautus huku
canvas.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') { mouse.x = -1; mouse.y = -1; } });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());   // pitkä painallus ei avaa valikkoa
const mouseIn = (x, y, w, h) => mouse.x >= x && mouse.x < x + w && mouse.y >= y && mouse.y < y + h;

// ---------------- Puhelimen näyttöohjaimet (parkourissa) ----------------
// Napit näkyvät, kun peliä pelataan kosketusnäytöllä. x, y = keskikohta, r = koko.
const TOUCH = {
  on: !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches),
  ptrs: new Map(),   // sormet näytöllä: pointerId -> {x, y}
  btns: [
    { key: 'TouchLeft', x: 116, y: 486, r: 54, icon: 'left' },
    { key: 'TouchRight', x: 246, y: 486, r: 54, icon: 'right' },
    { key: 'TouchJump', x: W - 104, y: 470, r: 64, icon: 'up', label: 'JUMP' },
    { key: 'TouchPower', x: W - 250, y: 498, r: 46, icon: 'power', power: true },
    { key: 'TouchPause', x: W - 46, y: 102, r: 26, icon: 'pause', tap: true },
  ],
};
function touchActive() { return state === 'play' && P && !P.won && !P.paused; }
function touchBtnShown(b) {
  if (!b.power) return true;
  const pw = SKINS[save.skin].power;
  return !!pw && pw.kind !== 'gravity';   // cosmicin voima on aina päällä, ei nappia
}
function touchRefresh() {
  const held = {};
  if (touchActive()) {
    for (const t of TOUCH.ptrs.values()) {
      let best = null, bd = Infinity;
      for (const b of TOUCH.btns) {
        if (!touchBtnShown(b)) continue;
        const d = Math.hypot(t.x - b.x, t.y - b.y);
        if (d < b.r * 1.3 && d < bd) { best = b; bd = d; }
      }
      if (best) held[best.key] = true;
    }
  }
  for (const b of TOUCH.btns) {
    if (held[b.key] && !keys[b.key]) pressed[b.key] = true;
    keys[b.key] = !!held[b.key];
  }
}
function touchPoint(e) {
  const r = canvas.getBoundingClientRect();
  return { x: ((e.clientX - r.left) * W) / r.width, y: ((e.clientY - r.top) * H) / r.height };
}
canvas.addEventListener('pointerdown', (e) => {
  TOUCH.on = e.pointerType === 'touch' || e.pointerType === 'pen';
  if (!TOUCH.on) return;
  TOUCH.ptrs.set(e.pointerId, touchPoint(e));
  touchRefresh();
});
canvas.addEventListener('pointermove', (e) => {
  if (!TOUCH.ptrs.has(e.pointerId)) return;
  TOUCH.ptrs.set(e.pointerId, touchPoint(e));   // sormen voi liu'uttaa napilta toiselle
  touchRefresh();
});
const touchEnd = (e) => { if (TOUCH.ptrs.delete(e.pointerId)) touchRefresh(); };
window.addEventListener('pointerup', touchEnd);
window.addEventListener('pointercancel', touchEnd);
// pieni pikselinuoli tai -kuvake napin keskelle
function drawTouchIcon(icon, x, y, c) {
  ctx.fillStyle = c;
  if (icon === 'left' || icon === 'right') {
    const d = icon === 'left' ? -1 : 1;
    for (let i = 0; i < 6; i++) ctx.fillRect(Math.round(x + d * (12 - i * 5) - 3), y - 3 - i * 4, 6, 6 + i * 8);
  } else if (icon === 'up') {
    for (let i = 0; i < 6; i++) ctx.fillRect(x - 3 - i * 4, Math.round(y - 22 + i * 5), 6 + i * 8, 6);
    ctx.fillRect(x - 6, y + 6, 12, 10);
  } else if (icon === 'pause') {
    ctx.fillRect(x - 9, y - 10, 6, 20); ctx.fillRect(x + 3, y - 10, 6, 20);
  }
}
function drawTouchControls() {
  if (!TOUCH.on || !touchActive()) return;
  const pw = SKINS[save.skin].power;
  for (const b of TOUCH.btns) {
    if (!touchBtnShown(b)) continue;
    const down = !!keys[b.key];
    ctx.globalAlpha = down ? 0.75 : 0.45;
    ctx.fillStyle = down ? '#2f4a1a' : '#14200c';
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = down ? 1 : 0.8;
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r - 2, 0, Math.PI * 2); ctx.stroke();
    if (b.power) {   // voiman nimi napissa (THROW / BOOM)
      const word = pw.kind === 'blast' ? 'BOOM' : pw.kind === 'ghost' ? 'FIRE' : pw.kind === 'knife' ? 'STAB' : 'THROW';
      drawText(word, b.x, b.y - 7, 2, '#fff27a', 'center');
    } else drawTouchIcon(b.icon, b.x, b.y, '#ffffff');
    ctx.globalAlpha = 1;
  }
}

function toggleFullscreen() {
  try {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    else document.exitFullscreen();
  } catch (e) { /* ei tuettu */ }
}

// ---------------- Äänet (tehdään koodilla, ei äänitiedostoja) ----------------
const Sound = {
  ac: null,
  unlock() {
    try {
      if (!this.ac) { const AC = window.AudioContext || window.webkitAudioContext; if (AC) this.ac = new AC(); }
      if (this.ac && this.ac.state === 'suspended') this.ac.resume();
      if (this.ac) Music.start(this.ac);
    } catch (e) { /* ei ääntä */ }
  },
  tone(freq, dur, type, vol, slide, delay) {
    if (save.muted || !this.ac) return;
    const t = this.ac.currentTime + (delay || 0);
    const o = this.ac.createOscillator(), g = this.ac.createGain();
    o.type = type || 'square';
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    g.gain.setValueAtTime(vol || 0.08, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.ac.destination);
    o.start(t); o.stop(t + dur + 0.05);
  },
  jump() { this.tone(330, 0.12, 'square', 0.05, 660); },
  pad() { this.tone(160, 0.35, 'sine', 0.2, 960); },
  land() { this.tone(120, 0.06, 'triangle', 0.08, 70); },
  die() { this.tone(420, 0.4, 'sawtooth', 0.06, 55); },
  checkpoint() { this.tone(660, 0.1, 'square', 0.05); this.tone(990, 0.18, 'square', 0.05, 0, 0.1); },
  win() { [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.2, 'square', 0.05, 0, i * 0.11)); },
  coin() { this.tone(988, 0.07, 'square', 0.05); this.tone(1319, 0.2, 'square', 0.05, 0, 0.07); },
  buy() { [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, 0.16, 'triangle', 0.12, 0, i * 0.08)); },
  click() { this.tone(700, 0.04, 'square', 0.035); },
  error() { this.tone(180, 0.22, 'square', 0.06, 110); },
  alert() { this.tone(880, 0.06, 'square', 0.03); this.tone(1175, 0.08, 'square', 0.03, 0, 0.06); },   // gecku huomaa
  stomp() { this.tone(620, 0.08, 'square', 0.06, 180); this.tone(220, 0.14, 'triangle', 0.1, 90, 0.05); }, // gecku litistyy
  charge() { this.tone(200, 0.5, 'triangle', 0.05, 520); },                                         // pombo latautuu
  fire() { this.tone(300, 0.3, 'sawtooth', 0.05, 70); this.tone(150, 0.25, 'square', 0.03, 60); }, // pombo ampuu
  throwSnow() { this.tone(900, 0.08, 'triangle', 0.05, 400); },                                    // lumipallo lentää
  boom() { this.tone(170, 0.4, 'sawtooth', 0.1, 40); this.tone(90, 0.45, 'square', 0.08, 30, 0.03); this.tone(1400, 0.07, 'square', 0.03, 300); }, // exotic räjähtää
  swish() { this.tone(1300, 0.09, 'sawtooth', 0.04, 250); this.tone(700, 0.06, 'square', 0.02, 1500, 0.02); },   // veitsen viuhaisu
  ghost() { this.tone(420, 0.18, 'sine', 0.07, 900); this.tone(640, 0.14, 'triangle', 0.03, 1200, 0.05); },   // aaveliekki
  slurp() { this.tone(300, 0.12, 'triangle', 0.05, 500); this.tone(350, 0.12, 'triangle', 0.05, 600, 0.15); this.tone(400, 0.16, 'triangle', 0.05, 700, 0.3); },   // juoma
  burp() { this.tone(140, 0.35, 'sawtooth', 0.08, 70); },   // browt kola
  oink() { this.tone(300, 0.09, 'square', 0.05, 200); this.tone(260, 0.12, 'square', 0.05, 150, 0.1); }, // possu röhkäisee
  door() {   // kalenterin luukku narahtaa auki ja kolikko kilahtaa
    this.tone(150, 0.12, 'square', 0.04, 240);
    this.tone(988, 0.08, 'square', 0.05, 0, 0.12); this.tone(1319, 0.22, 'square', 0.05, 0, 0.2);
  },
  jingle() {   // Jingle Bells -kertosäe (vanha joululaulu, vapaasti käytettävä)
    const notes = [[659, 1], [659, 1], [659, 2], [659, 1], [659, 1], [659, 2], [659, 1], [784, 1], [523, 1.5], [587, 0.5], [659, 4]];
    let t = 0;
    for (const [f, beats] of notes) {
      this.tone(f, Math.min(0.5, beats * 0.15), 'square', 0.045, 0, t);
      this.tone(f * 2, 0.08, 'triangle', 0.03, 0, t);   // kulkusen kilinä
      t += beats * 0.16;
    }
  },
};

// ---------------- Taustamusiikki (oma rauhallinen chill-kappale, tehdään koodilla) ----------------
// Pehmeät sointumatot + lämmin basso + sähköpiano-melodia + kevyt rytmi. Soi silmukassa.
const Music = {
  VOL: 0.15,         // koko musiikin äänenvoimakkuus (pidetään matalana)
  BPM: 76,
  ac: null, bus: null, padBus: null, echo: null, noise: null,
  step: 0, next: 0, timer: null,
  // 8 tahdin sointukierto (F-duuri): Fmaj7 | Am7 | Dm7 | Cadd9 | Bbmaj7 | Am7 | Gm7 | C7sus
  CHORDS: [[53, 57, 60, 64], [52, 55, 57, 60], [53, 57, 60, 62], [52, 55, 60, 62],
           [53, 57, 58, 62], [52, 55, 57, 60], [53, 55, 58, 62], [53, 55, 58, 60]],
  BASS: [41, 45, 50, 48, 46, 45, 43, 48],
  // melodia: [isku tahdissa, nuotti, kesto iskuina]
  MELODY: [
    [[0.5, 72, 1], [1.5, 69, 0.5], [2, 67, 1], [3, 69, 1]],
    [[0, 64, 1.5], [2, 67, 0.5], [2.5, 69, 1.5]],
    [[0.5, 74, 1], [1.5, 72, 0.5], [2, 69, 2]],
    [[1, 67, 0.5], [1.5, 69, 0.5], [2, 72, 1], [3.5, 74, 0.5]],
    [[0, 74, 1.5], [1.5, 72, 0.5], [2, 70, 1], [3, 69, 1]],
    [[0.5, 67, 1], [1.5, 64, 0.5], [2, 67, 2]],
    [[0, 65, 1], [1, 67, 0.5], [1.5, 70, 1], [2.5, 74, 1.5]],
    [[0, 72, 3]],
  ],
  mtof: (n) => 440 * Math.pow(2, (n - 69) / 12),
  start(ac) {
    if (this.ac) return;
    this.ac = ac;
    this.bus = ac.createGain(); this.bus.gain.value = 0;
    const warm = ac.createBiquadFilter(); warm.type = 'lowpass'; warm.frequency.value = 2600;
    this.bus.connect(warm); warm.connect(ac.destination);
    this.padBus = ac.createBiquadFilter(); this.padBus.type = 'lowpass'; this.padBus.frequency.value = 950;
    this.padBus.connect(this.bus);
    // kaiku melodialle
    this.echo = ac.createGain(); this.echo.gain.value = 0.28;
    const dl = ac.createDelay(2); dl.delayTime.value = (60 / this.BPM) * 0.75;
    const fb = ac.createGain(); fb.gain.value = 0.32;
    const dlf = ac.createBiquadFilter(); dlf.type = 'lowpass'; dlf.frequency.value = 1800;
    this.echo.connect(dl); dl.connect(dlf); dlf.connect(fb); fb.connect(dl); dlf.connect(this.bus);
    // kohinaa rytmiä varten
    this.noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.next = ac.currentTime + 0.15;
    this.apply();
    this.timer = setInterval(() => this.tick(), 50);
  },
  apply() {   // mykistys päälle/pois pehmeästi
    if (!this.bus) return;
    const t = this.ac.currentTime;
    this.bus.gain.cancelScheduledValues(t);
    this.bus.gain.setValueAtTime(this.bus.gain.value, t);
    this.bus.gain.linearRampToValueAtTime(save.muted ? 0 : this.VOL, t + (save.muted ? 0.25 : 1.5));
  },
  tick() {
    const ac = this.ac;
    if (!ac || ac.state !== 'running') return;
    const eighth = 30 / this.BPM;
    if (this.next < ac.currentTime) this.next = ac.currentTime + 0.05;   // välilehti oli taustalla: hypätään eteenpäin
    while (this.next < ac.currentTime + 0.3) {
      if (!save.muted) this.playStep(this.step, this.next);
      this.next += eighth;
      this.step = (this.step + 1) % 128;   // 2 kierrosta: melodia + arpeggio
    }
  },
  playStep(s, t) {
    const beat = 60 / this.BPM, bar = Math.floor(s / 8) % 8, e = s % 8, round = Math.floor(s / 64);
    const at = t + (e % 2 ? beat * 0.08 : 0);   // pieni svengi
    if (e === 0) for (const n of this.CHORDS[bar]) this.pad(n, t, beat * 4);
    const root = this.BASS[bar];
    if (e === 0) this.bass(root, at, beat * 1.4);
    if (e === 5) this.bass(root + 7, at, beat * 0.4);
    if (e === 6) this.bass(root, at, beat * 0.9);
    if (e === 0 || e === 4) this.kick(at);
    if (e % 2) this.hat(at, e === 3 || e === 7 ? 0.05 : 0.03);
    if (round === 0) {
      for (const [b, n, len] of this.MELODY[bar]) if (b * 2 === e) this.key(n, at, len * beat, 0.16);
    } else if (e % 3 === 0 || e === 7) {   // toisella kierroksella hiljainen arpeggio
      const ch = this.CHORDS[bar];
      this.key(ch[(e + bar) % ch.length] + 12, at, beat * 0.8, 0.08);
    }
  },
  env(g, t, a, peak, dur, rel) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.setTargetAtTime(peak * 0.5, t + a, dur / 2);
    g.gain.setTargetAtTime(0.0001, t + dur, rel / 4);
  },
  osc(type, freq, t, end, dest, detune) {
    const o = this.ac.createOscillator();
    o.type = type; o.frequency.value = freq; if (detune) o.detune.value = detune;
    o.connect(dest); o.start(t); o.stop(end);
    return o;
  },
  pad(n, t, dur) {
    const g = this.ac.createGain(); g.connect(this.padBus);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.045, t + 0.9);
    g.gain.setValueAtTime(0.045, t + dur - 0.2);
    g.gain.linearRampToValueAtTime(0.0001, t + dur + 1.0);
    for (const dt of [-7, 7]) this.osc('triangle', this.mtof(n), t, t + dur + 1.1, g, dt);
  },
  bass(n, t, dur) {
    const g = this.ac.createGain(); g.connect(this.bus);
    this.env(g, t, 0.02, 0.32, dur, 0.15);
    this.osc('sine', this.mtof(n), t, t + dur + 0.4, g);
    const g2 = this.ac.createGain(); g2.gain.value = 0.25; g2.connect(g);
    this.osc('triangle', this.mtof(n), t, t + dur + 0.4, g2);
  },
  key(n, t, dur, vol) {   // pehmeä sähköpiano
    const g = this.ac.createGain(); g.connect(this.bus); g.connect(this.echo);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.setTargetAtTime(vol * 0.25, t + 0.01, 0.35);
    g.gain.setTargetAtTime(0.0001, t + dur, 0.12);
    this.osc('sine', this.mtof(n), t, t + dur + 0.8, g);
    const g2 = this.ac.createGain(); g2.connect(g);
    g2.gain.setValueAtTime(0.3, t); g2.gain.setTargetAtTime(0.0001, t, 0.08);   // kilahdus alussa
    this.osc('sine', this.mtof(n) * 2, t, t + 0.5, g2);
  },
  kick(t) {
    const g = this.ac.createGain(); g.connect(this.bus);
    g.gain.setValueAtTime(0.28, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
    const o = this.osc('sine', 100, t, t + 0.3, g);
    o.frequency.setValueAtTime(100, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.15);
  },
  hat(t, vol) {
    const src = this.ac.createBufferSource(); src.buffer = this.noise;
    const f = this.ac.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 6500;
    const g = this.ac.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    src.connect(f); f.connect(g); g.connect(this.bus);
    src.start(t, Math.random() * 0.8); src.stop(t + 0.08);
  },
};

function toggleMute() {
  save.muted = !save.muted; writeSave();
  Music.apply();
  if (!save.muted) Sound.click();
}

// kaiutinnappi vasemmassa alakulmassa (näkyy kaikissa näkymissä)
const MUTE_BTN = { x: 10, y: H - 46, w: 36, h: 36 };
function muteButtonClick() {
  const b = MUTE_BTN;
  if (state !== 'loading' && mouse.clicked && mouseIn(b.x, b.y, b.w, b.h)) { mouse.clicked = false; toggleMute(); }
}
function drawMuteButton() {
  if (state === 'loading') return;
  const b = MUTE_BTN, hov = mouseIn(b.x, b.y, b.w, b.h);
  if (hov) hoverAny = true;
  ctx.fillStyle = hov ? 'rgba(30,50,20,0.75)' : 'rgba(30,50,20,0.5)'; ctx.fillRect(b.x, b.y, b.w, b.h);
  const x = b.x + 6, y = b.y + 10;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x, y + 5, 5, 6); ctx.fillRect(x + 5, y + 3, 2, 10); ctx.fillRect(x + 7, y + 1, 2, 14); ctx.fillRect(x + 9, y - 1, 2, 18);
  if (save.muted) {
    ctx.fillStyle = '#ff6a5a';
    for (let i = 0; i < 4; i++) { ctx.fillRect(x + 14 + i * 3, y + 3 + i * 3, 3, 3); ctx.fillRect(x + 23 - i * 3, y + 3 + i * 3, 3, 3); }
  } else {
    ctx.fillRect(x + 14, y + 5, 2, 6);
    ctx.fillRect(x + 18, y + 2, 2, 12); ctx.fillRect(x + 16, y + 1, 2, 2); ctx.fillRect(x + 16, y + 13, 2, 2);
  }
}

// ---------------- Pikselifontti 5x7 ----------------
const FONT = {
  A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30], C: [14, 17, 16, 16, 16, 17, 14], D: [28, 18, 17, 17, 17, 18, 28],
  E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16], G: [14, 17, 16, 23, 17, 17, 15], H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14], J: [7, 2, 2, 2, 2, 18, 12], K: [17, 18, 20, 24, 20, 18, 17], L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17], N: [17, 17, 25, 21, 19, 17, 17], O: [14, 17, 17, 17, 17, 17, 14], P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13], R: [30, 17, 17, 30, 20, 18, 17], S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14], V: [17, 17, 17, 17, 17, 10, 4], W: [17, 17, 17, 21, 21, 21, 10], X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 17, 10, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31],
  0: [14, 17, 19, 21, 25, 17, 14], 1: [4, 12, 4, 4, 4, 4, 14], 2: [14, 17, 1, 2, 4, 8, 31], 3: [31, 2, 4, 2, 1, 17, 14],
  4: [2, 6, 10, 18, 31, 2, 2], 5: [31, 16, 30, 1, 1, 17, 14], 6: [6, 8, 16, 30, 17, 17, 14], 7: [31, 1, 2, 4, 8, 8, 8],
  8: [14, 17, 17, 14, 17, 17, 14], 9: [14, 17, 17, 15, 1, 2, 12],
  ' ': [0, 0, 0, 0, 0, 0, 0], '!': [4, 4, 4, 4, 4, 0, 4], '+': [0, 4, 4, 31, 4, 4, 0], '-': [0, 0, 0, 31, 0, 0, 0],
  ':': [0, 12, 12, 0, 12, 12, 0], '.': [0, 0, 0, 0, 0, 12, 12], ',': [0, 0, 0, 0, 12, 4, 8], '/': [0, 1, 2, 4, 8, 16, 0],
  '?': [14, 17, 1, 2, 4, 0, 4], "'": [12, 4, 8, 0, 0, 0, 0], '=': [0, 0, 31, 0, 31, 0, 0], '(': [2, 4, 8, 8, 8, 4, 2],
  ')': [8, 4, 2, 2, 2, 4, 8], '<': [2, 4, 8, 16, 8, 4, 2], '>': [8, 4, 2, 1, 2, 4, 8], '*': [0, 4, 21, 14, 21, 4, 0],
  '←': [0, 4, 8, 31, 8, 4, 0], '→': [0, 4, 2, 31, 2, 4, 0], '↑': [4, 14, 21, 4, 4, 4, 4], '↓': [4, 4, 4, 4, 21, 14, 4],
  'Ä': [10, 0, 14, 17, 31, 17, 17], 'Ö': [10, 0, 14, 17, 17, 17, 14],
};
const textWidth = (str, s) => (str.length ? (str.length * 6 - 1) * s : 0);
function drawTextRaw(str, x, y, s, color) {
  ctx.fillStyle = color;
  for (let i = 0; i < str.length; i++) {
    const g = FONT[str[i]] || FONT['?'];
    const gx = x + i * 6 * s;
    for (let row = 0; row < 7; row++) {
      const bits = g[row];
      if (!bits) continue;
      let col = 0;
      while (col < 5) {
        if (bits & (16 >> col)) {
          let end = col;
          while (end + 1 < 5 && bits & (16 >> (end + 1))) end++;
          ctx.fillRect(gx + col * s, y + row * s, (end - col + 1) * s, s);
          col = end + 1;
        } else col++;
      }
    }
  }
}
function drawText(str, x, y, s, color, align, shadow) {
  str = String(str).toUpperCase();
  const w = textWidth(str, s);
  if (align === 'center') x -= w / 2;
  else if (align === 'right') x -= w;
  x = Math.round(x); y = Math.round(y);
  if (shadow) { const o = Math.min(s, 4); drawTextRaw(str, x + o, y + o, s, shadow); }
  drawTextRaw(str, x, y, s, color);
}

// ---------------- Grafiikka (ruudut, kolikko, pilvet...) ----------------
const ART = {};
const FLOWER_COLORS = ['#ff7ab6', '#fff27a', '#ffffff', '#8ad8ff'];

function drawDirtTile(g, r, grassTop) {
  g.fillStyle = '#a8743f'; g.fillRect(0, 0, 48, 48);
  for (let i = 0; i < 8; i++) {
    const x = Math.floor(r() * 42), y = Math.min(44, Math.floor(r() * 42) + (grassTop ? 10 : 0));
    g.fillStyle = r() < 0.6 ? '#8f5f31' : '#bf8a52';
    g.fillRect(x, y, 4 + Math.floor(r() * 3), 3);
  }
  if (grassTop) {
    g.fillStyle = '#6AD73C'; g.fillRect(0, 0, 48, 10);
    for (let x = 0; x < 48; x += 4) {
      const d = Math.floor(r() * 3) * 3;
      g.fillStyle = '#6AD73C'; g.fillRect(x, 10, 4, d);
      g.fillStyle = '#4c9a2a'; g.fillRect(x, 10 + d, 4, 2);
    }
    g.fillStyle = '#93e566'; g.fillRect(0, 0, 48, 3);
  }
}
function drawStoneTile(g) {
  g.fillStyle = '#4b505a'; g.fillRect(0, 0, 48, 48);
  g.fillStyle = '#9aa0ab'; g.fillRect(2, 2, 44, 44);
  g.fillStyle = '#c3c8d0'; g.fillRect(2, 2, 44, 4); g.fillRect(2, 2, 4, 44);
  g.fillStyle = '#737985'; g.fillRect(2, 42, 44, 4); g.fillRect(42, 2, 4, 44);
  g.fillStyle = '#80868f'; g.fillRect(14, 15, 7, 3); g.fillRect(19, 18, 3, 6); g.fillRect(29, 29, 9, 3); g.fillRect(27, 32, 3, 4);
}
function drawPlankTile(g) {
  g.fillStyle = '#6e4626'; g.fillRect(0, 0, 48, 16);
  g.fillStyle = '#c98a4b'; g.fillRect(0, 2, 48, 11);
  g.fillStyle = '#e3a868'; g.fillRect(0, 2, 48, 3);
  g.fillStyle = '#a8703c'; g.fillRect(8, 8, 14, 2); g.fillRect(30, 9, 10, 2);
  g.fillStyle = '#4a2f1b'; g.fillRect(4, 6, 3, 3); g.fillRect(41, 6, 3, 3);
}
function drawSpikeTile(g) {
  for (let i = 0; i < 3; i++) {
    const cx = i * 16 + 8;
    for (let row = 0; row < 24; row += 2) {
      const half = 1 + Math.floor((row / 24) * 7), y = 20 + row;
      g.fillStyle = '#4a4a5a'; g.fillRect(cx - half - 1, y, half * 2 + 2, 2);
      g.fillStyle = '#eef0f6'; g.fillRect(cx - half, y, half, 2);
      g.fillStyle = '#a3a6b8'; g.fillRect(cx, y, half, 2);
    }
  }
  g.fillStyle = '#5c5c6e'; g.fillRect(0, 44, 48, 4);
  g.fillStyle = '#7d7d8f'; g.fillRect(0, 44, 48, 1);
}
function makeCloud(i, light, shade) {
  const r = rng(300 + i * 17);
  const w = 160 + Math.floor(r() * 80), h = 60;
  const n = 3 + Math.floor(r() * 2), blobs = [];
  for (let k = 0; k < n; k++) blobs.push({ x: 30 + ((w - 60) * k) / (n - 1), y: 36 - r() * 12, rad: 18 + r() * 12 });
  return makeCanvas(w, h, (g) => {
    for (let y = 0; y < 52; y += 4) for (let x = 0; x < w; x += 4) {
      let inside = false;
      for (const b of blobs) { const dx = x + 2 - b.x, dy = y + 2 - b.y; if (dx * dx + dy * dy < b.rad * b.rad) { inside = true; break; } }
      if (inside) { g.fillStyle = y > 36 ? shade || '#e3f1f7' : light || '#ffffff'; g.fillRect(x, y, 4, 4); }
    }
  });
}
function makeSky(top, bottom) {
  return makeCanvas(W, H, (g) => {
    const bands = 12;
    for (let i = 0; i < bands; i++) {
      g.fillStyle = mix(top, bottom, i / (bands - 1));
      g.fillRect(0, Math.floor((i * H) / bands), W, Math.ceil(H / bands) + 1);
    }
  });
}
function makeSun(size, colors) {
  const c = size / 2;
  return makeCanvas(size, size, (g) => {
    for (let y = 0; y < size; y += 4) for (let x = 0; x < size; x += 4) {
      const d = Math.hypot(x + 2 - c, y + 2 - c);
      if (d < c - 2) { g.fillStyle = d > c - 8 ? colors[0] : d > c - 18 ? colors[1] : colors[2] || colors[1]; g.fillRect(x, y, 4, 4); }
    }
  });
}
function makeHills(seed, base, amp, p1, p2, top, body) {
  // kukkulat ulottuvat reilusti alas, ettei kuoppien pohjalle jää rakoa
  return makeCanvas(W, 420, (g) => {
    for (let x = 0; x < W; x += 8) {
      const t = (x / W) * Math.PI * 2;
      const hh = base + amp * Math.sin(t * p1 + seed) + amp * 0.45 * Math.sin(t * p2 + seed * 1.7);
      const y = Math.max(0, Math.round((240 - hh) / 4) * 4);
      g.fillStyle = top; g.fillRect(x, y, 8, 6);
      g.fillStyle = body; g.fillRect(x, y + 6, 8, 420 - y - 6);
    }
  });
}
function buildArt() {
  ART.coin = makeCanvas(12, 12, (g) => {
    for (let y = 0; y < 12; y++) for (let x = 0; x < 12; x++) {
      const dx = x - 5.5, dy = y - 5.5, d = Math.hypot(dx, dy);
      if (d > 6) continue;
      g.fillStyle = d > 4.8 ? '#a8740a' : dx + dy < -2.5 ? '#fff3a0' : dx + dy > 3 ? '#e0a810' : '#ffd21f';
      g.fillRect(x, y, 1, 1);
    }
    g.fillStyle = '#c98f0c'; g.fillRect(5, 3, 2, 6);
  });
  ART.dirt = [0, 1, 2].map((i) => makeCanvas(48, 48, (g) => drawDirtTile(g, rng(100 + i), false)));
  ART.grass = [0, 1, 2].map((i) => makeCanvas(48, 48, (g) => drawDirtTile(g, rng(200 + i), true)));
  ART.stone = makeCanvas(48, 48, drawStoneTile);
  ART.plank = makeCanvas(48, 48, drawPlankTile);
  ART.spikes = makeCanvas(48, 48, drawSpikeTile);
  // päivä (parkour 1 ja lobby)
  ART.sky = makeSky('#79cfe9', '#d8f5f2');
  ART.sun = makeSun(72, ['#ffe14a', '#fff27a']);
  ART.clouds = [0, 1, 2].map((i) => makeCloud(i));
  ART.hillsFar = makeHills(1, 160, 34, 2, 5, '#d4f1c0', '#bfe7a6');
  ART.hillsNear = makeHills(4, 120, 30, 3, 7, '#b4e692', '#9bd877');
  // auringonlasku (parkour 2)
  ART.skySunset = makeSky('#e8786a', '#ffdca0');
  ART.sunBig = makeSun(112, ['#ffb85c', '#ffd27a', '#fff0b8']);
  ART.cloudsSunset = [0, 1, 2].map((i) => makeCloud(i, '#ffe6da', '#f7c4b4'));
  ART.hillsFarSunset = makeHills(2, 160, 34, 2, 5, '#dca0a0', '#cc8c92');
  ART.hillsNearSunset = makeHills(5, 120, 30, 3, 7, '#a3c46a', '#8cae58');
  // pombon tulipallo (2 kuvaa vuorotellen = lepattaa)
  ART.fireball = [0, 1].map((f) => makeCanvas(16, 16, (g) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const d = Math.hypot(x - 7.5, y - 7.5 + (f ? 0.8 : -0.4));
      if (d > 7.2) continue;
      g.fillStyle = d > 6 ? '#b8301a' : d > 4.4 ? '#F24B21' : d > 2.4 ? '#F3A339' : '#fff6b0';
      g.fillRect(x, y, 1, 1);
    }
  }));
  ART.lock = makeCanvas(14, 16, (g) => {
    g.fillStyle = '#4a4a55'; g.fillRect(3, 0, 8, 2); g.fillRect(2, 1, 2, 7); g.fillRect(10, 1, 2, 7);
    g.fillStyle = '#c98f0c'; g.fillRect(0, 7, 14, 9);
    g.fillStyle = '#ffd21f'; g.fillRect(1, 8, 12, 3);
    g.fillStyle = '#5B5834'; g.fillRect(6, 10, 2, 4);
  });
  // heitettävät: lumipallo ja vihreä possu
  ART.snowball = makeCanvas(12, 12, (g) => {
    for (let y = 0; y < 12; y++) for (let x = 0; x < 12; x++) {
      const dx = x - 5.5, dy = y - 5.5;
      if (Math.hypot(dx, dy) > 5.8) continue;
      g.fillStyle = dx + dy > 3 ? '#a8c8ec' : dx + dy > 0 ? '#e2eefa' : '#ffffff';
      g.fillRect(x, y, 1, 1);
    }
  });
  ART.pig = makeCanvas(22, 20, (g) => {
    g.fillStyle = '#2f6a1a'; g.fillRect(3, 1, 4, 4); g.fillRect(15, 1, 4, 4);   // korvat
    g.fillStyle = '#4a9a2a'; g.fillRect(4, 2, 2, 2); g.fillRect(16, 2, 2, 2);
    for (let y = 0; y < 20; y++) for (let x = 0; x < 22; x++) {   // pyöreä vartalo
      const d = Math.hypot((x - 10.5) / 10, (y - 11) / 8.5);
      if (d > 1) continue;
      g.fillStyle = d > 0.86 ? '#2f6a1a' : x + y > 24 ? '#55b02e' : '#6ccf3a';
      g.fillRect(x, y, 1, 1);
    }
    g.fillStyle = '#ffffff'; g.fillRect(5, 6, 4, 4); g.fillRect(13, 6, 4, 4);   // silmät
    g.fillStyle = '#000000'; g.fillRect(7, 7, 2, 2); g.fillRect(15, 7, 2, 2);
    g.fillStyle = '#2f6a1a'; g.fillRect(7, 11, 8, 6);                        // kärsä
    g.fillStyle = '#9be36b'; g.fillRect(8, 12, 6, 4);
    g.fillStyle = '#2f6a1a'; g.fillRect(9, 13, 1, 2); g.fillRect(12, 13, 1, 2);
  });
  // talvi-ilta (joulukalenteri)
  ART.skyNight = makeSky('#0c1736', '#3a5a94');
  ART.moon = makeSun(60, ['#cfc9a2', '#efe9c8', '#fffbe6']);
  ART.hillsSnowFar = makeHills(3, 150, 34, 2, 5, '#dce6f4', '#b9c9e2');
  ART.hillsSnowNear = makeHills(6, 110, 28, 3, 7, '#ffffff', '#dfe8f5');
  ART.treeXmas = makeTree(true);
  ART.treePine = makeTree(false);
}
function makeSilhouette(img, color) {
  return makeCanvas(48, 48, (g) => {
    if (imgOk(img)) g.drawImage(img, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = color; g.fillRect(0, 0, 48, 48);
  });
}
// kuusi lumen kanssa (decorated = joulukuusi, jossa on palloja ja tähti)
function makeTree(decorated) {
  const r = rng(decorated ? 7 : 11), oy = 12;
  const tiers = [[0, 52, 24], [28, 96, 36], [64, 144, 48]];   // [yläreuna, alareuna, puolikas leveys]
  return makeCanvas(96, 176, (g) => {
    g.fillStyle = '#5a3a20'; g.fillRect(40, 144 + oy, 16, 20);
    g.fillStyle = '#74502c'; g.fillRect(40, 144 + oy, 6, 20);
    for (const [top, bot, half0] of tiers) {
      for (let y = top; y < bot; y += 4) {
        const half = Math.max(4, Math.round((((y - top + 4) / (bot - top)) * half0) / 4) * 4);
        g.fillStyle = '#1d5236'; g.fillRect(48 - half, y + oy, half * 2, 4);
        g.fillStyle = '#2a704a'; g.fillRect(48 - half, y + oy, half, 4);
        g.fillStyle = '#ffffff';   // lunta oksien kärjissä
        if (r() < 0.5) g.fillRect(48 - half, y + oy, 4, 4);
        if (r() < 0.35) g.fillRect(48 + half - 4, y + oy, 4, 4);
      }
      g.fillStyle = '#ffffff';
      for (let x = 48 - half0; x < 48 + half0; x += 4) if (r() < 0.55) g.fillRect(x, bot - 4 + oy, 4, 4);
    }
    if (decorated) {
      const cols = ['#e8483a', '#ffd21f', '#5ab4ff', '#ff7ab6'];
      for (let i = 0; i < 18; i++) {
        const y = 14 + Math.floor(r() * 124);
        const t = tiers.filter(([top, bot]) => y >= top && y < bot).pop();
        const half = Math.round(((y - t[0] + 4) / (t[1] - t[0])) * t[2]);
        const x = 48 + Math.round((r() * 2 - 1) * Math.max(0, half - 8));
        g.fillStyle = cols[i % 4]; g.fillRect(x - 2, y + oy, 4, 4);
      }
      g.fillStyle = '#ffd21f';   // tähti latvassa
      g.fillRect(46, 0, 4, 14); g.fillRect(41, 5, 14, 4); g.fillRect(43, 2, 10, 10);
      g.fillStyle = '#fff6c0'; g.fillRect(46, 5, 4, 4);
    }
  });
}

// ---------------- Christmas browt = browt + joulupipo ----------------
// Jos kansioon lisää omat kuvat "christmas browt front.png" (ja side, back), peli käyttää niitä.
const SANTA_HAT = {   // reunuksen rivi y ja leveys x0..x1, tupsun paikka (tipX, tipY)
  front: { x0: 15, x1: 33, y: 8, tipX: 34, tipY: 2 },
  side: { x0: 9, x1: 33, y: 7, tipX: 9, tipY: 2 },   // tupsu roikkuu taaksepäin
  back: { x0: 13, x1: 34, y: 9, tipX: 13, tipY: 3 },
};
function drawSantaHat(g, o) {
  const rows = o.y - 1 - o.tipY;
  for (let r = o.y - 1; r > o.tipY; r--) {   // punainen pipo kapenee kohti tupsua
    const t = (o.y - 1 - r) / rows;
    const L = Math.round(o.x0 + 1 + (o.tipX - o.x0 - 2) * t), R = Math.round(o.x1 - 1 + (o.tipX - o.x1 + 2) * t);
    g.fillStyle = '#e8483a'; g.fillRect(L, r, R - L + 1, 1);
    g.fillStyle = '#b8302a'; g.fillRect(R - 1, r, 2, 1);
    g.fillStyle = '#ff8a7a'; g.fillRect(L, r, 1, 1);
  }
  g.fillStyle = '#ffffff';   // valkoinen reunus
  g.fillRect(o.x0 + 1, o.y, o.x1 - o.x0 - 1, 1);
  g.fillRect(o.x0, o.y + 1, o.x1 - o.x0 + 1, 1);
  g.fillStyle = '#d6e2ee';
  g.fillRect(o.x0 + 1, o.y + 2, o.x1 - o.x0 - 1, 1);
  for (let x = o.x0 + 3; x < o.x1 - 1; x += 4) g.fillRect(x, o.y + 1, 1, 1);
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {   // tupsu
    if (dx * dx + dy * dy > 5) continue;
    g.fillStyle = dx + dy >= 2 ? '#d6e2ee' : '#ffffff';
    g.fillRect(o.tipX + dx, o.tipY + dy, 1, 1);
  }
}
function makeChristmasBrowt(view) {
  return makeCanvas(48, 48, (g) => {
    const base = IMG[SKINS.browt[view]];
    if (imgOk(base)) g.drawImage(base, 0, 0);
    drawSantaHat(g, SANTA_HAT[view]);
  });
}
buildArt();

// pilvet ja kukkulat taustalla
const CLOUDS = [{ x: 40, y: 50, i: 0 }, { x: 420, y: 110, i: 1 }, { x: 780, y: 36, i: 2 }, { x: 1160, y: 92, i: 0 }, { x: 1500, y: 54, i: 1 }];
function drawClouds(offset, set) {
  const period = 1800;
  for (const c of CLOUDS) {
    const x = ((((c.x - offset) % period) + period) % period) - 250;
    if (x < W) ctx.drawImage((set || ART.clouds)[c.i], Math.round(x), c.y);
  }
}
function drawStrip(img, scrollX, y) {
  const x = -((((scrollX % W) + W) % W));
  ctx.drawImage(img, Math.round(x), Math.round(y));
  ctx.drawImage(img, Math.round(x) + W, Math.round(y));
}

// ---------------- Partikkelit ----------------
const uiParticles = [];
function burst(list, x, y, colors, n, speed, o) {
  o = o || {};
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = speed * (0.35 + Math.random() * 0.65);
    const life = (o.life || 0.7) * (0.7 + Math.random() * 0.3);
    list.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - (o.up || 0), g: o.g === undefined ? 900 : o.g, life, max: life,
      color: colors[i % colors.length], size: o.size || 3 + Math.floor(Math.random() * 3) });
  }
}
function updateParticles(list, dt) {
  for (let i = list.length - 1; i >= 0; i--) {
    const q = list[i];
    q.life -= dt;
    if (q.life <= 0) { list.splice(i, 1); continue; }
    q.vy += q.g * dt; q.x += q.vx * dt; q.y += q.vy * dt;
  }
}
function drawParticles(list, ox, oy) {
  for (const q of list) {
    ctx.globalAlpha = Math.min(1, (q.life / q.max) * 2);
    ctx.fillStyle = q.color;
    ctx.fillRect(Math.round(q.x - ox - q.size / 2), Math.round(q.y - oy - q.size / 2), q.size, q.size);
  }
  ctx.globalAlpha = 1;
}

// ---------------- Käyttöliittymän palat ----------------
let hoverAny = false;
const GREEN_BTN = { fill: '#9be36b', hover: '#b6ef8e', border: '#2f5d1f', text: '#2f4a1a' };
const RED_BTN = { fill: '#f07a6a', hover: '#f7a194', border: '#6a1010', text: '#ffffff', shadow: '#6a1010' };

function outline(x, y, w, h, t, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, t); ctx.fillRect(x, y + h - t, w, t);
  ctx.fillRect(x, y, t, h); ctx.fillRect(x + w - t, y, t, h);
}
function drawPanel(x, y, w, h, fill, border) {
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x + 6, y + 8, w, h);
  ctx.fillStyle = border || '#58713C'; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = fill || '#eaf6da'; ctx.fillRect(x + 5, y + 5, w - 10, h - 10);
  ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillRect(x + 5, y + 5, w - 10, 4);
}
// nappi: piirtää ja palauttaa true jos sitä klikattiin
function uiButton(x, y, w, h, label, o) {
  o = o || {};
  const hov = mouseIn(x, y, w, h);
  if (hov) hoverAny = true;
  const off = hov && mouse.down ? 3 : 0;
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x + 4, y + 5, w, h);
  ctx.fillStyle = o.border || '#5B5834'; ctx.fillRect(x, y + off, w, h);
  ctx.fillStyle = hov ? o.hover || '#f8f2a6' : o.fill || '#EDE47D'; ctx.fillRect(x + 4, y + 4 + off, w - 8, h - 8);
  ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(x + 4, y + 4 + off, w - 8, 4);
  const s = o.scale || 3;
  drawText(label, x + w / 2, y + off + Math.round((h - 7 * s) / 2), s, o.text || '#5B5834', 'center', o.shadow || null);
  if (hov && mouse.clicked) { mouse.clicked = false; Sound.click(); return true; }
  return false;
}
function drawBadge(x, y, w, h, label) {
  ctx.fillStyle = '#2f5d1f'; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#6AD73C'; ctx.fillRect(x + 4, y + 4, w - 8, h - 8);
  const s = textWidth(label, 3) <= w - 12 ? 3 : 2;   // kapeaan merkkiin pienempi teksti
  drawText(label, x + w / 2, y + Math.round((h - 7 * s) / 2), s, '#ffffff', 'center', '#2f5d1f');
}
let shownCoins = save.coins;
function drawCoinPanel(x, y) {
  const w = 240, h = 64;
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x + 4, y + 6, w, h);
  ctx.fillStyle = '#5B5834'; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#EDE47D'; ctx.fillRect(x + 4, y + 4, w - 8, h - 8);
  ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.fillRect(x + 4, y + 4, w - 8, 4);
  ctx.drawImage(ART.coin, x + 14, y + 14, 36, 36);
  drawText(Math.round(shownCoins), x + 64, y + 15, 5, '#5B5834');
}
function drawStarry(x, y, w, h) {
  ctx.fillStyle = '#241a44'; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#2f2358'; ctx.fillRect(x, y + h - 60, w, 60);
  for (let i = 0; i < 46; i++) {
    const sx = x + (hash(i, 7) % (w - 4)), sy = y + (hash(i, 11) % (h - 4));
    if (i % 2 && Math.sin(time * 3 + i) < -0.2) continue;
    ctx.fillStyle = i % 5 === 0 ? '#F7FF03' : i % 3 === 0 ? '#c2a7ec' : '#ffffff';
    const s = i % 7 === 0 ? 4 : 2;
    ctx.fillRect(sx, sy, s, s);
  }
}
function drawMeadow(x, y, w, h) {
  ctx.fillStyle = '#A2EDE7'; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#c9f6f2'; ctx.fillRect(x, y, w, 40);
  ctx.fillStyle = '#6AD73C'; ctx.fillRect(x, y + h - 34, w, 34);
  ctx.fillStyle = '#93e566'; ctx.fillRect(x, y + h - 34, w, 4);
}
function drawSunsetWindow(x, y, w, h) {
  const bands = 8;
  for (let i = 0; i < bands; i++) {
    ctx.fillStyle = mix('#e8786a', '#ffdca0', i / (bands - 1));
    ctx.fillRect(x, y + Math.floor((i * (h - 34)) / bands), w, Math.ceil((h - 34) / bands) + 1);
  }
  ctx.fillStyle = '#6AD73C'; ctx.fillRect(x, y + h - 34, w, 34);
  ctx.fillStyle = '#93e566'; ctx.fillRect(x, y + h - 34, w, 4);
}
// ulkomaisema: taivas, pilvet, kukkulat ja maa (lobby ja kentän valinta)
function drawOutdoor() {
  ctx.drawImage(ART.sky, 0, 0);
  drawClouds(time * 12);
  drawStrip(ART.hillsFar, 0, 236);
  drawStrip(ART.hillsNear, 300, 292);
  for (let x = 0, i = 0; x < W; x += TILE, i++) {
    ctx.drawImage(ART.grass[i % 3], x, GROUND_Y);
    ctx.drawImage(ART.dirt[(i + 1) % 3], x, GROUND_Y + TILE);
  }
}

// ---------------- Pelin tilat ----------------
let state = 'loading';
let fade = 1;
let time = 0;
let P = null;      // parkour-pelin tiedot
let shake = 0;
const shopUI = { msg: '', msgT: 0, shake: 0, shakeId: null, color: '#5B5834' };

function setState(s) {
  state = s; fade = 1; mouse.clicked = false;
  if (s === 'shop') { shopUI.msg = ''; shopUI.msgT = 0; }
  if (s === 'calendar') resetCalendarUI();
  if (s === 'cafe') resetCafe();
}

// ======================= KENTTÄ =======================
function parseLevel(map) {
  const rows = map.length, cols = Math.max(...map.map((r) => r.length));
  const L = { rows, cols, width: cols * TILE, height: rows * TILE, tiles: [], obj: [], start: { c: 1, r: rows - 3 }, checkpoints: [], pads: [],
    finish: null, geckus: [], pombos: [] };
  for (let r = 0; r < rows; r++) {
    L.tiles.push([]); L.obj.push([]);
    for (let c = 0; c < cols; c++) {
      let ch = map[r][c] || '.';
      if ('PCFJGO'.includes(ch)) {
        if (ch === 'P') L.start = { c, r };
        if (ch === 'C') L.checkpoints.push({ c, r, active: false });
        if (ch === 'F') L.finish = { c, r };
        if (ch === 'J') L.pads.push({ c, r, t: 0 });
        if (ch === 'G') L.geckus.push({ c, r });
        if (ch === 'O') L.pombos.push({ c, r });
        L.obj[r][c] = ch; ch = '.';
      }
      if (!'#S-^'.includes(ch)) ch = '.';
      L.tiles[r].push(ch);
    }
  }
  return L;
}
const tileAt = (L, c, r) => (r < 0 || r >= L.rows || c < 0 || c >= L.cols ? '.' : L.tiles[r][c]);
const solidAt = (L, c, r) => { const t = tileAt(L, c, r); return t === '#' || t === 'S'; };

// ======================= PARKOUR =======================
let currentLevel = 0;   // 0 = parkour 1, 1 = parkour 2
function startLevel(i) {
  if (typeof i === 'number') currentLevel = i;
  const LV = LEVELS[currentLevel];
  if (!LV || !LV.map) { console.error('Kenttää ei löytynyt (puuttuuko level.js tai level2.js?)'); return; }
  const L = parseLevel(LV.map);
  const p = { x: 0, y: 0, w: 28, h: 40, vx: 0, vy: 0, onGround: false, facing: 1, coyote: 0, jumpBuf: 0, jumpCut: false,
    padBoost: false, dead: false, deadT: 0, idleT: 1, runT: 0, sx: 1, sy: 1, spawnT: 0.3, trailT: 0 };
  const spawn = { x: L.start.c * TILE + TILE / 2 - p.w / 2, y: (L.start.r + 1) * TILE - p.h };
  p.x = spawn.x; p.y = spawn.y;
  P = { level: currentLevel, L, p, spawn, cam: { x: 0, y: 0 }, look: 70, acc: 0, time: 0, timerOn: false, deaths: 0, paused: false,
    won: false, wonT: 0, newBest: false, msg: 'REACH THE FLAG!', msgT: 2.5, parts: [], foes: makeFoes(L), fire: [], pops: [], shots: [], blasts: [], throwT: 0, stabT: 0 };
  P.cam.x = clamp(p.x + p.w / 2 - W / 2 + P.look, 0, Math.max(0, L.width - W));
  P.cam.y = clamp(p.y + p.h / 2 - H * 0.55, 0, camMaxY(L));
  setState('play');
}

function moveX(L, p, dx) {
  p.x += dx;
  if (p.x < 0) { p.x = 0; p.vx = 0; }
  if (p.x + p.w > L.width) { p.x = L.width - p.w; p.vx = 0; }
  const r0 = Math.floor(p.y / TILE), r1 = Math.floor((p.y + p.h - 0.001) / TILE);
  if (dx > 0) {
    const c = Math.floor((p.x + p.w - 0.001) / TILE);
    for (let r = r0; r <= r1; r++) if (solidAt(L, c, r)) { p.x = c * TILE - p.w; p.vx = 0; return; }
  } else if (dx < 0) {
    const c = Math.floor(p.x / TILE);
    for (let r = r0; r <= r1; r++) if (solidAt(L, c, r)) { p.x = (c + 1) * TILE; p.vx = 0; return; }
  }
}
function moveY(L, p, dy) {
  const prevBottom = p.y + p.h;
  p.y += dy;
  p.onGround = false;
  const c0 = Math.floor(p.x / TILE), c1 = Math.floor((p.x + p.w - 0.001) / TILE);
  if (dy > 0) {
    const r = Math.floor((p.y + p.h - 0.001) / TILE);
    for (let c = c0; c <= c1; c++) {
      const t = tileAt(L, c, r);
      if (t === '#' || t === 'S' || (t === '-' && prevBottom <= r * TILE + 0.5)) {
        p.y = r * TILE - p.h; p.vy = 0; p.onGround = true; return;
      }
    }
  } else if (dy < 0) {
    const r = Math.floor(p.y / TILE);
    for (let c = c0; c <= c1; c++) if (solidAt(L, c, r)) { p.y = (r + 1) * TILE; p.vy = 0; return; }
  }
}
function dust(x, y, n) {
  burst(P.parts, x, y, ['#d9c7a0', '#bfa77a', '#ffffff'], n, 90, { up: 60, life: 0.35, g: 300, size: 3 });
}

function updatePlay(dt) {
  if (!P.won && wasPressed('Escape', 'KeyP')) { P.paused = !P.paused; Sound.click(); }
  if (P.paused) return;
  const p = P.p;
  if (!P.won && wasPressed('Space', 'ArrowUp', 'KeyW')) p.jumpBuf = PHYS.jumpBuffer;
  P.throwT = Math.max(0, P.throwT - dt);
  P.stabT = Math.max(0, P.stabT - dt);
  if (!P.won && !p.dead && wasPressed('KeyX', 'KeyJ')) throwPower();
  if (!P.timerOn && !P.won && (isDown('ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD') || p.jumpBuf > 0)) P.timerOn = true;
  if (P.timerOn && !P.won) P.time += dt;
  P.acc += dt;
  while (P.acc >= STEP) { stepPlay(STEP); P.acc -= STEP; }
  updateCamera(dt);
  updateParticles(P.parts, dt);
  for (const q of P.pops) { q.t -= dt; q.y -= 40 * dt; }   // "SQUISH!"-tekstit nousevat ja häviävät
  P.pops = P.pops.filter((q) => q.t > 0);
  for (const pad of P.L.pads) pad.t = Math.max(0, pad.t - dt);
  P.msgT = Math.max(0, P.msgT - dt);
  shake = Math.max(0, shake - dt);
  if (P.won) {
    P.wonT += dt;
    if (P.wonT > 1.2) {
      if (wasPressed('Enter', 'Escape')) setState('lobby');
      else if (wasPressed('KeyR')) startLevel();
    }
  }
}

function stepPlay(dt) {
  const p = P.p, L = P.L;
  stepFoes(dt);
  if (p.dead) { p.deadT -= dt; if (p.deadT <= 0) respawn(); return; }
  if (p.spawnT > 0) p.spawnT = Math.max(0, p.spawnT - dt);
  const ctrl = !P.won;
  const dir = ctrl ? (isDown('ArrowRight', 'KeyD') ? 1 : 0) - (isDown('ArrowLeft', 'KeyA') ? 1 : 0) : 0;
  const jumpHeld = ctrl && isDown('Space', 'ArrowUp', 'KeyW');

  // vaakaliike
  const acc = dir !== 0 ? (p.onGround ? PHYS.accelGround : PHYS.accelAir) : p.onGround ? PHYS.decelGround : PHYS.decelAir;
  p.vx = approach(p.vx, dir * PHYS.runSpeed, acc * dt);
  if (dir !== 0) p.facing = dir;

  // hyppy
  p.coyote = p.onGround ? PHYS.coyote : Math.max(0, p.coyote - dt);
  p.jumpBuf = Math.max(0, p.jumpBuf - dt);
  if (p.jumpBuf > 0 && p.coyote > 0) {
    p.vy = -PHYS.jumpVel; p.onGround = false; p.coyote = 0; p.jumpBuf = 0; p.jumpCut = false; p.padBoost = false;
    p.sx = 0.8; p.sy = 1.2;
    Sound.jump();
    dust(p.x + p.w / 2, p.y + p.h, 6);
  }
  // lyhyt napautus = matala hyppy
  if (!jumpHeld && p.vy < 0 && !p.jumpCut && !p.padBoost) { p.vy *= 0.5; p.jumpCut = true; }

  // painovoima
  const grav = SKINS[save.skin].gravity || 1;   // cosmic browt: vähemmän painovoimaa
  p.vy = Math.min(PHYS.maxFall, p.vy + (p.vy < 0 ? PHYS.gravityUp : PHYS.gravityDown) * grav * dt);
  if (p.vy >= 0) p.padBoost = false;

  const wasGround = p.onGround, vyBefore = p.vy, prevBottom = p.y + p.h;
  moveX(L, p, p.vx * dt);
  moveY(L, p, p.vy * dt);
  if (p.onGround && !wasGround && vyBefore > 300) {
    p.sx = 1.2; p.sy = 0.8;
    dust(p.x + p.w / 2, p.y + p.h, 5);
    if (vyBefore > 650) Sound.land();
  }

  if (!P.won) {
    checkPads(); checkSpikes(); checkFoes(prevBottom); checkCheckpoints(); checkFinish();
    if (p.y > L.height + 80) die();
  }

  p.sx += (1 - p.sx) * Math.min(1, dt * 12);
  p.sy += (1 - p.sy) * Math.min(1, dt * 12);
  if (p.onGround && Math.abs(p.vx) > 30) p.runT += dt; else p.runT = 0;
  if (p.onGround && Math.abs(p.vx) < 25) p.idleT += dt; else p.idleT = 0;

  // cosmic browt jättää tähtipölyä, angry browt kipinöitä
  const trail = SKINS[save.skin].trail;
  if (trail && !p.dead && (Math.abs(p.vx) > 40 || !p.onGround)) {
    p.trailT -= dt;
    if (p.trailT <= 0) {
      p.trailT = 0.028;
      P.parts.push({ x: p.x + p.w / 2 - p.facing * 10 + (Math.random() - 0.5) * 10, y: p.y + 8 + Math.random() * 26,
        vx: -p.facing * 30 * Math.random(), vy: trail.vy + (Math.random() - 0.5) * 30, g: trail.g, life: 0.5, max: 0.5,
        color: trail.colors[(Math.random() * trail.colors.length) | 0], size: Math.random() < 0.3 ? 3 : 2 });
    }
  }
}

function checkPads() {
  const p = P.p;
  for (const pad of P.L.pads) {
    const px = pad.c * TILE + 6, py = pad.r * TILE + 24;
    if (p.vy >= 0 && overlap(p.x, p.y, p.w, p.h, px, py, 36, 24)) {
      p.y = py - p.h; p.vy = -PHYS.padVel; p.padBoost = true; p.onGround = false; p.coyote = 0; p.jumpBuf = 0;
      p.sx = 0.75; p.sy = 1.3; pad.t = 0.2;
      Sound.pad();
      burst(P.parts, pad.c * TILE + 24, py, ['#e8483a', '#ffffff', '#ffd21f'], 10, 160, { up: 120, life: 0.5 });
    }
  }
}
function checkSpikes() {
  const p = P.p, L = P.L;
  const x0 = p.x + 4, y0 = p.y + 4, x1 = p.x + p.w - 4, y1 = p.y + p.h;
  const c0 = Math.floor(x0 / TILE), c1 = Math.floor(x1 / TILE), r0 = Math.floor(y0 / TILE), r1 = Math.floor((y1 - 0.01) / TILE);
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
    if (tileAt(L, c, r) === '^' && overlap(x0, y0, x1 - x0, y1 - y0, c * TILE + 5, r * TILE + 24, 38, 24)) { die(); return; }
  }
}
function checkCheckpoints() {
  const p = P.p;
  for (const cp of P.L.checkpoints) {
    if (cp.active) continue;
    if (overlap(p.x, p.y, p.w, p.h, cp.c * TILE, cp.r * TILE - 40, TILE, TILE + 40)) {
      cp.active = true;
      P.spawn = { x: cp.c * TILE + TILE / 2 - p.w / 2, y: (cp.r + 1) * TILE - p.h };
      P.msg = 'CHECKPOINT!'; P.msgT = 1.4;
      Sound.checkpoint();
      burst(P.parts, cp.c * TILE + 34, cp.r * TILE + 8, ['#6AD73C', '#fff27a', '#ffffff'], 16, 220, { up: 120, life: 0.7 });
    }
  }
}
function checkFinish() {
  const f = P.L.finish, p = P.p;
  if (f && overlap(p.x, p.y, p.w, p.h, f.c * TILE - 6, f.r * TILE - 100, TILE + 12, TILE + 100)) win();
}
function die() {
  const p = P.p;
  if (p.dead || P.won) return;
  p.dead = true; p.deadT = 0.75; P.deaths++;
  burst(P.parts, p.x + p.w / 2, p.y + p.h / 2, SKINS[save.skin].colors, 22, 300, { up: 150, life: 0.9 });
  Sound.die();
  shake = 0.3;
}
function respawn() {
  const p = P.p;
  Object.assign(p, { dead: false, x: P.spawn.x, y: P.spawn.y, vx: 0, vy: 0, jumpBuf: 0, coyote: 0, padBoost: false,
    spawnT: 0.3, facing: 1, onGround: false, sx: 1, sy: 1 });
  resetFoes();   // viholliset palaavat paikoilleen
  burst(P.parts, p.x + p.w / 2, p.y + p.h / 2, ['#ffffff', '#fff27a'], 12, 140, { life: 0.5, g: 0 });
}
function win() {
  if (P.won) return;
  const LV = LEVELS[P.level];
  P.won = true; P.wonT = 0;
  save.coins += LV.reward;                  // +25 tai +50 kolikkoa!
  save.completions++;
  const best = save.bests[LV.id];
  if (P.time > 0 && (best === null || P.time < best)) { P.newBest = true; save.bests[LV.id] = P.time; }
  writeSave();
  Sound.win();
  const f = P.L.finish;
  burst(P.parts, f.c * TILE + 40, f.r * TILE - 60, ['#ff5a5a', '#ffd21f', '#6AD73C', '#5ac8ff', '#c78bff', '#ffffff'], 70, 480, { up: 250, life: 1.8, g: 600 });
}
// kameran alin kohta; puhelimella vähän alempana, jotta maa jää näyttönappien yläpuolelle
function camMaxY(L) { return Math.max(0, L.height - H) + (TOUCH.on ? 100 : 0); }
function updateCamera(dt) {
  const p = P.p, L = P.L;
  P.look += (p.facing * 70 - P.look) * Math.min(1, dt * 2.5);
  const tx = p.x + p.w / 2 - W / 2 + P.look;
  const ty = p.y + p.h / 2 - H * 0.55;
  P.cam.x += (tx - P.cam.x) * Math.min(1, dt * 7);
  P.cam.y += (ty - P.cam.y) * Math.min(1, dt * 5);
  P.cam.x = clamp(P.cam.x, 0, Math.max(0, L.width - W));
  P.cam.y = clamp(P.cam.y, 0, camMaxY(L));
}

// ======================= VIHOLLISET: GECKU JA POMBO =======================
function makeFoes(L) {
  const foes = [];
  L.geckus.forEach((s, i) => {
    const w = 30, h = 18, x = s.c * TILE + (TILE - w) / 2, y = (s.r + 1) * TILE - h;
    foes.push({ kind: 'gecku', home: { x, y }, x, y, w, h, vx: 0, vy: 0, onGround: false, facing: -1,
      active: false, alertT: 0, walkT: 0, seed: i * 1.7, dead: false, deadT: 0 });
  });
  L.pombos.forEach((s, i) => {
    const w = 24, h = 28, x = s.c * TILE + (TILE - w) / 2, y = (s.r + 1) * TILE - h;
    const first = 1.2 + i * 0.8;   // ensimmäinen tuli, kun browt tulee lähelle
    foes.push({ kind: 'pombo', x, y, w, h, facing: -1, first, t: first, near: false, squash: 0, sparkT: 0, seed: i * 2.3,
      hp: POMBO_HP, hitT: 0, dead: false, deadT: 0 });
  });
  return foes;
}
function resetFoes() {
  for (const f of P.foes) {
    if (f.kind === 'gecku') Object.assign(f, { x: f.home.x, y: f.home.y, vx: 0, vy: 0, active: false, alertT: 0, facing: -1, dead: false, deadT: 0 });
    else Object.assign(f, { t: f.first, squash: 0, hp: POMBO_HP, hitT: 0, dead: false, deadT: 0 });
  }
  P.fire.length = 0;
  P.shots.length = 0;
  P.blasts.length = 0;
  P.stabT = 0;
}
const onScreen = (o) => o.x - P.cam.x > -80 && o.x - P.cam.x < W + 80 && o.y - P.cam.y > -80 && o.y - P.cam.y < H + 80;
function circleHitsBox(cx, cy, r, x, y, w, h) {
  const nx = clamp(cx, x, x + w), ny = clamp(cy, y, y + h);
  return (cx - nx) * (cx - nx) + (cy - ny) * (cy - ny) < r * r;
}
function stepFoes(dt) {
  for (const f of P.foes) {
    if (f.kind === 'gecku') stepGecku(f, dt);
    else stepPombo(f, dt);
  }
  stepFire(dt);
  stepShots(dt);
}
// gecku kävelee aina browtia kohti, mutta pysähtyy reunalle, seinään ja piikkeihin
function stepGecku(f, dt) {
  if (f.dead) { f.deadT = Math.max(0, f.deadT - dt); return; }   // litistetty
  const L = P.L, p = P.p;
  const dx = p.x + p.w / 2 - (f.x + f.w / 2), dy = p.y + p.h / 2 - (f.y + f.h / 2);
  const sees = !p.dead && Math.abs(dx) < ENEMY.geckuSees * TILE && Math.abs(dy) < 6 * TILE;
  if (sees && !f.active) { f.alertT = 0.6; if (onScreen(f)) Sound.alert(); }
  f.active = sees;
  f.alertT = Math.max(0, f.alertT - dt);
  let dir = f.active && Math.abs(dx) > 6 ? Math.sign(dx) : 0;
  if (dir !== 0) f.facing = dir;
  if (dir !== 0 && f.onGround) {
    const c = Math.floor((dir > 0 ? f.x + f.w + 1 : f.x - 1) / TILE);
    const under = tileAt(L, c, Math.floor((f.y + f.h + 2) / TILE));
    const front = tileAt(L, c, Math.floor((f.y + f.h - 2) / TILE));
    if (!(under === '#' || under === 'S' || under === '-') || front === '^') dir = 0;
  }
  f.vx = dir * ENEMY.geckuSpeed;
  f.vy = Math.min(PHYS.maxFall, f.vy + PHYS.gravityDown * dt);
  moveX(L, f, f.vx * dt);
  moveY(L, f, f.vy * dt);
  if (f.vx !== 0 && f.onGround) f.walkT += dt;
  if (f.y > L.height + 100) Object.assign(f, { x: f.home.x, y: f.home.y, vy: 0 });
}
// pombo seisoo paikallaan ja ampuu tulta joka suuntaan (8 tulipalloa)
function stepPombo(f, dt) {
  f.hitT = Math.max(0, f.hitT - dt);
  if (f.dead) { f.deadT = Math.max(0, f.deadT - dt); return; }   // pombo on sammunut
  const p = P.p;
  const cx = f.x + f.w / 2, cy = f.y + f.h / 2;
  const dx = p.x + p.w / 2 - cx, dy = p.y + p.h / 2 - cy;
  if (Math.abs(dx) > 4) f.facing = dx > 0 ? 1 : -1;
  f.squash = Math.max(0, f.squash - dt * 4);
  f.near = Math.abs(dx) < 14 * TILE && Math.abs(dy) < 8 * TILE;
  if (!f.near) return;
  const before = f.t;
  f.t -= dt;
  if (f.t < ENEMY.pomboWarn) {   // varoitus: pombo tärisee ja liekistä lentää kipinöitä
    if (before >= ENEMY.pomboWarn && onScreen(f)) Sound.charge();
    f.sparkT -= dt;
    if (f.sparkT <= 0) {
      f.sparkT = 0.05;
      P.parts.push({ x: cx - f.facing * 3 + (Math.random() - 0.5) * 8, y: f.y - 14, vx: (Math.random() - 0.5) * 40, vy: -70 - Math.random() * 40,
        g: -30, life: 0.4, max: 0.4, color: Math.random() < 0.5 ? '#F24B21' : '#fff27a', size: 3 });
    }
  }
  if (f.t <= 0) { f.t += ENEMY.pomboEvery; firePombo(f); }
}
function firePombo(f) {
  const cx = f.x + f.w / 2, cy = f.y + f.h / 2;
  const life = (ENEMY.fireRange * TILE) / ENEMY.fireSpeed;
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    P.fire.push({ x: cx, y: cy, vx: Math.cos(a) * ENEMY.fireSpeed, vy: Math.sin(a) * ENEMY.fireSpeed, life, trailT: 0 });
  }
  f.squash = 1;
  if (onScreen(f)) Sound.fire();
  burst(P.parts, cx, cy, ['#F24B21', '#F3A339', '#fff27a'], 12, 200, { life: 0.35, g: 0 });
}
function stepFire(dt) {
  const L = P.L, p = P.p;
  for (let i = P.fire.length - 1; i >= 0; i--) {
    const b = P.fire[i];
    b.life -= dt; b.x += b.vx * dt; b.y += b.vy * dt;
    const t = tileAt(L, Math.floor(b.x / TILE), Math.floor(b.y / TILE));
    const hitWall = t === '#' || t === 'S' || (t === '-' && b.y - Math.floor(b.y / TILE) * TILE < 16);
    if (b.life <= 0 || hitWall) {   // tuli sammuu seinään tai lentää loppuun
      if (hitWall && onScreen(b)) burst(P.parts, b.x - Math.sign(b.vx) * 4, b.y - Math.sign(b.vy) * 4, ['#F24B21', '#F3A339', '#6a5a5a'], 5, 90, { life: 0.3, g: -60 });
      P.fire.splice(i, 1);
      continue;
    }
    if (!p.dead && !P.won && circleHitsBox(b.x, b.y, 6, p.x + 3, p.y + 4, p.w - 6, p.h - 4)) die();
    b.trailT -= dt;
    if (b.trailT <= 0) {
      b.trailT = 0.04;
      P.parts.push({ x: b.x + (Math.random() - 0.5) * 6, y: b.y + (Math.random() - 0.5) * 6, vx: -b.vx * 0.1, vy: -b.vy * 0.1 - 20, g: -30,
        life: 0.25, max: 0.25, color: Math.random() < 0.5 ? '#F3A339' : '#F24B21', size: 3 });
    }
  }
}
// prevBottom = browtin jalkojen korkeus ennen tätä askelta
function checkFoes(prevBottom) {
  const p = P.p;
  if (p.dead) return;
  for (const f of P.foes) {
    if (f.dead || !overlap(p.x + 3, p.y + 4, p.w - 6, p.h - 4, f.x, f.y, f.w, f.h)) continue;
    // hyppy geckun päälle = gecku litistyy (pombo on liian kuuma, siihen ei saa koskea)
    if (f.kind === 'gecku' && p.vy > 0 && prevBottom <= f.y + 10) { stompGecku(f); continue; }
    die(); return;
  }
}
function squishGecku(f, text) {
  f.dead = true; f.deadT = 0.6; f.vx = 0; f.alertT = 0;
  Sound.stomp();
  burst(P.parts, f.x + f.w / 2, f.y + f.h / 2, ['#516FDA', '#68C2EC', '#ffffff'], 16, 220, { up: 120, life: 0.6 });
  P.pops.push({ x: f.x + f.w / 2, y: f.y - 34, text, t: 0.9 });
}
function stompGecku(f) {
  const p = P.p;
  squishGecku(f, 'SQUISH!');
  // browt pomppaa geckun päältä: hyppynappi pohjassa = korkeampi pomppu
  p.vy = isDown('Space', 'ArrowUp', 'KeyW') ? -760 : -520;
  p.padBoost = true; p.jumpCut = false; p.onGround = false; p.coyote = 0;
  p.sx = 0.8; p.sy = 1.25;
}

// ---------- skinien heittovoimat: lumipallot (christmas) ja vihreät possut (angry) ----------
const THROWS = {
  snow: { speed: 560, up: 40, g: 300, r: 6, life: 1.2, dmg: 1, wait: 0.3, bounces: 0, colors: ['#ffffff', '#d8ecff', '#a8d8ff'] },
  pig: { speed: 420, up: 180, g: 1200, r: 10, life: 2.2, dmg: 2, wait: 0.5, bounces: 2, colors: ['#6ccf3a', '#9be36b', '#2f6a1a'] },
  // litwick: aaveliekki lentää suoraan (ei painovoimaa) ja menee vihollisten läpi (pierce)
  ghost: { speed: 380, up: 0, g: 0, r: 10, life: 1.1, dmg: 1, wait: 0.45, bounces: 0, pierce: true, colors: ['#A171DE', '#DEA6EF', '#c78bff', '#ffffff'] },
};
const HIT_TEXT = { snow: 'SPLAT!', pig: 'OINK!', ghost: 'BURN!' };   // teksti, kun gecku litistyy
// exotic browt: räjähdys browtin ympärillä (r = säde pikseleinä, wait = odotusaika sekunteina)
const BLAST = { r: 110, wait: 1.0, dmg: 3, life: 0.35 };
function blastPower() {
  const p = P.p, x = p.x + p.w / 2, y = p.y + p.h / 2;
  P.throwT = BLAST.wait;
  P.blasts.push({ x, y, t: 0 });
  shake = Math.max(shake, 0.25);
  Sound.boom();
  burst(P.parts, x, y, SKINS.exotic.colors.concat(['#ffffff', '#fff27a']), 44, 440, { up: 80, life: 0.6, g: 300 });
  for (const f of P.foes) {
    if (!f.dead && circleHitsBox(x, y, BLAST.r, f.x, f.y, f.w, f.h)) hitFoe(f, BLAST.dmg, 'BOOM!');
  }
  for (let j = P.fire.length - 1; j >= 0; j--) {   // räjähdys sammuttaa lähellä olevat tulipallot
    const b = P.fire[j];
    if ((b.x - x) ** 2 + (b.y - y) ** 2 < BLAST.r ** 2) P.fire.splice(j, 1);
  }
  p.sx = 1.3; p.sy = 0.75;
}
// killer browt: veitsen isku eteenpäin (reach = ulottuvuus pikseleinä, wait = odotus, life = heilautuksen kesto)
const KNIFE = { reach: 78, wait: 0.35, dmg: 2, life: 0.22 };
function knifeBox() {
  const p = P.p, cx = p.x + p.w / 2;
  return { x: p.facing > 0 ? cx - 6 : cx - KNIFE.reach, y: p.y - 26, w: KNIFE.reach + 6, h: p.h + 34 };
}
function knifePower() {
  const p = P.p, b = knifeBox();
  P.throwT = KNIFE.wait; P.stabT = KNIFE.life; P.stabDir = p.facing;
  Sound.swish();
  for (const f of P.foes) {
    if (!f.dead && boxesHit(b, f)) {
      hitFoe(f, KNIFE.dmg, 'SLASH!');
      burst(P.parts, f.x + f.w / 2, f.y + f.h / 2, ['#ffffff', '#ADADAD', '#FFDD00'], 10, 200, { up: 60, life: 0.35, g: 400 });
    }
  }
  for (let j = P.fire.length - 1; j >= 0; j--) {   // veitsellä voi lyödä tulipallon rikki
    const q = P.fire[j];
    if (q.x > b.x && q.x < b.x + b.w && q.y > b.y && q.y < b.y + b.h) {
      burst(P.parts, q.x, q.y, ['#F24B21', '#F3A339', '#fff27a'], 8, 160, { up: 40, life: 0.3 });
      P.fire.splice(j, 1);
    }
  }
  p.sx = 1.15; p.sy = 0.92;
}
function boxesHit(a, f) { return a.x < f.x + f.w && a.x + a.w > f.x && a.y < f.y + f.h && a.y + a.h > f.y; }
// veitsi heilahtaa ylhäältä eteen alas, ja perään jää valkoinen viuhahdus
function drawKnifeSwing(cx, cy) {
  if (!P.stabT || P.p.dead) return;
  const p = P.p, d = P.stabDir || 1, k = 1 - P.stabT / KNIFE.life;
  const ease = 1 - (1 - k) * (1 - k);
  const a0 = -0.7, a1 = 2.3, a = a0 + (a1 - a0) * ease;
  const px = Math.round(p.x + p.w / 2 + d * 10 - cx), py = Math.round(p.y + p.h / 2 - 4 - cy);
  ctx.save();
  ctx.translate(px, py); ctx.scale(d, 1);
  ctx.globalAlpha = 0.7 * (1 - k * 0.6);   // viuhahdus
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.arc(0, 0, 46, a0 - Math.PI / 2 + 0.2, a - Math.PI / 2, false); ctx.stroke();
  ctx.strokeStyle = '#d8d8d8'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(0, 0, 36, a0 - Math.PI / 2 + 0.4, a - Math.PI / 2, false); ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.rotate(a);
  const img = IMG.knife;
  if (imgOk(img)) ctx.drawImage(img, -22, -52);   // kahva (noin 22,30) on kiertopisteessä
  else { ctx.fillStyle = '#ADADAD'; ctx.fillRect(-3, -44, 6, 30); ctx.fillStyle = '#525252'; ctx.fillRect(-3, -14, 6, 12); }
  ctx.restore();
}
function throwPower() {
  const pw = SKINS[save.skin].power, p = P.p;
  if (pw && pw.kind === 'blast' && P.throwT <= 0) { blastPower(); return; }
  if (pw && pw.kind === 'knife' && P.throwT <= 0) { knifePower(); return; }
  if (!pw || !THROWS[pw.kind] || P.throwT > 0) return;
  const T = THROWS[pw.kind];
  P.throwT = T.wait;
  // heitto lähtee matalalta, jotta se osuu pieneen geckuun
  P.shots.push({ kind: pw.kind, x: p.x + p.w / 2 + p.facing * 16, y: p.y + p.h - 14, vx: p.facing * T.speed + p.vx * 0.3, vy: -T.up,
    life: T.life, bounces: T.bounces, t: 0, hit: [] });
  p.sx = 1.15; p.sy = 0.9;
  if (pw.kind === 'pig') Sound.oink(); else if (pw.kind === 'ghost') Sound.ghost(); else Sound.throwSnow();
}
// osuma viholliseen: gecku litistyy heti, pombolta lähtee dmg verran elämää
function hitFoe(f, dmg, text) {
  if (f.kind === 'gecku') { squishGecku(f, text); return; }
  f.hp -= dmg; f.hitT = 0.15; f.squash = 0.6;
  if (f.hp <= 0) {   // pombo sammuu
    f.dead = true; f.deadT = 0.5;
    Sound.stomp();
    burst(P.parts, f.x + f.w / 2, f.y + f.h / 2, ['#F24B21', '#F3A339', '#fff27a', '#6a5a5a'], 22, 260, { up: 140, life: 0.7 });
    P.pops.push({ x: f.x + f.w / 2, y: f.y - 40, text: 'POOF!', t: 0.9 });
  } else Sound.land();
}
function stepShots(dt) {
  const L = P.L;
  for (let i = P.blasts.length - 1; i >= 0; i--) if ((P.blasts[i].t += dt) > BLAST.life) P.blasts.splice(i, 1);
  for (let i = P.shots.length - 1; i >= 0; i--) {
    const s = P.shots[i], T = THROWS[s.kind];
    s.t += dt; s.life -= dt;
    s.vy = Math.min(PHYS.maxFall, s.vy + T.g * dt);
    s.x += s.vx * dt; s.y += s.vy * dt;
    if (s.kind === 'ghost' && Math.random() < 0.3)   // aaveliekin perään jää violetteja kipinöitä
      burst(P.parts, s.x - Math.sign(s.vx) * 8, s.y, T.colors, 1, 30, { up: 30, life: 0.35, g: -80 });
    let gone = s.life <= 0 || s.y > L.height + 50 || solidAt(L, Math.floor(s.x / TILE), Math.floor(s.y / TILE));   // seinä
    const c = Math.floor(s.x / TILE), r = Math.floor((s.y + T.r) / TILE), t = tileAt(L, c, r);
    const floor = t === '#' || t === 'S' || (t === '-' && s.vy > 0 && s.y + T.r - r * TILE < 16);
    if (!gone && floor) {
      if (s.bounces > 0 && s.vy > 0 && !solidAt(L, c, Math.floor(s.y / TILE))) {   // possu pomppii maasta
        s.bounces--; s.y = r * TILE - T.r; s.vy = -Math.abs(s.vy) * 0.55; s.vx *= 0.8;
      } else gone = true;
    }
    if (!gone) {   // osuuko viholliseen?
      for (const f of P.foes) {
        if (f.dead || s.hit.includes(f) || !circleHitsBox(s.x, s.y, T.r, f.x, f.y, f.w, f.h)) continue;
        hitFoe(f, T.dmg, HIT_TEXT[s.kind]);
        if (T.pierce) { s.hit.push(f); continue; }   // aaveliekki jatkaa matkaa
        gone = true; break;
      }
    }
    if (!gone) {   // lumipallo ja possu sammuttavat pombon tulen
      for (let j = P.fire.length - 1; j >= 0; j--) {
        const b = P.fire[j];
        if ((b.x - s.x) ** 2 + (b.y - s.y) ** 2 < (T.r + 6) ** 2) {
          P.fire.splice(j, 1);
          burst(P.parts, b.x, b.y, ['#ffffff', '#c8c8d0', '#F3A339'], 6, 100, { life: 0.3, g: -60 });
          if (s.kind === 'snow') { gone = true; break; }
        }
      }
    }
    if (gone) {
      burst(P.parts, s.x, s.y, T.colors, s.kind === 'pig' ? 10 : 7, 140, { up: 60, life: 0.4, g: 500 });
      P.shots.splice(i, 1);
    }
  }
}
// litwickin aaveliekki: violetti pikseliliekki, jonka häntä lepattaa taaksepäin
function drawGhostFlame(x, y, left, t) {
  const d = left ? 1 : -1, f = Math.floor(t * 16) % 2;   // d = hännän suunta
  ctx.globalAlpha = 0.25; ctx.fillStyle = '#c78bff';
  ctx.beginPath(); ctx.arc(x, y, 16, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#7a4ab8'; ctx.fillRect(x - 8, y - 8, 16, 16);
  ctx.fillRect(x + d * 8 - (d < 0 ? 8 : 0), y - 6 + f * 2, 8, 10);
  ctx.fillRect(x + d * 16 - (d < 0 ? 6 : 0), y - 4 + (1 - f) * 2, 6, 6);
  ctx.fillStyle = '#A171DE'; ctx.fillRect(x - 6, y - 6, 12, 12);
  ctx.fillRect(x + d * 6 - (d < 0 ? 6 : 0), y - 4 + f * 2, 6, 6);
  ctx.fillStyle = '#DEA6EF'; ctx.fillRect(x - 4, y - 4, 7, 7);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(x - 2 - d, y - 2, 3, 3);
}
function drawShots(cx, cy) {
  for (const s of P.shots) {
    const x = Math.round(s.x - cx), y = Math.round(s.y - cy);
    if (s.kind === 'pig') {
      const img = ART.pig, flip = s.vx < 0;
      ctx.save(); ctx.translate(x, y); ctx.scale(flip ? -1 : 1, 1);
      ctx.drawImage(img, -img.width / 2, -img.height / 2 - 1);
      ctx.restore();
    } else if (s.kind === 'ghost') drawGhostFlame(x, y + Math.round(Math.sin(s.t * 18) * 2), s.vx < 0, s.t);
    else ctx.drawImage(ART.snowball, x - 6, y - 6);
  }
  // exotic browtin räjähdys: välähdys ja laajeneva värikäs rengas
  for (const b of P.blasts) {
    const k = b.t / BLAST.life, x = Math.round(b.x - cx), y = Math.round(b.y - cy);
    if (k < 0.3) {
      ctx.globalAlpha = 0.55 * (1 - k / 0.3); ctx.fillStyle = '#fff6c8';
      ctx.beginPath(); ctx.arc(x, y, BLAST.r * (0.5 + k), 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1 - k * 0.7;
    const cols = SKINS.exotic.colors;
    for (let j = 0; j < 3; j++) {
      ctx.strokeStyle = cols[(j + Math.floor(b.t * 20)) % cols.length];
      ctx.lineWidth = Math.max(2, Math.round(8 * (1 - k)));
      ctx.beginPath(); ctx.arc(x, y, Math.max(1, BLAST.r * (0.25 + 0.75 * k) - j * 12), 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
}
function drawFoes(cx, cy) {
  for (const f of P.foes) {
    if (f.x - cx < -100 || f.x - cx > W + 100) continue;
    if (f.kind === 'gecku') drawGecku(f, cx, cy);
    else drawPombo(f, cx, cy);
  }
}
function drawGecku(f, cx, cy) {
  if (f.dead && f.deadT <= 0) return;
  const walking = !f.dead && f.vx !== 0 && f.onGround;
  const bob = walking ? -Math.round(Math.abs(Math.sin(f.walkT * 14)) * 2) : 0;
  let sx = 1, sy = walking ? 1 : 1 + Math.sin(time * 3 + f.seed) * 0.03;
  if (f.dead) { sx = 1.25; sy = 0.3; ctx.globalAlpha = Math.min(1, f.deadT / 0.25); }   // litteä gecku häviää
  const fx = Math.round(f.x + f.w / 2 - cx), fy = Math.round(f.y + f.h - cy) + 1 + bob;   // kuvan jalat ovat rivillä 46
  ctx.save(); ctx.translate(fx, fy); ctx.scale(f.facing > 0 ? -sx : sx, sy);
  if (imgOk(IMG.gecku)) ctx.drawImage(IMG.gecku, -24, -48);
  else { ctx.fillStyle = '#516FDA'; ctx.fillRect(-f.w / 2, -f.h - 1, f.w, f.h); }
  ctx.restore();
  ctx.globalAlpha = 1;
  if (!f.dead && f.alertT > 0) drawText('!', fx, fy - 54 + Math.round(f.alertT * 10), 3, '#ffffff', 'center', '#b8302a');
}
function drawPombo(f, cx, cy) {
  if (f.dead && f.deadT <= 0) return;
  const warn = !f.dead && f.near && f.t < ENEMY.pomboWarn;
  const shakeX = warn ? Math.round(Math.sin(time * 70) * 2) : 0;
  let sx = 1 + f.squash * 0.18, sy = (1 - f.squash * 0.15) * (1 + Math.sin(time * 3 + f.seed) * 0.025);
  if (f.dead) { const k = f.deadT / 0.5; sx *= k; sy *= k; ctx.globalAlpha = k; }   // sammunut pombo kutistuu pois
  const fx = Math.round(f.x + f.w / 2 - cx) + shakeX, fy = Math.round(f.y + f.h - cy) + 4;   // kuvan jalat ovat rivillä 43
  ctx.save(); ctx.translate(fx, fy); ctx.scale(f.facing > 0 ? -sx : sx, sy);
  if (imgOk(IMG.pombo)) {
    ctx.drawImage(IMG.pombo, -18, -48);
    if (warn && ART.pomboFlash) {   // vilkkuu valkoisena juuri ennen tulta
      ctx.globalAlpha = 0.2 + 0.4 * (0.5 + 0.5 * Math.sin(time * 30));
      ctx.drawImage(ART.pomboFlash, -18, -48);
      ctx.globalAlpha = 1;
    }
    if (f.hitT > 0 && ART.pomboFlash) { ctx.globalAlpha = 0.8; ctx.drawImage(ART.pomboFlash, -18, -48); }   // osuma välähtää
  } else { ctx.fillStyle = '#F3A339'; ctx.fillRect(-f.w / 2, -f.h - 4, f.w, f.h); }
  ctx.restore();
  ctx.globalAlpha = 1;
  if (!f.dead && f.hp < POMBO_HP) {   // pombon elämät
    for (let i = 0; i < POMBO_HP; i++) {
      ctx.fillStyle = '#3a2a2a'; ctx.fillRect(fx - 16 + i * 11, fy - 60, 10, 6);
      ctx.fillStyle = i < f.hp ? '#F24B21' : '#6a5a5a'; ctx.fillRect(fx - 15 + i * 11, fy - 59, 8, 4);
    }
  }
}
function drawFire(cx, cy) {
  for (const b of P.fire) {
    const x = Math.round(b.x - cx), y = Math.round(b.y - cy);
    if (x < -20 || x > W + 20 || y < -20 || y > H + 20) continue;
    ctx.globalAlpha = Math.min(1, b.life * 6);
    ctx.drawImage(ART.fireball[(Math.floor(time * 14) + (b.vx > 0 ? 1 : 0)) % 2], x - 8, y - 8);
  }
  ctx.globalAlpha = 1;
}

// ---------- parkourin piirtäminen ----------
function drawDeco(c, r, x, y) {
  const h = hash(c * 7 + 3, r * 13 + 1) % 10;
  if (h < 2) {
    const fx = x + 8 + (hash(c, r) % 28);
    ctx.fillStyle = '#3f8f22'; ctx.fillRect(fx + 2, y - 5, 2, 5);
    ctx.fillStyle = FLOWER_COLORS[hash(c, r * 3) % FLOWER_COLORS.length];
    ctx.fillRect(fx, y - 9, 6, 2); ctx.fillRect(fx + 2, y - 11, 2, 6);
    ctx.fillStyle = '#ffcc33'; ctx.fillRect(fx + 2, y - 9, 2, 2);
  } else if (h < 5) {
    const fx = x + 6 + (hash(c + 1, r) % 32);
    ctx.fillStyle = '#4fae2b';
    ctx.fillRect(fx, y - 4, 2, 4); ctx.fillRect(fx + 3, y - 6, 2, 6); ctx.fillRect(fx + 6, y - 3, 2, 3);
  }
}
function drawTile(L, c, r, x, y) {
  const t = L.tiles[r][c];
  if (t === '#') {
    const top = !solidAt(L, c, r - 1);
    ctx.drawImage(top ? ART.grass[hash(c, r) % 3] : ART.dirt[hash(c, r) % 3], x, y);
    ctx.fillStyle = '#5e3b1e';
    if (!solidAt(L, c - 1, r)) ctx.fillRect(x, y, 3, 48);
    if (!solidAt(L, c + 1, r)) ctx.fillRect(x + 45, y, 3, 48);
    if (r + 1 < L.rows && !solidAt(L, c, r + 1)) ctx.fillRect(x, y + 45, 48, 3);
    if (top) {
      ctx.fillStyle = '#3f8f22';
      if (!solidAt(L, c - 1, r)) ctx.fillRect(x, y, 3, 12);
      if (!solidAt(L, c + 1, r)) ctx.fillRect(x + 45, y, 3, 12);
      if (tileAt(L, c, r - 1) === '.' && !(L.obj[r - 1] && L.obj[r - 1][c])) drawDeco(c, r, x, y);
    }
  } else if (t === 'S') ctx.drawImage(ART.stone, x, y);
  else if (t === '-') {
    ctx.drawImage(ART.plank, x, y);
    ctx.fillStyle = '#6e4626';
    if (tileAt(L, c - 1, r) !== '-') ctx.fillRect(x, y, 2, 16);
    if (tileAt(L, c + 1, r) !== '-') ctx.fillRect(x + 46, y, 2, 16);
  } else if (t === '^') ctx.drawImage(ART.spikes, x, y);
}
function drawCheckpoint(cp, x, y) {
  ctx.fillStyle = '#7d7d8a'; ctx.fillRect(x + 12, y + 42, 20, 6);
  ctx.fillStyle = '#9a9aa8'; ctx.fillRect(x + 12, y + 42, 20, 2);
  ctx.fillStyle = '#5B5834'; ctx.fillRect(x + 19, y + 4, 4, 38);
  ctx.fillStyle = cp.active ? '#FBFF0C' : '#c9c9c9'; ctx.fillRect(x + 18, y, 6, 5);
  const col = cp.active ? '#6AD73C' : '#ececec', dark = cp.active ? '#3f8f22' : '#a9a9b3';
  for (let i = 0; i < 24; i += 4) {
    const wv = cp.active ? Math.round(Math.sin(time * 8 - i * 0.35) * 2) : 0;
    const hh = 16 - Math.floor(i / 8) * 2;
    ctx.fillStyle = dark; ctx.fillRect(x + 23 + i, y + 5 + wv, 4, hh);
    ctx.fillStyle = col; ctx.fillRect(x + 23 + i, y + 5 + wv, 4, hh - 2);
  }
}
function drawPad(pad, x, y) {
  const by = y + 48, sh = pad.t > 0 ? 6 : 12;
  ctx.fillStyle = '#4a4a55'; ctx.fillRect(x + 4, by - 6, 40, 6);
  ctx.fillStyle = '#c0c0cc';
  ctx.fillRect(x + 12, by - 6 - sh, 2, sh); ctx.fillRect(x + 34, by - 6 - sh, 2, sh);
  for (let i = 1; i <= 3; i++) ctx.fillRect(x + 12, by - 6 - Math.round((i * sh) / 3), 24, 2);
  ctx.fillStyle = '#b8302a'; ctx.fillRect(x + 4, by - 14 - sh, 40, 8);
  ctx.fillStyle = '#e8483a'; ctx.fillRect(x + 4, by - 14 - sh, 40, 5);
  ctx.fillStyle = '#ff8a7a'; ctx.fillRect(x + 8, by - 13 - sh, 10, 2);
}
function drawFinish(x, y) {
  const by = y + 48;
  ctx.fillStyle = '#7d7d8a'; ctx.fillRect(x + 8, by - 8, 32, 8);
  ctx.fillStyle = '#9a9aa8'; ctx.fillRect(x + 8, by - 8, 32, 2);
  ctx.fillStyle = '#e8e8f0'; ctx.fillRect(x + 21, by - 128, 6, 120);
  ctx.fillStyle = '#a8a8b8'; ctx.fillRect(x + 25, by - 128, 2, 120);
  ctx.fillStyle = '#FBFF0C'; ctx.fillRect(x + 18, by - 138, 12, 12);
  ctx.fillStyle = '#d3cb12'; ctx.fillRect(x + 24, by - 132, 6, 6);
  for (let i = 0; i < 6; i++) {
    const wv = Math.round(Math.sin(time * 6 - i * 0.6) * 3);
    for (let j = 0; j < 4; j++) {
      ctx.fillStyle = (i + j) % 2 ? '#222222' : '#ffffff';
      ctx.fillRect(x + 27 + i * 8, by - 124 + j * 8 + wv, 8, 8);
    }
  }
}
function drawPlayer(cx, cy) {
  const p = P.p;
  if (p.dead) return;
  let view = 'side', flip = p.facing < 0;
  if (P.won && p.onGround) { view = 'back'; flip = false; }
  else if (p.onGround && Math.abs(p.vx) < 25 && p.idleT > 0.15) { view = 'front'; flip = false; }
  const img = skinImg(save.skin, view);
  const bob = p.onGround && Math.abs(p.vx) > 30 ? -Math.round(Math.abs(Math.sin(p.runT * 15)) * 3) : 0;
  let sx = p.sx, sy = p.sy;
  if (p.spawnT > 0) { const k = 1 - p.spawnT / 0.3; sx *= k; sy *= k; }
  const fx = Math.round(p.x + p.w / 2 - cx), fy = Math.round(p.y + p.h - cy) + bob + SKINS[save.skin].drop[view];
  ctx.save();
  ctx.translate(fx, fy);
  ctx.scale(flip ? -sx : sx, sy);
  if (imgOk(img)) ctx.drawImage(img, -24, -48);
  else { ctx.fillStyle = '#ff00ff'; ctx.fillRect(-14, -40, 28, 40); }
  ctx.restore();
}
function drawHUD() {
  const L = P.L;
  ctx.drawImage(ART.coin, 16, 14, 24, 24);
  drawText(Math.round(shownCoins), 48, 17, 3, '#ffffff', 'left', '#2f4a1a');
  drawText(LEVELS[P.level].name, 16, 48, 2, '#ffffff', 'left', '#2f4a1a');
  drawText(formatTime(P.time), W / 2, 12, 3, '#ffffff', 'center', '#2f4a1a');
  if (L.finish) {
    const sx = L.start.c * TILE, fx = L.finish.c * TILE;
    const prog = clamp((P.p.x - sx) / Math.max(1, fx - sx), 0, 1);
    const bx = W / 2 - 100, by = 44;
    ctx.fillStyle = 'rgba(30,50,20,0.45)'; ctx.fillRect(bx - 2, by - 2, 204, 10);
    ctx.fillStyle = '#6AD73C'; ctx.fillRect(bx, by, Math.round(200 * prog), 6);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(bx + Math.round(200 * prog) - 2, by - 4, 4, 14);
    for (let j = 0; j < 2; j++) for (let i = 0; i < 3; i++) {
      ctx.fillStyle = (i + j) % 2 ? '#222222' : '#ffffff';
      ctx.fillRect(bx + 208 + i * 4, by - 2 + j * 4, 4, 4);
    }
  }
  drawText('DEATHS ' + P.deaths, W - 16, 16, 2, '#ffffff', 'right', '#2f4a1a');
  const pw = SKINS[save.skin].power;
  if (!TOUCH.on) {   // puhelimella näppäinohjeiden sijaan näkyvät näyttönapit
    drawText('ESC = PAUSE', W - 16, 38, 2, '#ffffff', 'right', '#2f4a1a');
    if (pw) drawText(pw.hint, W - 16, 60, 2, '#fff27a', 'right', '#2f4a1a');   // skinin voima
  } else if (pw && pw.kind === 'gravity') drawText(pw.hint, W - 16, 38, 2, '#fff27a', 'right', '#2f4a1a');
  if (P.msgT > 0 && !P.won) {
    ctx.globalAlpha = Math.min(1, P.msgT * 3);
    drawText(P.msg, W / 2, 96, 4, '#fff27a', 'center', '#5B5834');
    ctx.globalAlpha = 1;
  }
}
function drawPause() {
  ctx.fillStyle = 'rgba(10,20,5,0.55)'; ctx.fillRect(0, 0, W, H);
  drawPanel(W / 2 - 170, H / 2 - 140, 340, 280);
  drawText('PAUSED', W / 2, H / 2 - 108, 5, '#5B5834', 'center');
  if (uiButton(W / 2 - 120, H / 2 - 36, 240, 56, 'CONTINUE', GREEN_BTN)) P.paused = false;
  if (uiButton(W / 2 - 120, H / 2 + 40, 240, 56, 'LOBBY')) setState('lobby');
  drawText('ESC = CONTINUE', W / 2, H / 2 + 112, 2, '#78A448', 'center');
}
function drawComplete() {
  const t = P.wonT - 0.9;
  if (t < 0) return;
  const a = Math.min(1, t * 4);
  ctx.fillStyle = 'rgba(15,25,10,' + 0.5 * a + ')'; ctx.fillRect(0, 0, W, H);
  const LV = LEVELS[P.level];
  const pw = 540, ph = 380, px = (W - pw) / 2, py = Math.round((H - ph) / 2 + (1 - a) * 40);
  drawPanel(px, py, pw, ph);
  drawText(LV.name + ' COMPLETE!', W / 2, py + 26, 4, '#5B5834', 'center');
  ctx.drawImage(ART.coin, W / 2 - 80, py + 72, 48, 48);
  drawText('+' + LV.reward, W / 2 - 20, py + 76, 6, '#ffd21f', 'left', '#8a6d1e');
  drawText('TIME ' + formatTime(P.time), W / 2, py + 146, 3, '#5B5834', 'center');
  drawText('BEST ' + formatTime(save.bests[LV.id]), W / 2, py + 178, 3, '#5B5834', 'center');
  if (P.newBest && Math.floor(time * 3) % 2 === 0) drawText('NEW RECORD!', W / 2, py + 210, 2, '#d0402a', 'center');
  const next = nextShopItem();
  let hint = 'YOU HAVE ' + save.coins + ' COINS';
  if (next) hint = save.coins >= SKINS[next].price ? 'GO BUY ' + SKINS[next].name + ' IN THE SHOP!' : 'COINS ' + save.coins + ' / ' + SKINS[next].price + ' FOR ' + SKINS[next].name;
  drawText(hint, W / 2, py + 240, 2, next ? SKINS[next].text : '#5B2EA4', 'center');
  if (uiButton(px + 40, py + ph - 96, 210, 56, 'LOBBY')) { setState('lobby'); return; }
  if (uiButton(px + pw - 250, py + ph - 96, 210, 56, 'AGAIN', GREEN_BTN)) { startLevel(); return; }
  drawText('ENTER = LOBBY   R = AGAIN', W / 2, py + ph - 28, 2, '#78A448', 'center');
}
function drawPlay() {
  const L = P.L;
  let cx = Math.round(P.cam.x), cy = Math.round(P.cam.y);
  if (shake > 0 && !P.paused) { cx += Math.round((Math.random() - 0.5) * 8); cy += Math.round((Math.random() - 0.5) * 8); }
  const low = Math.max(0, L.height - H) - cy;   // paljonko kamera on noussut pohjalta
  const sunset = LEVELS[P.level].theme === 'sunset';
  ctx.drawImage(sunset ? ART.skySunset : ART.sky, 0, 0);
  if (sunset) ctx.drawImage(ART.sunBig, 740, 200); else ctx.drawImage(ART.sun, 860, 70);
  drawClouds(cx * 0.12 + time * 6, sunset ? ART.cloudsSunset : ART.clouds);
  drawStrip(sunset ? ART.hillsFarSunset : ART.hillsFar, cx * 0.2, 250 + low * 0.15);
  drawStrip(sunset ? ART.hillsNearSunset : ART.hillsNear, cx * 0.4, 300 + low * 0.3);

  const c0 = Math.max(0, Math.floor(cx / TILE)), c1 = Math.min(L.cols - 1, Math.floor((cx + W) / TILE));
  const r0 = Math.max(0, Math.floor(cy / TILE)), r1 = Math.min(L.rows - 1, Math.floor((cy + H) / TILE));
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) drawTile(L, c, r, c * TILE - cx, r * TILE - cy);
  // kentän alareunan alla jatketaan maata (näkyy, kun kamera on puhelimella alempana)
  if (cy + H > L.height) {
    const bot = L.tiles[L.rows - 1];
    for (let c = c0; c <= c1; c++) {
      if (bot[c] !== '#') continue;
      for (let y = L.height - cy; y < H; y += TILE) {
        const x = c * TILE - cx;
        ctx.drawImage(ART.dirt[hash(c, y) % 3], x, y);
        ctx.fillStyle = '#5e3b1e';
        if (bot[c - 1] !== '#') ctx.fillRect(x, y, 3, 48);
        if (bot[c + 1] !== '#') ctx.fillRect(x + 45, y, 3, 48);
      }
    }
  }

  for (const s of LEVELS[P.level].signs) {
    const sx = s.x * TILE - cx;
    if (sx > -400 && sx < W + 400) drawText(s.text, sx, s.y * TILE - cy, 2, '#ffffff', 'center', '#2f4a1a');
  }
  for (const cp of L.checkpoints) drawCheckpoint(cp, cp.c * TILE - cx, cp.r * TILE - cy);
  for (const pad of L.pads) drawPad(pad, pad.c * TILE - cx, pad.r * TILE - cy);
  if (L.finish) drawFinish(L.finish.c * TILE - cx, L.finish.r * TILE - cy);
  drawFoes(cx, cy);
  drawParticles(P.parts, cx, cy);
  drawPlayer(cx, cy);
  drawKnifeSwing(cx, cy);
  drawFire(cx, cy);
  drawShots(cx, cy);
  for (const q of P.pops) {
    ctx.globalAlpha = Math.min(1, q.t * 3);
    drawText(q.text, q.x - cx, q.y - cy, 2, '#ffffff', 'center', '#3a3f8a');
  }
  ctx.globalAlpha = 1;
  drawHUD();
  drawTouchControls();
  if (P.paused) drawPause();
  else if (P.won) drawComplete();
}

// ======================= LOBBY =======================
const LOBBY_IMG = { x: 36, y: 40, s: 10 };   // lobby.png piirretään 10x isompana
const GAME_BTN = { x: LOBBY_IMG.x + 3 * 10, y: LOBBY_IMG.y + 21 * 10, w: 16 * 10, h: 15 * 10 };
const SKINS_BTN = { x: LOBBY_IMG.x + 30 * 10, y: LOBBY_IMG.y + 21 * 10, w: 15 * 10, h: 15 * 10 };
const STALL = { x: 734, y: 216, w: 220, h: 272 };   // kauppakoju
const GROUND_Y = 488;
const lobbyBrowt = { x: 612, y: 0, vy: 0, nextHop: 2.5, bubble: 0, word: 'HI!', side: 0, flip: false };
const BUBBLE_WORDS = ['HI!', 'BROWT!', 'PLAY!', ':)', 'COINS!'];

function lobbyHop(talk) {
  const b = lobbyBrowt;
  if (b.y < 0) return;
  b.vy = -330;
  if (talk) { b.bubble = 1.4; b.word = BUBBLE_WORDS[(Math.random() * BUBBLE_WORDS.length) | 0]; Sound.jump(); }
  if (Math.random() < 0.5) { b.side = 1.2; b.flip = Math.random() < 0.5; }
}
function updateLobby(dt) {
  const b = lobbyBrowt;
  b.vy += 1400 * dt; b.y += b.vy * dt;
  if (b.y > 0) { b.y = 0; b.vy = 0; }
  b.nextHop -= dt;
  if (b.nextHop <= 0) { lobbyHop(false); b.nextHop = 3 + Math.random() * 4; }
  b.bubble = Math.max(0, b.bubble - dt);
  b.side = Math.max(0, b.side - dt);
  syncAdvent();   // uusi joulukuu = uusi kalenteri
  if (wasPressed('Enter')) setState('levels');
}
function lobbyImageButton(b, onClick, pulse) {
  const hov = mouseIn(b.x, b.y, b.w, b.h);
  if (hov) {
    hoverAny = true;
    ctx.fillStyle = mouse.down ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.22)';
    ctx.fillRect(b.x, b.y, b.w, b.h);
    outline(b.x - 6, b.y - 6, b.w + 12, b.h + 12, 4, '#ffffff');
    if (mouse.clicked) { mouse.clicked = false; Sound.click(); onClick(); }
  } else if (pulse) {
    const a = (Math.sin(time * 4) + 1) / 2;
    outline(b.x - 6, b.y - 6, b.w + 12, b.h + 12, 4, 'rgba(255,255,255,' + (0.15 + a * 0.5).toFixed(2) + ')');
  }
}
function drawStall(x, y, hov) {
  ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(x - 6, y + 268, 232, 8);
  // tolpat
  ctx.fillStyle = '#6e4626'; ctx.fillRect(x + 8, y + 96, 14, 176); ctx.fillRect(x + 198, y + 96, 14, 176);
  ctx.fillStyle = '#8a5a35'; ctx.fillRect(x + 10, y + 96, 8, 176); ctx.fillRect(x + 200, y + 96, 8, 176);
  // takaseinä
  ctx.fillStyle = '#e2c48c'; ctx.fillRect(x + 22, y + 96, 176, 104);
  ctx.fillStyle = '#cfae72'; for (let i = 22; i < 198; i += 22) ctx.fillRect(x + i, y + 96, 3, 104);
  // markiisi
  for (let i = 0; i < 10; i++) {
    ctx.fillStyle = i % 2 ? '#ffffff' : '#62c9c1';
    ctx.fillRect(x + i * 22, y + 62, 22, 34);
    ctx.fillRect(x + i * 22 + 3, y + 96, 16, 6);
  }
  ctx.fillStyle = '#2f6f6a'; ctx.fillRect(x - 4, y + 58, 228, 6);
  // kyltti
  const sb = hov ? Math.round(Math.sin(time * 10) * 2) : 0;
  ctx.fillStyle = '#6e4626'; ctx.fillRect(x + 56, y + 48 + sb, 6, 12); ctx.fillRect(x + 158, y + 48 + sb, 6, 12);
  ctx.fillRect(x + 36, y + sb, 148, 52);
  ctx.fillStyle = '#c08a52'; ctx.fillRect(x + 40, y + 4 + sb, 140, 44);
  ctx.fillStyle = '#d8a468'; ctx.fillRect(x + 40, y + 4 + sb, 140, 4);
  drawText('SHOP', x + 110, y + 9 + sb, 5, '#fff3c4', 'center', '#6e4626');
  // myynnissä olevat browtit seisovat tiskillä
  // monta browtia: pienemmät kuvat ja kapeammat hintalaput, jotta kaikki mahtuvat kojuun
  const ni = SHOP_ITEMS.length, many = ni > 3;
  const step = many ? 54 : ni > 2 ? 68 : 96, mid = (i) => x + 110 + Math.round((i - (ni - 1) / 2) * step);
  const ss = many ? 1.5 : 2, half = (TILE * ss) / 2, tw = many ? 50 : 56;
  SHOP_ITEMS.forEach((id, i) => {
    drawSprite(skinImg(id, 'front'), mid(i) - half, y + 194 - half * 2 + Math.round(Math.sin(time * 2.5 + i * 1.7) * 3), ss);
  });
  // tiski
  ctx.fillStyle = '#8a5a2e'; ctx.fillRect(x - 6, y + 194, 232, 14);
  ctx.fillStyle = '#d39457'; ctx.fillRect(x - 6, y + 194, 232, 10);
  ctx.fillStyle = '#a0683a'; ctx.fillRect(x, y + 208, 220, 64);
  ctx.fillStyle = '#8a5a2e'; for (let i = 0; i <= 176; i += 44) ctx.fillRect(x + i, y + 208, 3, 64);
  ctx.fillRect(x + 217, y + 208, 3, 64);
  // hintalaput tiskin edessä
  SHOP_ITEMS.forEach((id, i) => {
    const tx = mid(i) - tw / 2, ty = y + 222;
    ctx.fillStyle = '#5B5834'; ctx.fillRect(tx, ty, tw, 28);
    ctx.fillStyle = '#fffdf0'; ctx.fillRect(tx + 2, ty + 2, tw - 4, 24);
    if (!save.owned[id]) {   // kolikko + hinta keskelle lappua
      const pr = String(SKINS[id].price), cs = many ? 10 : 12, lx = Math.round(tx + tw / 2 - (cs + 3 + textWidth(pr, 2)) / 2);
      ctx.drawImage(ART.coin, lx, ty + 14 - cs / 2, cs, cs); drawText(pr, lx + cs + 3, ty + 7, 2, '#5B5834');
    }
    else drawText('SOLD', tx + tw / 2, ty + 7, 2, '#b8302a', 'center');
  });
  if (hov) { ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(x - 6, y, 232, 272); }
}
// joulukalenteri lobbyssä: pieni taulu, jossa on 24 luukkua
const CAL_BOARD = { x: 540, y: 196, w: 172, h: 122 };
function drawLobbyCalendar() {
  const B = CAL_BOARD, a = adventInfo(), ready = readyDoors(a).length;
  const hov = mouseIn(B.x, B.y - 8, B.w, B.h + 8);
  for (const px of [B.x + 18, B.x + B.w - 30]) {   // tolpat
    ctx.fillStyle = '#4a2f1b'; ctx.fillRect(px, B.y + B.h - 4, 12, GROUND_Y - B.y - B.h + 4);
    ctx.fillStyle = '#7a5230'; ctx.fillRect(px + 2, B.y + B.h - 4, 4, GROUND_Y - B.y - B.h + 4);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.fillRect(B.x + 5, B.y + 7, B.w, B.h);
  ctx.fillStyle = '#4a2f1b'; ctx.fillRect(B.x, B.y, B.w, B.h);
  ctx.fillStyle = '#9a6234'; ctx.fillRect(B.x + 5, B.y + 5, B.w - 10, B.h - 10);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(B.x - 4, B.y - 4, B.w + 8, 8);   // lunta katolla
  for (let i = 0; i < B.w + 8; i += 12) { const hh = 2 + (hash(i, 13) % 3) * 2; ctx.fillRect(B.x - 4 + i, B.y - 4 - hh, 12, hh); }
  drawText('CALENDAR', B.x + B.w / 2, B.y + 12, 2, '#ffffff', 'center', '#4a2f1b');
  for (let n = 1; n <= ADVENT.days; n++) {
    const i = n - 1, dx = B.x + 16 + (i % 6) * 24, dy = B.y + 34 + Math.floor(i / 6) * 20, c = doorColor(n);
    ctx.fillStyle = c.dark; ctx.fillRect(dx, dy, 20, 16);
    if (doorOpened(n)) {   // avattu luukku: kolikko näkyy
      ctx.fillStyle = '#2a1a10'; ctx.fillRect(dx + 2, dy + 2, 16, 12);
      ctx.drawImage(ART.coin, dx + 6, dy + 4, 8, 8);
    } else {
      ctx.fillStyle = c.fill; ctx.fillRect(dx + 2, dy + 2, 16, 12);
      drawText(String(n), dx + 10, dy + 5, 1, '#ffffff', 'center');
      if (!doorReady(n, a)) { ctx.fillStyle = 'rgba(12,18,44,0.35)'; ctx.fillRect(dx, dy, 20, 16); }
      else if (Math.sin(time * 6 + n) > -0.3) outline(dx - 2, dy - 2, 24, 20, 2, '#fff27a');   // voi avata!
    }
  }
  if (hov) {
    hoverAny = true;
    ctx.fillStyle = mouse.down ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.2)'; ctx.fillRect(B.x, B.y, B.w, B.h);
    outline(B.x - 8, B.y - 12, B.w + 16, B.h + 18, 4, '#ffffff');
  } else if (ready > 0) {
    const k = (Math.sin(time * 4) + 1) / 2;
    outline(B.x - 8, B.y - 12, B.w + 16, B.h + 18, 4, 'rgba(255,255,255,' + (0.15 + k * 0.5).toFixed(2) + ')');
  }
  if (ready > 0) {   // punainen merkki: montako luukkua voi avata
    const bx = B.x + B.w - 14, by = B.y - 16 + Math.round(Math.sin(time * 5) * 2);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(bx - 3, by - 3, 34, 34);
    ctx.fillStyle = '#e8483a'; ctx.fillRect(bx, by, 28, 28);
    ctx.fillStyle = '#ff7a6a'; ctx.fillRect(bx, by, 28, 4);
    drawText(String(ready), bx + 14, by + 7, 2, '#ffffff', 'center', '#8a1c1c');
  }
  if (hov && mouse.clicked) { mouse.clicked = false; Sound.click(); setState('calendar'); }
}
function drawLobby() {
  const xmas = adventInfo().dec;   // joulukuussa lobbyssä on lunta ja jouluvalot
  drawOutdoor();
  if (xmas) drawSnowCap(0, GROUND_Y - 2, W, 21);

  // lobby.png (oma piirustuksesi) isona
  const L = LOBBY_IMG, size = 48 * L.s;
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(L.x + 3, L.y + 5, size + 10, size + 10);
  ctx.fillStyle = '#58713C'; ctx.fillRect(L.x - 5, L.y - 5, size + 10, size + 10);
  if (imgOk(IMG.lobby)) ctx.drawImage(IMG.lobby, L.x, L.y, size, size);
  else { ctx.fillStyle = '#A9DC70'; ctx.fillRect(L.x, L.y, size, size); drawText('LOBBY.PNG?', L.x + size / 2, L.y + 40, 4, '#58713C', 'center'); }
  if (xmas) drawSnowCap(L.x - 7, L.y - 9, size + 14, 25);
  lobbyImageButton(GAME_BTN, () => setState('levels'), true);
  if (state !== 'lobby') return;
  lobbyImageButton(SKINS_BTN, () => setState('skins'), false);
  if (state !== 'lobby') return;

  // kolikot
  drawCoinPanel(652, 40);

  // joulukalenteri
  drawLobbyCalendar();
  if (state !== 'lobby') return;

  // kauppa
  const sh = mouseIn(STALL.x, STALL.y, STALL.w, STALL.h);
  drawStall(STALL.x, STALL.y, sh);
  if (xmas) drawSnowCap(STALL.x - 4, STALL.y + 52, 228, 23);
  if (sh) {
    hoverAny = true;
    if (mouse.clicked) { mouse.clicked = false; Sound.click(); setState('shop'); return; }
  }

  // kahvilan kyltti kaupan yläpuolella
  drawCafeSign();
  if (state !== 'lobby') return;

  // oma browt seisoo lobbyssä
  const b = lobbyBrowt;
  const sw = Math.max(30, 64 + Math.round(b.y / 4));
  ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(b.x + 48 - sw / 2, GROUND_Y - 3, sw, 6);
  const sideView = b.side > 0, lv = sideView ? 'side' : 'front';
  drawSprite(skinImg(save.skin, lv), b.x, GROUND_Y - 96 + Math.round(b.y) + SKINS[save.skin].drop[lv] * 2, 2, sideView && b.flip);
  if (mouseIn(b.x + 10, GROUND_Y - 96 + b.y, 76, 96)) {
    hoverAny = true;
    if (mouse.clicked) { mouse.clicked = false; lobbyHop(true); }
  }
  if (b.bubble > 0) {
    const tw = textWidth(b.word, 2), bx = b.x + 48 - tw / 2 - 10, by = GROUND_Y - 140 + Math.round(b.y);
    ctx.fillStyle = '#5B5834'; ctx.fillRect(bx - 2, by - 2, tw + 24, 30);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(bx, by, tw + 20, 26); ctx.fillRect(b.x + 44, by + 26, 8, 6);
    drawText(b.word, b.x + 48, by + 6, 2, '#5B5834', 'center');
  }
  drawText('M = SOUND ' + (save.muted ? 'OFF' : 'ON') + '    F = FULLSCREEN', 772, 548, 2, '#ffffff', 'center', '#3b2a14');
  if (xmas) {
    drawSnow(0, 0, W, GROUND_Y, 260, 34);   // lumisade (iso numero = enemmän lunta)
    drawLightString(0, W, 2);              // jouluvalot ylhäällä
  }
}

// ======================= KAHVILA =======================
// Kuvat restaraunt 1 ja restaraunt 2 vierekkäin (10x isompina). Myyjä-browt myy juomia,
// ja muut browtit hengailevat lattialla. Oma browt kävelee nuolilla tai napauttamalla lattiaa.
const CAFE_SIGN = { x: 734, y: 112, w: 220, h: 84 };   // kyltti lobbyssä
const CAFE_IMG = { x: 32, y: 16, s: 10 };              // kuvat: x 32..512 ja 512..992
const CAFE_FLOOR = CAFE_IMG.y + 38 * CAFE_IMG.s;       // kuvien lattia alkaa riviltä 38
const CAFE_FEET = 476, CAFE_S = 3;                     // browtien jalat ja koko (3 = 144 px)
const BARISTA = { x: 92, y: 86, w: 170, h: 220 };      // myyjä kuvassa 1 (klikkaa = menu)
const ORDER_BTN = { x: 24, y: 508, w: 230, h: 56 };
// sohva (couch.png 7x isompana): näkyvä osa x 330..575
const COUCH = { x: 281, bottom: 452, s: 7 };
const COUCH_BOX = { x: 330, y: 291, w: 245, h: 161 };
// istumapaikat: x = istujan vasen reuna, feet = jalkojen korkeus; 0 ja 1 = sohva, 2 = nojatuoli (kuva 2)
const SEATS = [{ x: 331, feet: 389 }, { x: 429, feet: 389 }, { x: 770, feet: 330 }];
const CHAIR_BOX = { x: 752, y: 96, w: 180, h: 300 };   // nojatuoli: klikkaa = istu
const LAMP = { cx: 712, y: 16, s: 4 };                  // lamp.png roikkuu nojatuolin vieressä (klikkaa = päälle/pois)
const DRINKS = [
  { id: 'cola', name: 'BROWT COLA', price: 10, key: 'Digit1', say: 'BURP!' },
  { id: 'coffee', name: 'COFFEE', price: 5, key: 'Digit2', say: 'SO MUCH ENERGY!' },
  { id: 'tea', name: 'TEA', price: 5, key: 'Digit3', say: 'AHH... SO CALM.' },
];
// juomat pikseleinä: kirjain = väri, piste = tyhjä (s = höyry)
const DRINK_ART = {
  cola: { pal: { r: '#d8342a', g: '#8a5a3a', c: '#3b1a0c', w: '#ffffff' }, rows: [
    '...rr...', '...gg...', '...gg...', '..gccg..', '.gccccg.', '.gccccg.', '.rrrrrr.', '.rrwwrr.', '.rrrrrr.', '.gccccg.', '.gccccg.', '..gggg..'] },
  coffee: { pal: { s: '#ffffff', k: '#5a5a5a', c: '#4a2a14', m: '#a0a0a0' }, rows: [
    '..s..s....', '.s..s.....', '..s..s....', '..........', 'kccccck...', 'kmmmmmkkk.', 'kmmmmmk.k.', 'kmmmmmk.k.', 'kmmmmmkkk.', 'kmmmmmk...', 'kmmmmmk...', '.kkkkk....'] },
  tea: { pal: { s: '#ffffff', k: '#8a7a6a', a: '#c8862a', w: '#f4efe2', g: '#6AD73C', t: '#d8d0c0' }, rows: [
    '..s..s....', '.s..s..gg.', '..s..s.gg.', '......t...', 'kkkkkkt...', 'kaaaaak...', 'kwwwwwkkk.', 'kwwwwwk.k.', 'kwwwwwkkk.', '.kwwwk....', 'kkkkkkkk..', '..........'] },
};
const CAFE_TALK = ['HI!', 'I LOVE COFFEE!', 'BROWT COLA IS THE BEST!', 'TEA TIME!', 'NICE CAFE!', ':)', 'ZZZ...', 'PARKOUR IS HARD!', 'WANT A DRINK?', 'MMM...'];
const cafeUI = { menu: false, msg: '', msgT: 0, msgColor: '#5B5834', parts: [], npcs: [], lampOn: true,
  me: { x: 420, y: 0, vy: 0, facing: 1, target: null, walkT: 0, bubble: 0, word: '', drink: null, drinkT: 0, fx: null, fxT: 0, seat: null, sitting: false },
  barista: { bubble: 0, word: '' } };

// juoman piirto: x, y = juoman alareunan keskikohta, s = pikselin koko
function drawDrink(id, x, y, s) {
  const a = DRINK_ART[id], h = a.rows.length, w = a.rows[0].length, steam = Math.floor(time * 3) % 2;
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const ch = a.rows[r][c];
    if (ch === '.') continue;
    if (ch === 's') { ctx.globalAlpha = 0.55; ctx.fillStyle = a.pal.s; ctx.fillRect(Math.round(x + (c - w / 2) * s), Math.round(y + (r - h - steam) * s), s, s); ctx.globalAlpha = 1; continue; }
    ctx.fillStyle = a.pal[ch];
    ctx.fillRect(Math.round(x + (c - w / 2) * s), Math.round(y + (r - h) * s), s, s);
  }
}
function cafeSay(o, word, t) { o.word = word; o.bubble = t || 2.2; }
function drawSpeech(cx, by, word) {   // puhekupla: cx = keskikohta, by = kuplan yläreuna
  const tw = textWidth(word, 2), bx = Math.round(Math.min(W - tw - 26, Math.max(4, cx - tw / 2 - 10)));
  ctx.fillStyle = '#5B5834'; ctx.fillRect(bx - 2, by - 2, tw + 24, 30);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(bx, by, tw + 20, 26); ctx.fillRect(Math.round(cx) - 4, by + 26, 8, 6);
  drawText(word, bx + 10 + tw / 2, by + 6, 2, '#5B5834', 'center');
}

function resetCafe() {
  cafeUI.menu = false; cafeUI.msg = ''; cafeUI.msgT = 0; cafeUI.parts.length = 0;
  Object.assign(cafeUI.me, { x: 560, y: 0, vy: 0, facing: 1, target: null, bubble: 0, drink: null, drinkT: 0, fx: null, fxT: 0, seat: null, sitting: false });
  cafeSay(cafeUI.barista, 'WELCOME!', 2.5);
  // muut browtit (ei omaa skiniä): enintään 4 satunnaista
  const others = SKIN_ORDER.filter((id) => id !== save.skin).sort(() => Math.random() - 0.5).slice(0, 4);
  const spots = [140, 640, 800, 300];
  cafeUI.npcs = others.map((id, i) => ({
    id, x: spots[i], y: 0, vy: 0, lane: [0, 2, 1, 3][i] * 5, facing: i % 2 ? -1 : 1, target: null, wait: 1 + Math.random() * 3,
    walkT: 0, bubble: 0, word: '', talkCd: 2 + Math.random() * 4, seat: null, sitting: false,
    drink: Math.random() < 0.6 ? DRINKS[(Math.random() * DRINKS.length) | 0].id : null,   // osalla on juoma kädessä
  }));
}
function cafeMsg(m, color) { cafeUI.msg = m; cafeUI.msgT = 3; cafeUI.msgColor = color || '#5B5834'; }
function buyDrink(d) {
  const me = cafeUI.me;
  if (me.drink) { Sound.error(); cafeMsg('FINISH YOUR DRINK FIRST!', '#b8302a'); return; }
  if (save.coins < d.price) {
    Sound.error(); cafeMsg('YOU NEED ' + (d.price - save.coins) + ' MORE COINS! PLAY PARKOUR.', '#b8302a');
    cafeSay(cafeUI.barista, 'SORRY, NO COINS?', 2);
    return;
  }
  save.coins -= d.price; writeSave();
  Sound.buy();
  cafeUI.menu = false;
  me.drink = d.id; me.drinkT = 0; me.fx = null; me.target = null;
  cafeSay(cafeUI.barista, 'HERE YOU GO!', 2);
  cafeMsg('YOU BOUGHT ' + d.name + '!', '#3f7a2a');
}
function cafeHop(o) { if (o.y >= 0) o.vy = -330; }
// onko sohvan paikka i vapaa (kukaan muu ei istu tai ole menossa siihen)
function seatFree(i, who) { return ![cafeUI.me, ...cafeUI.npcs].some((o) => o !== who && o.seat === i); }
function standUp(o) { o.sitting = false; o.seat = null; }

function updateCafe(dt) {
  const me = cafeUI.me;
  cafeUI.msgT = Math.max(0, cafeUI.msgT - dt);
  cafeUI.barista.bubble = Math.max(0, cafeUI.barista.bubble - dt);
  updateParticles(cafeUI.parts, dt);
  if (cafeUI.menu) {   // juomalista auki
    if (wasPressed('Escape')) { cafeUI.menu = false; return; }
    for (const d of DRINKS) if (wasPressed(d.key, 'Numpad' + d.key.slice(-1))) { buyDrink(d); break; }
    return;
  }
  if (wasPressed('Escape')) { setState('lobby'); return; }
  if (wasPressed('Enter')) { cafeUI.menu = true; Sound.click(); }
  if (wasPressed('Space', 'ArrowUp', 'KeyW')) { if (me.sitting) standUp(me); cafeHop(me); }

  // oma browt kävelee (kahvin jälkeen tuplanopeudella); sohvalle pääsee klikkaamalla sohvaa
  const speed = me.fx === 'coffee' ? 420 : 210;
  let dir = (isDown('ArrowRight', 'KeyD') ? 1 : 0) - (isDown('ArrowLeft', 'KeyA') ? 1 : 0);
  if (dir) { me.target = null; if (me.seat !== null) standUp(me); }
  else if (me.target !== null) {
    if (Math.abs(me.target - me.x) < 6) {
      me.target = null;
      if (me.seat !== null) { me.x = SEATS[me.seat].x; me.sitting = true; }   // istahtaa paikalleen
    } else dir = Math.sign(me.target - me.x);
  }
  if (dir) { me.x += dir * speed * dt; me.facing = dir; me.walkT += dt; } else me.walkT = 0;
  me.x = clamp(me.x, 20, W - 20 - TILE * CAFE_S);
  me.vy += 1400 * dt; me.y += me.vy * dt;
  if (me.y > 0) { me.y = 0; me.vy = 0; }
  me.bubble = Math.max(0, me.bubble - dt);

  // juominen: 2.5 s siemailua, sitten juoman oma vaikutus
  const mx = me.x + (TILE * CAFE_S) / 2, my = CAFE_FEET + 12 - 100;
  if (me.drink) {
    const was = me.drinkT;
    me.drinkT += dt;
    if (Math.floor(was / 0.8) !== Math.floor(me.drinkT / 0.8)) Sound.slurp();
    if (me.drinkT > 2.5) {
      const d = DRINKS.find((q) => q.id === me.drink);
      me.fx = me.drink; me.fxT = 4; me.drink = null;
      cafeSay(me, d.say, 2.5);
      if (me.fx === 'cola') { Sound.burp(); cafeHop(me); burst(cafeUI.parts, mx, my, ['#ffffff', '#d8ecff', '#8a5a3a'], 30, 200, { up: 200, life: 1, g: -150 }); }
      else if (me.fx === 'coffee') { Sound.coin(); burst(cafeUI.parts, mx, my, ['#fff27a', '#ffd21f', '#ffffff'], 30, 260, { up: 120, life: 0.8, g: 200 }); }
      else { Sound.checkpoint(); }
    }
  }
  if (me.fx) {
    me.fxT -= dt;
    if (me.fx === 'tea' && Math.random() < dt * 8) burst(cafeUI.parts, mx + (Math.random() - 0.5) * 60, my, ['#ff8fb8', '#ffb3cf', '#ffffff'], 1, 30, { up: 60, life: 1.2, g: -40 });
    if (me.fx === 'cola' && Math.random() < dt * 10) burst(cafeUI.parts, mx + (Math.random() - 0.5) * 40, my, ['#ffffff', '#d8ecff'], 1, 20, { up: 90, life: 0.8, g: -60 });
    if (me.fxT <= 0) me.fx = null;
  }

  // muut browtit: kävelevät, pysähtyvät, juttelevat ja tervehtivät omaa browtia
  for (const n of cafeUI.npcs) {
    n.vy += 1400 * dt; n.y += n.vy * dt;
    if (n.y > 0) { n.y = 0; n.vy = 0; }
    n.bubble = Math.max(0, n.bubble - dt);
    n.talkCd -= dt;
    if (n.sitting) {   // istuu sohvalla hetken
      n.wait -= dt; n.walkT = 0;
      if (n.wait <= 0) { standUp(n); n.wait = 0.5; }
    } else if (n.target === null) {
      n.wait -= dt; n.walkT = 0;
      if (n.wait <= 0) {
        n.seat = null;
        const free = SEATS.map((_, i) => i).filter((i) => seatFree(i, n));
        if (free.length && Math.random() < 0.35) { n.seat = free[(Math.random() * free.length) | 0]; n.target = SEATS[n.seat].x; }
        else n.target = 30 + Math.random() * (W - 60 - TILE * CAFE_S);
      }
    } else {
      const d = n.target - n.x;
      if (Math.abs(d) < 4) {
        n.x = n.target; n.target = null;
        if (n.seat !== null && seatFree(n.seat, n)) { n.sitting = true; n.wait = 5 + Math.random() * 5; }
        else { n.seat = null; n.wait = 2 + Math.random() * 4; }
      }
      else { n.facing = Math.sign(d); n.x += n.facing * 70 * dt; n.walkT += dt; }
    }
    if (n.talkCd <= 0) {
      n.talkCd = 5 + Math.random() * 6;
      if (Math.abs(n.x - me.x) < 170) { cafeSay(n, 'HI ' + SKINS[save.skin].short + '!'); n.target = null; n.wait = 2; n.facing = Math.sign(me.x - n.x) || 1; }
      else if (Math.random() < 0.6) cafeSay(n, CAFE_TALK[(Math.random() * CAFE_TALK.length) | 0]);
    }
  }
}

// yksi browt kahvilassa (oma tai vieras)
function drawCafeBrowt(id, o, lane, jitter) {
  const s = CAFE_S, size = TILE * s, feet = o.sitting ? SEATS[o.seat].feet : CAFE_FEET + lane;
  const walking = o.walkT > 0 && o.y >= 0;
  const view = walking || o.y < 0 ? 'side' : 'front';
  const bob = walking ? -Math.round(Math.abs(Math.sin(o.walkT * 12)) * 5) : 0;
  const x = Math.round(o.x + jitter), y = feet - size + Math.round(o.y) + bob + SKINS[id].drop[view] * s;
  const sw = Math.max(40, 96 + Math.round(o.y / 3));
  if (!o.sitting) { ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(Math.round(o.x + size / 2 - sw / 2), feet - 4, sw, 8); }
  drawSprite(skinImg(id, view), x, y, s, view === 'side' && o.facing < 0);
  return { x, y, size };
}
function drawCafe() {
  const me = cafeUI.me;
  // seinä ja lattia kuvien ympärille samoilla väreillä
  ctx.fillStyle = '#402F1D'; ctx.fillRect(0, 0, W, CAFE_FLOOR);
  ctx.fillStyle = '#21180F'; ctx.fillRect(0, CAFE_FLOOR, W, H - CAFE_FLOOR);
  const C = CAFE_IMG, size = 48 * C.s;
  if (imgOk(IMG.cafe1)) ctx.drawImage(IMG.cafe1, C.x, C.y, size, size);
  if (imgOk(IMG.cafe2)) ctx.drawImage(IMG.cafe2, C.x + size, C.y, size, size);
  ctx.fillStyle = '#2a1f14'; ctx.fillRect(0, C.y + size, W, 3);   // lattian etureuna
  drawCafeLamp();
  // sohva: klikkaa = oma browt menee istumaan
  if (imgOk(IMG.couch)) ctx.drawImage(IMG.couch, COUCH.x, COUCH.bottom - 41 * COUCH.s, 48 * COUCH.s, 48 * COUCH.s);
  seatButton(COUCH_BOX, [0, 1]);   // sohva
  seatButton(CHAIR_BOX, [2]);      // nojatuoli

  // myyjä: klikkaa = juomalista
  const bh = !cafeUI.menu && mouseIn(BARISTA.x, BARISTA.y, BARISTA.w, BARISTA.h);
  if (bh) {
    hoverAny = true;
    outline(BARISTA.x - 4, BARISTA.y - 4, BARISTA.w + 8, BARISTA.h + 8, 4, '#ffffff');
    if (mouse.clicked) { mouse.clicked = false; Sound.click(); cafeUI.menu = true; cafeSay(cafeUI.barista, 'WHAT WOULD YOU LIKE?', 2.5); }
  }

  // browtit syvyysjärjestyksessä (takana olevat ensin)
  // sohvalla istujat piirretään ensin (lane -1), seisojat niiden eteen
  const list = cafeUI.npcs.map((n) => ({ id: n.id, o: n, lane: n.sitting ? -1 : n.lane, npc: true }))
    .concat([{ id: save.skin, o: me, lane: me.sitting ? -1 : 8, npc: false }]);
  list.sort((a, b) => a.lane - b.lane);
  for (const e of list) {
    const jitter = !e.npc && me.fx === 'coffee' ? Math.round((Math.random() - 0.5) * 6) : 0;
    const sway = !e.npc && me.fx === 'tea' ? Math.sin(time * 3) * 6 : 0;
    const r = drawCafeBrowt(e.id, e.o, e.lane, jitter + sway);
    const o = e.o, handX = r.x + (o.facing < 0 ? 26 : r.size - 26), handY = r.y + r.size - 30;
    if (e.npc && o.drink) drawDrink(o.drink, handX, handY, 3);
    if (!e.npc && o.drink) {   // oma juoma nousee suulle ja laskee
      const up = Math.round(Math.abs(Math.sin(o.drinkT * 2.5)) * 30);
      drawDrink(o.drink, handX, handY - up, 3);
    }
    // vieraan browtin voi klikata: se hyppää ja sanoo jotain
    if (e.npc && !cafeUI.menu && mouseIn(r.x + 20, r.y + 20, r.size - 40, r.size - 20)) {
      hoverAny = true;
      if (mouse.clicked) { mouse.clicked = false; cafeHop(o); Sound.jump(); cafeSay(o, CAFE_TALK[(Math.random() * CAFE_TALK.length) | 0]); }
    }
    if (o.bubble > 0) drawSpeech(r.x + r.size / 2, r.y - 10, o.word);
  }
  if (cafeUI.barista.bubble > 0) drawSpeech(BARISTA.x + BARISTA.w + 60, BARISTA.y + 20, cafeUI.barista.word);   // kupla myyjän vieressä
  drawParticles(cafeUI.parts, 0, 0);

  // lattian napautus = oma browt kävelee siihen
  if (!cafeUI.menu && mouse.clicked && mouse.y > CAFE_FLOOR - 40 && mouse.y < ORDER_BTN.y - 4) {
    mouse.clicked = false; me.target = mouse.x - (TILE * CAFE_S) / 2;
    if (me.seat !== null) standUp(me);
  }

  // yläpalkki ja alapalkki
  if (uiButton(24, 24, 170, 56, '< BACK')) { setState('lobby'); return; }
  const tw = textWidth('CAFE', 5) + 40;   // nimikyltti
  ctx.fillStyle = '#21180F'; ctx.fillRect(W / 2 - tw / 2, 18, tw, 54);
  ctx.fillStyle = '#5e3e22'; ctx.fillRect(W / 2 - tw / 2 + 4, 22, tw - 8, 46);
  drawText('CAFE', W / 2, 28, 5, '#ffe3a8', 'center', '#21180F');
  drawCoinPanel(W - 264, 24);
  if (uiButton(ORDER_BTN.x, ORDER_BTN.y, ORDER_BTN.w, ORDER_BTN.h, 'DRINKS', GREEN_BTN)) { cafeUI.menu = true; cafeSay(cafeUI.barista, 'WHAT WOULD YOU LIKE?', 2.5); }
  if (cafeUI.msgT > 0) drawMsgBox(cafeUI.msg, 528, cafeUI.msgColor);
  else drawText(TOUCH.on ? 'TAP THE FLOOR TO WALK - TAP A BROWT TO SAY HI' : 'ARROWS = WALK   CLICK A BROWT = SAY HI   ENTER = DRINKS', 640, 530, 2, '#ffe3a8', 'center', '#000000');
  if (cafeUI.menu) drawDrinkMenu();
}
// sohvan tai tuolin klikkaus: oma browt kävelee lähimmälle vapaalle paikalle ja istuu
function seatButton(b, seats) {
  const me = cafeUI.me;
  if (cafeUI.menu || !mouseIn(b.x, b.y, b.w, b.h)) return;
  hoverAny = true;
  outline(b.x - 4, b.y - 4, b.w + 8, b.h + 8, 3, 'rgba(255,255,255,0.7)');
  if (!mouse.clicked) return;
  const free = seats.filter((i) => seatFree(i, me) && i !== me.seat);
  if (!free.length) { if (!seats.includes(me.seat)) cafeSay(me, 'NO ROOM!', 1.2); mouse.clicked = false; return; }
  mouse.clicked = false;
  if (me.sitting) standUp(me);
  const i = free.sort((a, c) => Math.abs(SEATS[a].x - me.x) - Math.abs(SEATS[c].x - me.x))[0];
  me.seat = i; me.target = SEATS[i].x;
}
// kattolamppu (lamp.png): päällä keltainen valo hehkuu, pois päältä näkyy vain lamppu
function drawCafeLamp() {
  const L = LAMP, s = L.s, x0 = Math.round(L.cx - 24.5 * s), img = IMG.lamp, on = cafeUI.lampOn;
  if (on) {
    const gy = L.y + 16 * s, r = 150 + Math.sin(time * 7) * 4;
    const g = ctx.createRadialGradient(L.cx, gy, 4, L.cx, gy, r);
    g.addColorStop(0, 'rgba(255,238,0,0.3)'); g.addColorStop(1, 'rgba(255,238,0,0)');
    ctx.fillStyle = g; ctx.fillRect(L.cx - r, gy - r, r * 2, r * 2);
  }
  if (imgOk(img)) {
    if (on) ctx.drawImage(img, x0, L.y, 48 * s, 48 * s);
    else ctx.drawImage(img, 0, 0, 48, 15, x0, L.y, 48 * s, 15 * s);   // ilman valonsäteitä (rivit 15-19)
  }
  const bx = L.cx - 32, bw = 64, by = L.y, bh = 20 * s;
  if (!cafeUI.menu && mouseIn(bx, by, bw, bh)) {
    hoverAny = true;
    if (mouse.clicked) { mouse.clicked = false; cafeUI.lampOn = !on; Sound.click(); }
  }
}
function drawDrinkMenu() {
  ctx.fillStyle = 'rgba(10,6,2,0.6)'; ctx.fillRect(0, 0, W, H);
  const pw = 700, ph = 400, px = (W - pw) / 2, py = 96;
  drawPanel(px, py, pw, ph, '#f6ead2', '#4a3018');
  drawText('DRINKS', W / 2, py + 22, 5, '#4a3018', 'center');
  if (uiButton(px + pw - 64, py + 14, 48, 48, 'X')) { cafeUI.menu = false; return; }
  const cw = 200, gap = 20, x0 = px + (pw - (3 * cw + 2 * gap)) / 2;
  DRINKS.forEach((d, i) => {
    const x = x0 + i * (cw + gap), y = py + 82;
    ctx.fillStyle = '#4a3018'; ctx.fillRect(x, y, cw, 270);
    ctx.fillStyle = '#fffaf0'; ctx.fillRect(x + 4, y + 4, cw - 8, 262);
    ctx.fillStyle = '#e9d9b8'; ctx.fillRect(x + 4, y + 4, cw - 8, 100);
    drawDrink(d.id, x + cw / 2, y + 96 + Math.round(Math.sin(time * 3 + i) * 3), 7);
    drawText(d.name, x + cw / 2, y + 118, textWidth(d.name, 3) <= cw - 16 ? 3 : 2, '#4a3018', 'center');
    const pr = String(d.price), tw = 30 + textWidth(pr, 4), tx = Math.round(x + cw / 2 - tw / 2);
    ctx.drawImage(ART.coin, tx, y + 150, 24, 24);
    drawText(pr, tx + 30, y + 152, 4, '#5B5834');
    drawText((i + 1) + '', x + 16, y + 12, 2, '#8a6a40');
    if (uiButton(x + 20, y + 196, cw - 40, 52, 'BUY', GREEN_BTN)) buyDrink(d);
  });
  drawText(TOUCH.on ? 'TAP X TO CLOSE' : '1 / 2 / 3 = BUY    ESC = CLOSE', W / 2, py + ph - 26, 2, '#8a6a40', 'center');
}
// kyltti lobbyssä: kahvilan kuva ja teksti CAFE
function drawCafeSign() {
  const b = CAFE_SIGN, hov = mouseIn(b.x, b.y, b.w, b.h);
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(b.x + 4, b.y + 6, b.w, b.h);
  ctx.fillStyle = '#4a3018'; ctx.fillRect(b.x, b.y, b.w, b.h);
  ctx.fillStyle = hov ? '#7a5434' : '#5e3e22'; ctx.fillRect(b.x + 4, b.y + 4, b.w - 8, b.h - 8);
  if (imgOk(IMG.cafe1)) ctx.drawImage(IMG.cafe1, b.x + 10, b.y + 10, 64, 64);
  ctx.fillStyle = '#4a3018'; ctx.fillRect(b.x + 8, b.y + 8, 68, 2); ctx.fillRect(b.x + 8, b.y + 74, 68, 2);
  drawText('CAFE', b.x + 148, b.y + 16, 5, '#ffe3a8', 'center', '#2a1a0c');
  drawDrink('coffee', b.x + 148, b.y + 78, 2);
  if (hov) {
    hoverAny = true;
    outline(b.x - 6, b.y - 6, b.w + 12, b.h + 12, 4, '#ffffff');
    if (mouse.clicked) { mouse.clicked = false; Sound.click(); setState('cafe'); }
  }
}

// ======================= KENTÄN VALINTA (GAME) =======================
function updateLevels() {
  if (wasPressed('Escape')) setState('lobby');
  else if (wasPressed('Digit1', 'Numpad1')) startLevel(0);
  else if (wasPressed('Digit2', 'Numpad2')) startLevel(1);
}
function drawLevelCard(i, x, y, w, h) {
  const LV = LEVELS[i], hard = LV.diff === 'HARD';
  const border = hard ? '#8a1c1c' : '#2f5d1f';
  drawPanel(x, y, w, h, hard ? '#ffece2' : '#eaf6da', border);
  // kuva kentästä
  const wx = x + 20, wy = y + 20, ww = w - 40, wh = 190, gy = wy + wh - 34;   // gy = ruohon pinta
  if (hard) {
    drawSunsetWindow(wx, wy, ww, wh);
    const step = Math.round(Math.abs(Math.sin(time * 7)) * 3);
    drawSprite(IMG.gecku, wx + 6, gy - 94 - step, 2, true);                       // gecku katsoo oikealle
    drawSprite(skinImg(save.skin, 'front'), wx + ww / 2 - 48, gy - 96 + SKINS[save.skin].drop.front * 2, 2);
    drawSprite(IMG.pombo, wx + ww - 100, gy - 88, 2, false);                      // pombo katsoo vasemmalle
    for (let k = 0; k < 7; k++) {   // kipinöitä pombon liekistä
      const life = (time * 0.9 + k / 7) % 1;
      ctx.fillStyle = k % 2 ? '#fff27a' : '#F24B21';
      ctx.fillRect(Math.round(wx + ww - 58 + Math.sin(k * 2.1 + time * 3) * 10), Math.round(gy - 84 - life * 60), 4, 4);
    }
    drawText('GECKU', wx + 54, wy + 12, 2, '#ffffff', 'center', '#3a3f8a');
    drawText('POMBO', wx + ww - 52, wy + 12, 2, '#ffffff', 'center', '#8a1c1c');
  } else {
    drawMeadow(wx, wy, ww, wh);
    ctx.drawImage(ART.spikes, wx + 24, gy - 48);
    ctx.drawImage(ART.spikes, wx + 72, gy - 48);
    drawSprite(skinImg(save.skin, 'front'), wx + ww / 2 - 48, gy - 96 + SKINS[save.skin].drop.front * 2 - Math.round(Math.abs(Math.sin(time * 3)) * 6), 2);
    drawFinish(wx + ww - 96, gy - 48);
  }
  // EASY / HARD -merkki kortin yläkulmassa
  const bw = textWidth(LV.diff, 2) + 24, bx = x + w - bw - 14, by = y - 14;
  ctx.fillStyle = border; ctx.fillRect(bx, by, bw, 32);
  ctx.fillStyle = hard ? '#e8483a' : '#6AD73C'; ctx.fillRect(bx + 3, by + 3, bw - 6, 26);
  drawText(LV.diff, bx + bw / 2, by + 9, 2, '#ffffff', 'center', border);
  // nimi, palkinto, paras aika ja PLAY
  drawText(LV.name, x + w / 2, y + 226, 4, border, 'center');
  const rw = 40 + textWidth('+' + LV.reward + ' COINS', 3), rx = Math.round(x + w / 2 - rw / 2);
  ctx.drawImage(ART.coin, rx, y + 264, 30, 30);
  drawText('+' + LV.reward + ' COINS', rx + 40, y + 269, 3, '#c98f0c', 'left');
  drawText('BEST ' + formatTime(save.bests[LV.id]), x + w / 2, y + 306, 2, '#5B5834', 'center');
  return uiButton(x + w / 2 - 110, y + 332, 220, 56, 'PLAY', hard ? RED_BTN : GREEN_BTN);
}
function drawLevels() {
  drawOutdoor();
  drawText('PARKOUR', W / 2, 26, 6, '#ffffff', 'center', '#2f4a1a');
  if (uiButton(24, 24, 170, 56, '< BACK')) { setState('lobby'); return; }
  drawCoinPanel(W - 264, 24);
  const w = 380, gap = 40, x0 = Math.round((W - (LEVELS.length * w + (LEVELS.length - 1) * gap)) / 2);
  for (let i = 0; i < LEVELS.length; i++) {
    if (drawLevelCard(i, x0 + i * (w + gap), 104, w, 404)) { startLevel(i); return; }
  }
  drawText('1 / 2 = PLAY      ESC = BACK', W / 2, 540, 2, '#ffffff', 'center', '#3b2a14');
}

// ======================= KAUPPA =======================
function shopMsg(m, color) { shopUI.msg = m; shopUI.msgT = 3.5; shopUI.color = color || '#5B5834'; }
// halvin browt, jota ei vielä omisteta (tai null)
function nextShopItem() {
  return SHOP_ITEMS.filter((id) => !save.owned[id]).sort((a, b) => SKINS[a].price - SKINS[b].price)[0] || null;
}
function updateShop(dt) {
  shopUI.msgT = Math.max(0, shopUI.msgT - dt);
  shopUI.shake = Math.max(0, shopUI.shake - dt);
  if (wasPressed('Escape')) setState('lobby');
}
function buySkin(id, cx) {
  const sk = SKINS[id];
  if (save.owned[id]) return;
  if (save.coins < sk.price) {
    Sound.error(); shopUI.shake = 0.35; shopUI.shakeId = id;
    shopMsg('YOU NEED ' + (sk.price - save.coins) + ' MORE COINS! PLAY PARKOUR.', '#b8302a');
    return;
  }
  save.coins -= sk.price;
  save.owned[id] = true;
  save.skin = id;
  writeSave();
  Sound.buy();
  shopMsg('YOU GOT ' + sk.name + '! IT IS NOW EQUIPPED.', sk.border);
  burst(uiParticles, cx, 230, sk.colors.concat(['#ffffff', '#ffd21f']), 70, 460, { up: 120, life: 1.4, g: 500 });
}
function drawWoodWall() {
  for (let x = 0, i = 0; x < W; x += 64, i++) {
    ctx.fillStyle = i % 2 ? '#d6b47a' : '#cfab6e'; ctx.fillRect(x, 0, 64, H);
    ctx.fillStyle = '#b28d55'; ctx.fillRect(x, 0, 4, H);
    ctx.fillStyle = '#c29e63'; ctx.fillRect(x + 20 + ((i * 13) % 24), 90 + ((i * 97) % 380), 10, 6);
  }
  ctx.fillStyle = '#8a5a2e'; ctx.fillRect(0, H - 28, W, 28);
  ctx.fillStyle = '#a0683a'; ctx.fillRect(0, H - 28, W, 5);
}
// angry browtin tulinen tausta
function drawFiery(x, y, w, h) {
  ctx.fillStyle = '#3a0b0b'; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#521210'; ctx.fillRect(x, y + h - 70, w, 70);
  ctx.fillStyle = '#6e1a10'; ctx.fillRect(x, y + h - 34, w, 34);
  for (let i = 0; i < w; i += 8) {
    const lh = 4 + Math.round((Math.sin(time * 3 + i * 0.15) + 1) * 3);
    ctx.fillStyle = '#ff5a1a'; ctx.fillRect(x + i, y + h - lh, Math.min(8, w - i), lh);
  }
  for (let i = 0; i < 26; i++) {
    const speed = 20 + (hash(i, 5) % 30);
    const ex = x + (hash(i, 31) % (w - 4));
    const ey = y + h - 4 - ((time * speed + (hash(i, 17) % h)) % (h - 4));
    const s = i % 5 === 0 ? 4 : 2;
    ctx.fillStyle = i % 3 === 0 ? '#ffd21f' : i % 3 === 1 ? '#ff7a1a' : '#FF1100';
    ctx.fillRect(Math.round(ex), Math.round(ey), s, s);
  }
}
// lumisade: n hiutaletta alueella (x, y, w, h)
function drawSnow(x, y, w, h, n, speed) {
  for (let i = 0; i < n; i++) {
    const sp = speed * (0.6 + (hash(i, 41) % 80) / 100);
    const fx = x + ((((hash(i, 43) % w) + Math.sin(time * 1.2 + i) * 8) % w) + w) % w;
    const fy = y + ((time * sp + (hash(i, 47) % h)) % h);
    const s = i % 4 === 0 ? 4 : 2;
    ctx.fillStyle = i % 5 === 0 ? '#d8ecff' : '#ffffff';
    ctx.fillRect(Math.round(fx), Math.round(fy), s, s);
  }
}
// christmas browtin talvinen tausta
function drawSnowy(x, y, w, h) {
  const bands = 8;
  for (let i = 0; i < bands; i++) {
    ctx.fillStyle = mix('#13224a', '#4a6aa8', i / (bands - 1));
    ctx.fillRect(x, y + Math.floor((i * (h - 34)) / bands), w, Math.ceil((h - 34) / bands) + 1);
  }
  ctx.fillStyle = '#e6eef9'; ctx.fillRect(x, y + h - 34, w, 34);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y + h - 34, w, 4);
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  drawSnow(x, y, w, h - 30, 26, 26);
  ctx.restore();
}
// exotic browtin trooppinen tausta: auringonlasku, meri, hiekka ja palmu
function drawTropic(x, y, w, h) {
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  const sky = h - 70, bands = 7;
  for (let i = 0; i < bands; i++) {
    ctx.fillStyle = mix('#ff6fa8', '#ffd36b', i / (bands - 1));
    ctx.fillRect(x, y + Math.floor((i * sky) / bands), w, Math.ceil(sky / bands) + 1);
  }
  const sx = x + Math.round(w * 0.3), sy = y + sky - 6;   // aurinko laskee mereen
  ctx.fillStyle = '#fff3a8'; ctx.fillRect(sx - 24, sy - 16, 48, 32); ctx.fillRect(sx - 16, sy - 24, 32, 48);
  ctx.fillStyle = '#1fa6b8'; ctx.fillRect(x, y + sky, w, 36);
  ctx.fillStyle = '#7fe3e8';
  for (let i = 0; i < 12; i++) {
    const wx = x + ((hash(i, 61) % w) + Math.floor(time * 10)) % w, wy = y + sky + 5 + (i % 3) * 10;
    ctx.fillRect(wx, wy, 10 + (i % 2) * 6, 2);
  }
  ctx.fillStyle = '#f2cf86'; ctx.fillRect(x, y + h - 34, w, 34);
  ctx.fillStyle = '#ffe3a8'; ctx.fillRect(x, y + h - 34, w, 4);
  // palmu oikeassa reunassa
  const px = x + w - 30, base = y + h - 30, sway = Math.sin(time * 1.5) * 2;
  for (let i = 0; i < 12; i++) {
    const bx = Math.round(px - i * i * 0.12 + sway * (i / 12));
    ctx.fillStyle = i % 2 ? '#8a5a2e' : '#a8743f'; ctx.fillRect(bx, base - i * 10 - 10, 10, 10);
  }
  const tx = Math.round(px - 17 + sway), ty = base - 128;
  ctx.fillStyle = '#2f9a3a';
  for (const [dx, dy] of [[-40, 6], [-26, -6], [16, -6], [30, 6]]) {
    ctx.fillRect(tx + 5 + Math.min(0, dx), ty + Math.min(0, dy) + 4, Math.abs(dx), 8);
    ctx.fillRect(tx + 5 + dx - (dx < 0 ? 0 : 8), ty + 4 + dy, 8, 12);
  }
  ctx.fillStyle = '#4fc04a'; ctx.fillRect(tx - 6, ty - 4, 30, 10);
  ctx.fillStyle = '#6b3f1f'; ctx.fillRect(tx + 2, ty + 8, 6, 6); ctx.fillRect(tx + 10, ty + 9, 6, 6);   // kookospähkinät
  ctx.restore();
}
// litwick browtin tausta: hämärä huone, kynttilöitä ja leijuvia violetteja liekkejä
function drawCandleRoom(x, y, w, h) {
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  const bands = 7, top = h - 34;
  for (let i = 0; i < bands; i++) {
    ctx.fillStyle = mix('#140a26', '#3b2160', i / (bands - 1));
    ctx.fillRect(x, y + Math.floor((i * top) / bands), w, Math.ceil(top / bands) + 1);
  }
  ctx.fillStyle = '#2a1a40'; ctx.fillRect(x, y + top, w, 34);
  ctx.fillStyle = '#4a3070'; ctx.fillRect(x, y + top, w, 4);
  for (let i = 0; i < 5; i++) {   // kynttilät reunoilla (keskellä seisoo browt)
    const cx = x + 14 + Math.round((i * (w - 28)) / 4);
    if (Math.abs(cx - (x + w / 2)) < 50) continue;
    const ch = 18 + (hash(i, 7) % 18), by = y + top + 6, f = Math.round(Math.sin(time * 9 + i * 2) * 1.5);
    ctx.globalAlpha = 0.18; ctx.fillStyle = '#c78bff';
    ctx.beginPath(); ctx.arc(cx, by - ch - 8, 24, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#e8e0f0'; ctx.fillRect(cx - 5, by - ch, 10, ch);
    ctx.fillStyle = '#c8bcd8'; ctx.fillRect(cx + 2, by - ch, 3, ch);
    ctx.fillStyle = '#A171DE'; ctx.fillRect(cx - 4, by - ch - 12 + f, 8, 10);
    ctx.fillStyle = '#DEA6EF'; ctx.fillRect(cx - 2, by - ch - 9 + f, 4, 6);
  }
  for (let i = 0; i < 16; i++) {   // leijuvat liekit
    const sp = 14 + (hash(i, 23) % 20);
    const fx = x + (hash(i, 29) % w) + Math.sin(time * 2 + i) * 4;
    const fy = y + top - ((time * sp + (hash(i, 31) % top)) % top);
    const s = i % 4 ? 2 : 4;
    ctx.fillStyle = i % 3 ? '#A171DE' : '#DEA6EF';
    ctx.fillRect(Math.round(fx), Math.round(fy), s, s);
  }
  ctx.restore();
}
// killer browtin tausta: pimeä metsä, täysikuu ja sumua
function drawNightWoods(x, y, w, h) {
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  const bands = 7, top = h - 34;
  for (let i = 0; i < bands; i++) {
    ctx.fillStyle = mix('#05070d', '#1d2638', i / (bands - 1));
    ctx.fillRect(x, y + Math.floor((i * top) / bands), w, Math.ceil(top / bands) + 1);
  }
  for (let i = 0; i < 14; i++) {   // tähdet
    ctx.fillStyle = (time * 2 + i) % 5 < 4 ? '#ffffff' : '#5a6a8a';
    ctx.fillRect(x + (hash(i, 41) % w), y + 6 + (hash(i, 43) % Math.max(1, Math.floor(top / 2))), 2, 2);
  }
  const mx = x + w - 34, my = y + 30;   // kuu
  ctx.globalAlpha = 0.15; ctx.fillStyle = '#fff6c8';
  ctx.beginPath(); ctx.arc(mx, my, 26, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1; ctx.fillStyle = '#f4efd2';
  ctx.beginPath(); ctx.arc(mx, my, 15, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#d8d1ad'; ctx.fillRect(mx - 6, my - 4, 4, 4); ctx.fillRect(mx + 4, my + 4, 5, 3);
  for (let i = 0; i < 6; i++) {   // kuolleet puut reunoilla
    const tx = x + 10 + Math.round((i * (w - 20)) / 5);
    if (Math.abs(tx - (x + w / 2)) < 50) continue;
    const th = 50 + (hash(i, 47) % 40), by = y + top;
    ctx.fillStyle = '#0b0e16';
    ctx.fillRect(tx - 4, by - th, 8, th);
    ctx.fillRect(tx - 16, by - th + 12, 14, 4); ctx.fillRect(tx - 16, by - th + 4, 4, 10);
    ctx.fillRect(tx + 2, by - th + 22, 14, 4); ctx.fillRect(tx + 12, by - th + 12, 4, 12);
  }
  ctx.fillStyle = '#121820'; ctx.fillRect(x, y + top, w, 34);
  ctx.fillStyle = '#26303f'; ctx.fillRect(x, y + top, w, 4);
  ctx.globalAlpha = 0.18; ctx.fillStyle = '#c8d4e8';   // sumu
  for (let i = 0; i < 5; i++) {
    const fx = x + ((hash(i, 53) % w) + time * (8 + i * 3)) % (w + 80) - 40;
    ctx.fillRect(Math.round(fx), y + top - 8 - (i % 2) * 6, 60, 8);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}
function drawSkinWindow(id, x, y, w, h) {
  const th = SKINS[id].theme;
  if (th === 'candle') drawCandleRoom(x, y, w, h);
  else if (th === 'night') drawNightWoods(x, y, w, h);
  else if (th === 'tropic') drawTropic(x, y, w, h);
  else if (th === 'cosmic') drawStarry(x, y, w, h);
  else if (th === 'fire') drawFiery(x, y, w, h);
  else if (th === 'snow') drawSnowy(x, y, w, h);
  else drawMeadow(x, y, w, h);
}
// browt pyörii ympäri: edestä, sivulta, takaa, toiselta sivulta
const TURNTABLE = [['front', false], ['side', false], ['back', false], ['side', true]];
function drawShopCard(id, x, y, w, h, phase, ns) {
  const sk = SKINS[id], owned = save.owned[id], eq = save.skin === id;
  if (shopUI.shake > 0 && shopUI.shakeId === id) x += Math.round(Math.sin(time * 70) * 8 * (shopUI.shake / 0.35));
  drawPanel(x, y, w, h, sk.fill, sk.border);
  drawSkinWindow(id, x + 20, y + 20, w - 40, 220);
  const v = TURNTABLE[Math.floor(time / 0.9 + phase) % 4];
  const sc = w - 40 >= 192 ? 4 : 3, sp = TILE * sc;   // browtin suurennos
  drawSprite(skinImg(id, v[0]), x + w / 2 - sp / 2, y + 224 - sp + sk.drop[v[0]] * sc + Math.round(Math.sin(time * 3 + phase) * 4), sc, v[1]);
  // ns = nimen koko (sama kaikissa korteissa)
  drawText(sk.name, x + w / 2, y + 256 + (4 - ns) * 4, ns, sk.text, 'center');
  const bw = Math.min(220, w - 24), bx = Math.round(x + w / 2 - bw / 2), by = y + 340;
  if (!owned) {
    const pw = 46 + textWidth(String(sk.price), 5), px = Math.round(x + w / 2 - pw / 2);
    ctx.drawImage(ART.coin, px, y + 296, 36, 36);
    drawText(String(sk.price), px + 46, y + 299, 5, '#5B5834');
    if (uiButton(bx, by, bw, 52, 'BUY', sk.btn)) buySkin(id, x + w / 2);
  } else {
    drawText('OWNED', x + w / 2, y + 302, 3, '#3f7a2a', 'center');
    if (eq) drawBadge(bx, by, bw, 52, 'EQUIPPED');
    else if (uiButton(bx, by, bw, 52, 'EQUIP', GREEN_BTN)) { save.skin = id; writeSave(); Sound.coin(); }
  }
}
function drawShop() {
  drawWoodWall();
  // kyltti
  ctx.fillStyle = '#6e4626'; ctx.fillRect(W / 2 - 110, 16, 220, 70);
  ctx.fillStyle = '#c08a52'; ctx.fillRect(W / 2 - 104, 22, 208, 58);
  ctx.fillStyle = '#d8a468'; ctx.fillRect(W / 2 - 104, 22, 208, 5);
  drawText('SHOP', W / 2, 30, 6, '#fff3c4', 'center', '#6e4626');
  if (uiButton(24, 24, 170, 56, '< BACK')) { setState('lobby'); return; }
  drawCoinPanel(W - 264, 24);
  // tuotekortit vierekkäin
  const n = SHOP_ITEMS.length, gap = n > 3 ? 16 : n > 2 ? 20 : 40, w = Math.min(360, Math.floor((W - 48 - (n - 1) * gap) / n)), x0 = Math.round((W - (SHOP_ITEMS.length * w + (SHOP_ITEMS.length - 1) * gap)) / 2);
  // nimien koko: suurin, johon jokaisen browtin nimi mahtuu
  const ns = [4, 3, 2].find((s) => SHOP_ITEMS.every((id) => textWidth(SKINS[id].name, s) <= w - 20)) || 2;
  SHOP_ITEMS.forEach((id, i) => drawShopCard(id, x0 + i * (w + gap), 104, w, 404, i * 2, ns));
  if (shopUI.msgT > 0) drawMsgBox(shopUI.msg, 524, shopUI.color);
  else if (nextShopItem()) drawMsgBox('PLAY PARKOUR TO GET COINS! (+' + LEVELS.map((lv) => lv.reward).join(' / +') + ')', 524, '#6e4626');
  else drawMsgBox('YOU OWN ALL THE BROWTS!', 524, '#3f7a2a');
}
function drawMsgBox(text, y, color) {
  const w = textWidth(String(text).toUpperCase(), 2) + 28;
  ctx.fillStyle = color; ctx.fillRect(Math.round(W / 2 - w / 2), y - 9, w, 32);
  ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(Math.round(W / 2 - w / 2), y - 9, w, 3);
  drawText(text, W / 2, y, 2, '#ffffff', 'center');
}

// ======================= SKINIT =======================
// pieni teksti keskelle; jos se ei mahdu leveyteen maxW, se jaetaan kahdelle riville
function drawWrapped(text, cx, y, maxW, color) {
  if (textWidth(text, 2) <= maxW) { drawText(text, cx, y, 2, color, 'center'); return; }
  const words = text.split(' ');
  let best = null;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' '), b = words.slice(i).join(' '), m = Math.max(textWidth(a, 2), textWidth(b, 2));
    if (!best || m < best.m) best = { a, b, m };
  }
  if (!best) { drawText(text, cx, y, 2, color, 'center'); return; }
  drawText(best.a, cx, y - 9, 2, color, 'center');
  drawText(best.b, cx, y + 9, 2, color, 'center');
}
function updateSkins() {
  if (wasPressed('Escape')) setState('lobby');
}
function drawSkins() {
  for (let y = 0; y < H; y += 48) for (let x = 0; x < W; x += 48) {
    ctx.fillStyle = (x + y) / 48 % 2 ? '#c4e3a2' : '#CEEAAF';
    ctx.fillRect(x, y, 48, 48);
  }
  drawText('SKINS', W / 2, 26, 6, '#78A448', 'center', '#58713C');
  if (uiButton(24, 24, 170, 56, '< BACK')) { setState('lobby'); return; }
  drawCoinPanel(W - 264, 24);
  // kortit vierekkäin (kapeammat, kun browteja on enemmän)
  const n = SKIN_ORDER.length, gap = n > 4 ? 10 : 14, w = Math.min(280, Math.floor((W - 32 - (n - 1) * gap) / n));
  const x0 = Math.round((W - (n * w + (n - 1) * gap)) / 2);
  const sc = Math.max(2, Math.min(4, Math.floor((w - 32) / TILE))), ss = TILE * sc;   // browtin suurennos korttiin (mahtuu ikkunaan)
  // nimet samankokoisina: koko nimi, jos se mahtuu kaikissa korteissa, muuten lyhyt nimi (COSMIC, ANGRY...)
  const fitsAll = (short, s) => SKIN_ORDER.every((id) => textWidth(short ? SKINS[id].short : SKINS[id].name, s) <= w - 14);
  const nameStyle = [{ short: false, s: 3 }, { short: false, s: 2 }, { short: true, s: 3 }, { short: true, s: 2 }]
    .find((o) => fitsAll(o.short, o.s)) || { short: true, s: 2 };
  for (let i = 0; i < n; i++) {
    const id = SKIN_ORDER[i], sk = SKINS[id];
    const x = x0 + i * (w + gap), y = 112, h = 400, sx = Math.round(x + w / 2 - ss / 2), sy = y + 220 - ss;
    const owned = save.owned[id], eq = save.skin === id;
    drawPanel(x, y, w, h, eq ? '#fbffe9' : '#eaf6da', eq ? '#2f5d1f' : '#58713C');
    drawSkinWindow(id, x + 16, y + 16, w - 32, 214);
    if (owned) drawSprite(skinImg(id, 'front'), sx, sy + sk.drop.front * sc + (eq ? Math.round(Math.sin(time * 3) * 4) : 0), sc);
    else {
      if (ART.silhouettes && ART.silhouettes[id]) ctx.drawImage(ART.silhouettes[id], sx, sy, ss, ss);
      ctx.drawImage(ART.lock, sx + ss / 2 - 21, sy + ss / 2 - 28, 42, 48);
    }
    const nm = nameStyle.short ? sk.short : sk.name, ns = nameStyle.s;
    drawText(nm, x + w / 2, y + 246 + (ns === 2 ? 4 : 0), ns, '#5B5834', 'center');
    const bx = x + 16, by = y + 318, bw = w - 32, bh = 52;
    const fit = (o, label) => Object.assign({}, o, { scale: textWidth(label, 3) <= bw - 16 ? 3 : 2 });   // kapeaan nappiin pienempi teksti
    if (owned && sk.power) drawWrapped(sk.power.text, x + w / 2, y + 284, w - 16, '#3f7a2a');   // skinin voima
    if (!owned) {
      if (sk.calendar) {   // christmas browt saadaan joulukalenterista
        drawWrapped('CALENDAR DOOR ' + ADVENT.prizeDay, x + w / 2, y + 284, w - 16, sk.text);
        if (uiButton(bx, by, bw, bh, 'CALENDAR', fit(sk.btn, 'CALENDAR'))) { setState('calendar'); return; }
      } else {
        drawWrapped('SHOP: ' + sk.price + ' COINS', x + w / 2, y + 284, w - 16, sk.text);
        if (uiButton(bx, by, bw, bh, 'SHOP', fit(sk.btn, 'SHOP'))) { setState('shop'); return; }
      }
    } else if (eq) drawBadge(bx, by, bw, bh, 'EQUIPPED');
    else if (uiButton(bx, by, bw, bh, 'EQUIP', fit(GREEN_BTN, 'EQUIP'))) {
      save.skin = id; writeSave(); Sound.coin();
      burst(uiParticles, x + w / 2, y + 130, sk.colors, 30, 300, { up: 100, life: 0.9, g: 500 });
    }
  }
}

// ======================= JOULUKALENTERI =======================
// Luukku N aukeaa joulukuun N. päivänä (tietokoneen kellon mukaan). Joka luukusta saa 50 kolikkoa
// ja luukusta 24 lisäksi CHRISTMAS BROWTin. Väliin jääneet luukut voi avata myöhemmin joulukuussa.
// Seuraavana jouluna kalenteri alkaa alusta (kolikot ja skini säilyvät).
function calendarDate() { return new Date(); }
function adventInfo() {
  const d = calendarDate();
  const dec = d.getMonth() === 11;   // 11 = joulukuu
  return { year: d.getFullYear(), dec, day: dec ? d.getDate() : 0 };
}
function syncAdvent() {
  const a = adventInfo();
  if (a.dec && save.advent.year !== a.year) { save.advent = { year: a.year, opened: [] }; writeSave(); }
  return a;
}
const doorOpened = (n) => save.advent.opened.includes(n);
const doorReady = (n, a) => a.dec && save.advent.year === a.year && n <= a.day && !doorOpened(n);
function readyDoors(a) {
  const list = [];
  for (let n = 1; n <= ADVENT.days; n++) if (doorReady(n, a)) list.push(n);
  return list;
}

const CAL = { x: 112, y: 92, w: 800, h: 412, dw: 116, dh: 82, gap: 12 };   // kalenteritaulu ja luukkujen koko
function doorRect(n) {
  const i = n - 1, gw = 6 * CAL.dw + 5 * CAL.gap, gh = 4 * CAL.dh + 3 * CAL.gap;
  return { x: CAL.x + Math.round((CAL.w - gw) / 2) + (i % 6) * (CAL.dw + CAL.gap),
    y: CAL.y + CAL.h - gh - 12 + Math.floor(i / 6) * (CAL.dh + CAL.gap), w: CAL.dw, h: CAL.dh };
}
const DOOR_COLORS = [
  { fill: '#d8483a', dark: '#7a1a14', light: '#f07a6a' },   // punainen
  { fill: '#3f9a4a', dark: '#1d5226', light: '#6cc070' },   // vihreä
  { fill: '#4a78d0', dark: '#22407a', light: '#7aa2ea' },   // sininen
  { fill: '#e0a82a', dark: '#7a5410', light: '#f5cf6a' },   // kulta
];
const DOOR_PRIZE = { fill: '#c0302a', dark: '#5a0e0e', light: '#e8584a' };   // luukku 24
function doorColor(n) {
  if (n === ADVENT.prizeDay) return DOOR_PRIZE;
  const i = n - 1;
  return DOOR_COLORS[((i % 6) + Math.floor(i / 6) * 2) % 4];
}

const calUI = { msg: '', msgT: 0, color: '#2f6a3a', anim: {}, pops: [], shakeN: 0, shakeT: 0, prize: false, prizeT: 0, prizeDelay: 0 };
function resetCalendarUI() {
  Object.assign(calUI, { msg: '', msgT: 0, anim: {}, pops: [], shakeT: 0, prize: false, prizeT: 0, prizeDelay: 0 });
}
function calMsg(m, color) { calUI.msg = m; calUI.msgT = 3; calUI.color = color; }

function openDoor(n) {
  const a = syncAdvent();
  if (!doorReady(n, a)) return false;
  save.advent.opened.push(n);
  save.advent.opened.sort((p, q) => p - q);
  save.coins += ADVENT.coins;   // +50 kolikkoa!
  const prize = n === ADVENT.prizeDay && !save.owned[ADVENT.prize];
  if (prize) { save.owned[ADVENT.prize] = true; save.skin = ADVENT.prize; }   // christmas browt!
  writeSave();
  const r = doorRect(n);
  calUI.anim[n] = 0;
  calUI.pops.push({ x: r.x + r.w / 2, y: r.y - 10, text: '+' + ADVENT.coins, t: 1.3 });
  burst(uiParticles, r.x + r.w / 2, r.y + r.h / 2, ['#ffd21f', '#fff3a0', '#ffffff', '#e0a810'], 26, 320, { up: 150, life: 0.9, g: 700 });
  Sound.door();
  calMsg('DOOR ' + n + ': +' + ADVENT.coins + ' COINS!', '#2f6a3a');
  if (prize) calUI.prizeDelay = 0.7;
  return true;
}
function clickDoor(n) {
  const a = syncAdvent();
  if (doorReady(n, a)) { openDoor(n); return; }
  if (doorOpened(n)) { Sound.click(); calMsg('DOOR ' + n + ' IS ALREADY OPEN.', '#6e4626'); return; }
  Sound.error();
  calUI.shakeN = n; calUI.shakeT = 0.35;
  calMsg(a.dec ? 'DOOR ' + n + ' OPENS ON DECEMBER ' + n + '!' : 'THE CALENDAR OPENS ON DECEMBER 1!', '#b8302a');
}
function showPrize() {
  calUI.prize = true; calUI.prizeT = 0;
  Sound.jingle();
  burst(uiParticles, W / 2, 200, SKINS[ADVENT.prize].colors.concat(['#ffd21f']), 90, 520, { up: 140, life: 1.6, g: 500 });
}
function updateCalendar(dt) {
  syncAdvent();
  calUI.msgT = Math.max(0, calUI.msgT - dt);
  calUI.shakeT = Math.max(0, calUI.shakeT - dt);
  for (const k in calUI.anim) calUI.anim[k] += dt;
  for (const q of calUI.pops) { q.t -= dt; q.y -= 45 * dt; }
  calUI.pops = calUI.pops.filter((q) => q.t > 0);
  if (calUI.prizeDelay > 0) {   // luukku 24 aukeaa ensin, sitten tulee palkinto
    calUI.prizeDelay -= dt;
    if (calUI.prizeDelay <= 0) { calUI.prizeDelay = 0; showPrize(); }
    return;
  }
  if (calUI.prize) {
    calUI.prizeT += dt;
    if (calUI.prizeT > 0.4 && wasPressed('Enter', 'Escape', 'Space')) { calUI.prize = false; Sound.click(); }
    return;
  }
  if (wasPressed('Escape')) setState('lobby');
  else if (wasPressed('Enter', 'Space')) {   // näppäimellä aukeaa seuraava luukku
    const next = readyDoors(adventInfo())[0];
    if (next) openDoor(next);
  }
}
function calendarHint(a) {
  if (!a.dec) return ['THE CALENDAR OPENS ON DECEMBER 1!', '#3a5a92'];
  if (readyDoors(a).length > 0) {
    if (!save.owned[ADVENT.prize] && Math.floor(time / 3) % 2) return ['DOOR ' + ADVENT.prizeDay + ' = ' + SKINS[ADVENT.prize].name + '!', '#b8302a'];
    return ['CLICK A SHINING DOOR! +' + ADVENT.coins + ' COINS', '#2f6a3a'];
  }
  if (save.advent.opened.length >= ADVENT.days) return ['YOU OPENED ALL THE DOORS! MERRY CHRISTMAS!', '#b8302a'];
  return ['COME BACK TOMORROW FOR DOOR ' + (a.day + 1) + '!', '#6e4626'];
}

// ---------- joulukalenterin piirtäminen ----------
function drawWinter() {
  ctx.drawImage(ART.skyNight, 0, 0);
  for (let i = 0; i < 40; i++) {   // tähdet tuikkivat
    if (Math.sin(time * 2 + i * 1.3) < -0.5) continue;
    ctx.fillStyle = i % 4 === 0 ? '#fff27a' : '#ffffff';
    ctx.fillRect(hash(i, 71) % W, hash(i, 73) % 240, 2, 2);
  }
  ctx.drawImage(ART.moon, 932, 100);
  drawStrip(ART.hillsSnowFar, 120, 236);
  drawStrip(ART.hillsSnowNear, 420, 306);
  ctx.fillStyle = '#e6eef9'; ctx.fillRect(0, 500, W, H - 500);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 500, W, 4);
  ctx.drawImage(ART.treeXmas, 8, 330);
  ctx.drawImage(ART.treePine, W - 104, 330);
  drawSnow(0, 0, W, H, 70, 34);
}
function drawAdventBoard() {
  const { x, y, w, h } = CAL;
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(x + 8, y + 10, w, h);
  ctx.fillStyle = '#4a2f1b'; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#9a6234'; ctx.fillRect(x + 8, y + 8, w - 16, h - 16);
  ctx.fillStyle = '#87552d';
  for (let yy = y + 40; yy < y + h - 16; yy += 34) ctx.fillRect(x + 8, yy, w - 16, 3);   // lautojen saumat
  ctx.fillStyle = '#ffffff';   // lunta katolla
  ctx.fillRect(x - 6, y - 6, w + 12, 12);
  for (let i = 0; i < w + 12; i += 16) { const hh = 2 + (hash(i, 9) % 4) * 2; ctx.fillRect(x - 6 + i, y - 6 - hh, 16, hh); }
  ctx.fillStyle = '#d6e2f0'; ctx.fillRect(x - 6, y + 4, w + 12, 2);
  drawLightString(x + 8, x + w - 8, y + 12);   // jouluvalot
}
// jouluvalot: johto roikkuu x0..x1 korkeudella y ja lamput vilkkuvat
function drawLightString(x0, x1, y) {
  const ON = ['#ff5a4a', '#ffe14a', '#5ae86a', '#5ab4ff'], OFF = ['#7a2a22', '#7a6a22', '#2a6a32', '#2a4a7a'];
  const sag = (xx) => Math.round(Math.sin(((xx - x0) / 100) * Math.PI) ** 2 * 6);
  ctx.fillStyle = '#1d3a20';
  for (let xx = x0; xx < x1; xx += 4) ctx.fillRect(xx, y + sag(xx), 4, 2);
  for (let i = 0, xx = x0 + 12; xx < x1 - 4; i++, xx += 26) {
    const yy = y + 1 + sag(xx), on = (i + Math.floor(time * 2)) % 3 !== 0, k = i % 4;
    if (on) { ctx.fillStyle = ON[k] + '55'; ctx.fillRect(xx - 5, yy, 16, 14); }
    ctx.fillStyle = '#2a2a2a'; ctx.fillRect(xx + 1, yy, 4, 3);
    ctx.fillStyle = on ? ON[k] : OFF[k]; ctx.fillRect(xx, yy + 3, 6, 7);
    if (on) { ctx.fillStyle = '#ffffff'; ctx.fillRect(xx + 1, yy + 4, 2, 2); }
  }
}
// lumikerros (maa, katot) x..x+w korkeudella y
function drawSnowCap(x, y, w, seed) {
  ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, w, 6);
  for (let i = 0; i < w; i += 12) { const hh = (hash(i, seed) % 3) * 2; ctx.fillRect(x + i, y - hh, Math.min(12, w - i), hh); }
  ctx.fillStyle = '#d6e2f0'; ctx.fillRect(x, y + 6, w, 2);
}
function drawStar(cx, cy) {   // pieni kultainen tähti
  ctx.fillStyle = '#ffd21f';
  ctx.fillRect(cx - 1, cy - 5, 2, 10); ctx.fillRect(cx - 5, cy - 1, 10, 2); ctx.fillRect(cx - 3, cy - 3, 6, 6);
  ctx.fillStyle = '#fff6c0'; ctx.fillRect(cx - 1, cy - 1, 2, 2);
}
function drawDoorSnow(n, x, y, w) {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x + 2, y - 3, w - 4, 5);
  const a = 8 + (hash(n, 3) % 30), b = 52 + (hash(n, 5) % 30);
  ctx.fillRect(x + a, y - 6, 20, 3); ctx.fillRect(x + b, y - 5, 26, 2);
}
function drawDoorFront(n, x, y, w, h, c, lit) {
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(x + 4, y + 5, w, h);
  ctx.fillStyle = c.dark; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = lit ? c.light : c.fill; ctx.fillRect(x + 4, y + 4, w - 8, h - 8);
  ctx.fillStyle = 'rgba(255,255,255,0.3)'; ctx.fillRect(x + 4, y + 4, w - 8, 4);
  outline(x + 10, y + 12, w - 20, h - 22, 2, 'rgba(0,0,0,0.16)');
  if (n === ADVENT.prizeDay) {   // luukku 24 on kuin lahjapaketti
    outline(x + 4, y + 4, w - 8, h - 8, 4, '#ffd21f');
    drawStar(x + 18, y + 20); drawStar(x + w - 18, y + 20);
  }
  ctx.fillStyle = '#ffd21f'; ctx.fillRect(x + w - 18, y + Math.round(h / 2) - 3, 6, 6);   // nuppi
  ctx.fillStyle = '#a8740a'; ctx.fillRect(x + w - 14, y + Math.round(h / 2) + 1, 2, 2);
  drawText(String(n), x + w / 2 - 4, y + Math.round((h - 28) / 2), 4, '#ffffff', 'center', c.dark);
  drawDoorSnow(n, x, y, w);
}
// avattu luukku: t = 0..1 kuinka pitkällä aukeaminen on
function drawDoorInside(n, x, y, w, h, c, t) {
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(x + 4, y + 5, w, h);
  ctx.fillStyle = c.dark; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#2a1a10'; ctx.fillRect(x + 4, y + 4, w - 8, h - 8);
  ctx.fillStyle = '#3d2818'; ctx.fillRect(x + 4, y + h - 16, w - 8, 12);
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(x + 4, y + 4, w - 8, 6);
  const leaf = Math.round(w - (w - 16) * (1 - Math.pow(1 - t, 3)));   // ovi kääntyy auki vasemmalle
  const cx = x + 8 + w / 2;
  if (t > 0.35) {
    ctx.globalAlpha = Math.min(1, (t - 0.35) / 0.35);
    if (n === ADVENT.prizeDay) {
      drawSprite(skinImg(ADVENT.prize, 'front'), Math.round(cx - 24), y + 6 + SKINS[ADVENT.prize].drop.front, 1);
      drawText('+' + ADVENT.coins, cx, y + h - 26, 2, '#ffd21f', 'center', '#000000');
    } else {
      drawText(String(n), x + w - 10, y + 10, 2, 'rgba(255,255,255,0.35)', 'right');
      ctx.drawImage(ART.coin, Math.round(cx - 14), y + 12, 28, 28);
      drawText('+' + ADVENT.coins, cx, y + 46, 3, '#ffd21f', 'center', '#5a3a10');
    }
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = c.dark; ctx.fillRect(x, y, leaf, h);
  ctx.fillStyle = c.fill; ctx.fillRect(x + 3, y + 3, Math.max(2, leaf - 6), h - 6);
  ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(x + 3, y + 3, Math.max(2, leaf - 6), 3);
  if (leaf > w * 0.55) drawText(String(n), x + leaf / 2 - 4, y + Math.round((h - 28) / 2), 4, '#ffffff', 'center', c.dark);
  drawDoorSnow(n, x, y, w);
}
function drawAdventDoor(n, a) {
  const r = doorRect(n), c = doorColor(n);
  let x = r.x, y = r.y;
  const opened = doorOpened(n), ready = !opened && doorReady(n, a);
  const hov = mouseIn(r.x, r.y, r.w, r.h);
  if (hov) hoverAny = true;
  if (calUI.shakeT > 0 && calUI.shakeN === n) x += Math.round(Math.sin(time * 70) * 7 * (calUI.shakeT / 0.35));
  if (opened) {
    const t = calUI.anim[n] === undefined ? 1 : Math.min(1, calUI.anim[n] / 0.45);
    drawDoorInside(n, x, y, r.w, r.h, c, t);
  } else {
    if (ready) {   // tämän luukun voi avata: se hyppii ja hehkuu
      y -= Math.round(Math.abs(Math.sin(time * 4 + n)) * 3);
      const k = 0.45 + 0.4 * Math.sin(time * 6 + n);
      outline(x - 6, y - 10, r.w + 12, r.h + 16, 4, 'rgba(255,236,120,' + k.toFixed(2) + ')');
    }
    drawDoorFront(n, x, y, r.w, r.h, c, hov && ready);
    if (!ready) {   // lukossa: päivä ei ole vielä tullut
      ctx.fillStyle = 'rgba(12,18,44,0.42)'; ctx.fillRect(x, y - 6, r.w, r.h + 6);
      ctx.drawImage(ART.lock, x + r.w - 24, y + r.h - 26);
    }
  }
  if (hov && mouse.clicked) { mouse.clicked = false; clickDoor(n); }
}
function drawPrize() {
  const sk = SKINS[ADVENT.prize], a = Math.min(1, calUI.prizeT * 4);
  ctx.fillStyle = 'rgba(8,14,34,' + (0.62 * a).toFixed(3) + ')'; ctx.fillRect(0, 0, W, H);
  const pw = 560, ph = 430, px = (W - pw) / 2, py = Math.round((H - ph) / 2 + (1 - a) * 40);
  drawPanel(px, py, pw, ph, sk.fill, sk.border);
  drawText('MERRY CHRISTMAS!', W / 2, py + 24, 5, '#b8302a', 'center');
  drawSkinWindow(ADVENT.prize, W / 2 - 130, py + 72, 260, 210);
  const v = TURNTABLE[Math.floor(time / 0.9) % 4];
  drawSprite(skinImg(ADVENT.prize, v[0]), W / 2 - 96, py + 82 + sk.drop[v[0]] * 4 + Math.round(Math.sin(time * 3) * 4), 4, v[1]);
  drawText('YOU GOT ' + sk.name + '!', W / 2, py + 296, 3, sk.border, 'center');
  drawText('IT IS NOW EQUIPPED.', W / 2, py + 332, 2, '#5B5834', 'center');
  if (uiButton(W / 2 - 110, py + ph - 82, 220, 56, 'OK!', GREEN_BTN)) calUI.prize = false;
}
function drawCalendar() {
  const a = adventInfo();
  const mx = mouse.x, my = mouse.y;
  if (calUI.prize || calUI.prizeDelay > 0) { mouse.x = -1; mouse.y = -1; }   // tausta ei reagoi palkinnon aikana
  drawWinter();
  drawText('CHRISTMAS CALENDAR', W / 2, 18, 4, '#ffffff', 'center', '#8a1c1c');
  drawText(a.dec ? 'TODAY: DECEMBER ' + a.day : 'COME BACK IN DECEMBER!', W / 2, 56, 2, '#fff27a', 'center', '#14204a');
  drawAdventBoard();
  for (let n = 1; n <= ADVENT.days; n++) drawAdventDoor(n, a);
  for (const q of calUI.pops) {
    ctx.globalAlpha = Math.min(1, q.t * 2);
    drawText(q.text, q.x, q.y, 4, '#ffd21f', 'center', '#5a3a10');
  }
  ctx.globalAlpha = 1;
  drawCoinPanel(W - 264, 24);
  const hint = calUI.msgT > 0 ? [calUI.msg, calUI.color] : calendarHint(a);
  drawMsgBox(hint[0], 528, hint[1]);
  const back = uiButton(24, 24, 170, 56, '< BACK');
  mouse.x = mx; mouse.y = my;
  if (back) { setState('lobby'); return; }
  if (calUI.prize) drawPrize();
}

// ======================= LATAUS + PÄÄSILMUKKA =======================
function drawLoading() {
  ctx.fillStyle = '#22331a'; ctx.fillRect(0, 0, W, H);
  drawText('BROWT SIMULATOR', W / 2, 220, 6, '#EDE47D', 'center', '#000000');
  drawText('LOADING...', W / 2, 320, 3, '#ffffff', 'center');
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now; time += dt;
  hoverAny = false;
  ctx.imageSmoothingEnabled = false;
  shownCoins += (save.coins - shownCoins) * Math.min(1, dt * 6);
  if (Math.abs(save.coins - shownCoins) < 0.5) shownCoins = save.coins;

  muteButtonClick();
  if (state === 'lobby') updateLobby(dt);
  else if (state === 'levels') updateLevels(dt);
  else if (state === 'play') updatePlay(dt);
  else if (state === 'shop') updateShop(dt);
  else if (state === 'skins') updateSkins(dt);
  else if (state === 'calendar') updateCalendar(dt);
  else if (state === 'cafe') updateCafe(dt);

  if (state === 'loading') drawLoading();
  else if (state === 'lobby') drawLobby();
  else if (state === 'levels') drawLevels();
  else if (state === 'play') drawPlay();
  else if (state === 'shop') drawShop();
  else if (state === 'skins') drawSkins();
  else if (state === 'calendar') drawCalendar();
  else if (state === 'cafe') drawCafe();

  updateParticles(uiParticles, dt);
  drawParticles(uiParticles, 0, 0);
  drawMuteButton();
  if (fade > 0) {
    ctx.fillStyle = 'rgba(20,32,14,' + fade.toFixed(3) + ')';
    ctx.fillRect(0, 0, W, H);
    fade = Math.max(0, fade - dt * 4);
  }
  if (TOUCH.on && window.innerHeight > window.innerWidth * 1.05) {   // puhelin pystyssä: pyydetään kääntämään
    ctx.fillStyle = 'rgba(20,32,14,0.85)'; ctx.fillRect(0, H / 2 - 60, W, 120);
    drawText('TURN YOUR PHONE SIDEWAYS!', W / 2, H / 2 - 18, 5, '#fff27a', 'center', '#2f4a1a');
  }
  canvas.style.cursor = hoverAny ? 'pointer' : 'default';
  mouse.clicked = false;
  if (mouse.touchUp && !mouse.down) { mouse.x = -1; mouse.y = -1; mouse.touchUp = false; }
  for (const k in pressed) delete pressed[k];
  requestAnimationFrame(frame);
}

loadImages(() => {
  // christmas browt: omat kuvat, jos ne ovat kansiossa, muuten browt + joulupipo
  for (const v of ['front', 'side', 'back']) if (!imgOk(IMG[SKINS.christmas[v]])) IMG[SKINS.christmas[v]] = makeChristmasBrowt(v);
  ART.silhouettes = {};
  for (const id of SKIN_ORDER) if (id !== 'browt') ART.silhouettes[id] = makeSilhouette(skinImg(id, 'front'), '#2a2140');
  ART.pomboFlash = makeSilhouette(IMG.pombo, '#ffffff');
  setState('lobby');
});
requestAnimationFrame(frame);

// testausta varten (konsolissa): browt.save, browt.state ...
window.browt = {
  get save() { return save; },
  get state() { return state; },
  get play() { return P; },
  levels: LEVELS,
  startLevel, setState,
  resetSave() { save = defaultSave(); writeSave(); shownCoins = 0; },
};
