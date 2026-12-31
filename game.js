/* ============================================================
   КИРПИЧ, КОТОРЫЙ НАУЧИЛСЯ ЛЕТАТЬ
   Аркада в духе Flappy Bird. Чистый Canvas 2D + Web Audio,
   без библиотек и внешних ассетов.
   ============================================================ */
(() => {
  'use strict';

  /* ---------- Константы мира (логический холст 480 × 720) ---------- */
  const TAU = Math.PI * 2;
  const W = 480;
  // Высота мира адаптируется к вытянутым экранам телефонов: на десктопе
  // это классические 480×720, на высоком смартфоне — до 480×1120.
  let H = 720;
  let GROUND_Y = 640;
  // Размер именно видимой области: если Safari/Chrome из-за временного overflow
  // расширил layout viewport, visualViewport всё равно возвращает ширину экрана.
  function viewportSize() {
    const iw = Math.max(1, window.innerWidth || W);
    const ih = Math.max(1, window.innerHeight || H);
    const vv = window.visualViewport;
    return {
      vw: Math.max(1, Math.min(iw, vv && vv.width ? vv.width : iw)),
      vh: Math.max(1, Math.min(ih, vv && vv.height ? vv.height : ih))
    };
  }
  (() => {
    const { vw, vh } = viewportSize();
    if (vh > vw * 1.2) {
      let h = Math.round(W * vh / vw);
      if (h < 720) h = 720;
      if (h > 1120) h = 1120;
      H = h;
      GROUND_Y = H - 80;
    }
  })();

  const PLAYER_X = 132;
  const START_Y = Math.round(H * 0.46);
  const HIT_HW = 22;          // половина ширины хитбокса кирпича
  const HIT_HH = 12;          // половина высоты хитбокса

  const GRAVITY = 1650;
  const FLAP_V = -455;
  const MAX_FALL = 760;
  const CEIL_Y = 27;

  const OB_W = 84;
  const TOP_MARGIN = 52;
  const BOTTOM_MARGIN = 62;

  const BASE_GAP = 204;
  const MIN_GAP = 164;
  const GAP_SHRINK = 2.0;

  const SPEED_START = 172;
  const SPEED_MAX = 268;
  const SPEED_STEP = 3.2;
  const TEMPO = 1.62;         // секунд между препятствиями
  const MAX_SHIFT = 155;      // на сколько может сместиться «коридор» за шаг

  const PIGEON_EXTRA = 120;  // запас, чтобы кирпич делал полноценный взмах над голубем
  const PIGEON_BAND = 33;
  const PIGEON_R = 18;
  const LAUNDRY_EXTRA = 56;
  const LAUNDRY_DROP = 70;   // насколько бельё свисает от кромки дома вниз
  const ROPE_INSET = 6;
  const ROPE_Y0 = 2;          // верёвка привязана прямо к нижней кромке карниза
  const ROPE_SAG = 24;

  const STEP = 1 / 120;
  const INK = '#2e2a4a';
  const CRACK_AT = [5, 10, 16, 23, 31];
  const STORE_BEST = 'brick-flight-best-v1';
  const STORE_MUTED = 'brick-flight-muted-v1';
  const STORE_SKIN = 'brick-flight-skin-v1';
  const STORE_STATS = 'brick-flight-stats-v1';
  const STORE_ACH = 'brick-flight-unlocked-v1';
  const STORE_COINS = 'brick-flight-coins-v1';
  const STORE_INVENTORY = 'brick-flight-inventory-v1';
  const STORE_ACCESSORY = 'brick-flight-accessory-v1';
  const STORE_TRAIL = 'brick-flight-trail-v1';
  const STORE_DAILY = 'brick-flight-daily-v1';
  const REDUCE = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  /* ---------- DOM ---------- */
  const stage = document.getElementById('stage');
  const gameEl = document.getElementById('game');
  const ctx = gameEl.getContext('2d');
  const uiEl = document.getElementById('ui');
  const startEl = document.getElementById('screenStart');
  const overEl = document.getElementById('screenOver');
  const pauseEl = document.getElementById('screenPause');
  const btnStart = document.getElementById('btnStart');
  const btnRetry = document.getElementById('btnRetry');
  const btnResume = document.getElementById('btnResume');
  const btnMute = document.getElementById('btnMute');
  const btnPause = document.getElementById('btnPause');
  const btnOverMenu = document.getElementById('btnMenu');
  const btnPauseMenu = document.getElementById('btnPauseMenu');
  const soundTipEl = document.getElementById('soundTip');
  const gameAnnounceEl = document.getElementById('gameAnnounce');
  const gameAlertEl = document.getElementById('gameAlert');
  const privacyLine = document.getElementById('privacyLine');
  const privacyText = document.getElementById('privacyText');
  const btnAnalytics = document.getElementById('btnAnalytics');
  const btnPrivacy = document.getElementById('btnPrivacy');
  const privacyEl = document.getElementById('screenPrivacy');
  const btnPrivacyClose = document.getElementById('btnPrivacyClose');
  const btnPrivacyDone = document.getElementById('btnPrivacyDone');
  const bestStartEl = document.getElementById('bestStart');
  const finalScoreEl = document.getElementById('finalScore');
  const finalBestEl = document.getElementById('finalBest');
  const rankEl = document.getElementById('rankPill');
  const newRecordEl = document.getElementById('newRecord');
  const deathCauseEl = document.getElementById('deathCause');
  const medalsEl = document.getElementById('medals');
  const medalEls = Array.from(document.querySelectorAll('.medal'));
  const overUnlockEl = document.getElementById('overUnlock');
  const overAchEl = document.getElementById('overAch');
  const overAchListEl = document.getElementById('overAchList');
  const btnWardrobe = document.getElementById('btnWardrobe');
  const btnAwards = document.getElementById('btnAwards');
  const menuCoinsEl = document.getElementById('menuCoins');
  const coinBalanceEl = document.getElementById('coinBalance');
  const skinCountEl = document.getElementById('skinCount');
  const accessoryCountEl = document.getElementById('accessoryCount');
  const trailCountEl = document.getElementById('trailCount');
  const shopTabsEl = document.querySelector('.shop-tabs');
  const coinRewardEl = document.getElementById('coinReward');
  const coinRewardTotalEl = document.getElementById('coinRewardTotal');
  const coinRewardPartsEl = document.getElementById('coinRewardParts');
  const awardsCountEl = document.getElementById('awardsCount');
  const wardrobeSwatchEl = document.getElementById('wardrobeSwatch');
  const wardrobeEl = document.getElementById('screenWardrobe');
  const awardsEl = document.getElementById('screenAwards');
  const btnWardrobeClose = document.getElementById('btnWardrobeClose');
  const btnWardrobeDone = document.getElementById('btnWardrobeDone');
  const btnAwardsClose = document.getElementById('btnAwardsClose');
  const btnAwardsDone = document.getElementById('btnAwardsDone');
  const wardrobeHintEl = document.getElementById('wardrobeHint');
  const skinGridEl = document.getElementById('skinGrid');
  const statsGridEl = document.getElementById('statsGrid');
  const achListEl = document.getElementById('achList');

  /* ---------- Утилиты ---------- */
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function rrPath(c, x, y, w, h, r) {
    r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    c.beginPath();
    c.moveTo(x + r, y);
    c.lineTo(x + w - r, y);
    c.quadraticCurveTo(x + w, y, x + w, y + r);
    c.lineTo(x + w, y + h - r);
    c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    c.lineTo(x + r, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - r);
    c.lineTo(x, y + r);
    c.quadraticCurveTo(x, y, x + r, y);
    c.closePath();
  }

  function readStore(key) {
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }
  function writeStore(key, value) {
    try { window.localStorage.setItem(key, value); } catch (e) { /* приватный режим — не беда */ }
  }

  const storedBest = parseInt(readStore(STORE_BEST), 10);
  let best = Number.isFinite(storedBest) && storedBest > 0 ? storedBest : 0;

  /* ---------- Облики кирпича, достижения и прогресс ---------- */
  const SKINS = [
    {
      id: 'classic', name: 'Красный классик', unlock: 0,
      top: '#EE8E70', mid: '#D96A50', low: '#BC4D38',
      rim: 'rgba(255,232,208,0.33)', shade: 'rgba(111,32,28,0.25)',
      speckRgb: '99,30,28', speckLight: 'rgba(255,228,198,0.3)',
      rope: '#F4D28D', ropeDash: 'rgba(150,102,55,0.8)', strapDash: 'rgba(150,102,55,0.78)',
      crack: 'rgba(86,26,27,0.86)', crackGlow: '',
      cheek: 'rgba(255,172,150,0.4)',
      crumbs: ['#EE8E70', '#D96A50', '#BC4D38', '#F4D28D', '#A6412F'],
      sparks: ['#FFF3C4', '#FFD166'],
      sky1: '#72b8df', sky2: '#ffe4ae'
    },
    {
      id: 'silicate', name: 'Силикатный', unlock: 5,
      top: '#FAF7EF', mid: '#E2E5E9', low: '#C3CCD8',
      rim: 'rgba(255,255,255,0.72)', shade: 'rgba(84,98,124,0.28)',
      speckRgb: '82,96,122', speckLight: 'rgba(255,255,255,0.62)',
      rope: '#9CC3E6', ropeDash: 'rgba(48,84,128,0.78)', strapDash: 'rgba(48,84,128,0.72)',
      crack: 'rgba(57,74,101,0.88)', crackGlow: '',
      cheek: 'rgba(255,160,155,0.42)',
      crumbs: ['#FAF7EF', '#E2E5E9', '#C3CCD8', '#9CC3E6', '#AEB9C8'],
      sparks: ['#F0FAFF', '#9CD3FF'],
      sky1: '#7cb6d9', sky2: '#e9f6ff'
    },
    {
      id: 'gold', name: 'Золотой запас', unlock: 12,
      top: '#FFE58A', mid: '#F2BE48', low: '#C88720',
      rim: 'rgba(255,252,220,0.62)', shade: 'rgba(104,63,13,0.32)',
      speckRgb: '104,66,19', speckLight: 'rgba(255,250,214,0.62)',
      rope: '#C95A4C', ropeDash: 'rgba(99,27,28,0.78)', strapDash: 'rgba(99,27,28,0.72)',
      crack: 'rgba(92,52,12,0.9)', crackGlow: '',
      cheek: 'rgba(255,160,120,0.42)',
      crumbs: ['#FFE58A', '#F2BE48', '#C88720', '#C95A4C', '#FFD166'],
      sparks: ['#FFF9D6', '#FFD34E'],
      sky1: '#e8a56f', sky2: '#ffe6a6'
    },
    {
      id: 'fireclay', name: 'Огнеупорный', unlock: 20,
      top: '#8F717B', mid: '#604B56', low: '#3A2D38',
      rim: 'rgba(255,222,198,0.28)', shade: 'rgba(20,10,18,0.4)',
      speckRgb: '22,11,20', speckLight: 'rgba(255,170,112,0.35)',
      rope: '#F29B4B', ropeDash: 'rgba(107,42,14,0.82)', strapDash: 'rgba(107,42,14,0.76)',
      crack: 'rgba(255,160,82,0.95)', crackGlow: 'rgba(255,132,55,0.38)',
      cheek: 'rgba(255,145,120,0.32)',
      crumbs: ['#8F717B', '#604B56', '#3A2D38', '#F29B4B', '#E06D3C'],
      sparks: ['#FFD08A', '#FF8C42'],
      sky1: '#6d4b70', sky2: '#f6a25f'
    },
    {
      id: 'emerald', name: 'Изумрудный', unlock: 30,
      top: '#63C9A2', mid: '#2F9B7B', low: '#1C6B5A',
      rim: 'rgba(225,255,240,0.32)', shade: 'rgba(9,61,52,0.32)',
      speckRgb: '12,64,54', speckLight: 'rgba(208,255,235,0.36)',
      rope: '#F4D28D', ropeDash: 'rgba(111,84,34,0.8)', strapDash: 'rgba(111,84,34,0.72)',
      crack: 'rgba(8,50,41,0.88)', crackGlow: '',
      cheek: 'rgba(255,172,150,0.36)',
      crumbs: ['#63C9A2', '#2F9B7B', '#1C6B5A', '#F4D28D', '#15574A'],
      sparks: ['#DAFFEC', '#8AE6C2'],
      sky1: '#70bdb4', sky2: '#e2f5d2'
    },
    {
      id: 'cosmos', name: 'Космический', unlock: 45,
      top: '#8E7FEA', mid: '#5F4CC5', low: '#372780',
      rim: 'rgba(228,224,255,0.4)', shade: 'rgba(17,10,62,0.38)',
      speckRgb: '22,13,70', speckLight: 'rgba(216,244,255,0.82)',
      rope: '#7FE4E8', ropeDash: 'rgba(22,80,108,0.82)', strapDash: 'rgba(22,80,108,0.76)',
      crack: 'rgba(143,240,255,0.95)', crackGlow: 'rgba(106,218,255,0.4)',
      cheek: 'rgba(255,150,200,0.36)',
      crumbs: ['#8E7FEA', '#5F4CC5', '#372780', '#7FE4E8', '#FF8FD1'],
      sparks: ['#C3F7FF', '#FF9BE0'],
      sky1: '#181446', sky2: '#5d48a6'
    }
  ];

  // Товарные облики «Мастерской»: покупаются за кирпичики, в отличие от шести обликов за рекорд.
  const SHOP_SKINS = [
    {
      id: 'marble', name: 'Мраморный', price: 45, unlock: null,
      top: '#F7F0E4', mid: '#E3D7C5', low: '#BFAE96',
      rim: 'rgba(255,255,255,0.72)', shade: 'rgba(91,76,58,0.25)',
      speckRgb: '106,92,78', speckLight: 'rgba(255,250,238,0.72)',
      rope: '#D9B582', ropeDash: 'rgba(95,68,38,0.78)', strapDash: 'rgba(95,68,38,0.74)',
      crack: 'rgba(96,80,62,0.85)', crackGlow: '',
      cheek: 'rgba(255,160,150,0.4)',
      crumbs: ['#F7F0E4', '#E3D7C5', '#BFAE96', '#D9B582', '#8E7B66'],
      sparks: ['#FFF9EA', '#EBCB95'],
      sky1: '#8baec9', sky2: '#f4e8d0'
    },
    {
      id: 'rust', name: 'Ржавый', price: 55, unlock: null,
      top: '#D08A55', mid: '#A45F3A', low: '#6B3B27',
      rim: 'rgba(255,207,160,0.28)', shade: 'rgba(46,20,12,0.3)',
      speckRgb: '61,27,16', speckLight: 'rgba(244,188,110,0.38)',
      rope: '#C8B79E', ropeDash: 'rgba(73,55,43,0.8)', strapDash: 'rgba(73,55,43,0.74)',
      crack: 'rgba(54,22,12,0.9)', crackGlow: '',
      cheek: 'rgba(255,150,120,0.34)',
      crumbs: ['#D08A55', '#A45F3A', '#6B3B27', '#C8B79E', '#E8A768'],
      sparks: ['#FFD7A3', '#FF9A5C'],
      sky1: '#8a7670', sky2: '#e3b08c'
    },
    {
      id: 'neon', name: 'Неоновый', price: 90, unlock: null,
      top: '#344780', mid: '#1E2B60', low: '#10193A',
      rim: 'rgba(157,223,255,0.36)', shade: 'rgba(5,8,30,0.45)',
      speckRgb: '8,12,36', speckLight: 'rgba(255,111,224,0.65)',
      rope: '#5AF2FF', ropeDash: 'rgba(18,68,109,0.86)', strapDash: 'rgba(18,68,109,0.8)',
      crack: 'rgba(255,118,232,0.96)', crackGlow: 'rgba(84,232,255,0.42)',
      cheek: 'rgba(255,118,220,0.32)',
      crumbs: ['#344780', '#1E2B60', '#10193A', '#5AF2FF', '#FF6FE0'],
      sparks: ['#8DF7FF', '#FF8BE8'],
      sky1: '#11143d', sky2: '#3d2d7d'
    }
  ];
  const ALL_SKINS = SKINS.concat(SHOP_SKINS);

  const ACCESSORIES = [
    { id: 'none', name: 'Без аксессуара', price: 0 },
    { id: 'helmet', name: 'Каска строителя', price: 15 },
    { id: 'tophat', name: 'Цилиндр', price: 24 },
    { id: 'ushanka', name: 'Шапка-ушанка', price: 30 }
  ];
  const ACCESSORY_SHOP_IDS = ['helmet', 'tophat', 'ushanka'];

  const TRAILS = [
    { id: 'puff', name: 'Облачка пыли', price: 0 },
    { id: 'stars', name: 'Звёздный след', price: 22 },
    { id: 'bubbles', name: 'Мыльные пузыри', price: 28 }
  ];
  const TRAIL_SHOP_IDS = ['stars', 'bubbles'];

  const ACHIEVEMENTS = [
    { id: 'firstFlight', name: 'Первый полёт', desc: 'Завершить свой первый полёт' },
    { id: 'firstCrack', name: 'Первая трещинка', desc: 'Набрать 5 очков за один полёт' },
    { id: 'pigeon', name: 'Голубь мира', desc: 'Пролететь мимо голубя' },
    { id: 'laundry', name: 'Под простынёй', desc: 'Проскочить под бельевой верёвкой' },
    { id: 'ten', name: 'Десяточка', desc: 'Набрать 10 очков за полёт' },
    { id: 'twentyFive', name: 'Четверть сотни', desc: 'Набрать 25 очков за полёт' },
    { id: 'legend', name: 'Легенда двора', desc: 'Набрать 35 очков за полёт' },
    { id: 'collector', name: 'Коллекционер', desc: 'Открыть 4 облика кирпича' },
    { id: 'veteran', name: 'Ветеран воздуха', desc: 'Совершить 25 полётов' },
    { id: 'marathon', name: 'Марафонец', desc: 'Набрать 250 очков суммарно' }
  ];
  const MEDAL_TIERS = [
    { id: 'bronze', need: 5, name: 'бронза' },
    { id: 'silver', need: 15, name: 'серебро' },
    { id: 'gold', need: 30, name: 'золото' }
  ];
  const CAUSE_TEXT = {
    ground: 'Крыша оказалась твёрже. Кирпич не в обиде.',
    building: 'Дом попался крепче кирпича. Бывает!',
    pigeon: 'Столкнулся с голубем. Голубь, кстати, не пострадал.',
    laundry: 'Запутался в белье. Стирка отменяется!',
    debug: 'Техническая посадка. Всё по плану.'
  };

  function nonNegInt(v) {
    v = Number(v);
    return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  }

  function loadStats() {
    let raw = {};
    try { raw = JSON.parse(readStore(STORE_STATS) || '{}') || {}; } catch (e) { raw = {}; }
    return {
      flights: nonNegInt(raw.flights),
      totalScore: nonNegInt(raw.totalScore),
      buildingPassed: nonNegInt(raw.buildingPassed),
      pigeonPassed: nonNegInt(raw.pigeonPassed),
      laundryPassed: nonNegInt(raw.laundryPassed)
    };
  }

  function loadAchievements() {
    let raw = {};
    try { raw = JSON.parse(readStore(STORE_ACH) || '{}') || {}; } catch (e) { raw = {}; }
    const result = {};
    for (const a of ACHIEVEMENTS) result[a.id] = raw[a.id] === true;
    return result;
  }

  function loadInventory() {
    let raw = {};
    try { raw = JSON.parse(readStore(STORE_INVENTORY) || '{}') || {}; } catch (e) { raw = {}; }
    const clean = (arr, allowed) => Array.from(new Set((Array.isArray(arr) ? arr : []).filter((x) => allowed.includes(x))));
    return {
      skins: clean(raw.skins, SHOP_SKINS.map((s) => s.id)),
      accessories: clean(raw.accessories, ACCESSORY_SHOP_IDS),
      trails: clean(raw.trails, TRAIL_SHOP_IDS)
    };
  }

  function saveInventory() {
    writeStore(STORE_INVENTORY, JSON.stringify(inventory));
  }

  function accessoryAvailable(id) {
    return id === 'none' || (ACCESSORY_SHOP_IDS.includes(id) && inventory.accessories.includes(id));
  }

  function loadSavedAccessory() {
    const saved = readStore(STORE_ACCESSORY);
    return saved && accessoryAvailable(saved) ? saved : 'none';
  }

  function trailAvailable(id) {
    return id === 'puff' || (TRAIL_SHOP_IDS.includes(id) && inventory.trails.includes(id));
  }

  function loadSavedTrail() {
    const saved = readStore(STORE_TRAIL);
    return saved && trailAvailable(saved) ? saved : 'puff';
  }

  function todayKey() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function skinAvailable(id) {
    const s = ALL_SKINS.find((x) => x.id === id);
    if (!s) return false;
    if (s.price) return inventory.skins.includes(id);
    return best >= s.unlock;
  }

  function loadSavedSkin() {
    const saved = readStore(STORE_SKIN);
    return saved && skinAvailable(saved) ? saved : 'classic';
  }

  let stats = loadStats();
  let inventory = loadInventory();
  let achievements = loadAchievements();
  const savedCoinsRaw = readStore(STORE_COINS);
  let coins = savedCoinsRaw !== null ? nonNegInt(savedCoinsRaw) : Math.min(150, Math.floor(stats.totalScore / 5));
  if (savedCoinsRaw === null) writeStore(STORE_COINS, String(coins));
  let activeSkinId = loadSavedSkin();
  let activeAccessoryId = loadSavedAccessory();
  let activeTrailId = loadSavedTrail();
  let shopTab = 'skins';
  let lastCoinGain = 0;
  let lastCoinParts = [];
  let newlyUnlockedSkins = [];
  let newlyUnlockedAch = [];
  let lastCauseText = '';
  let lastMedalCount = 0;
  let runPassed = { building: 0, pigeon: 0, laundry: 0 };
  let wardrobeOpen = false;
  let awardsOpen = false;
  let privacyOpen = false;
  let soundTipTimer = 0;
  let lastFocusedBeforeCollection = null;

  function currentSkin() {
    return ALL_SKINS.find((s) => s.id === activeSkinId) || SKINS[0];
  }

  function unlockedSkinCount() {
    return SKINS.reduce((n, s) => n + (best >= s.unlock ? 1 : 0), 0) + inventory.skins.length;
  }

  function unlockedAchCount() {
    return ACHIEVEMENTS.reduce((n, a) => n + (achievements[a.id] ? 1 : 0), 0);
  }

  function achievementConditions() {
    const skins = unlockedSkinCount();
    return {
      firstFlight: stats.flights >= 1,
      firstCrack: best >= 5,
      pigeon: stats.pigeonPassed >= 1,
      laundry: stats.laundryPassed >= 1,
      ten: best >= 10,
      twentyFive: best >= 25,
      legend: best >= 35,
      collector: skins >= 4,
      veteran: stats.flights >= 25,
      marathon: stats.totalScore >= 250
    };
  }

  function achProgressText(id) {
    const skins = unlockedSkinCount();
    switch (id) {
      case 'firstFlight': return Math.min(stats.flights, 1) + '/1';
      case 'firstCrack': return Math.min(best, 5) + '/5';
      case 'pigeon': return Math.min(stats.pigeonPassed, 1) + '/1';
      case 'laundry': return Math.min(stats.laundryPassed, 1) + '/1';
      case 'ten': return Math.min(best, 10) + '/10';
      case 'twentyFive': return Math.min(best, 25) + '/25';
      case 'legend': return Math.min(best, 35) + '/35';
      case 'collector': return Math.min(skins, 4) + '/4';
      case 'veteran': return Math.min(stats.flights, 25) + '/25';
      case 'marathon': return Math.min(stats.totalScore, 250) + '/250';
      default: return '';
    }
  }

  // Возвращает только что открытые достижения (для показа на экране поражения).
  function evaluateAchievements() {
    const cond = achievementConditions();
    const fresh = [];
    for (const a of ACHIEVEMENTS) {
      if (cond[a.id] && !achievements[a.id]) {
        achievements[a.id] = true;
        fresh.push(a);
      }
    }
    if (fresh.length) writeStore(STORE_ACH, JSON.stringify(achievements));
    return fresh;
  }

  function saveStats() {
    writeStore(STORE_STATS, JSON.stringify(stats));
  }

  /* ---------- Звук: всё синтезируется на лету ---------- */
  const Sound = (() => {
    let actx = null;
    let master = null;
    let muted = readStore(STORE_MUTED) === '1';

    // Фоновая музыка — собственный луп, синтезируемый на лету (без файлов).
    // 108 BPM, 8 тактов, до мажор: бум-чик бас/аккорды, свингующая мелодия и тихие маракасы.
    const BEAT = 60 / 108;
    const EIGHTH = BEAT / 2;
    const BAR_LEN = BEAT * 4;
    const MASTER_LEVEL = 0.68;
    // Громкость поднята в 1.4: на телефонном динамике прежний уровень был слишком тихим.
    const MUSIC_LEVELS = { menu: 0.82, playing: 0.82, paused: 0.22, dying: 0.48, gameover: 0.55 };
    // Аккорды по тактам: бас (MIDI) и трезвучие; в седьмом такте — F → G.
    const MUSIC_BARS = [
      [{ beat: 0, root: 48, notes: [60, 64, 67] }],
      [{ beat: 0, root: 45, notes: [57, 60, 64] }],
      [{ beat: 0, root: 41, notes: [53, 57, 60] }],
      [{ beat: 0, root: 43, notes: [55, 59, 62] }],
      [{ beat: 0, root: 48, notes: [60, 64, 67] }],
      [{ beat: 0, root: 40, notes: [52, 55, 59] }],
      [{ beat: 0, root: 41, notes: [53, 57, 60] }, { beat: 2, root: 43, notes: [55, 59, 62] }],
      [{ beat: 0, root: 48, notes: [60, 64, 67] }]
    ];
    // Мелодия: восемь восьмых на такт, 0 — пауза.
    const MUSIC_MELODY = [
      [76, 79, 84, 0, 83, 79, 76, 0],
      [72, 76, 81, 0, 79, 76, 72, 0],
      [77, 81, 84, 0, 81, 77, 81, 79],
      [79, 83, 86, 0, 83, 79, 74, 0],
      [76, 79, 84, 88, 86, 84, 79, 0],
      [83, 79, 76, 0, 79, 83, 86, 0],
      [84, 81, 77, 81, 86, 83, 79, 83],
      [84, 79, 76, 79, 72, 0, 74, 79]
    ];
    let musicBus = null;
    let musicBar = 0;
    let nextBarTime = 0;
    let lastMusicState = '';
    let lastMusicTarget = MUSIC_LEVELS.menu;
    let barsScheduled = 0;
    let notesScheduled = 0;
    let hatBuffer = null;
    let primed = false;

    // iOS: Web Audio по умолчанию подчиняется переключателю «Без звука».
    // Режим playback (AudioSession API, Safari 16.4+) играет как YouTube — даже в беззвучном.
    function applyAudioSession() {
      try {
        if (navigator.audioSession) navigator.audioSession.type = muted ? 'auto' : 'playback';
      } catch (e) { /* API может быть недоступен или запрещён — не ломаем игру */ }
    }

    function ensure() {
      try {
        applyAudioSession();
        if (!actx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return false;
          actx = new AC();
          master = actx.createGain();
          master.gain.value = muted ? 0 : MASTER_LEVEL;
          master.connect(actx.destination);
          musicBus = actx.createGain();
          musicBus.gain.value = MUSIC_LEVELS.menu;
          musicBus.connect(master);
          nextBarTime = actx.currentTime + 0.12;
        }
        // Safari/WebView2 могут оставлять контекст в 'suspended' или 'interrupted':
        // возобновляем при любом не-running состоянии, обязательно из жеста пользователя.
        if (actx.state !== 'running') {
          const resumed = actx.resume();
          if (resumed && resumed.catch) resumed.catch(() => {});
        }
        return true;
      } catch (e) { return false; }
    }

    // Разблокировка звука на мобильных: создаём контекст и проигрываем один тихий сэмпл
    // прямо в обработчике касания/нажатия. Это лечит iOS Safari и встроенные WebView.
    function unlock() {
      if (!ensure()) return;
      try {
        // Если контекст ещё не запущен (iOS мог не принять pointerdown), на следующем
        // touchstart/touchend/click повторяем «прогрев» — пока состояние не станет running.
        if (actx && (!primed || actx.state !== 'running')) {
          const buf = actx.createBuffer(1, 1, actx.sampleRate || 44100);
          const src = actx.createBufferSource();
          src.buffer = buf;
          src.connect(actx.destination);
          src.start(0);
          primed = true;
        }
      } catch (e) { /* звук не критичен для игры */ }
    }

    function tone(f1, f2, dur, type, vol, delay) {
      if (!actx || muted) return;
      const t0 = actx.currentTime + (delay || 0);
      const o = actx.createOscillator();
      const g = actx.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(Math.max(1, f1), t0);
      if (f2 && f2 !== f1) o.frequency.exponentialRampToValueAtTime(Math.max(1, f2), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(master);
      o.start(t0); o.stop(t0 + dur + 0.04);
    }

    function noise(dur, vol, freq, q, delay) {
      if (!actx || muted) return;
      const n = Math.max(1, Math.floor(actx.sampleRate * dur));
      const buf = actx.createBuffer(1, n, actx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
      const src = actx.createBufferSource();
      src.buffer = buf;
      const f = actx.createBiquadFilter();
      f.type = 'bandpass'; f.frequency.value = freq || 800; f.Q.value = q || 0.8;
      const g = actx.createGain();
      const t0 = actx.currentTime + (delay || 0);
      g.gain.setValueAtTime(Math.max(0.0002, vol), t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(f); f.connect(g); g.connect(master);
      src.start(t0);
    }

    function midiHz(m) {
      return 440 * Math.pow(2, (m - 69) / 12);
    }

    function musicNote(midi, t, dur, vol, type, attack) {
      if (!musicBus) return;
      const o = actx.createOscillator();
      const g = actx.createGain();
      o.type = type || 'triangle';
      o.frequency.setValueAtTime(midiHz(midi), t);
      const a = attack || 0.01;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + a);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol * 0.55), t + a + (dur - a) * 0.55);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.06);
      o.connect(g); g.connect(musicBus);
      o.start(t); o.stop(t + dur + 0.09);
      notesScheduled++;
    }

    function musicHat(t, vol) {
      if (!musicBus) return;
      if (!hatBuffer) {
        const n = Math.max(1, Math.floor(actx.sampleRate * 0.045));
        hatBuffer = actx.createBuffer(1, n, actx.sampleRate);
        const d = hatBuffer.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
      }
      const src = actx.createBufferSource();
      src.buffer = hatBuffer;
      const hp = actx.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.value = 5200;
      const g = actx.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
      src.connect(hp); hp.connect(g); g.connect(musicBus);
      src.start(t); src.stop(t + 0.06);
      notesScheduled++;
    }

    function scheduleMusicBar(bar, t0) {
      // Тихая маракасная сетка восьмых.
      for (let i = 0; i < 8; i++) {
        const swing = (i % 2 === 1) ? EIGHTH * 0.08 : 0;
        musicHat(t0 + i * EIGHTH + swing, i % 2 === 0 ? 0.024 : 0.012);
      }
      // «Бум-чик»: бас на сильных долях, короткие аккорды на слабых.
      const chords = MUSIC_BARS[bar];
      for (let ci = 0; ci < chords.length; ci++) {
        const seg = chords[ci];
        const segBeats = (ci + 1 < chords.length ? chords[ci + 1].beat : 4) - seg.beat;
        const st = t0 + seg.beat * BEAT;
        musicNote(seg.root, st, BEAT * 0.82, 0.22, 'triangle', 0.012);
        if (segBeats >= 4) {
          musicNote(seg.root, st + 2 * BEAT, BEAT * 0.78, 0.18, 'triangle', 0.012);
        } else {
          musicNote(seg.root + 7, st + 1.5 * BEAT, BEAT * 0.36, 0.11, 'triangle', 0.01);
        }
        const hits = segBeats >= 4 ? [1, 3] : [1];
        for (const h of hits) {
          for (let k = 0; k < seg.notes.length; k++) {
            musicNote(seg.notes[k], st + h * BEAT + k * 0.012, BEAT * 0.4, 0.06, 'triangle', 0.008);
          }
        }
      }
      // Мелодия с лёгким свингом на нечётных восьмых.
      const line = MUSIC_MELODY[bar];
      for (let i = 0; i < line.length; i++) {
        const midi = line[i];
        if (!midi) continue;
        const swing = (i % 2 === 1) ? EIGHTH * 0.1 : 0;
        const vol = midi >= 84 ? 0.125 : 0.15;
        musicNote(midi, t0 + i * EIGHTH + swing, EIGHTH * 0.82, vol, 'triangle', 0.01);
      }
    }

    function tickMusic(gameState) {
      if (!actx || !musicBus || muted) return;
      const now = actx.currentTime;
      if (gameState && gameState !== lastMusicState) {
        lastMusicState = gameState;
        lastMusicTarget = MUSIC_LEVELS[gameState] || MUSIC_LEVELS.menu;
        try {
          musicBus.gain.cancelScheduledValues(now);
          musicBus.gain.setTargetAtTime(lastMusicTarget, now, 0.16);
        } catch (e) { /* ignore */ }
      }
      // Фоновая вкладка или долгая пауза кадра — начинаем аккуратно с первого такта.
      if (nextBarTime < now - 0.03) {
        nextBarTime = now + 0.09;
        musicBar = 0;
      }
      let guard = 0;
      while (nextBarTime < now + 0.45 && guard++ < 4) {
        scheduleMusicBar(musicBar, nextBarTime);
        nextBarTime += BAR_LEN;
        musicBar = (musicBar + 1) % MUSIC_BARS.length;
        barsScheduled++;
      }
    }

    return {
      init() { unlock(); },
      unlock() { unlock(); },
      get muted() { return muted; },
      setMuted(v) {
        muted = !!v;
        if (master) master.gain.value = muted ? 0 : MASTER_LEVEL;
        applyAudioSession();
        if (musicBus) {
          lastMusicState = '';
          if (!muted) {
            nextBarTime = actx.currentTime + 0.09;
            musicBar = 0;
          }
        }
      },
      tickMusic(gameState) { tickMusic(gameState); },
      debugState() {
        return {
          context: actx ? actx.state : 'none',
          musicReady: !!musicBus,
          musicBar,
          barsScheduled,
          notesScheduled,
          musicLevel: Math.round(lastMusicTarget * 100) / 100,
          musicGain: musicBus ? Math.round(musicBus.gain.value * 100) / 100 : 0,
          lastMusicState,
          primed,
          audioSession: (typeof navigator !== 'undefined' && navigator.audioSession) ? navigator.audioSession.type : 'unsupported',
          muted
        };
      },
      flap() { if (!ensure()) return; tone(330, 165, 0.1, 'triangle', 0.32); noise(0.07, 0.09, 1100, 0.7); },
      score() {
        if (!ensure()) return;
        tone(987.8, 987.8, 0.09, 'triangle', 0.2);
        tone(1318.5, 1318.5, 0.17, 'triangle', 0.18, 0.075);
      },
      crack() {
        if (!ensure()) return;
        tone(190, 120, 0.06, 'square', 0.08);
        tone(260, 150, 0.07, 'square', 0.07, 0.055);
      },
      crash() {
        if (!ensure()) return;
        tone(150, 42, 0.42, 'sawtooth', 0.26);
        noise(0.34, 0.24, 340, 0.6);
        tone(90, 48, 0.3, 'square', 0.14, 0.03);
      },
      thud() { if (!ensure()) return; noise(0.09, 0.16, 180, 0.9); tone(95, 55, 0.1, 'sine', 0.18); },
      click() { if (!ensure()) return; tone(520, 700, 0.07, 'triangle', 0.13); },
      purchase() {
        if (!ensure()) return;
        tone(660, 660, 0.09, 'triangle', 0.2);
        tone(880, 880, 0.09, 'triangle', 0.18, 0.075);
        tone(1174.7, 1174.7, 0.18, 'triangle', 0.18, 0.15);
      }
    };
  })();

  /* ---------- Состояние игры ---------- */
  let state = 'menu';                 // menu | playing | dying | gameover | paused
  let score = 0;
  let crackLevel = 0;
  let speed = SPEED_START;
  let worldT = 0;
  let bgScroll = 0;
  let dyingT = 0;
  let overShownAt = 0;
  let scorePop = 0;
  let shake = 0;
  let flash = 0;
  let lastScore = 0;
  let lastRank = '';
  let lastCause = '';
  let newRecord = false;
  let lastTs = performance.now();
  let acc = 0;

  let spawnCount = 0;
  let sinceSpecial = 0;
  let lastSpecial = null;
  let rngState = 1;
  let runCounter = 0;
  let debugSeed = null;

  /* ---------- Аналитика: необязательная, игру не ломает ---------- */
  const analytics = window.KirpichAnalytics || null;
  function trackEvent(name, props) {
    try { if (analytics && analytics.enabled) analytics.track(name, props); } catch (e) { /* статистика не должна ронять игру */ }
  }
  let runFlaps = 0;
  let runFirstFlapMs = -1;
  let runPauses = 0;
  let runStartedPerf = 0;
  let sessionMaxScore = 0;
  const sessionStartedWall = Date.now();

  let obstacles = [];
  const puffs = [];
  const chips = [];
  const sparks = [];
  const floaters = [];

  const player = {
    x: PLAYER_X, y: START_Y, vy: 0, angle: -0.06, spin: 0,
    wingTime: 0, wingKick: 0, squash: 0, deadEyes: false
  };

  const view = { s: 1, kx: 1, ky: 1 };

  function rnd() {
    rngState = (rngState + 0x6D2B79F5) | 0;
    let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /* ---------- Палитры и препятствия ---------- */
  const PALETTES = [
    { wall: '#E7A55B', shade: '#C78644', trim: '#FFF0D2', accent: '#8A5A3C' },
    { wall: '#76B5B0', shade: '#569894', trim: '#F9ECD3', accent: '#3D7F7C' },
    { wall: '#8F9BD1', shade: '#6F7CB4', trim: '#FBF0DA', accent: '#5967A0' },
    { wall: '#9DB37A', shade: '#7F9860', trim: '#FBF0D6', accent: '#627B4B' },
    { wall: '#D99191', shade: '#B97277', trim: '#FFF1DB', accent: '#9E5660' }
  ];

  const CLOTHES = [
    [
      { kind: 'sheet', u: 23, w: 38, h: 50 },
      { kind: 'sock', u: 60, w: 24, h: 32 }
    ],
    [
      { kind: 'shirt', u: 23, w: 36, h: 42 },
      { kind: 'towel', u: 61, w: 22, h: 46 }
    ]
  ];

  const gapBaseFor = (s) => Math.max(MIN_GAP, BASE_GAP - s * GAP_SHRINK);
  const speedFor = (s) => Math.min(SPEED_MAX, SPEED_START + s * SPEED_STEP);

  function rankFor(s) {
    if (s >= 35) return 'Кирпич, который научился летать';
    if (s >= 25) return 'Кирпич-легенда';
    if (s >= 16) return 'Воздушный кирпич';
    if (s >= 10) return 'Кирпич-ас';
    if (s >= 6) return 'Летучий кирпич';
    if (s >= 3) return 'Кирпич-стажёр';
    return 'Кирпич-новичок';
  }

  function chooseType() {
    if (score < 3) return 'building';
    let type = 'building';
    const chance = score >= 7 ? 0.5 : 0.38;
    if (sinceSpecial >= 2 || rnd() < chance) {
      if (score >= 7) {
        if (lastSpecial === 'pigeon') type = 'laundry';
        else if (lastSpecial === 'laundry') type = 'pigeon';
        else type = rnd() < 0.55 ? 'pigeon' : 'laundry';
      } else {
        type = 'pigeon';
      }
    }
    if (type === 'building') sinceSpecial++;
    else { sinceSpecial = 0; lastSpecial = type; }
    return type;
  }

  // Геометрия «коридора» для каждого типа препятствия.
  // laneY — центр безопасного прохода, который мы выбрали при генерации.
  function lanesFor(type, gapBase) {
    const extra = type === 'pigeon' ? PIGEON_EXTRA : type === 'laundry' ? LAUNDRY_EXTRA : 0;
    const gap = gapBase + extra;
    let gTopFromLane, lMin, lMax;
    if (type === 'pigeon') {
      gTopFromLane = (L) => L - gap / 4 + PIGEON_BAND / 2;
      lMin = TOP_MARGIN + gap / 4 - PIGEON_BAND / 2;
      lMax = (GROUND_Y - BOTTOM_MARGIN) - gap + gap / 4 - PIGEON_BAND / 2;
    } else if (type === 'laundry') {
      gTopFromLane = (L) => L - (gap + LAUNDRY_DROP) / 2;
      lMin = TOP_MARGIN + (gap + LAUNDRY_DROP) / 2;
      lMax = (GROUND_Y - BOTTOM_MARGIN) - gap + (gap + LAUNDRY_DROP) / 2;
    } else {
      gTopFromLane = (L) => L - gap / 2;
      lMin = TOP_MARGIN + gap / 2;
      lMax = (GROUND_Y - BOTTOM_MARGIN) - gap / 2;
    }
    return { gap, gTopFromLane, lMin, lMax };
  }

  function addObstacle(x) {
    const type = chooseType();
    const geom = lanesFor(type, gapBaseFor(score));
    const prev = obstacles.length ? obstacles[obstacles.length - 1] : null;
    const desired = prev ? prev.laneY : START_Y;
    const d = clamp(desired, geom.lMin, geom.lMax);
    const lo = Math.max(geom.lMin, d - MAX_SHIFT);
    const hi = Math.min(geom.lMax, d + MAX_SHIFT);
    const laneY = lo + rnd() * (hi - lo);
    const gapTop = geom.gTopFromLane(laneY);
    const gapBottom = gapTop + geom.gap;
    const idx = spawnCount++;

    const o = {
      idx, x, w: OB_W, type, gap: geom.gap, gapTop, gapBottom, laneY,
      palette: PALETTES[idx % PALETTES.length],
      scored: false, gapToNext: 0, age: 0
    };
    o.gapToNext = Math.max(255, Math.round(speed * TEMPO));

    if (type === 'pigeon') {
      o.pigeon = { phase: rnd() * TAU, amp: 12 + rnd() * 3, bobSpeed: 2.3 + rnd() * 0.6 };
    } else if (type === 'laundry') {
      const set = CLOTHES[idx % CLOTHES.length];
      o.items = set.map((def) => {
        const t = clamp((def.u - ROPE_INSET) / (OB_W - 2 * ROPE_INSET), 0, 1);
        const top = gapTop + ROPE_Y0 + 4 * ROPE_SAG * t * (1 - t);
        let hit;
        if (def.kind === 'sheet') hit = { dx: -18.5, dy: 1.5, w: 35, h: def.h - 3 };
        else if (def.kind === 'sock') hit = { dx: -6, dy: 1.5, w: 21.5, h: def.h - 3 };
        else if (def.kind === 'shirt') hit = { dx: -16.5, dy: 1.8, w: 33, h: def.h - 4 };
        else hit = { dx: -10.2, dy: 1.5, w: 20.4, h: def.h - 3 };
        return { kind: def.kind, u: def.u, w: def.w, h: def.h, top, hit };
      });
    }
    obstacles.push(o);
  }

  function pigeonAt(o, t) {
    return {
      x: o.x + OB_W / 2,
      y: (o.gapTop + o.gapBottom) / 2 + Math.sin(t * o.pigeon.bobSpeed + o.pigeon.phase) * o.pigeon.amp
    };
  }

  function ropeYAt(o, worldX) {
    const t = clamp((worldX - o.x - ROPE_INSET) / (OB_W - 2 * ROPE_INSET), 0, 1);
    return o.gapTop + ROPE_Y0 + 4 * ROPE_SAG * t * (1 - t);
  }

  /* ---------- Эффекты ---------- */
  function addPuff(x, y, strength, trail) {
    if (puffs.length > 140) puffs.shift();
    const p = {
      x, y,
      kind: 'puff',
      vx: (-34 - Math.random() * 70) * strength,
      vy: (14 + Math.random() * 44) * strength,
      r: 3.5 + Math.random() * 3.2,
      grow: 22 + Math.random() * 16,
      life: 0.4 + Math.random() * 0.18,
      max: 0.58
    };
    if (trail === 'stars') {
      p.kind = 'star';
      p.vx = (-20 - Math.random() * 42) * strength;
      p.vy = (-12 + Math.random() * 26) * strength;
      p.r = 2.8 + Math.random() * 2.1;
      p.grow = 7 + Math.random() * 7;
      p.life = 0.48 + Math.random() * 0.2;
      p.max = p.life;
      p.spin = Math.random() * TAU;
      p.vr = (Math.random() - 0.5) * 6.5;
      p.color = Math.random() < 0.5 ? '#FFE27A' : '#FFF6D0';
    } else if (trail === 'bubbles') {
      p.kind = 'bubble';
      p.vx = (-20 - Math.random() * 42) * strength;
      p.vy = (-8 + Math.random() * 22) * strength;
      p.r = 4.2 + Math.random() * 3.4;
      p.grow = 18 + Math.random() * 13;
      p.life = 0.55 + Math.random() * 0.26;
      p.max = p.life;
      p.color = Math.random() < 0.5 ? 'rgba(190,241,255,0.95)' : 'rgba(255,208,240,0.95)';
    }
    puffs.push(p);
  }

  function spawnChips(x, y, count, power) {
    const colors = currentSkin().crumbs;
    for (let i = 0; i < count; i++) {
      if (chips.length > 90) chips.shift();
      const a = Math.random() * TAU;
      const sp = (60 + Math.random() * 300) * power;
      chips.push({
        x: x + (Math.random() - 0.5) * 18 * power,
        y: y + (Math.random() - 0.5) * 14 * power,
        vx: Math.cos(a) * sp - (power > 0.8 ? 40 : 0),
        vy: Math.sin(a) * sp - (power > 0.8 ? 130 * Math.random() : 30),
        w: 4 + Math.random() * 6.5,
        h: 3 + Math.random() * 4.2,
        rot: Math.random() * TAU,
        vr: (Math.random() - 0.5) * 15,
        color: colors[Math.floor(Math.random() * colors.length)],
        life: (power > 0.8 ? 1.35 : 0.55) + Math.random() * 0.45,
        max: 1.8,
        rest: false
      });
    }
  }

  function updateFx(dt) {
    for (let i = puffs.length - 1; i >= 0; i--) {
      const p = puffs[i];
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= Math.exp(-dt * 2.2); p.vy += 16 * dt;
      p.r += p.grow * dt; p.life -= dt;
      if (p.kind !== 'puff') p.spin = (p.spin || 0) + (p.vr || 0) * dt;
      if (p.life <= 0) puffs.splice(i, 1);
    }
    for (let i = chips.length - 1; i >= 0; i--) {
      const c = chips[i];
      if (c.rest) {
        c.x += c.vx * dt;
        c.vx *= Math.exp(-dt * 7);
      } else {
        c.vy += 1500 * dt;
        c.x += c.vx * dt; c.y += c.vy * dt; c.rot += c.vr * dt;
        if (c.y > GROUND_Y - 2.5 && c.vy > 0) {
          c.y = GROUND_Y - 2.5;
          if (Math.abs(c.vy) > 70) {
            c.vy = -c.vy * 0.36; c.vx *= 0.72; c.vr *= 0.6;
          } else {
            c.vy = 0; c.vx *= 0.35; c.vr = 0; c.rest = true;
          }
        }
      }
      c.life -= dt;
      if (c.life <= 0) chips.splice(i, 1);
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.x += s.vx * dt; s.y += s.vy * dt;
      s.vy += 190 * dt; s.vx *= Math.exp(-dt * 1.8);
      s.rot += s.vr * dt; s.life -= dt;
      if (s.life <= 0) sparks.splice(i, 1);
    }
    for (let i = floaters.length - 1; i >= 0; i--) {
      const f = floaters[i];
      f.y += f.vy * dt; f.vy *= Math.exp(-dt * 1.4); f.life -= dt;
      if (f.life <= 0) floaters.splice(i, 1);
    }
  }

  function decayFx(dt) {
    scorePop *= Math.exp(-dt * 9);
    shake *= Math.exp(-dt * 7.5);
    flash *= Math.exp(-dt * 11);
    if (shake < 0.04) shake = 0;
    if (flash < 0.01) flash = 0;
  }

  /* ---------- Управление игровым процессом ---------- */
  function setShown(el, shown) {
    el.classList.toggle('is-hidden', !shown);
    el.setAttribute('aria-hidden', shown ? 'false' : 'true');
  }

  // Фокус ставим после кадра, когда overlay уже перестал быть visibility:hidden.
  function focusWhenVisible(el) {
    if (!el) return;
    const attempt = () => {
      try { el.focus({ preventScroll: true }); }
      catch (e) { try { el.focus(); } catch (e2) { /* старые браузеры */ } }
    };
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => window.requestAnimationFrame(attempt));
    } else {
      window.setTimeout(attempt, 0);
    }
  }

  function startGame() {
    Sound.init();
    hideSoundTip();
    runCounter++;
    const base = debugSeed !== null
      ? (debugSeed + runCounter * 2654435761)
      : ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0);
    rngState = (base >>> 0) || 1;

    state = 'playing';
    score = 0; crackLevel = 0; speed = speedFor(0); worldT = 0;
    obstacles.length = 0; puffs.length = 0; chips.length = 0; sparks.length = 0; floaters.length = 0;
    spawnCount = 0; sinceSpecial = 0; lastSpecial = null;
    scorePop = 0; shake = 0; flash = 0; dyingT = 0; newRecord = false;
    lastCause = '';
    lastCauseText = ''; lastMedalCount = 0;
    lastCoinGain = 0; lastCoinParts = [];
    newlyUnlockedSkins = []; newlyUnlockedAch = [];
    if (gameAlertEl) gameAlertEl.textContent = '';
    announceStatus('Полёт начался. Счёт 0.');
    runPassed = { building: 0, pigeon: 0, laundry: 0 };
    wardrobeOpen = false; awardsOpen = false; privacyOpen = false;
    if (btnMute) btnMute.inert = false;
    lastFocusedBeforeCollection = null;
    acc = 0;
    runFlaps = 0; runFirstFlapMs = -1; runPauses = 0; runStartedPerf = performance.now();
    trackEvent('game_start', { attempt: runCounter, best, restart: runCounter > 1 });

    player.x = PLAYER_X; player.y = START_Y; player.vy = 0; player.angle = -0.07;
    player.spin = 0; player.wingTime = 0; player.wingKick = 1; player.squash = 0.7; player.deadEyes = false;

    addObstacle(W + 70);

    setShown(startEl, false);
    setShown(overEl, false);
    setShown(pauseEl, false);
    setShown(wardrobeEl, false);
    setShown(awardsEl, false);
    setShown(privacyEl, false);
    setShown(coinRewardEl, false);
    setShown(newRecordEl, false);
    setShown(overUnlockEl, false);
    setShown(overAchEl, false);
    setShown(btnPause, true);
    Sound.click();
    scheduleSoundTipCheck();
  }

  // Возврат в главное меню с экрана поражения или из паузы: полёт завершается,
  // но рекорд, кирпичики, покупки и достижения остаются. Из паузы незавершённый
  // полёт просто отменяется без награды.
  function returnToMenu() {
    if (state !== 'gameover' && state !== 'paused') return;
    state = 'menu';
    overShownAt = 0;
    score = 0; scorePop = 0; crackLevel = 0; speed = speedFor(0); dyingT = 0; newRecord = false;
    lastCause = ''; lastCauseText = ''; lastMedalCount = 0;
    newlyUnlockedSkins = []; newlyUnlockedAch = [];
    obstacles.length = 0; puffs.length = 0; chips.length = 0; sparks.length = 0; floaters.length = 0;
    shake = 0; flash = 0;
    player.vy = 0; player.spin = 0; player.deadEyes = false; player.squash = 1; player.wingKick = 0; player.angle = -0.06;
    setShown(overEl, false);
    setShown(pauseEl, false);
    setShown(btnPause, false);
    setShown(wardrobeEl, false);
    setShown(awardsEl, false);
    setShown(privacyEl, false);
    setShown(overUnlockEl, false);
    setShown(overAchEl, false);
    setShown(newRecordEl, false);
    setShown(coinRewardEl, false);
    setShown(startEl, true);
    wardrobeOpen = false; awardsOpen = false; privacyOpen = false;
    if (btnMute) btnMute.inert = false;
    lastFocusedBeforeCollection = null;
    if (gameAlertEl) gameAlertEl.textContent = '';
    bestStartEl.textContent = best > 0 ? String(best) : '—';
    updateCollectionBadges();
    Sound.click();
    try { btnStart.focus({ preventScroll: true }); } catch (e) { /* старые браузеры */ }
  }

  function flap() {
    if (state !== 'playing') return;
    runFlaps++;
    if (runFirstFlapMs < 0) runFirstFlapMs = Math.max(0, Math.round(performance.now() - runStartedPerf));
    player.vy = FLAP_V;
    player.wingKick = 1;
    player.squash = 1;
    Sound.flap();
    const trailCount = activeTrailId === 'stars' ? 4 : 3;
    for (let i = 0; i < trailCount; i++) {
      addPuff(player.x - 4 + (Math.random() - 0.5) * 30, player.y + 13 + Math.random() * 6, 1, activeTrailId);
    }
  }

  function addScore(type) {
    if (runPassed[type] !== undefined) runPassed[type]++;
    score++;
    announceStatus('Очков: ' + score + '.');
    scorePop = 1;
    speed = speedFor(score);
    Sound.score();
    floaters.push({
      x: player.x + 8, y: player.y - 36, vy: -52,
      text: '+1', life: 0.72, max: 0.72, size: 24, color: '#FFF0C2'
    });
    const sparkColors = currentSkin().sparks;
    for (let i = 0; i < 8; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.8;
      const sp = 70 + Math.random() * 125;
      sparks.push({
        x: player.x + 10 + (Math.random() - 0.5) * 22,
        y: player.y + (Math.random() - 0.5) * 26,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0.45 + Math.random() * 0.3, max: 0.75,
        size: 2.2 + Math.random() * 2.4, color: sparkColors[Math.random() < 0.5 ? 0 : 1],
        rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 9
      });
    }
    let lvl = 0;
    for (const th of CRACK_AT) if (score >= th) lvl++;
    if (lvl > crackLevel) {
      crackLevel = lvl;
      spawnChips(player.x + 6, player.y - 2, 6, 0.42);
      if (!REDUCE) shake = Math.max(shake, 2.2);
      Sound.crack();
    }
  }

  function hitsPlayer(o) {
    const px1 = player.x - HIT_HW, px2 = player.x + HIT_HW;
    const py1 = player.y - HIT_HH, py2 = player.y + HIT_HH;
    // Прощаем пару пикселей у стен.
    if (px2 <= o.x + 2 || px1 >= o.x + OB_W - 2) return false;
    // Верхний или нижний дом: кирпич должен целиком помещаться в просвете.
    if (py1 < o.gapTop + 2 || py2 > o.gapBottom - 2) return true;

    if (o.type === 'pigeon') {
      const p = pigeonAt(o, worldT);
      const dx = Math.max(px1 - p.x, 0, p.x - px2);
      const dy = Math.max(py1 - p.y, 0, p.y - py2);
      if (dx * dx + dy * dy < PIGEON_R * PIGEON_R) return true;
    } else if (o.type === 'laundry') {
      // Верёвка (квадратичная дуга).
      const rx1 = Math.max(px1, o.x + ROPE_INSET);
      const rx2 = Math.min(px2, o.x + OB_W - ROPE_INSET);
      if (rx1 <= rx2) {
        const ya = ropeYAt(o, rx1), ym = ropeYAt(o, (rx1 + rx2) / 2), yb = ropeYAt(o, rx2);
        const lo = Math.min(ya, ym, yb) - 2.4;
        const hi = Math.max(ya, ym, yb) + 2.4;
        if (py2 > lo && py1 < hi) return true;
      }
      // Висящая одежда.
      for (const it of o.items) {
        const bx = o.x + it.u + it.hit.dx;
        const by = it.top + it.hit.dy;
        if (px2 > bx && px1 < bx + it.hit.w && py2 > by && py1 < by + it.hit.h) return true;
      }
    }
    return false;
  }

  function stepGame(dt) {
    worldT += dt;
    bgScroll += speed * dt;
    decayFx(dt);

    /* Кирпич */
    player.wingTime += dt;
    player.wingKick *= Math.exp(-dt * 5.2);
    player.squash *= Math.exp(-dt * 11);
    player.vy = Math.min(MAX_FALL, player.vy + GRAVITY * dt);
    player.y += player.vy * dt;
    if (player.y < CEIL_Y) { player.y = CEIL_Y; if (player.vy < 0) player.vy = 0; }
    const targetAngle = player.vy < 0
      ? -0.42 * Math.min(1, -player.vy / 430)
      : 1.18 * Math.min(1, player.vy / 620);
    const k = 1 - Math.exp(-dt * (player.vy < 0 ? 15 : 8));
    player.angle += (targetAngle - player.angle) * k;

    /* Мир едет влево */
    for (const o of obstacles) o.x -= speed * dt;
    let guard = 0;
    while (obstacles.length && guard++ < 5) {
      const last = obstacles[obstacles.length - 1];
      if (last.x + last.gapToNext > W + OB_W) break;
      addObstacle(last.x + last.gapToNext);
    }
    // Счёт за пройденные препятствия.
    for (const o of obstacles) {
      if (!o.scored && o.x + OB_W < player.x - 3) {
        o.scored = true;
        addScore(o.type);
      }
    }
    if (obstacles.length && obstacles[0].x + OB_W < -60) {
      obstacles = obstacles.filter((o) => o.x + OB_W > -60);
    }

    updateFx(dt);

    /* Столкновения */
    if (player.y + HIT_HH >= GROUND_Y) { die('ground'); return; }
    for (const o of obstacles) {
      if (hitsPlayer(o)) { die(o.type); return; }
    }
  }

  function die(cause) {
    if (state !== 'playing') return;
    state = 'dying';
    dyingT = 0;
    lastCause = cause;
    player.deadEyes = true;
    player.vy = -235;
    player.spin = (Math.random() < 0.5 ? -1 : 1) * (3.1 + Math.random() * 1.3);

    lastScore = score;
    lastRank = rankFor(score);
    newRecord = score > best;
    const prevBest = best;
    if (score > sessionMaxScore) sessionMaxScore = score;
    trackEvent('game_over', {
      score, cause: lastCause, rank: lastRank, newRecord, best: Math.max(best, score),
      attempt: runCounter, flaps: runFlaps, firstFlapMs: runFirstFlapMs, pauses: runPauses,
      durationMs: Math.round(worldT * 1000), speed: Math.round(speed), crackLevel
    });
    if (newRecord) {
      best = score;
      writeStore(STORE_BEST, String(best));
    }

    // Личная статистика и достижения (хранятся только на этом компьютере).
    stats.flights += 1;
    stats.totalScore += score;
    stats.buildingPassed += runPassed.building;
    stats.pigeonPassed += runPassed.pigeon;
    stats.laundryPassed += runPassed.laundry;
    saveStats();
    newlyUnlockedAch = evaluateAchievements();
    newlyUnlockedSkins = SKINS.filter((s) => s.unlock > prevBest && s.unlock <= best);
    lastCauseText = CAUSE_TEXT[cause] || 'Неожиданная посадка. Но кирпич доволен!';
    lastMedalCount = MEDAL_TIERS.reduce((n, m) => n + (score >= m.need ? 1 : 0), 0);

    // Кирпичики за полёт: по одному за каждый пройденный дом, бонусы за рекорд и первый полёт дня.
    let gained = score;
    const coinParts = [];
    if (score > 0) coinParts.push('+' + score + ' за дома');
    if (newRecord) { gained += 5; coinParts.push('+5 новый рекорд'); }
    let firstToday = false;
    try {
      const day = todayKey();
      if (readStore(STORE_DAILY) !== day) { firstToday = true; writeStore(STORE_DAILY, day); }
    } catch (e) { /* без ежедневного бонуса */ }
    if (firstToday) { gained += 5; coinParts.push('+5 первый полёт дня'); }
    lastCoinGain = gained;
    lastCoinParts = coinParts;
    if (gained > 0) {
      coins += gained;
      writeStore(STORE_COINS, String(coins));
    }
    updateCollectionBadges();
    bestStartEl.textContent = best > 0 ? String(best) : '—';

    shake = REDUCE ? 0 : 13;
    flash = REDUCE ? 0.35 : 0.9;
    player.vy += cause === 'ground' ? -120 : 0;
    Sound.crash();
    spawnChips(player.x, player.y, 26, 1);
    for (let i = 0; i < 6; i++) {
      addPuff(player.x + (Math.random() - 0.5) * 36, player.y + (Math.random() - 0.5) * 20, 1.25);
    }
    setShown(btnPause, false);
  }

  function updateDying(dt) {
    dyingT += dt;
    decayFx(dt);
    player.wingTime += dt;
    player.squash *= Math.exp(-dt * 11);
    player.vy = Math.min(900, player.vy + GRAVITY * 0.9 * dt);
    player.y += player.vy * dt;
    player.angle += player.spin * dt;
    if (player.y + HIT_HH >= GROUND_Y) {
      player.y = GROUND_Y - HIT_HH;
      if (player.vy > 130) {
        player.vy = -player.vy * 0.3;
        player.spin *= 0.55;
        player.squash = 0.8;
        Sound.thud();
        for (let i = 0; i < 4; i++) addPuff(player.x + (Math.random() - 0.5) * 46, GROUND_Y - 4, 1);
        if (!REDUCE) shake = Math.max(shake, 4.5);
      } else {
        player.vy = 0;
        player.spin = 0;
      }
    }
    updateFx(dt);
    if (dyingT >= 0.95) showGameOver();
  }

  function showGameOver() {
    state = 'gameover';
    overShownAt = performance.now();
    finalScoreEl.textContent = String(lastScore);
    finalBestEl.textContent = String(best);
    finalBestEl.classList.toggle('hot', newRecord);
    rankEl.textContent = lastRank;
    deathCauseEl.textContent = lastCauseText;
    for (let i = 0; i < medalEls.length; i++) {
      medalEls[i].classList.toggle('is-earned', i < lastMedalCount);
    }
    if (medalsEl) {
      medalsEl.setAttribute('aria-label', lastMedalCount > 0
        ? `Медали за полёт: ${lastMedalCount} из ${MEDAL_TIERS.length}`
        : 'Медали за полёт: пока ни одной');
    }
    setShown(coinRewardEl, lastCoinGain > 0);
    if (lastCoinGain > 0) {
      coinRewardTotalEl.textContent = '+' + lastCoinGain;
      coinRewardPartsEl.textContent = lastCoinParts.join(' · ');
    }
    if (newlyUnlockedSkins.length) {
      const names = newlyUnlockedSkins.map((s) => '«' + s.name + '»').join(', ');
      overUnlockEl.textContent = (newlyUnlockedSkins.length === 1 ? 'Открыт новый облик: ' : 'Открыты новые облики: ') + names;
      setShown(overUnlockEl, true);
    } else {
      setShown(overUnlockEl, false);
    }
    overAchListEl.textContent = '';
    for (const a of newlyUnlockedAch) {
      const chip = document.createElement('span');
      chip.className = 'ach-chip is-new';
      chip.textContent = '★ ' + a.name;
      overAchListEl.appendChild(chip);
    }
    setShown(overAchEl, newlyUnlockedAch.length > 0);
    setShown(newRecordEl, newRecord);
    setShown(btnPause, false);
    setShown(pauseEl, false);
    setShown(overEl, true);
    announceAlert(`Полёт окончен. Очков: ${lastScore}. Рекорд: ${best}.${newRecord ? ' Новый рекорд!' : ''} ${lastCauseText} Заработано кирпичиков: ${lastCoinGain || 0}.`);
    try { btnRetry.focus({ preventScroll: true }); } catch (e) { /* старые браузеры */ }
  }

  function updateGameOver(dt) {
    decayFx(dt);
    updateFx(dt);
  }

  function updateMenu(dt) {
    worldT += dt;
    bgScroll += 26 * dt;
    player.wingTime += dt;
    player.wingKick *= Math.exp(-dt * 5.2);
    decayFx(dt);
    updateFx(dt);
  }

  /* ---------- Гардероб, достижения и статистика ---------- */
  function updateCollectionBadges() {
    const skins = unlockedSkinCount();
    const ach = unlockedAchCount();
    const sk = currentSkin();
    if (menuCoinsEl) menuCoinsEl.textContent = String(coins);
    if (coinBalanceEl) coinBalanceEl.textContent = String(coins);
    if (skinCountEl) skinCountEl.textContent = skins + '/' + ALL_SKINS.length;
    if (accessoryCountEl) accessoryCountEl.textContent = inventory.accessories.length + '/' + ACCESSORY_SHOP_IDS.length;
    if (trailCountEl) trailCountEl.textContent = inventory.trails.length + '/' + TRAIL_SHOP_IDS.length;
    if (awardsCountEl) awardsCountEl.textContent = ach + '/' + ACHIEVEMENTS.length;
    if (wardrobeSwatchEl) wardrobeSwatchEl.style.background = 'linear-gradient(180deg, ' + sk.top + ', ' + sk.low + ')';
    if (btnWardrobe) btnWardrobe.setAttribute('aria-label', `Мастерская ${coins}: ${coins} кирпичиков, обликов ${skins} из ${ALL_SKINS.length}`);
    if (btnAwards) btnAwards.setAttribute('aria-label', `Достижения ${ach}/${ACHIEVEMENTS.length}: медали и достижения, открыто ${ach} из ${ACHIEVEMENTS.length}`);
  }

  function hideSoundTip() {
    if (soundTipTimer) { clearTimeout(soundTipTimer); soundTipTimer = 0; }
    if (soundTipEl) setShown(soundTipEl, false);
  }

  // Невизуальная телеметрия состояния игры для скринридеров.
  function announceStatus(text) {
    if (!gameAnnounceEl) return;
    gameAnnounceEl.textContent = '';
    gameAnnounceEl.textContent = text;
  }

  function announceAlert(text) {
    if (!gameAlertEl) return;
    gameAlertEl.textContent = '';
    gameAlertEl.textContent = text;
  }

  function showSoundTip(text, ms) {
    if (!soundTipEl) return;
    if (soundTipTimer) { clearTimeout(soundTipTimer); soundTipTimer = 0; }
    soundTipEl.textContent = text;
    setShown(soundTipEl, true);
    soundTipTimer = setTimeout(() => {
      soundTipTimer = 0;
      setShown(soundTipEl, false);
    }, ms || 4200);
  }

  // Если после старта звук выключен или браузер не дал его запустить — говорим об этом прямо.
  function scheduleSoundTipCheck() {
    if (soundTipTimer) { clearTimeout(soundTipTimer); soundTipTimer = 0; }
    soundTipTimer = setTimeout(() => {
      soundTipTimer = 0;
      if (state !== 'playing' && state !== 'paused') return;
      const a = Sound.debugState();
      if (a.muted) {
        showSoundTip('Звук выключен. Нажми на динамик справа вверху или клавишу M.');
      } else if (a.context === 'none') {
        showSoundTip('Коснись экрана ещё раз, чтобы включить звук.');
      } else if (a.context !== 'running') {
        showSoundTip('Браузер ещё не включил звук. Коснись экрана ещё раз или проверь беззвучный режим.');
      }
    }, 700);
  }

  function drawSkinThumb(canvas, skin, accessoryId) {
    const c = canvas.getContext('2d');
    if (!c) return;
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.save();
    paintBrick(c, canvas.width / 2, canvas.height * 0.59, -0.045, {
      skin, scale: 1.38, waveT: 0.85, kick: 0.2, cracks: skin.crackGlow ? 2 : 0,
      dead: false, blink: false, fear: 0, strain: 0, lookX: -0.35, lookY: -0.15, menu: false,
      accessory: accessoryId || 'none'
    });
    c.restore();
  }

  function drawTrailThumb(canvas, trailId) {
    const c = canvas.getContext('2d');
    if (!c) return;
    c.clearRect(0, 0, canvas.width, canvas.height);
    const pts = [
      [66, 132, 15], [114, 120, 21], [168, 102, 27], [224, 87, 23], [278, 72, 17], [326, 61, 10]
    ];
    c.save();
    if (trailId === 'stars') {
      pts.forEach(([x, y, r], i) => {
        c.save(); c.translate(x, y); c.rotate(i * 0.45 - 0.3);
        c.fillStyle = i % 2 ? '#FFF3C4' : '#FFD166';
        c.strokeStyle = 'rgba(46,42,74,0.55)'; c.lineWidth = 2.2;
        c.beginPath();
        for (let j = 0; j < 10; j++) {
          const a = -Math.PI / 2 + j * Math.PI / 5;
          const rr = j % 2 ? r * 0.42 : r * 1.05;
          const px = Math.cos(a) * rr, py = Math.sin(a) * rr;
          if (j === 0) c.moveTo(px, py); else c.lineTo(px, py);
        }
        c.closePath(); c.fill(); c.stroke();
        c.restore();
      });
    } else if (trailId === 'bubbles') {
      pts.forEach(([x, y, r], i) => {
        c.save(); c.globalAlpha = 0.95;
        c.beginPath(); c.arc(x, y, r, 0, TAU);
        c.fillStyle = 'rgba(255,255,255,0.22)'; c.fill();
        c.strokeStyle = i % 2 ? 'rgba(190,241,255,0.98)' : 'rgba(255,208,240,0.98)';
        c.lineWidth = 3.4; c.stroke();
        c.beginPath(); c.arc(x - r * 0.34, y - r * 0.34, Math.max(2, r * 0.22), 0, TAU);
        c.fillStyle = 'rgba(255,255,255,0.82)'; c.fill();
        c.restore();
      });
    } else {
      pts.forEach(([x, y, r], i) => {
        c.fillStyle = `rgba(255,246,232,${0.42 + i * 0.08})`;
        c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
      });
    }
    c.restore();
  }

  function shopDefaultHint() {
    if (shopTab === 'accessories') return 'Аксессуары надеваются на кирпича. Цены — в кирпичиках, заработанных в полётах.';
    if (shopTab === 'trails') return 'Следы меняют то, что остаётся после взмаха верёвочками.';
    return 'Облики за рекорд открываются бесплатно, остальные покупаются за кирпичики с полётов.';
  }

  function addShopCard(o) {
    const btn = document.createElement('button');
    btn.type = 'button';
    let cls = 'skin-card';
    if (o.locked) cls += ' is-locked';
    if (o.selected) cls += ' is-selected';
    if (o.shop) cls += ' is-shop';
    if (o.owned) cls += ' is-owned';
    btn.className = cls;
    btn.dataset.kind = o.kind;
    if (o.kind === 'skin') btn.dataset.skin = o.id; else btn.dataset.item = o.id;
    btn.style.setProperty('--p1', o.sky1);
    btn.style.setProperty('--p2', o.sky2);
    btn.style.setProperty('--i', String(o.index));
    btn.setAttribute('aria-pressed', o.selected ? 'true' : 'false');

    const prev = document.createElement('span');
    prev.className = 'skin-preview';
    const cv = document.createElement('canvas');
    cv.width = 440; cv.height = 190;
    cv.setAttribute('aria-hidden', 'true');
    prev.appendChild(cv);
    if (o.badge) {
      const badge = document.createElement('span');
      badge.className = 'skin-lock' + (o.badgePrice ? ' is-price' : '');
      badge.textContent = o.badge;
      prev.appendChild(badge);
    }
    const nm = document.createElement('span');
    nm.className = 'skin-name';
    nm.textContent = o.name;
    const st = document.createElement('span');
    st.className = 'skin-status';
    st.textContent = o.status;
    btn.appendChild(prev);
    btn.appendChild(nm);
    btn.appendChild(st);
    skinGridEl.appendChild(btn);
    o.draw(cv);
    return btn;
  }

  function renderSkinCards() {
    ALL_SKINS.forEach((s, i) => {
      const record = !s.price;
      const owned = record ? best >= s.unlock : inventory.skins.includes(s.id);
      const selected = s.id === activeSkinId;
      let status, badge = '', aria, badgePrice = false;
      if (record) {
        if (!owned) {
          status = `Нужен рекорд: ${s.unlock}`; badge = 'Рекорд ' + s.unlock;
          aria = `${s.name} — закрыт, нужен рекорд ${s.unlock}`;
        } else {
          status = selected ? 'Выбран' : 'Открыт';
          aria = `${s.name}${selected ? ' — выбран' : ' — доступен'}`;
        }
      } else if (!owned) {
        status = coins >= s.price ? `Купить за ${s.price}` : `Не хватает ${s.price - coins}`;
        badge = `Купить · ${s.price}`; badgePrice = true;
        aria = `${s.name} — купить за ${s.price} кирпичиков`;
      } else {
        status = selected ? 'Выбран' : 'Открыт';
        aria = `${s.name}${selected ? ' — выбран' : ' — надеть'}`;
      }
      addShopCard({
        kind: 'skin', id: s.id, index: i, name: s.name, sky1: s.sky1, sky2: s.sky2,
        shop: !record, locked: !owned, selected, owned, badge, badgePrice, status, aria,
        draw: (cv) => drawSkinThumb(cv, s)
      });
    });
  }

  function renderAccessoryCards() {
    const sk = currentSkin();
    ACCESSORIES.forEach((a, i) => {
      const free = a.id === 'none';
      const owned = free || inventory.accessories.includes(a.id);
      const equipped = a.id === activeAccessoryId;
      let status, badge = '', aria, badgePrice = false;
      if (owned) {
        status = equipped ? 'Надет' : 'Надеть';
        aria = `${a.name}${equipped ? ' — надет' : ' — надеть'}`;
      } else {
        status = coins >= a.price ? `Купить за ${a.price}` : `Не хватает ${a.price - coins}`;
        badge = `Купить · ${a.price}`; badgePrice = true;
        aria = `${a.name} — купить за ${a.price} кирпичиков`;
      }
      addShopCard({
        kind: 'accessory', id: a.id, index: i, name: a.name, sky1: sk.sky1, sky2: sk.sky2,
        shop: !free, locked: !owned, selected: equipped, owned, badge, badgePrice, status, aria,
        draw: (cv) => drawSkinThumb(cv, sk, a.id)
      });
    });
  }

  function renderTrailCards() {
    TRAILS.forEach((t, i) => {
      const free = t.id === 'puff';
      const owned = free || inventory.trails.includes(t.id);
      const active = t.id === activeTrailId;
      let status, badge = '', aria, badgePrice = false;
      if (owned) {
        status = active ? 'Выбран' : 'Выбрать';
        aria = `${t.name}${active ? ' — выбран' : ' — выбрать'}`;
      } else {
        status = coins >= t.price ? `Купить за ${t.price}` : `Не хватает ${t.price - coins}`;
        badge = `Купить · ${t.price}`; badgePrice = true;
        aria = `${t.name} — купить за ${t.price} кирпичиков`;
      }
      const sky = t.id === 'stars' ? ['#27325f', '#6e62ad'] : t.id === 'bubbles' ? ['#5faed1', '#d5effa'] : ['#8fcfe6', '#ffe4ba'];
      addShopCard({
        kind: 'trail', id: t.id, index: i, name: t.name, sky1: sky[0], sky2: sky[1],
        shop: !free, locked: !owned, selected: active, owned, badge, badgePrice, status, aria,
        draw: (cv) => drawTrailThumb(cv, t.id)
      });
    });
  }

  function renderWardrobe(hintText) {
    if (!skinGridEl) return;
    if (shopTabsEl) {
      Array.from(shopTabsEl.querySelectorAll('.shop-tab')).forEach((tab) => {
        const active = tab.dataset.tab === shopTab;
        tab.classList.toggle('is-active', active);
        tab.setAttribute('aria-selected', active ? 'true' : 'false');
        tab.tabIndex = active ? 0 : -1;
        if (active && skinGridEl) skinGridEl.setAttribute('aria-labelledby', tab.id);
      });
    }
    wardrobeHintEl.textContent = hintText || shopDefaultHint();
    skinGridEl.textContent = '';
    if (shopTab === 'accessories') renderAccessoryCards();
    else if (shopTab === 'trails') renderTrailCards();
    else renderSkinCards();
    updateCollectionBadges();
  }

  function openWardrobe() {
    if (state !== 'menu' || awardsOpen || privacyOpen) return;
    lastFocusedBeforeCollection = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
    shopTab = 'skins';
    wardrobeOpen = true;
    setShown(startEl, false);
    setShown(wardrobeEl, true);
    renderWardrobe();
    updateCollectionBadges();
    if (btnMute) btnMute.inert = true;
    Sound.click();
    focusWhenVisible(btnWardrobeClose);
  }

  function closeWardrobe() {
    if (!wardrobeOpen) return;
    wardrobeOpen = false;
    setShown(wardrobeEl, false);
    setShown(startEl, true);
    updateCollectionBadges();
    Sound.click();
    if (btnMute) btnMute.inert = false;
    const back = lastFocusedBeforeCollection || btnWardrobe;
    lastFocusedBeforeCollection = null;
    focusWhenVisible(back);
  }

  function renderAwards() {
    if (!achListEl || !statsGridEl) return;
    statsGridEl.textContent = '';
    const pairs = [
      ['Полётов', String(stats.flights)],
      ['Всего очков', String(stats.totalScore)],
      ['Рекорд', String(best)],
      ['Обликов', unlockedSkinCount() + '/' + ALL_SKINS.length]
    ];
    for (const [label, value] of pairs) {
      const box = document.createElement('div');
      box.className = 'stat';
      const b = document.createElement('b');
      b.textContent = value;
      const sp = document.createElement('span');
      sp.textContent = label;
      box.appendChild(b);
      box.appendChild(sp);
      statsGridEl.appendChild(box);
    }

    achListEl.textContent = '';
    for (const a of ACHIEVEMENTS) {
      const done = !!achievements[a.id];
      const row = document.createElement('div');
      row.className = 'ach-item' + (done ? ' is-unlocked' : '');
      row.dataset.ach = a.id;
      const mark = document.createElement('span');
      mark.className = 'ach-mark';
      mark.textContent = done ? '★' : '·';
      const text = document.createElement('div');
      text.className = 'ach-text';
      const nm = document.createElement('span');
      nm.className = 'ach-name';
      nm.textContent = a.name;
      const desc = document.createElement('span');
      desc.className = 'ach-desc';
      desc.textContent = a.desc;
      text.appendChild(nm);
      text.appendChild(desc);
      const stateEl = document.createElement('span');
      stateEl.className = 'ach-state';
      stateEl.textContent = done ? 'получено' : achProgressText(a.id);
      row.appendChild(mark);
      row.appendChild(text);
      row.appendChild(stateEl);
      achListEl.appendChild(row);
    }
  }

  function openAwards() {
    if (state !== 'menu' || wardrobeOpen || privacyOpen) return;
    lastFocusedBeforeCollection = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
    awardsOpen = true;
    setShown(startEl, false);
    setShown(awardsEl, true);
    renderAwards();
    updateCollectionBadges();
    if (btnMute) btnMute.inert = true;
    Sound.click();
    focusWhenVisible(btnAwardsClose);
  }

  function closeAwards() {
    if (!awardsOpen) return;
    awardsOpen = false;
    setShown(awardsEl, false);
    setShown(startEl, true);
    updateCollectionBadges();
    Sound.click();
    if (btnMute) btnMute.inert = false;
    const back = lastFocusedBeforeCollection || btnAwards;
    lastFocusedBeforeCollection = null;
    focusWhenVisible(back);
  }

  function openPrivacy() {
    if (state !== 'menu' || wardrobeOpen || awardsOpen || privacyOpen) return;
    lastFocusedBeforeCollection = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
    privacyOpen = true;
    setShown(startEl, false);
    setShown(privacyEl, true);
    if (btnMute) btnMute.inert = true;
    Sound.click();
    focusWhenVisible(btnPrivacyClose);
  }

  function closePrivacy() {
    if (!privacyOpen) return;
    privacyOpen = false;
    setShown(privacyEl, false);
    setShown(startEl, true);
    Sound.click();
    if (btnMute) btnMute.inert = false;
    const back = lastFocusedBeforeCollection || btnPrivacy;
    lastFocusedBeforeCollection = null;
    focusWhenVisible(back);
  }

  function closeCollection() {
    if (wardrobeOpen) closeWardrobe();
    else if (awardsOpen) closeAwards();
    else if (privacyOpen) closePrivacy();
  }

  // Удерживаем Tab внутри открытого диалога (мастерская/достижения/данные).
  function trapCollectionFocus(e) {
    const root = wardrobeOpen ? wardrobeEl : (awardsOpen ? awardsEl : (privacyOpen ? privacyEl : null));
    if (!root) return;
    const items = Array.from(root.querySelectorAll('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'))
      .filter((el) => el.getClientRects().length > 0 && !el.closest('.is-hidden'));
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !root.contains(active))) {
      e.preventDefault(); last.focus();
    } else if (!e.shiftKey && (active === last || !root.contains(active))) {
      e.preventDefault(); first.focus();
    }
  }

  function denyShopCard(btn, text) {
    wardrobeHintEl.textContent = text;
    btn.classList.remove('is-denied');
    void btn.offsetWidth;
    btn.classList.add('is-denied');
    Sound.click();
  }

  function focusShopCard(kind, id) {
    const selector = kind === 'skin'
      ? `.skin-card[data-skin="${id}"]`
      : `.skin-card[data-kind="${kind}"][data-item="${id}"]`;
    const again = skinGridEl.querySelector(selector);
    if (again) { try { again.focus({ preventScroll: true }); } catch (e) { /* старые браузеры */ } }
  }

  function onSkinGridClick(e) {
    const btn = e.target.closest ? e.target.closest('.skin-card') : null;
    if (!btn) return;
    const kind = btn.dataset.kind || 'skin';
    const id = kind === 'skin' ? btn.dataset.skin : btn.dataset.item;
    if (!id) return;

    if (kind === 'skin') {
      const s = ALL_SKINS.find((x) => x.id === id);
      if (!s) return;
      if (s.price && !inventory.skins.includes(s.id)) {
        if (coins < s.price) {
          denyShopCard(btn, `Не хватает ${s.price - coins} кирпичиков. Заработай их в полётах — и облик «${s.name}» твой!`);
          return;
        }
        coins -= s.price;
        writeStore(STORE_COINS, String(coins));
        inventory.skins.push(s.id);
        saveInventory();
        activeSkinId = s.id;
        writeStore(STORE_SKIN, activeSkinId);
        Sound.purchase();
        renderWardrobe(`Куплено! Облик «${s.name}» теперь твой и уже надет.`);
        focusShopCard('skin', s.id);
        return;
      }
      if (!s.price && best < s.unlock) {
        denyShopCard(btn, `Облик «${s.name}» откроется, когда личный рекорд достигнет ${s.unlock} очков. Сейчас рекорд: ${best > 0 ? best : 'пока 0'}.`);
        return;
      }
      if (activeSkinId !== s.id) {
        activeSkinId = s.id;
        writeStore(STORE_SKIN, activeSkinId);
      }
      Sound.click();
      renderWardrobe(`Выбран облик «${s.name}». Теперь кирпич полетит именно в нём.`);
      focusShopCard('skin', s.id);
      return;
    }

    if (kind === 'accessory') {
      const a = ACCESSORIES.find((x) => x.id === id);
      if (!a) return;
      if (a.price && !inventory.accessories.includes(a.id)) {
        if (coins < a.price) {
          denyShopCard(btn, `Не хватает ${a.price - coins} кирпичиков. Аксессуар «${a.name}» ждёт тебя в мастерской!`);
          return;
        }
        coins -= a.price;
        writeStore(STORE_COINS, String(coins));
        inventory.accessories.push(a.id);
        saveInventory();
        activeAccessoryId = a.id;
        writeStore(STORE_ACCESSORY, a.id);
        Sound.purchase();
        renderWardrobe(`Куплено! Аксессуар «${a.name}» уже на кирпиче.`);
        focusShopCard('accessory', a.id);
        return;
      }
      activeAccessoryId = a.id;
      writeStore(STORE_ACCESSORY, a.id);
      Sound.click();
      renderWardrobe(a.id === 'none' ? 'Аксессуар снят. Кирпич снова просто кирпич.' : `Надето: «${a.name}». Теперь он летит вместе с кирпичом.`);
      focusShopCard('accessory', a.id);
      return;
    }

    if (kind === 'trail') {
      const t = TRAILS.find((x) => x.id === id);
      if (!t) return;
      if (t.price && !inventory.trails.includes(t.id)) {
        if (coins < t.price) {
          denyShopCard(btn, `Не хватает ${t.price - coins} кирпичиков. След «${t.name}» пока только мечта!`);
          return;
        }
        coins -= t.price;
        writeStore(STORE_COINS, String(coins));
        inventory.trails.push(t.id);
        saveInventory();
        activeTrailId = t.id;
        writeStore(STORE_TRAIL, t.id);
        Sound.purchase();
        renderWardrobe(`Куплено! След «${t.name}» теперь твой. Взмахни верёвочками в полёте — увидишь!`);
        focusShopCard('trail', t.id);
        return;
      }
      activeTrailId = t.id;
      writeStore(STORE_TRAIL, t.id);
      Sound.click();
      renderWardrobe(t.id === 'puff' ? 'Снова обычные облачка пыли после взмаха.' : `Выбран след «${t.name}». Взмахни и посмотри!`);
      focusShopCard('trail', t.id);
    }
  }

  function selectShopTab(name, shouldFocus) {
    if (!name || !shopTabsEl) return;
    const tab = Array.from(shopTabsEl.querySelectorAll('.shop-tab')).find((t) => t.dataset.tab === name);
    if (!tab) return;
    if (shopTab !== name) {
      shopTab = name;
      Sound.click();
      renderWardrobe();
    }
    if (shouldFocus) {
      try { tab.focus({ preventScroll: true }); } catch (e) { /* старые браузеры */ }
    }
  }

  function onShopTabClick(e) {
    const tab = e.target.closest ? e.target.closest('.shop-tab') : null;
    if (!tab || !tab.dataset.tab) return;
    if (shopTab === tab.dataset.tab) return;
    selectShopTab(tab.dataset.tab, false);
  }

  function onShopTabsKeydown(e) {
    if (!shopTabsEl) return;
    const current = e.target && e.target.closest ? e.target.closest('.shop-tab') : null;
    if (!current) return;
    const tabs = Array.from(shopTabsEl.querySelectorAll('.shop-tab'));
    const idx = tabs.indexOf(current);
    if (idx < 0) return;
    let next = null;
    if (e.key === 'ArrowRight') next = tabs[(idx + 1) % tabs.length];
    else if (e.key === 'ArrowLeft') next = tabs[(idx - 1 + tabs.length) % tabs.length];
    else if (e.key === 'Home') next = tabs[0];
    else if (e.key === 'End') next = tabs[tabs.length - 1];
    else return;
    e.preventDefault();
    e.stopPropagation();
    if (next) selectShopTab(next.dataset.tab, true);
  }

  function togglePause() {
    if (state === 'playing') pauseGame();
    else if (state === 'paused') resumeGame();
  }

  function pauseGame() {
    if (state !== 'playing') return;
    state = 'paused';
    runPauses++;
    trackEvent('pause', { score, elapsedMs: Math.round(worldT * 1000), auto: !!(document.hidden), attempt: runCounter });
    setShown(pauseEl, true);
    setShown(btnPause, false);
    announceAlert('Пауза. Счёт ' + score + '.');
    try { btnResume.focus({ preventScroll: true }); } catch (e) { /* старые браузеры */ }
  }

  function resumeGame() {
    if (state !== 'paused') return;
    state = 'playing';
    trackEvent('resume', { score, elapsedMs: Math.round(worldT * 1000), attempt: runCounter });
    setShown(pauseEl, false);
    setShown(btnPause, true);
    Sound.click();
    announceStatus('Полёт продолжен. Счёт ' + score + '.');
    // Не оставляем фокус на скрытой кнопке паузы: иначе Space/Enter попадут в неё, а не во взмах.
    try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (e) { /* ignore */ }
  }

  function primaryAction() {
    if (state === 'menu') {
      if (!wardrobeOpen && !awardsOpen) startGame();
    }
    else if (state === 'playing') flap();
    else if (state === 'paused') resumeGame();
    else if (state === 'gameover') {
      if (performance.now() - overShownAt > 280) startGame();
    }
  }

  /* ============================================================
     ОТРИСОВКА
     ============================================================ */

  /* ---------- Небо, солнце, облака ---------- */
  const CLOUDS = [
    { x: 60, y: 108, s: 0.62, sp: 0.026, a: 0.8, c: '#E9F6FD' },
    { x: 300, y: 92, s: 0.86, sp: 0.044, a: 0.93, c: '#FFFFFF' },
    { x: 452, y: 248, s: 0.56, sp: 0.06, a: 0.82, c: '#F4FBFF' },
    { x: 148, y: 232, s: 0.48, sp: 0.08, a: 0.68, c: '#EAF7FD' },
    { x: 336, y: 332, s: 0.68, sp: 0.105, a: 0.8, c: '#FFFFFF' },
    { x: 36, y: 392, s: 0.42, sp: 0.13, a: 0.68, c: '#ECF8FE' }
  ];
  if (H > 820) {
    // Дополнительные облака для высоких экранов смартфонов.
    CLOUDS.push(
      { x: 88, y: H * 0.54, s: 0.5, sp: 0.055, a: 0.76, c: '#F2FAFE' },
      { x: 404, y: H * 0.66, s: 0.66, sp: 0.085, a: 0.84, c: '#FFFFFF' },
      { x: 38, y: H * 0.72, s: 0.4, sp: 0.12, a: 0.62, c: '#EAF7FD' }
    );
  }

  function drawSky() {
    const g = ctx.createLinearGradient(0, -30, 0, GROUND_Y);
    g.addColorStop(0, '#4b98cf');
    g.addColorStop(0.36, '#7cc2e4');
    g.addColorStop(0.68, '#bfe4ee');
    g.addColorStop(0.88, '#ffe8bf');
    g.addColorStop(1, '#ffdca0');
    ctx.fillStyle = g;
    ctx.fillRect(-40, -40, W + 80, H + 80);

    const sx = 364, sy = 182 + (H - 720) * 0.24;
    const glow = ctx.createRadialGradient(sx, sy, 8, sx, sy, 235);
    glow.addColorStop(0, 'rgba(255,246,205,0.95)');
    glow.addColorStop(0.2, 'rgba(255,238,176,0.55)');
    glow.addColorStop(0.55, 'rgba(255,230,170,0.17)');
    glow.addColorStop(1, 'rgba(255,230,170,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sx - 250, sy - 250, 500, 500);

    ctx.fillStyle = '#FFF3C4';
    ctx.beginPath(); ctx.arc(sx, sy, 55, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,248,214,0.55)';
    ctx.beginPath(); ctx.arc(sx, sy, 67, 0, TAU); ctx.fill();
    ctx.fillStyle = '#FFF3C4';
    ctx.beginPath(); ctx.arc(sx, sy, 55, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath(); ctx.arc(sx - 17, sy - 18, 22, 0, TAU); ctx.fill();
  }

  function drawCloud(x, y, s, alpha, color) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.beginPath();
    ctx.arc(-32, 4, 20, 0, TAU);
    ctx.arc(-10, -8, 26, 0, TAU);
    ctx.arc(16, -14, 24, 0, TAU);
    ctx.arc(37, 0, 19, 0, TAU);
    ctx.arc(10, 8, 24, 0, TAU);
    ctx.rect(-52, 4, 108, 23);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    ctx.ellipse(8, -22, 22, 9, -0.15, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function drawClouds() {
    const span = W + 300;
    for (const cl of CLOUDS) {
      let x = (cl.x - bgScroll * cl.sp) % span;
      if (x < -150) x += span;
      drawCloud(x - 60, cl.y, cl.s, cl.a, cl.c);
    }
  }

  /* ---------- Силуэты города на горизонте ---------- */
  function makeSkyline(seed, cfg) {
    const r = mulberry32(seed);
    const items = [];
    let x = 0;
    while (x < cfg.span) {
      const w = Math.round(cfg.minW + r() * (cfg.maxW - cfg.minW));
      const h = Math.round(cfg.minH + r() * (cfg.maxH - cfg.minH));
      const tone = Math.floor(r() * cfg.colors);
      const rr = r();
      let roof = 'flat';
      if (cfg.detail) {
        if (rr > 0.84) roof = 'pitched';
        else if (rr > 0.7) roof = 'tank';
        else if (rr > 0.58) roof = 'antenna';
        else if (rr > 0.48) roof = 'chimney';
      } else {
        if (rr > 0.88) roof = 'pitched';
        else if (rr > 0.74) roof = 'tank';
        else if (rr > 0.62) roof = 'antenna';
      }
      const wins = [];
      if (cfg.detail) {
        const cols = Math.max(1, Math.floor((w - 12) / 13));
        const rows = Math.max(1, Math.floor((h - 20) / 17));
        const offX = (w - (cols * 13 - 5)) / 2 + 2;
        for (let ry = 0; ry < rows; ry++) {
          for (let cx = 0; cx < cols; cx++) {
            if (r() < 0.88) wins.push({ dx: offX + cx * 13, dy: 12 + ry * 17, lit: r() < 0.3 });
          }
        }
      }
      items.push({ x: Math.round(x), w, h, tone, roof, wins });
      x += Math.max(22, w - 2);
    }
    return { items, total: Math.round(x), phase: 0 };
  }

  const FAR_COLORS = ['#9DC9DC', '#A8D2E2', '#95C3D8'];
  const MID_COLORS = ['#6F9FBD', '#6391B1', '#7AA8C4'];
  const FAR = makeSkyline(11, { span: 1100, minW: 34, maxW: 80, minH: 70, maxH: 195, colors: FAR_COLORS.length, detail: false });
  FAR.phase = 140;
  const MID = makeSkyline(29, { span: 1200, minW: 46, maxW: 100, minH: 62, maxH: 150, colors: MID_COLORS.length, detail: true });
  MID.phase = 320;

  function drawSkyline(layer, colors, factor, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    const off = (((bgScroll * factor + layer.phase) % layer.total) + layer.total) % layer.total;
    for (let k = 0; k < 2; k++) {
      const shift = -off + k * layer.total;
      for (const b of layer.items) {
        const x = shift + b.x;
        if (x > W + 20 || x + b.w < -20) continue;
        const top = GROUND_Y - b.h;
        ctx.fillStyle = colors[b.tone];
        ctx.fillRect(x, top, b.w, b.h + 2);
        if (b.roof === 'pitched') {
          ctx.beginPath();
          ctx.moveTo(x - 3, top + 1);
          ctx.lineTo(x + b.w * 0.5, top - 14 - b.h * 0.07);
          ctx.lineTo(x + b.w + 3, top + 1);
          ctx.closePath();
          ctx.fill();
        } else if (b.roof === 'tank') {
          ctx.fillRect(x + b.w * 0.56, top - 17, 17, 15);
          ctx.fillRect(x + b.w * 0.56 + 3, top - 3, 2.5, 4);
          ctx.fillRect(x + b.w * 0.56 + 12, top - 3, 2.5, 4);
          ctx.beginPath();
          ctx.moveTo(x + b.w * 0.56 - 1, top - 17);
          ctx.lineTo(x + b.w * 0.56 + 8.5, top - 23);
          ctx.lineTo(x + b.w * 0.56 + 18, top - 17);
          ctx.closePath();
          ctx.fill();
        } else if (b.roof === 'antenna') {
          ctx.fillRect(x + b.w * 0.62, top - 30, 2, 30);
          ctx.fillRect(x + b.w * 0.62 - 4, top - 23, 10, 1.8);
        } else if (b.roof === 'chimney') {
          ctx.fillRect(x + b.w * 0.68, top - 14, 9, 15);
          ctx.fillRect(x + b.w * 0.68 - 2, top - 16, 13, 4);
        }
        ctx.fillStyle = 'rgba(255,255,255,0.11)';
        ctx.fillRect(x, top, b.w, 2.5);
        for (const wd of b.wins) {
          ctx.fillStyle = wd.lit ? 'rgba(255,231,165,0.84)' : 'rgba(38,66,104,0.22)';
          ctx.fillRect(x + wd.dx, top + wd.dy, 5, 8);
        }
      }
    }
    ctx.restore();
  }

  function drawHaze() {
    const g = ctx.createLinearGradient(0, GROUND_Y - 190, 0, GROUND_Y);
    g.addColorStop(0, 'rgba(255,226,178,0)');
    g.addColorStop(1, 'rgba(255,224,174,0.34)');
    ctx.fillStyle = g;
    ctx.fillRect(0, GROUND_Y - 190, W, 190);
  }

  /* ---------- Дома-препятствия ---------- */
  function drawPeg(cx, cy) {
    rrPath(ctx, cx - 2.1, cy - 4.6, 4.2, 9.2, 1.8);
    ctx.fillStyle = '#C99A62'; ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 1.7; ctx.stroke();
  }

  function drawWindow(o, cx, cy, k, isTop) {
    const p = o.palette;
    const seed = (o.idx * 7 + k * 13 + (isTop ? 5 : 0)) % 9;
    const lit = seed < 3;
    const shutters = ((o.idx + k + (isTop ? 1 : 0)) % 3 === 0);

    if (shutters) {
      ctx.strokeStyle = INK; ctx.lineWidth = 2.2; ctx.lineJoin = 'round';
      for (const s of [-1, 1]) {
        const sx = cx + s * 24;
        rrPath(ctx, sx - 6, cy - 19, 12, 38, 2.5);
        ctx.fillStyle = p.accent; ctx.fill(); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,240,214,0.4)'; ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(sx - 3.2, cy - 14); ctx.lineTo(sx + 3.2, cy - 14);
        ctx.moveTo(sx - 3.2, cy - 2); ctx.lineTo(sx + 3.2, cy - 2);
        ctx.moveTo(sx - 3.2, cy + 10); ctx.lineTo(sx + 3.2, cy + 10);
        ctx.stroke();
        ctx.strokeStyle = INK; ctx.lineWidth = 2.2;
      }
    }

    // Рама
    rrPath(ctx, cx - 17, cy - 21, 34, 42, 4);
    ctx.fillStyle = p.trim; ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 2.6; ctx.stroke();

    // Стекло
    rrPath(ctx, cx - 11.5, cy - 15.5, 23, 31, 2.2);
    const gg = ctx.createLinearGradient(0, cy - 15, 0, cy + 16);
    if (lit) { gg.addColorStop(0, '#FFEAA6'); gg.addColorStop(1, '#FFC95C'); }
    else { gg.addColorStop(0, '#CDEFF6'); gg.addColorStop(1, '#8FCBDF'); }
    ctx.fillStyle = gg; ctx.fill();
    ctx.save(); rrPath(ctx, cx - 11.5, cy - 15.5, 23, 31, 2.2); ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,0.34)';
    ctx.beginPath();
    ctx.moveTo(cx - 12, cy + 3); ctx.lineTo(cx + 5, cy - 16);
    ctx.lineTo(cx + 12, cy - 16); ctx.lineTo(cx - 12, cy + 11);
    ctx.closePath(); ctx.fill();
    if (!lit) {
      ctx.fillStyle = 'rgba(255,255,255,0.26)';
      ctx.beginPath();
      ctx.moveTo(cx - 12, cy + 15); ctx.lineTo(cx - 3, cy - 16);
      ctx.lineTo(cx + 1, cy - 16); ctx.lineTo(cx - 8, cy + 15);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    rrPath(ctx, cx - 11.5, cy - 15.5, 23, 31, 2.2);
    ctx.strokeStyle = 'rgba(46,42,74,0.5)'; ctx.lineWidth = 1.8; ctx.stroke();

    // Переплёт
    ctx.strokeStyle = lit ? 'rgba(116,76,36,0.62)' : 'rgba(40,76,108,0.52)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 15.5); ctx.lineTo(cx, cy + 15.5);
    ctx.moveTo(cx - 11.5, cy - 1); ctx.lineTo(cx + 11.5, cy - 1);
    ctx.stroke();

    // Подоконник
    rrPath(ctx, cx - 20, cy + 21, 40, 5.5, 2);
    ctx.fillStyle = p.trim; ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 2.2; ctx.stroke();

    // Ящик с цветами на первом этаже
    if (!isTop && k === 0 && o.idx % 2 === 0) {
      ctx.fillStyle = '#69A36D';
      ctx.beginPath(); ctx.arc(cx - 11, cy + 24, 5.6, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(cx - 2, cy + 22, 6.4, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(cx + 8, cy + 24, 5.4, 0, TAU); ctx.fill();
      ctx.fillStyle = '#86BB7E';
      ctx.beginPath(); ctx.arc(cx - 5, cy + 25, 4.2, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(cx + 4, cy + 26, 3.8, 0, TAU); ctx.fill();
      const fl = [['#FF8B7B', -11, 21], ['#FFE08A', -1, 19], ['#FFF6E6', 8, 21], ['#FFAB91', 3, 26]];
      for (const [col, fx, fy] of fl) {
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(cx + fx, cy + fy, 2.4, 0, TAU); ctx.fill();
      }
      rrPath(ctx, cx - 18, cy + 23, 36, 9, 2.5);
      ctx.fillStyle = '#8C5A45'; ctx.fill();
      ctx.strokeStyle = INK; ctx.lineWidth = 2.3; ctx.stroke();
      ctx.strokeStyle = 'rgba(255,228,198,0.28)'; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(cx - 14, cy + 26.5); ctx.lineTo(cx + 14, cy + 26.5); ctx.stroke();
    }
  }

  function drawCornice(x, bandY, p) {
    rrPath(ctx, x - 6, bandY, OB_W + 12, 19, 5);
    ctx.fillStyle = p.trim; ctx.fill();
    ctx.save(); rrPath(ctx, x - 6, bandY, OB_W + 12, 19, 5); ctx.clip();
    ctx.fillStyle = p.accent; ctx.globalAlpha = 0.6;
    ctx.fillRect(x - 6, bandY + 13, OB_W + 12, 2.8);
    ctx.globalAlpha = 0.72; ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(x - 6, bandY + 3.2, OB_W + 12, 1.8);
    ctx.restore();
    rrPath(ctx, x - 6, bandY, OB_W + 12, 19, 5);
    ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.stroke();
  }

  function drawFacadeHalf(o, isTop) {
    const x = o.x, w = OB_W, p = o.palette;
    const y0 = isTop ? -70 : o.gapBottom;
    const y1 = isTop ? o.gapTop : GROUND_Y + 4;
    const h = y1 - y0;
    if (h <= 2) return;

    rrPath(ctx, x, y0, w, h, 8);
    const grd = ctx.createLinearGradient(x, 0, x + w, 0);
    grd.addColorStop(0, p.wall); grd.addColorStop(0.68, p.wall); grd.addColorStop(1, p.shade);
    ctx.fillStyle = grd; ctx.fill();

    // Кирпичная кладка и блик слева
    ctx.save(); rrPath(ctx, x, y0, w, h, 8); ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(x + 2, y0, 5, h);
    ctx.strokeStyle = 'rgba(46,42,74,0.105)'; ctx.lineWidth = 1.5;
    const edge = isTop ? y1 : y0, dir = isTop ? -1 : 1;
    for (let row = 0; row < 30; row++) {
      const ey = edge + dir * (20 + row * 22);
      if (ey < y0 - 10 || ey > y1 + 10) continue;
      ctx.beginPath(); ctx.moveTo(x, ey); ctx.lineTo(x + w, ey); ctx.stroke();
      const stagger = (row % 2) ? 9 : 28;
      for (let bx = x + stagger; bx < x + w; bx += 38) {
        ctx.beginPath(); ctx.moveTo(bx, ey); ctx.lineTo(bx, ey + 22); ctx.stroke();
      }
    }
    ctx.restore();

    rrPath(ctx, x, y0, w, h, 8);
    ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.stroke();

    // Окна
    const cx = x + w / 2;
    if (isTop) {
      for (let k = 0; k < 20; k++) {
        const cy = y1 - 54 - k * 66;
        if (cy + 25 < y0) break;
        if (cy + 25 > y1 - 22) continue;
        drawWindow(o, cx, cy, k, true);
      }
    } else {
      for (let k = 0; k < 20; k++) {
        const cy = y0 + 54 + k * 66;
        if (cy - 25 > GROUND_Y - 16) break;
        if (cy - 25 < y0 + 22) continue;
        drawWindow(o, cx, cy, k, false);
      }
    }

    // Карниз, обращённый к просвету
    drawCornice(x, isTop ? y1 - 17 : y0 - 2, p);
  }

  /* ---------- Голубь ---------- */
  function drawPigeonAt(cx, cy, t, phase) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.strokeStyle = INK;
    const flap = Math.sin(t * 15 + phase);

    // Хвост
    ctx.fillStyle = '#76849F'; ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(13, -2); ctx.lineTo(31, -8); ctx.quadraticCurveTo(35, -6, 31, -3);
    ctx.lineTo(34, 1); ctx.quadraticCurveTo(35, 4, 30, 4);
    ctx.lineTo(30, 7); ctx.quadraticCurveTo(29, 9, 26, 6); ctx.lineTo(12, 5);
    ctx.closePath(); ctx.fill(); ctx.stroke();

    // Лапки
    ctx.lineWidth = 1.9; ctx.strokeStyle = '#B85A4C';
    ctx.beginPath();
    ctx.moveTo(-5, 14); ctx.lineTo(-5, 19); ctx.lineTo(-9, 20.5);
    ctx.moveTo(-5, 19); ctx.lineTo(-1, 20.5);
    ctx.moveTo(3, 15); ctx.lineTo(3, 19); ctx.lineTo(7, 20.5);
    ctx.moveTo(3, 19); ctx.lineTo(-1, 20.5);
    ctx.stroke();
    ctx.strokeStyle = INK;

    // Дальнее крыло
    ctx.save();
    ctx.translate(7, -6); ctx.rotate(-0.15 - flap * 0.35);
    ctx.fillStyle = '#6E7C97'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.ellipse(0, -8, 9, 19, 0.3, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.restore();

    // Тело
    ctx.fillStyle = '#9BAAC4';
    ctx.beginPath(); ctx.ellipse(0, 2, 21, 15.5, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 2.8; ctx.stroke();
    ctx.save();
    ctx.beginPath(); ctx.ellipse(0, 2, 21, 15.5, 0, 0, TAU); ctx.clip();
    ctx.fillStyle = '#C4D0E4';
    ctx.beginPath(); ctx.ellipse(-3, 12, 17, 9, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(94,184,174,0.85)';
    ctx.beginPath(); ctx.ellipse(-7, -2, 8.5, 5, -0.4, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.beginPath(); ctx.ellipse(0, 2, 21, 15.5, 0, 0, TAU);
    ctx.strokeStyle = INK; ctx.lineWidth = 2.8; ctx.stroke();

    // Голова
    ctx.fillStyle = '#8E9DB9';
    ctx.beginPath(); ctx.arc(-15, -10, 11, 0, TAU); ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 2.8; ctx.stroke();
    // Радужное пятнышко на шее
    ctx.fillStyle = '#57B8AA';
    ctx.beginPath(); ctx.ellipse(-10, -0.5, 6, 4.2, -0.5, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(140,112,200,0.65)';
    ctx.beginPath(); ctx.ellipse(-12.5, -3.6, 4, 2.3, -0.5, 0, TAU); ctx.fill();

    // Клюв
    ctx.beginPath();
    ctx.moveTo(-24, -12); ctx.lineTo(-35, -8.5); ctx.lineTo(-24, -5.5);
    ctx.closePath();
    ctx.fillStyle = '#F4A85C'; ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 2.4; ctx.stroke();

    // Глаз
    ctx.beginPath(); ctx.arc(-19, -13, 4.3, 0, TAU);
    ctx.fillStyle = '#FFF9EC'; ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.arc(-20.2, -13, 2.1, 0, TAU);
    ctx.fillStyle = INK; ctx.fill();
    ctx.beginPath(); ctx.arc(-20.9, -13.8, 0.8, 0, TAU);
    ctx.fillStyle = '#FFFFFF'; ctx.fill();
    // Сердитая бровь
    ctx.strokeStyle = INK; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-24.5, -18); ctx.lineTo(-17, -16.5); ctx.stroke();

    // Ближнее крыло
    ctx.save();
    ctx.translate(-1, -5); ctx.rotate(0.1 + flap * 0.9);
    ctx.fillStyle = '#8392AD'; ctx.strokeStyle = INK; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.ellipse(-6, 2, 10.5, 20, 0.55, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(46,42,74,0.5)'; ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-8, 4); ctx.quadraticCurveTo(-4, 8, -2, 14);
    ctx.moveTo(-3, 2); ctx.quadraticCurveTo(1, 6, 2, 11);
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  /* ---------- Бельё на верёвке ---------- */
  function drawClothItem(o, it) {
    const cx = o.x + it.u;
    const top = it.top - 0.5;
    const h = it.h;
    ctx.save();
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.strokeStyle = INK;

    if (it.kind === 'sheet') {
      const w = it.w, l = cx - w / 2, r = cx + w / 2;
      const path = () => {
        ctx.beginPath();
        ctx.moveTo(l, top + 3);
        ctx.quadraticCurveTo(l, top, l + 3, top);
        ctx.lineTo(r - 3, top);
        ctx.quadraticCurveTo(r, top, r, top + 3);
        ctx.lineTo(r, top + h - 6);
        ctx.quadraticCurveTo(r - w * 0.12, top + h + 3, r - w * 0.25, top + h - 2);
        ctx.quadraticCurveTo(cx, top + h + 2.5, l + w * 0.25, top + h - 2);
        ctx.quadraticCurveTo(l + w * 0.12, top + h + 3, l, top + h - 6);
        ctx.closePath();
      };
      path(); ctx.fillStyle = '#FFF8EA'; ctx.fill();
      ctx.save(); path(); ctx.clip();
      ctx.fillStyle = '#F2907F';
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 3; col++) {
          const dx = l + 8 + col * 10.5 + (row % 2 ? 4.6 : 0);
          const dy = top + 10 + row * 11;
          ctx.beginPath(); ctx.arc(dx, dy, 2.45, 0, TAU); ctx.fill();
        }
      }
      rrPath(ctx, cx - 16, top + h - 20, 11.5, 10.5, 2);
      ctx.fillStyle = '#7CC4BD'; ctx.fill();
      ctx.strokeStyle = 'rgba(46,42,74,0.78)'; ctx.lineWidth = 1.3; ctx.stroke();
      ctx.strokeStyle = 'rgba(255,248,234,0.85)'; ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(cx - 13.8, top + h - 18); ctx.lineTo(cx - 13.8, top + h - 11.5);
      ctx.moveTo(cx - 10.8, top + h - 18); ctx.lineTo(cx - 10.8, top + h - 11.5);
      ctx.stroke();
      ctx.restore();
      path(); ctx.strokeStyle = INK; ctx.lineWidth = 2.6; ctx.stroke();
      drawPeg(l + 4, top - 2.2);
      drawPeg(r - 4, top - 2.2);
    } else if (it.kind === 'sock') {
      const path = () => {
        ctx.beginPath();
        ctx.moveTo(cx - 6.5, top);
        ctx.lineTo(cx + 6.5, top);
        ctx.lineTo(cx + 6.5, top + h - 13);
        ctx.quadraticCurveTo(cx + 8, top + h - 9, cx + 12.5, top + h - 9);
        ctx.quadraticCurveTo(cx + 17, top + h - 9, cx + 16.5, top + h - 4);
        ctx.quadraticCurveTo(cx + 16, top + h, cx + 11, top + h);
        ctx.lineTo(cx - 0.5, top + h);
        ctx.quadraticCurveTo(cx - 6.5, top + h, cx - 6.5, top + h - 8);
        ctx.closePath();
      };
      path(); ctx.fillStyle = '#F3B45A'; ctx.fill();
      ctx.save(); path(); ctx.clip();
      ctx.fillStyle = '#FFF1D4';
      ctx.fillRect(cx - 8, top + 11.5, 16, 3.4);
      ctx.fillRect(cx - 8, top + 17.5, 16, 3.4);
      ctx.beginPath(); ctx.ellipse(cx + 12.2, top + h - 4.6, 5.4, 5.6, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(cx - 0.5, top + h - 1.5, 8, 3.2, 0, 0, TAU); ctx.fill();
      ctx.restore();
      path(); ctx.strokeStyle = INK; ctx.lineWidth = 2.6; ctx.stroke();
      ctx.strokeStyle = 'rgba(46,42,74,0.35)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(cx - 6.5, top + 7); ctx.lineTo(cx + 6.5, top + 7); ctx.stroke();
      drawPeg(cx + 0.5, top - 2.2);
    } else if (it.kind === 'shirt') {
      const path = () => {
        ctx.beginPath();
        ctx.moveTo(cx - 9, top + 1.5);
        ctx.lineTo(cx - 19, top + 9.5);
        ctx.lineTo(cx - 14.2, top + 20.5);
        ctx.lineTo(cx - 11, top + 16);
        ctx.lineTo(cx - 11, top + h - 4);
        ctx.quadraticCurveTo(cx - 11, top + h, cx - 6, top + h);
        ctx.lineTo(cx + 6, top + h);
        ctx.quadraticCurveTo(cx + 11, top + h, cx + 11, top + h - 4);
        ctx.lineTo(cx + 11, top + 16);
        ctx.lineTo(cx + 14.2, top + 20.5);
        ctx.lineTo(cx + 19, top + 9.5);
        ctx.lineTo(cx + 9, top + 1.5);
        ctx.quadraticCurveTo(cx, top + 8.5, cx - 9, top + 1.5);
        ctx.closePath();
      };
      path(); ctx.fillStyle = '#69B9B0'; ctx.fill();
      ctx.save(); path(); ctx.clip();
      ctx.fillStyle = 'rgba(255,243,222,0.9)';
      ctx.fillRect(cx - 13, top + h - 17, 26, 3.4);
      ctx.fillRect(cx - 13, top + h - 10.5, 26, 3.4);
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.beginPath(); ctx.moveTo(cx - 13, top + 16); ctx.lineTo(cx - 3, top + 4); ctx.lineTo(cx + 1, top + 4); ctx.lineTo(cx - 9, top + 16); ctx.closePath(); ctx.fill();
      ctx.restore();
      path(); ctx.strokeStyle = INK; ctx.lineWidth = 2.6; ctx.stroke();
      // Ворот
      ctx.strokeStyle = '#FFF3DE'; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(cx - 8, top + 2.8); ctx.quadraticCurveTo(cx, top + 9.2, cx + 8, top + 2.8); ctx.stroke();
      // Кармашек
      rrPath(ctx, cx + 2.5, top + 13.5, 7.6, 9, 1.5);
      ctx.fillStyle = '#FFF3DE'; ctx.fill();
      ctx.strokeStyle = 'rgba(46,42,74,0.55)'; ctx.lineWidth = 1.4; ctx.stroke();
      drawPeg(cx - 5.5, top - 1.8);
      drawPeg(cx + 5.5, top - 1.8);
    } else {
      // Полотенце в полоску
      const w = it.w, l = cx - w / 2, r = cx + w / 2;
      const path = () => { rrPath(ctx, l, top, w, h, 2.4); };
      path(); ctx.fillStyle = '#FFF4E2'; ctx.fill();
      ctx.save(); path(); ctx.clip();
      ctx.fillStyle = '#EE8B78';
      ctx.fillRect(l + 4, top, 4, h);
      ctx.fillRect(r - 8, top, 4, h);
      ctx.fillStyle = '#F4B860';
      ctx.fillRect(cx - 1.5, top, 3, h);
      ctx.fillStyle = 'rgba(46,42,74,0.12)';
      ctx.fillRect(l, top + 7, w, 2);
      ctx.fillStyle = 'rgba(255,255,255,0.3)';
      ctx.fillRect(l, top, w, 3);
      ctx.restore();
      path(); ctx.strokeStyle = INK; ctx.lineWidth = 2.6; ctx.stroke();
      drawPeg(l + 4, top - 2.2);
      drawPeg(r - 4, top - 2.2);
    }
    ctx.restore();
  }

  function drawLaundry(o) {
    const x = o.x, y0 = o.gapTop + ROPE_Y0;
    ctx.save();
    ctx.lineCap = 'round';
    // Верёвка
    ctx.beginPath();
    ctx.moveTo(x + ROPE_INSET, y0);
    ctx.quadraticCurveTo(x + OB_W / 2, y0 + 2 * ROPE_SAG, x + OB_W - ROPE_INSET, y0);
    ctx.strokeStyle = INK; ctx.lineWidth = 5.2; ctx.stroke();
    ctx.strokeStyle = '#EBCF98'; ctx.lineWidth = 2.6; ctx.stroke();
    ctx.setLineDash([2.2, 4.4]);
    ctx.strokeStyle = 'rgba(140,96,54,0.78)'; ctx.lineWidth = 1.1; ctx.stroke();
    ctx.setLineDash([]);
    // Бельё
    for (const it of o.items) drawClothItem(o, it);
    // Узелки на стене
    for (const ax of [x + ROPE_INSET, x + OB_W - ROPE_INSET]) {
      ctx.beginPath(); ctx.arc(ax, y0, 4.2, 0, TAU);
      ctx.fillStyle = '#EBCF98'; ctx.fill();
      ctx.strokeStyle = INK; ctx.lineWidth = 2.3; ctx.stroke();
    }
    ctx.restore();
  }

  function drawObstacles() {
    for (const o of obstacles) {
      if (o.x > W + 70 || o.x + OB_W < -70) continue;
      drawFacadeHalf(o, true);
      drawFacadeHalf(o, false);
      if (o.type === 'laundry') drawLaundry(o);
      else if (o.type === 'pigeon') {
        const p = pigeonAt(o, worldT);
        drawPigeonAt(p.x, p.y, worldT, o.pigeon.phase);
      }
    }
  }

  /* ---------- Герой ---------- */
  function drawWing(c, side, waveT, kick, skin) {
    const wave = Math.sin(waveT + (side > 0 ? 0 : 0.7));
    const lift = clamp(0.5 + 0.27 * wave + 0.37 * kick, 0, 1);
    const rot = lerp(0.5, -1.0, lift);
    c.save();
    c.translate(side * 26.5, -1);
    if (side < 0) c.scale(-1, 1);
    c.rotate(rot);
    c.beginPath();
    c.moveTo(0, 0);
    c.bezierCurveTo(5, -24, 24, -39, 42, -27);
    c.bezierCurveTo(47, -23, 47, -17, 44, -12);
    c.bezierCurveTo(34, 4, 16, 9, 0, 0);
    c.closePath();
    c.lineJoin = 'round'; c.lineCap = 'round';
    c.strokeStyle = INK; c.lineWidth = 7.6; c.stroke();
    c.strokeStyle = skin.rope; c.lineWidth = 3.4; c.stroke();
    c.setLineDash([2.4, 5]);
    c.strokeStyle = skin.ropeDash; c.lineWidth = 1.25; c.stroke();
    c.setLineDash([]);
    c.restore();
  }

  const CRACKS = [
    [[-22, -19], [-19, -13], [-22.5, -9], [-19.5, -4], [-21, 0]],
    [[30, 7], [24, 4.5], [20.5, 8.5], [15, 6], [12.5, 9]],
    [[27, 19], [23, 15.5], [17.5, 17], [15, 13.5], [11, 15.5]],
    [[-30, -5], [-24.5, -2], [-25.5, 4], [-21, 7.5], [-22, 12]],
    [[1, -19], [-1, -15.5], [2.5, -12.5], [-0.5, -9], [1, -6.5]]
  ];

  function drawCracks(c, level, skin) {
    c.lineCap = 'round'; c.lineJoin = 'round';
    for (let i = 0; i < level && i < CRACKS.length; i++) {
      const pts = CRACKS[i];
      const trace = () => {
        c.beginPath();
        c.moveTo(pts[0][0], pts[0][1]);
        for (let j = 1; j < pts.length; j++) c.lineTo(pts[j][0], pts[j][1]);
      };
      if (skin.crackGlow) {
        trace(); c.strokeStyle = skin.crackGlow; c.lineWidth = 5; c.stroke();
      }
      trace(); c.strokeStyle = skin.crack; c.lineWidth = 1.9; c.stroke();
    }
  }

  function drawFace(c, o, skin) {
    const dead = !!o.dead;
    const fear = dead ? 0 : clamp(o.fear || 0, 0, 1);
    const strain = dead ? 0 : clamp(o.strain || 0, 0, 1);
    const lookX = o.lookX || 0;
    const lookY = o.lookY || 0;
    const L = -9.8, R = 5.2, EY = -3.6;

    // Румянец
    c.fillStyle = skin.cheek || 'rgba(255,172,150,0.4)';
    c.beginPath(); c.ellipse(-16.4, 4.8, 3.9, 2.5, 0, 0, TAU); c.fill();
    c.beginPath(); c.ellipse(12.2, 5, 3.4, 2.3, 0, 0, TAU); c.fill();

    // Глаза
    if (dead) {
      c.strokeStyle = INK; c.lineWidth = 2.9; c.lineCap = 'round';
      for (const ex of [L, R]) {
        c.beginPath();
        c.moveTo(ex - 3.7, EY - 3.7); c.lineTo(ex + 3.7, EY + 3.7);
        c.moveTo(ex + 3.7, EY - 3.7); c.lineTo(ex - 3.7, EY + 3.7);
        c.stroke();
      }
    } else if (o.blink) {
      c.strokeStyle = INK; c.lineWidth = 2.4; c.lineCap = 'round';
      for (const ex of [L, R]) {
        c.beginPath();
        c.moveTo(ex - 4.2, EY + 0.4);
        c.quadraticCurveTo(ex, EY + 3, ex + 4.2, EY + 0.4);
        c.stroke();
      }
    } else {
      const eyeRx = 5.5 + fear * 0.45;
      const eyeRy = 6.3 + fear * 1.25 - strain * 0.65;
      for (const ex of [L, R]) {
        c.beginPath(); c.ellipse(ex, EY, eyeRx, eyeRy, 0, 0, TAU);
        c.fillStyle = '#FFF9EC'; c.fill();
        c.strokeStyle = INK; c.lineWidth = 2.3; c.stroke();
        const px = ex + 1.15 + lookX;
        const py = EY + clamp(lookY, -2.2, 2.4);
        const pr = 2.65 - fear * 0.45;
        c.beginPath(); c.arc(px, py, pr, 0, TAU);
        c.fillStyle = '#2A2038'; c.fill();
        c.beginPath(); c.arc(px - 0.85, py - 0.9, 0.82, 0, TAU);
        c.fillStyle = '#FFFFFF'; c.fill();
      }
    }

    // Брови
    if (!dead) {
      const innerY = -12.9 + strain * 2.3 - fear * 2.5;
      const outerY = -12.4 - strain * 1.5 + fear * 1.2;
      c.strokeStyle = INK; c.lineWidth = 2.5; c.lineCap = 'round';
      c.beginPath();
      c.moveTo(-15.2, outerY); c.lineTo(-4.4, innerY);
      c.moveTo(11.6, outerY); c.lineTo(1.4, innerY);
      c.stroke();
    }

    // Рот
    const mx = -1.8, my = 8.4;
    if (dead) {
      c.beginPath(); c.ellipse(mx, my + 0.5, 4.1, 4.8, 0, 0, TAU);
      c.fillStyle = '#4A1C2C'; c.fill();
      c.strokeStyle = INK; c.lineWidth = 2.2; c.stroke();
      c.beginPath(); c.ellipse(mx + 0.5, my + 3, 2.4, 1.5, 0, 0, TAU);
      c.fillStyle = '#EF8A7E'; c.fill();
    } else if (fear > 0.3) {
      c.beginPath(); c.ellipse(mx, my, 2.5 + 2.1 * fear, 2 + 3.2 * fear, 0, 0, TAU);
      c.fillStyle = '#4A1C2C'; c.fill();
      c.strokeStyle = INK; c.lineWidth = 2.1; c.stroke();
    } else if (strain > 0.28) {
      c.beginPath(); c.arc(mx, 6.7, 4.1, 0.18 * Math.PI, 0.82 * Math.PI);
      c.strokeStyle = INK; c.lineWidth = 2.4; c.lineCap = 'round'; c.stroke();
    } else {
      c.beginPath(); c.moveTo(mx - 3.3, 7.5); c.quadraticCurveTo(mx, 10.3, mx + 3.5, 7.3);
      c.strokeStyle = INK; c.lineWidth = 2.4; c.lineCap = 'round'; c.stroke();
    }

    // Капелька пота при сильном падении
    if (!dead && fear > 0.72) {
      c.fillStyle = 'rgba(190,234,250,0.95)';
      c.strokeStyle = INK; c.lineWidth = 1.4;
      c.beginPath();
      c.moveTo(19, -17); c.quadraticCurveTo(23.5, -11, 21.6, -9); c.quadraticCurveTo(18.5, -8, 17.5, -11); c.quadraticCurveTo(17, -14, 19, -17);
      c.closePath(); c.fill(); c.stroke();
    }
  }

  // Аксессуары из мастерской рисуются в локальных координатах кирпича.
  function drawAccessory(c, id) {
    if (!id || id === 'none') return;
    c.save();
    c.lineJoin = 'round'; c.lineCap = 'round'; c.strokeStyle = INK;
    if (id === 'helmet') {
      c.beginPath();
      c.moveTo(-21, -16);
      c.bezierCurveTo(-21, -31, -12, -39, 0, -39);
      c.bezierCurveTo(12, -39, 21, -31, 21, -16);
      c.closePath();
      c.fillStyle = '#F7C948'; c.fill(); c.lineWidth = 3; c.stroke();
      c.beginPath(); c.moveTo(-13, -25); c.quadraticCurveTo(-8, -33, 1, -34);
      c.strokeStyle = 'rgba(255,255,255,0.5)'; c.lineWidth = 2.4; c.stroke(); c.strokeStyle = INK;
      c.beginPath(); c.moveTo(0, -38); c.lineTo(0, -17);
      c.strokeStyle = 'rgba(46,42,74,0.35)'; c.lineWidth = 1.8; c.stroke(); c.strokeStyle = INK;
      rrPath(c, -25, -19, 50, 7, 3.2); c.fillStyle = '#E9B43D'; c.fill(); c.lineWidth = 3; c.stroke();
      c.beginPath(); c.moveTo(-19, -16.5); c.lineTo(-7, -16.5);
      c.strokeStyle = 'rgba(255,255,255,0.45)'; c.lineWidth = 1.8; c.stroke();
    } else if (id === 'tophat') {
      rrPath(c, -24, -23, 48, 6.2, 3.1); c.fillStyle = '#2F2A4A'; c.fill(); c.lineWidth = 3; c.stroke();
      c.beginPath();
      c.moveTo(-15, -23); c.lineTo(-16, -46);
      c.quadraticCurveTo(-16, -50, -11, -50); c.lineTo(11, -50);
      c.quadraticCurveTo(16, -50, 16, -46); c.lineTo(15, -23);
      c.closePath();
      c.fillStyle = '#3B3562'; c.fill(); c.lineWidth = 3; c.stroke();
      c.fillStyle = '#F4B860'; c.fillRect(-15, -32, 30, 5.4);
      c.beginPath(); c.moveTo(-13, -46); c.lineTo(-13, -35);
      c.strokeStyle = 'rgba(255,255,255,0.25)'; c.lineWidth = 2.2; c.stroke();
    } else if (id === 'ushanka') {
      c.beginPath();
      c.moveTo(-22, -17); c.quadraticCurveTo(-22, -32, -12, -36);
      c.quadraticCurveTo(0, -42, 12, -36); c.quadraticCurveTo(22, -32, 22, -17);
      c.closePath();
      c.fillStyle = '#8C5A45'; c.fill(); c.lineWidth = 3; c.stroke();
      rrPath(c, -28, -22, 11, 19, 5); c.fillStyle = '#8C5A45'; c.fill(); c.lineWidth = 2.8; c.stroke();
      rrPath(c, 17, -22, 11, 19, 5); c.fillStyle = '#8C5A45'; c.fill(); c.lineWidth = 2.8; c.stroke();
      rrPath(c, -24, -24, 48, 9, 4.5); c.fillStyle = '#EFE0C1'; c.fill(); c.lineWidth = 3; c.stroke();
      c.strokeStyle = 'rgba(120,92,62,0.45)'; c.lineWidth = 1.4;
      for (let i = -16; i <= 16; i += 8) { c.beginPath(); c.moveTo(i, -22); c.lineTo(i + 2, -17); c.stroke(); }
      c.fillStyle = '#F4B860'; c.strokeStyle = INK; c.lineWidth = 1.6;
      c.beginPath();
      for (let i = 0; i < 10; i++) {
        const ang = -Math.PI / 2 + i * Math.PI / 5;
        const rad = i % 2 ? 1.5 : 3.3;
        const x = Math.cos(ang) * rad, y = -35 + Math.sin(ang) * rad;
        if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
      }
      c.closePath(); c.fill(); c.stroke();
    }
    c.restore();
  }

  // Рисует кирпич в произвольном контексте: используется и в игре, и в превью мастерской.
  function paintBrick(c, x, y, angle, o) {
    const skin = o.skin || SKINS[0];
    const scale = o.scale || 1;
    const sq = o.squash || 0;
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.scale((1 + 0.045 * sq) * scale, (1 - 0.06 * sq) * scale);

    const waveT = o.waveT || 0;
    const kick = o.kick || 0;
    drawWing(c, -1, waveT, kick, skin);
    drawWing(c, 1, waveT, kick, skin);

    // Тело
    const bg = c.createLinearGradient(0, -18, 0, 18);
    bg.addColorStop(0, skin.top); bg.addColorStop(0.52, skin.mid); bg.addColorStop(1, skin.low);
    rrPath(c, -29, -18, 58, 36, 5.5);
    c.fillStyle = bg; c.fill();

    c.save();
    rrPath(c, -29, -18, 58, 36, 5.5); c.clip();
    c.fillStyle = skin.rim; c.fillRect(-29, -18, 58, 2.6);
    c.fillStyle = skin.shade; c.fillRect(-29, 13.2, 58, 5);
    const specks = [
      [-23, -8, 2.3, 1.2, 0.28], [-15, 10.5, 2.8, 1.4, 0.24], [-2, -11, 1.5, 1, 0.22],
      [17.5, -11, 2.1, 1.1, 0.25], [23, 9.5, 2.4, 1.2, 0.22], [6.5, 13.6, 1.5, 0.9, 0.22],
      [-25.5, 1, 1.2, 2, 0.3], [13.5, -0.5, 1.25, 0.95, 0.2], [-11, -3.5, 1, 0.7, 0.2]
    ];
    for (const [sx, sy, rx, ry, a] of specks) {
      c.fillStyle = `rgba(${skin.speckRgb},${a})`;
      c.beginPath(); c.ellipse(sx, sy, rx, ry, 0, 0, TAU); c.fill();
    }
    c.fillStyle = skin.speckLight;
    for (const [sx, sy] of [[-19, 2.5], [0.5, 4.5], [19.5, 12]]) {
      c.beginPath(); c.arc(sx, sy, 1.05, 0, TAU); c.fill();
    }
    drawCracks(c, o.cracks || 0, skin);
    c.restore();

    rrPath(c, -29, -18, 58, 36, 5.5);
    c.strokeStyle = INK; c.lineWidth = 3.4; c.lineJoin = 'round'; c.stroke();

    drawAccessory(c, o.accessory || 'none');

    // Обвязка верёвочек вокруг кирпича
    for (const side of [-1, 1]) {
      const sx = side * 26.5;
      rrPath(c, sx - 3.6, -9.2, 7.2, 18.4, 3.4);
      c.fillStyle = skin.rope; c.fill();
      c.strokeStyle = INK; c.lineWidth = 2.4; c.stroke();
      c.strokeStyle = skin.strapDash; c.lineWidth = 1.3;
      c.beginPath();
      c.moveTo(sx - 2.2, -5); c.lineTo(sx + 2.2, -2.2);
      c.moveTo(sx - 2.2, 1.2); c.lineTo(sx + 2.2, 4);
      c.stroke();
    }

    drawFace(c, o, skin);
    c.restore();
  }

  function drawHero() {
    const menu = state === 'menu';
    const bob = Math.sin(worldT * 2.0) * 6;
    const y = menu ? START_Y + bob : player.y;
    const ang = menu ? Math.sin(worldT * 1.3) * 0.05 - 0.045 : player.angle;
    const dead = state === 'dying' || state === 'gameover';
    const kick = dead ? -0.62 : player.wingKick;
    const blink = !dead && ((worldT + 0.6) % 3.3) > 3.16;
    const fear = dead ? 0 : clamp((player.vy - 160) / 420, 0, 1);
    const strain = dead ? 0 : clamp(-player.vy / 420, 0, 1);
    const lookX = menu ? Math.sin(worldT * 1.1) * 0.5 : 0;
    const lookY = menu ? Math.sin(worldT * 0.7) * 0.35 : clamp(player.vy * 0.0048, -1.8, 2.2);
    paintBrick(ctx, player.x, y, ang, {
      skin: currentSkin(), squash: menu ? 0 : player.squash, scale: 1,
      waveT: player.wingTime * 11, kick, cracks: crackLevel,
      dead, blink, fear, strain, lookX, lookY, menu, accessory: activeAccessoryId
    });
  }

  /* ---------- Крыша-земля, частицы, HUD ---------- */
  function drawGround() {
    const top = GROUND_Y;
    ctx.fillStyle = '#F5DDB4';
    ctx.fillRect(-30, top, W + 60, 11);
    ctx.fillStyle = '#E4C492';
    ctx.fillRect(-30, top + 8, W + 60, 3.4);

    const g = ctx.createLinearGradient(0, top + 11, 0, H);
    g.addColorStop(0, '#3D3568');
    g.addColorStop(1, '#272045');
    ctx.fillStyle = g;
    ctx.fillRect(-30, top + 11, W + 60, H - top);

    ctx.save();
    ctx.beginPath(); ctx.rect(-30, top + 11.5, W + 60, H - top - 11.5); ctx.clip();
    ctx.lineWidth = 1.6; ctx.strokeStyle = 'rgba(255,226,190,0.10)';
    const bw = 46, bh = 19;
    const shift = -((bgScroll * 0.9) % bw);
    for (let row = 0; row < 5; row++) {
      const yy = top + 11 + row * bh;
      ctx.beginPath(); ctx.moveTo(-40, yy); ctx.lineTo(W + 40, yy); ctx.stroke();
      for (let bx = shift + (row % 2 ? bw / 2 : 0) - bw; bx < W + bw; bx += bw) {
        ctx.beginPath(); ctx.moveTo(bx, yy); ctx.lineTo(bx, yy + bh); ctx.stroke();
      }
    }
    ctx.restore();

    // Зубчики под карнизом
    ctx.fillStyle = 'rgba(245,221,180,0.42)';
    const dw = 23;
    const ds = -((bgScroll * 0.9) % dw);
    for (let x = ds - dw; x < W + dw; x += dw) {
      rrPath(ctx, x + 4.5, top + 11, 13, 4.4, 1.6); ctx.fill();
    }

    ctx.strokeStyle = INK; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-30, top + 11); ctx.lineTo(W + 30, top + 11); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-30, top + 0.5); ctx.lineTo(W + 30, top + 0.5); ctx.stroke();
  }

  function drawParticles() {
    for (const p of puffs) {
      const t = clamp(p.life / p.max, 0, 1);
      if (p.kind === 'star') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.spin || 0);
        ctx.globalAlpha = Math.min(1, t * 1.5);
        ctx.fillStyle = p.color || '#FFE27A';
        const q = p.r;
        ctx.beginPath();
        ctx.moveTo(0, -q * 1.7); ctx.quadraticCurveTo(q * 0.35, -q * 0.35, q * 1.7, 0);
        ctx.quadraticCurveTo(q * 0.35, q * 0.35, 0, q * 1.7); ctx.quadraticCurveTo(-q * 0.35, q * 0.35, -q * 1.7, 0);
        ctx.quadraticCurveTo(-q * 0.35, -q * 0.35, 0, -q * 1.7);
        ctx.fill();
        ctx.restore();
      } else if (p.kind === 'bubble') {
        ctx.save();
        ctx.globalAlpha = Math.min(1, t * 1.35);
        ctx.strokeStyle = p.color || 'rgba(190,241,255,0.95)';
        ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fill();
        ctx.beginPath();
        ctx.arc(p.x - p.r * 0.34, p.y - p.r * 0.34, Math.max(1, p.r * 0.22), 0, TAU);
        ctx.fillStyle = 'rgba(255,255,255,0.68)'; ctx.fill();
        ctx.restore();
      } else {
        ctx.fillStyle = `rgba(255,246,232,${t * 0.72})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
      }
    }
    for (const s of sparks) {
      const a = clamp(s.life / s.max, 0, 1);
      ctx.save();
      ctx.translate(s.x, s.y); ctx.rotate(s.rot);
      ctx.globalAlpha = a; ctx.fillStyle = s.color;
      ctx.beginPath();
      const q = s.size;
      ctx.moveTo(0, -q * 1.6); ctx.lineTo(q * 0.55, -q * 0.55); ctx.lineTo(q * 1.6, 0); ctx.lineTo(q * 0.55, q * 0.55);
      ctx.lineTo(0, q * 1.6); ctx.lineTo(-q * 0.55, q * 0.55); ctx.lineTo(-q * 1.6, 0); ctx.lineTo(-q * 0.55, -q * 0.55);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    for (const f of floaters) {
      const a = clamp(f.life / 0.28, 0, 1);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.font = `900 ${f.size}px "Arial Black", "Segoe UI", Impact, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = INK; ctx.lineWidth = 5; ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y);
      ctx.restore();
    }
  }

  function drawChips() {
    for (const c of chips) {
      const a = clamp(c.life / 0.4, 0, 1);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(c.x, c.y); ctx.rotate(c.rot);
      ctx.fillStyle = c.color;
      rrPath(ctx, -c.w / 2, -c.h / 2, c.w, c.h, 1.2); ctx.fill();
      ctx.strokeStyle = 'rgba(46,42,74,0.6)'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.restore();
    }
  }

  function drawHud() {
    const txt = String(score);
    ctx.save();
    ctx.translate(W / 2, 62);
    const sc = 1 + 0.24 * scorePop;
    ctx.scale(sc, sc);
    ctx.font = '900 64px "Arial Black", "Segoe UI", Impact, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.fillStyle = 'rgba(27,23,56,0.35)';
    ctx.fillText(txt, 2.5, 5.5);
    ctx.strokeStyle = INK; ctx.lineWidth = 12; ctx.strokeText(txt, 0, 0);
    const g = ctx.createLinearGradient(0, -32, 0, 32);
    g.addColorStop(0, '#FFFBEF'); g.addColorStop(1, '#FFE3A6');
    ctx.fillStyle = g; ctx.fillText(txt, 0, 0);
    ctx.restore();
  }

  /* ---------- Кадр ---------- */
  function render() {
    ctx.setTransform(view.kx, 0, 0, view.ky, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    let sx = 0, sy = 0;
    if (shake > 0.05 && state !== 'paused') {
      sx = (Math.random() * 2 - 1) * shake;
      sy = (Math.random() * 2 - 1) * shake;
    }

    ctx.save();
    ctx.translate(sx, sy);
    drawSky();
    drawClouds();
    drawSkyline(FAR, FAR_COLORS, 0.1, 0.9);
    drawSkyline(MID, MID_COLORS, 0.24, 0.94);
    drawHaze();
    drawObstacles();
    drawHero();
    drawGround();
    drawParticles();
    drawChips();
    ctx.restore();

    if (state === 'playing' || state === 'dying' || state === 'paused') drawHud();

    if (flash > 0.01) {
      ctx.fillStyle = `rgba(255,244,225,${Math.min(0.8, flash) * 0.75})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  /* ============================================================
     ВВОД, МАСШТАБИРОВАНИЕ, ЦИКЛ
     ============================================================ */

  function toggleMute() {
    Sound.init();
    Sound.setMuted(!Sound.muted);
    writeStore(STORE_MUTED, Sound.muted ? '1' : '0');
    updateMuteUI();
    hideSoundTip();
    trackEvent('mute', { muted: Sound.muted });
    if (!Sound.muted) Sound.click();
  }

  function updatePrivacyUI() {
    if (!privacyLine) return;
    if (!analytics || analytics.configured === false) { privacyLine.hidden = true; return; }
    const on = analytics.preference;
    if (privacyText) privacyText.textContent = on
      ? 'Статистика включена: только события игры, без IP и геолокации'
      : 'Статистика выключена — данные не отправляются';
    if (!btnAnalytics) return;
    btnAnalytics.textContent = on ? 'отключить' : 'включить';
    btnAnalytics.setAttribute('aria-pressed', on ? 'true' : 'false');
    btnAnalytics.setAttribute('aria-label', on ? 'Отключить статистику' : 'Включить статистику');
  }

  function updateMuteUI() {
    btnMute.dataset.muted = Sound.muted ? 'true' : 'false';
    btnMute.setAttribute('aria-pressed', Sound.muted ? 'true' : 'false');
    btnMute.setAttribute('aria-label', Sound.muted ? 'Включить звук и музыку' : 'Выключить звук и музыку');
  }

  function fit() {
    const { vw, vh } = viewportSize();
    const s = Math.max(0.25, Math.min(vw / W, vh / H, 1.25));
    const cssW = W * s, cssH = H * s;
    stage.style.width = cssW + 'px';
    stage.style.height = cssH + 'px';
    uiEl.style.fontSize = (16 * s) + 'px';
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const cw = Math.max(1, Math.round(cssW * dpr));
    const ch = Math.max(1, Math.round(cssH * dpr));
    if (gameEl.width !== cw || gameEl.height !== ch) {
      gameEl.width = cw;
      gameEl.height = ch;
    }
    view.s = s;
    view.kx = cw / W;
    view.ky = ch / H;
  }

  btnStart.addEventListener('click', () => { btnStart.blur(); startGame(); });
  btnRetry.addEventListener('click', () => { btnRetry.blur(); startGame(); });
  btnOverMenu.addEventListener('click', (e) => { e.stopPropagation(); btnOverMenu.blur(); returnToMenu(); });
  btnResume.addEventListener('click', () => { btnResume.blur(); resumeGame(); });
  btnPauseMenu.addEventListener('click', (e) => { e.stopPropagation(); btnPauseMenu.blur(); returnToMenu(); });
  btnPause.addEventListener('click', (e) => { e.stopPropagation(); btnPause.blur(); pauseGame(); });
  btnMute.addEventListener('click', (e) => { e.stopPropagation(); btnMute.blur(); toggleMute(); });
  btnWardrobe.addEventListener('click', () => { btnWardrobe.blur(); openWardrobe(); });
  btnAwards.addEventListener('click', () => { btnAwards.blur(); openAwards(); });
  if (btnPrivacy) btnPrivacy.addEventListener('click', (e) => { e.stopPropagation(); btnPrivacy.blur(); openPrivacy(); });
  if (btnPrivacyClose) btnPrivacyClose.addEventListener('click', (e) => { e.stopPropagation(); btnPrivacyClose.blur(); closePrivacy(); });
  if (btnPrivacyDone) btnPrivacyDone.addEventListener('click', (e) => { e.stopPropagation(); btnPrivacyDone.blur(); closePrivacy(); });
  btnWardrobeClose.addEventListener('click', (e) => { e.stopPropagation(); btnWardrobeClose.blur(); closeWardrobe(); });
  btnWardrobeDone.addEventListener('click', (e) => { e.stopPropagation(); btnWardrobeDone.blur(); closeWardrobe(); });
  btnAwardsClose.addEventListener('click', (e) => { e.stopPropagation(); btnAwardsClose.blur(); closeAwards(); });
  btnAwardsDone.addEventListener('click', (e) => { e.stopPropagation(); btnAwardsDone.blur(); closeAwards(); });
  if (shopTabsEl) shopTabsEl.addEventListener('click', onShopTabClick);
  if (shopTabsEl) shopTabsEl.addEventListener('keydown', onShopTabsKeydown);
  skinGridEl.addEventListener('click', onSkinGridClick);
  if (btnAnalytics) {
    btnAnalytics.addEventListener('click', (e) => {
      e.stopPropagation();
      btnAnalytics.blur();
      if (!analytics) return;
      const on = analytics.setEnabled(!analytics.preference);
      if (on) trackEvent('analytics_enabled', {});
      updatePrivacyUI();
    });
  }

  window.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // Разблокируем звук прямо в жесте — до того, как кнопка запустит игру.
    Sound.unlock();
    const t = e.target;
    if (t && t.closest && t.closest('button, a, summary, input, select, textarea, label')) return;
    if (state === 'menu') {
      if (wardrobeOpen || awardsOpen || privacyOpen) return;
      e.preventDefault();
      startGame();
    } else if (state === 'playing') {
      e.preventDefault();
      flap();
    }
  }, { passive: false });

  // Запасной путь для старых мобильных WebView без Pointer Events.
  window.addEventListener('touchstart', () => { Sound.unlock(); }, { passive: true });
  window.addEventListener('touchend', () => { Sound.unlock(); }, { passive: true });
  window.addEventListener('click', () => { Sound.unlock(); }, true);

  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    Sound.unlock();
    const code = e.code;
    if (code === 'KeyM') { toggleMute(); return; }
    if (wardrobeOpen || awardsOpen || privacyOpen) {
      if (code === 'Tab') { trapCollectionFocus(e); return; }
      if (code === 'Escape' || code === 'KeyP') {
        e.preventDefault();
        closeCollection();
      }
      return;
    }
    if (code === 'Escape' && state === 'gameover') {
      e.preventDefault();
      returnToMenu();
      return;
    }
    if (code === 'KeyP' || code === 'Escape') {
      if (state === 'playing' || state === 'paused') { e.preventDefault(); togglePause(); }
      return;
    }
    const isFlapKey = code === 'Space' || code === 'ArrowUp' || code === 'KeyW' || code === 'Enter';
    if (!isFlapKey) return;
    const t = e.target;
    if (t && t.closest && t.closest('button, a, summary, input, select, textarea, label') && (code === 'Space' || code === 'Enter')) return;
    e.preventDefault();
    primaryAction();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (state === 'playing') pauseGame();
    } else if (Sound.debugState().context !== 'none') {
      // Вернулись из фона/после звонка: пробуем возобновить звук; если браузеру
      // нужно касание, unlock() повторится в ближайшем pointerdown/touchstart.
      Sound.unlock();
    }
  });

  window.addEventListener('pagehide', (e) => {
    if (e.persisted) return;
    const runningScore = (state === 'playing' || state === 'dying' || state === 'paused') ? score : 0;
    trackEvent('session_end', {
      attempts: runCounter,
      best,
      sessionMaxScore: Math.max(sessionMaxScore, runningScore),
      playMs: Math.max(0, Date.now() - sessionStartedWall),
      state
    });
    try { if (analytics && analytics.enabled) analytics.flush({ beacon: true, keepalive: true }); } catch (err) { /* ignore */ }
  });

  gameEl.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('resize', fit);
  window.addEventListener('orientationchange', () => setTimeout(fit, 120));

  function frame(now) {
    let dt = (now - lastTs) / 1000;
    lastTs = now;
    if (!(dt > 0)) dt = 0;
    if (dt > 0.05) dt = 0.05;

    if (state === 'playing') {
      acc += dt;
      let guard = 0;
      while (acc >= STEP && state === 'playing' && guard++ < 8) {
        stepGame(STEP);
        acc -= STEP;
      }
      if (state !== 'playing') acc = 0;
    } else {
      acc = 0;
      if (state === 'menu') updateMenu(dt);
      else if (state === 'dying') updateDying(dt);
      else if (state === 'gameover') updateGameOver(dt);
    }
    Sound.tickMusic(state);
    render();
    window.requestAnimationFrame(frame);
  }

  /* ---------- Отладочный интерфейс (для тестов и любопытных) ---------- */
  window.__brickGame = {
    get state() { return state; },
    get score() { return score; },
    get best() { return best; },
    snapshot() {
      return {
        state, score, best, speed, crackLevel, worldT, runCounter, dyingT, newRecord, lastScore, lastRank, lastCause,
        lastCauseText, lastMedalCount, activeSkin: activeSkinId,
        coins, activeAccessory: activeAccessoryId, activeTrail: activeTrailId, shopTab,
        inventory: { skins: inventory.skins.slice(), accessories: inventory.accessories.slice(), trails: inventory.trails.slice() },
        lastCoinGain, lastCoinParts: lastCoinParts.slice(),
        unlockedSkins: SKINS.filter((s) => best >= s.unlock).map((s) => s.id),
        newlyUnlockedSkins: newlyUnlockedSkins.map((s) => s.id),
        newlyUnlockedAch: newlyUnlockedAch.map((a) => a.id),
        achievements: ACHIEVEMENTS.filter((a) => achievements[a.id]).map((a) => a.id),
        stats: {
          flights: stats.flights, totalScore: stats.totalScore,
          buildingPassed: stats.buildingPassed, pigeonPassed: stats.pigeonPassed, laundryPassed: stats.laundryPassed
        },
        audio: Sound.debugState(),
        player: { x: player.x, y: player.y, vy: player.vy, angle: player.angle, deadEyes: player.deadEyes, wingKick: player.wingKick },
        obstacles: obstacles.map((o) => ({
          x: o.x, w: o.w, type: o.type, gapTop: o.gapTop, gapBottom: o.gapBottom, laneY: o.laneY,
          scored: o.scored, gap: o.gap,
          pigeon: o.pigeon ? pigeonAt(o, worldT) : null,
          items: o.items ? o.items.map((it) => ({ kind: it.kind, u: it.u, top: it.top, w: it.w, h: it.h })) : null
        })),
        fx: { puffs: puffs.length, chips: chips.length, sparks: sparks.length, floaters: floaters.length },
        ui: {
          startVisible: !startEl.classList.contains('is-hidden'),
          overVisible: !overEl.classList.contains('is-hidden'),
          pauseVisible: !pauseEl.classList.contains('is-hidden'),
          pauseBtnVisible: !btnPause.classList.contains('is-hidden'),
          finalScore: finalScoreEl.textContent,
          finalBest: finalBestEl.textContent,
          rank: rankEl.textContent,
          newRecord: !newRecordEl.classList.contains('is-hidden'),
          startBest: bestStartEl.textContent,
          muted: Sound.muted,
          overAriaHidden: overEl.getAttribute('aria-hidden'),
          wardrobeVisible: !wardrobeEl.classList.contains('is-hidden'),
          awardsVisible: !awardsEl.classList.contains('is-hidden'),
          wardrobeOpen, awardsOpen,
          wardrobeCount: skinCountEl.textContent,
          skinCount: skinCountEl.textContent,
          accessoryCount: accessoryCountEl.textContent,
          trailCount: trailCountEl.textContent,
          menuCoins: menuCoinsEl.textContent,
          coinBalance: coinBalanceEl.textContent,
          shopTab,
          coinRewardVisible: !coinRewardEl.classList.contains('is-hidden'),
          coinRewardTotal: coinRewardEl.classList.contains('is-hidden') ? '' : coinRewardTotalEl.textContent,
          coinRewardParts: coinRewardEl.classList.contains('is-hidden') ? '' : coinRewardPartsEl.textContent,
          wardrobeHint: wardrobeHintEl.textContent,
          awardsCount: awardsCountEl.textContent,
          skinCards: skinGridEl.children.length,
          deathCause: deathCauseEl.textContent,
          soundTip: soundTipEl && !soundTipEl.classList.contains('is-hidden') ? soundTipEl.textContent : '',
          medals: medalEls.filter((m) => m.classList.contains('is-earned')).map((m) => m.dataset.medal),
          overUnlock: overUnlockEl.classList.contains('is-hidden') ? '' : overUnlockEl.textContent,
          overAch: Array.from(overAchListEl.children).map((el) => el.textContent)
        },
        timing: { overAgeMs: state === 'gameover' ? performance.now() - overShownAt : -1 },
        layout: { s: view.s, kx: view.kx, ky: view.ky, worldW: W, worldH: H, groundY: GROUND_Y }
      };
    },
    start() { startGame(); },
    flap() { flap(); },
    pause() { pauseGame(); },
    resume() { resumeGame(); },
    forceDie(cause) { die(cause || 'debug'); },
    goMenu() { returnToMenu(); },
    toggleMute() { toggleMute(); },
    setDebugSeed(n) { debugSeed = (n === null || n === undefined) ? null : (n >>> 0); }
  };

  /* ---------- Старт ---------- */
  bestStartEl.textContent = best > 0 ? String(best) : '—';
  evaluateAchievements(); // догоняем достижения за прошлые рекорды
  updateCollectionBadges();
  updateMuteUI();
  updatePrivacyUI();
  fit();
  window.requestAnimationFrame(frame);
})();
