(function () {
  'use strict';

  var THEME_STORAGE_KEY = 'win_seasonal_theme';
  var THEME_SEASON_KEY = 'win_seasonal_theme_season';
  var SNOW_STORAGE_KEY = 'win_xmas_snow';
  var MONEY_STORAGE_KEY = 'win_tet_money';
  var SOUND_STORAGE_KEY = 'win_tet_sound';
  var WALLET_STORAGE_KEY = 'win_tet_wallet_v1';
  var BILL_IMG_VERSION = '2026tet4';

  var VALID_THEMES = { tet: true, xmas: true, normal: true };
  var THEME_CYCLE = { xmas: 'tet', tet: 'normal', normal: 'xmas' };

  function getScheduledTheme(now) {
    var dObj = now || new Date();
    var m = dObj.getMonth() + 1;
    var d = dObj.getDate();
    if (m === 12 || (m === 1 && d <= 14)) return 'xmas';
    if ((m === 1 && d >= 15) || (m === 2 && d <= 25)) return 'tet';
    return 'normal';
  }

  function saveThemeChoice(mode) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, mode);
      localStorage.setItem(THEME_SEASON_KEY, getScheduledTheme());
    } catch (e) {}
  }

  var DEFAULT_THEME = getScheduledTheme();

  var BILL_DEFS = [
    {
      val: 500000, numText: '500000', label: '500.000', short: '500k', shortNum: '500',
      words1: 'NĂM TRĂM NGHÌN', serial: 'WT 2026500', weight: 6, jackpot: true,
      paper1: '#eaf5fb', paper2: '#cbe5f5', paper3: '#c5d7ee',
      wave1: '#4d92be', wave2: '#2d6897', medallion: '#2b5885',
      ink: '#173e68', dotColor: '#2589bd', popColor: '#0e7490'
    },
    {
      val: 200000, numText: '200000', label: '200.000', short: '200k', shortNum: '200',
      words1: 'HAI TRĂM NGHÌN', serial: 'WT 2026200', weight: 10, jackpot: true,
      paper1: '#fdf0e7', paper2: '#f4d0bc', paper3: '#ebbda7',
      wave1: '#d8744d', wave2: '#b34b2b', medallion: '#9e3b28',
      ink: '#7f2414', dotColor: '#d9643a', popColor: '#c2410c'
    },
    {
      val: 100000, numText: '100000', label: '100.000', short: '100k', shortNum: '100',
      words1: 'MỘT TRĂM NGHÌN', serial: 'WT 2026100', weight: 16, jackpot: false,
      paper1: '#f2f7df', paper2: '#d5e8b2', paper3: '#bedba0',
      wave1: '#6ea247', wave2: '#3f7430', medallion: '#2f6127',
      ink: '#1b4d1d', dotColor: '#4f9436', popColor: '#15803d'
    },
    {
      val: 50000, numText: '50000', label: '50.000', short: '50k', shortNum: '50',
      words1: 'NĂM MƯƠI NGHÌN', serial: 'WT 2026050', weight: 20, jackpot: false,
      paper1: '#fbf0f5', paper2: '#f0cadb', paper3: '#e5b6cd',
      wave1: '#cc5d8c', wave2: '#9c3663', medallion: '#872957',
      ink: '#6a1840', dotColor: '#c94d84', popColor: '#be185d'
    },
    {
      val: 20000, numText: '20000', label: '20.000', short: '20k', shortNum: '20',
      words1: 'HAI MƯƠI NGHÌN', serial: 'WT 2026020', weight: 23, jackpot: false,
      paper1: '#eef6fc', paper2: '#c5def5', paper3: '#b0d0ec',
      wave1: '#4f8dc9', wave2: '#2965a8', medallion: '#204f8a',
      ink: '#153c6e', dotColor: '#2e79c4', popColor: '#1d4ed8'
    },
    {
      val: 10000, numText: '10000', label: '10.000', short: '10k', shortNum: '10',
      words1: 'MƯỜI NGHÌN', serial: 'WT 2026010', weight: 25, jackpot: false,
      paper1: '#fbf5dc', paper2: '#f0da9e', paper3: '#e4c780',
      wave1: '#c69034', wave2: '#946319', medallion: '#784d12',
      ink: '#5a3608', dotColor: '#c99124', popColor: '#a16207'
    }
  ];
  var TOTAL_WEIGHT = BILL_DEFS.reduce(function (s, b) { return s + b.weight; }, 0);
  var nfVi = new Intl.NumberFormat('vi-VN');

  var state = {
    theme: DEFAULT_THEME,
    observer: null,
    resizeHandler: null,
    docClickHandler: null,
    visibilityHandler: null,
    ghostGuardHandler: null,
    catchGuards: [],
    rafId: null,
    lastFrameTs: 0,
    spawnAcc: 0,
    bills: [],
    audioCtx: null,
    walletOpen: false,
    examActive: false,
    billSeq: 0,
    origChangeBannerBg: null,
    wrappedChangeBannerBg: false
  };

  function fmtVnd(n) {
    return nfVi.format(Math.max(0, Math.round(Number(n) || 0))) + '₫';
  }

  function getStoredTheme() {
    try {
      var sp = new URLSearchParams(window.location.search || '');
      var qTheme = (sp.get('theme') || '').toLowerCase();
      if (VALID_THEMES[qTheme]) return qTheme;
      var qXmas = sp.get('xmas');
      if (qXmas === '1' || qXmas === 'true') return 'xmas';
      if (qXmas === '0' || qXmas === 'false') return 'normal';
    } catch (e) {}
    var scheduled = getScheduledTheme();
    try {
      var saved = (localStorage.getItem(THEME_STORAGE_KEY) || '').toLowerCase();
      var savedSeason = (localStorage.getItem(THEME_SEASON_KEY) || '').toLowerCase();
      if (VALID_THEMES[saved] && savedSeason === scheduled) return saved;
    } catch (e) {}
    return scheduled;
  }

  function createEmptyWallet() {
    return {
      balance: 0,
      totalCaught: 0,
      counts: { '500000': 0, '200000': 0, '100000': 0, '50000': 0, '20000': 0, '10000': 0 }
    };
  }

  function loadWallet() {
    try {
      var raw = localStorage.getItem(WALLET_STORAGE_KEY);
      if (!raw) return createEmptyWallet();
      var obj = JSON.parse(raw);
      var w = createEmptyWallet();
      w.balance = Math.max(0, Number(obj.balance) || 0);
      w.totalCaught = Math.max(0, Number(obj.totalCaught) || 0);
      BILL_DEFS.forEach(function (b) {
        var k = String(b.val);
        w.counts[k] = Math.max(0, Number(obj.counts && obj.counts[k]) || 0);
      });
      return w;
    } catch (e) {
      return createEmptyWallet();
    }
  }

  function saveWallet(w) {
    try {
      localStorage.setItem(WALLET_STORAGE_KEY, JSON.stringify(w));
    } catch (e) {}
  }

  function isMoneyEnabled() {
    try { return localStorage.getItem(MONEY_STORAGE_KEY) === '1'; } catch (e) { return false; }
  }

  function isSoundEnabled() {
    try { return localStorage.getItem(SOUND_STORAGE_KEY) !== '0'; } catch (e) { return true; }
  }

  function isDefaultBannerSelection(bgColor, bgImage) {
    var c = String(bgColor || '').trim().toLowerCase();
    var img = String(bgImage || '').trim().toLowerCase();
    var hasImg = img && img !== 'none';
    if (hasImg) return false;
    return !c || c === '#003366' || c === '#043b5c' || c === 'rgb(0, 51, 102)' || c === 'rgb(4, 59, 92)';
  }

  function isReducedMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function playCatchSound(isJackpot) {
    if (!isSoundEnabled()) return;
    try {
      var AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!state.audioCtx) state.audioCtx = new AudioCtx();
      var ctx = state.audioCtx;
      if (ctx.state === 'suspended') ctx.resume();
      var now = ctx.currentTime;
      var notes = isJackpot ? [587.33, 783.99, 1046.5] : [659.25, 987.77];
      notes.forEach(function (freq, idx) {
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        osc.type = 'triangle';
        var t0 = now + idx * 0.065;
        osc.frequency.setValueAtTime(freq, t0);
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(isJackpot ? 0.075 : 0.06, t0 + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + (isJackpot ? 0.28 : 0.19));
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.32);
      });
    } catch (e) {}
  }

  function injectStyles() {
    if (document.getElementById('windy-seasonal-style')) return;
    var style = document.createElement('style');
    style.id = 'windy-seasonal-style';
    style.textContent = [
      '/* ===== Windy TOEIC Seasonal Theme Switcher (inside #theme-panel) ===== */',
      '.ws-theme-switcher {',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 6px;',
      '  padding-bottom: 10px;',
      '  margin-bottom: 8px;',
      '  border-bottom: 1px solid #e2e8f0;',
      '}',
      'body.dark-mode .ws-theme-switcher { border-bottom-color: #334155; }',
      '.ws-theme-label {',
      '  font-size: 12.5px;',
      '  font-weight: 700;',
      '  color: #334155;',
      '}',
      'body.dark-mode .ws-theme-label { color: #e2e8f0; }',
      '.ws-theme-row {',
      '  display: grid;',
      '  grid-template-columns: repeat(3, minmax(0, 1fr));',
      '  gap: 5px;',
      '}',
      '.ws-theme-opt {',
      '  appearance: none;',
      '  border: 1px solid #cbd5e1;',
      '  background: #f8fafc;',
      '  color: #1e293b;',
      '  border-radius: 6px;',
      '  padding: 6px 6px;',
      '  font-size: 11.5px;',
      '  font-weight: 700;',
      '  cursor: pointer;',
      '  white-space: nowrap;',
      '  transition: background 0.15s, border-color 0.15s, color 0.15s, transform 0.12s;',
      '}',
      '.ws-theme-opt:hover { background: #e2e8f0; }',
      '.ws-theme-opt.active[data-ws-theme="tet"] {',
      '  background: linear-gradient(135deg, #991b1b, #b91c1c);',
      '  border-color: #f59e0b;',
      '  color: #fef3c7;',
      '  box-shadow: 0 2px 6px rgba(185, 28, 28, 0.28);',
      '}',
      '.ws-theme-opt.active[data-ws-theme="xmas"] {',
      '  background: linear-gradient(135deg, #0b335c, #124e78);',
      '  border-color: #fde68a;',
      '  color: #fef3c7;',
      '  box-shadow: 0 2px 6px rgba(11, 51, 92, 0.28);',
      '}',
      '.ws-theme-opt.active[data-ws-theme="normal"] {',
      '  background: #0f3460;',
      '  border-color: #0f3460;',
      '  color: #ffffff;',
      '}',
      'body.dark-mode .ws-theme-opt { background: #1e293b; border-color: #475569; color: #e2e8f0; }',
      'body.dark-mode .ws-theme-opt:hover { background: #334155; }',
      '',
      '/* ===== Shared banner backdrop (never clips dropdown menus) ===== */',
      '.seasonal-banner-backdrop {',
      '  position: absolute;',
      '  inset: 0;',
      '  overflow: hidden;',
      '  pointer-events: none;',
      '  z-index: 1;',
      '}',
      '#main-banner.seasonal-home-banner { position: relative; z-index: 50; }',
      '.login-wrapper { z-index: 60; }',
      '#main-banner.seasonal-home-banner > h1,',
      '#main-banner.seasonal-home-banner > p { position: relative; z-index: 2; }',
      '.seasonal-logo-wrap {',
      '  position: relative;',
      '  display: inline-block;',
      '  z-index: 2;',
      '  margin-bottom: 10px;',
      '  line-height: 0;',
      '}',
      '.seasonal-logo-wrap > img { margin-bottom: 0 !important; display: block; }',
      '.seasonal-thi-logo-wrap { position: relative; display: inline-block; line-height: 0; flex-shrink: 0; }',
      '.seasonal-thi-logo-wrap > img { display: block; }',
      '.seasonal-greeting-row {',
      '  position: relative;',
      '  z-index: 2;',
      '  display: inline-flex;',
      '  align-items: center;',
      '  justify-content: center;',
      '  flex-wrap: wrap;',
      '  gap: 8px;',
      '  margin-top: 8px;',
      '  max-width: 94%;',
      '}',
      '.seasonal-greeting-pill {',
      '  display: inline-flex;',
      '  align-items: center;',
      '  gap: 8px;',
      '  padding: 5px 14px;',
      '  border-radius: 999px;',
      '  font-size: 12.5px;',
      '  font-weight: 600;',
      '  letter-spacing: 0.2px;',
      '  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.2);',
      '  backdrop-filter: blur(2px);',
      '}',
      '.seasonal-toggle-btn {',
      '  display: inline-flex;',
      '  align-items: center;',
      '  gap: 5px;',
      '  padding: 5px 12px;',
      '  border-radius: 999px;',
      '  font-size: 12px;',
      '  font-weight: 600;',
      '  cursor: pointer;',
      '  white-space: nowrap;',
      '  transition: background 0.2s, opacity 0.2s, transform 0.12s;',
      '}',
      '.ws-quick-theme-btn:hover { transform: translateY(-1px); }',
      '.ws-normal-theme-btn {',
      '  background: rgba(255, 255, 255, 0.16);',
      '  border: 1px solid rgba(255, 255, 255, 0.4);',
      '  color: #ffffff;',
      '  backdrop-filter: blur(2px);',
      '}',
      '.ws-normal-theme-btn:hover { background: rgba(255, 255, 255, 0.28); }',
      '.tet-quick-theme-btn {',
      '  background: rgba(251, 191, 36, 0.2);',
      '  border: 1px solid rgba(253, 230, 138, 0.56);',
      '  color: #fef3c7;',
      '}',
      '.tet-quick-theme-btn:hover { background: rgba(251, 191, 36, 0.34); }',
      '.xmas-quick-theme-btn {',
      '  background: rgba(253, 230, 138, 0.16);',
      '  border: 1px solid rgba(253, 230, 138, 0.45);',
      '  color: #fef3c7;',
      '}',
      '.xmas-quick-theme-btn:hover { background: rgba(253, 230, 138, 0.3); }',
      '.seasonal-divider-bar { height: 3px; width: 100%; }',
      '.seasonal-divider-bar.is-thi { height: 2px; }',
      '.seasonal-section-watermark {',
      '  position: absolute; top: 0; right: 0; width: 128px; height: 128px;',
      '  overflow: hidden; pointer-events: none; border-top-right-radius: 8px; z-index: 0;',
      '}',
      '.seasonal-section-watermark svg { position: absolute; top: -22px; right: -22px; width: 112px; height: 112px; opacity: 0.1; }',
      'body.dark-mode .seasonal-section-watermark svg { opacity: 0.14; }',
      '.seasonal-lb-star { margin-left: 6px; font-size: 0.85em; }',
      '',
      '/* ===== TET THEME (Royal Crimson & Imperial Gold) ===== */',
      '#main-banner.tet-use-gradient {',
      '  background-color: #7f1d1d !important;',
      '  background-image: radial-gradient(ellipse 60% 90% at 50% 42%, rgba(251, 191, 36, 0.22), rgba(153, 27, 27, 0) 68%), linear-gradient(135deg, #6b0f1a 0%, #991b1b 52%, #b91c1c 100%) !important;',
      '}',
      'body.dark-mode #main-banner.tet-use-gradient {',
      '  background-color: #450a12 !important;',
      '  background-image: radial-gradient(ellipse 56% 85% at 50% 42%, rgba(251, 191, 36, 0.16), rgba(69, 10, 18, 0) 68%), linear-gradient(135deg, #450a12 0%, #6b0f1a 56%, #7f1d1d 100%) !important;',
      '}',
      'header.test-header#main-banner.tet-use-gradient {',
      '  background-image: linear-gradient(90deg, #6b0f1a 0%, #991b1b 58%, #b91c1c 100%) !important;',
      '}',
      'body.dark-mode header.test-header#main-banner.tet-use-gradient {',
      '  background-image: linear-gradient(90deg, #450a12 0%, #6b0f1a 58%, #7f1d1d 100%) !important;',
      '}',
      '.tet-greeting-pill {',
      '  background: rgba(251, 191, 36, 0.2);',
      '  border: 1px solid rgba(253, 230, 138, 0.62);',
      '  color: #fef3c7;',
      '}',
      '.tet-toggle-btn {',
      '  background: rgba(251, 191, 36, 0.22);',
      '  border: 1px solid rgba(253, 230, 138, 0.56);',
      '  color: #fef3c7;',
      '}',
      '.tet-toggle-btn:hover { background: rgba(251, 191, 36, 0.34); }',
      'body.tet-money-off .tet-toggle-btn {',
      '  background: rgba(255, 255, 255, 0.12);',
      '  border-color: rgba(255, 255, 255, 0.32);',
      '  color: rgba(255, 255, 255, 0.8);',
      '}',
      '.tet-gold-bar {',
      '  background: linear-gradient(90deg, rgba(185,28,28,0.18), rgba(251,191,36,0.92), rgba(254,240,138,0.98), rgba(251,191,36,0.92), rgba(185,28,28,0.18));',
      '}',
      '.tet-coin-badge {',
      '  position: absolute; top: -18px; right: -18px; width: 42px; height: 42px;',
      '  pointer-events: none; filter: drop-shadow(0 3px 6px rgba(0,0,0,0.35));',
      '}',
      '.tet-thi-badge {',
      '  position: absolute; top: -10px; right: -10px; width: 22px; height: 22px;',
      '  pointer-events: none; filter: drop-shadow(0 1px 2px rgba(0,0,0,0.35));',
      '}',
      '@keyframes tetLanternSway {',
      '  0%, 100% { transform: rotate(-3.5deg); }',
      '  50% { transform: rotate(3.5deg); }',
      '}',
      '.tet-lanterns {',
      '  position: absolute; top: 0; inset-inline: 0; height: 155px; pointer-events: none;',
      '}',
      '.tet-lantern-cluster {',
      '  position: absolute; top: 0; transform-origin: top center;',
      '  animation: tetLanternSway 4.8s ease-in-out infinite;',
      '}',
      '.tet-lantern-cluster.left { left: calc(50% - 315px); }',
      '.tet-lantern-cluster.right { right: calc(50% - 315px); animation-delay: 1.4s; animation-duration: 5.4s; }',
      '.tet-corner-blossom {',
      '  position: absolute; top: -8px; width: 132px; height: 132px; pointer-events: none; opacity: 0.9;',
      '}',
      '.tet-corner-blossom.left { left: -6px; }',
      '.tet-corner-blossom.right { right: -6px; transform: scaleX(-1); }',
      '.tet-cloud-horizon {',
      '  position: absolute; left: 0; right: 0; bottom: -2px; width: 100%; height: 44px;',
      '  opacity: 0.16; pointer-events: none;',
      '}',
      '@keyframes tetPetalFall {',
      '  0% { transform: translateY(-20px) translateX(0) rotate(0deg); opacity: 0; }',
      '  15% { opacity: 0.9; }',
      '  85% { opacity: 0.72; }',
      '  100% { transform: translateY(250px) translateX(26px) rotate(180deg); opacity: 0; }',
      '}',
      '.tet-petal {',
      '  position: absolute; top: -18px; line-height: 1; user-select: none; pointer-events: none;',
      '  animation: tetPetalFall linear infinite;',
      '}',
      'body.tet-active .seasonal-lb-star { color: #dc2626; }',
      'body.dark-mode.tet-active .seasonal-lb-star { color: #fbbf24; }',
      'body.tet-active .year-section .test-card:hover {',
      '  border-color: #dc2626 !important; background-color: #fef2f2 !important; color: #991b1b !important;',
      '  box-shadow: 0 3px 10px rgba(220, 38, 38, 0.14) !important;',
      '}',
      'body.tet-active .year-section .test-card:hover .test-tag { color: #b91c1c !important; }',
      'body.dark-mode.tet-active .year-section .test-card:hover {',
      '  border-color: #fbbf24 !important; background-color: #361515 !important; color: #fef3c7 !important;',
      '}',
      'body.dark-mode.tet-active .year-section .test-card:hover .test-tag { color: #fde68a !important; }',
      '',
      '/* Tet setup screen ribbon */',
      '#setup-screen.seasonal-setup-card { position: relative; overflow: hidden; border-top: none !important; }',
      '.tet-setup-ribbon {',
      '  position: relative; overflow: hidden;',
      '  margin: calc(-1 * var(--ws-pt, 40px)) calc(-1 * var(--ws-pr, 40px)) 24px calc(-1 * var(--ws-pl, 40px));',
      '  padding: 20px 18px 16px; text-align: center; color: #fef3c7;',
      '  background: radial-gradient(ellipse 65% 95% at 50% 45%, rgba(251, 191, 36, 0.2), rgba(153, 27, 27, 0) 70%), linear-gradient(135deg, #6b0f1a 0%, #991b1b 55%, #b91c1c 100%);',
      '}',
      'body.dark-mode .tet-setup-ribbon {',
      '  background: radial-gradient(ellipse 65% 95% at 50% 45%, rgba(251, 191, 36, 0.15), rgba(69, 10, 18, 0) 70%), linear-gradient(135deg, #450a12 0%, #6b0f1a 55%, #7f1d1d 100%);',
      '}',
      '.tet-setup-msg {',
      '  position: relative; z-index: 2; display: inline-flex; align-items: center; justify-content: center; gap: 7px;',
      '  padding: 5px 14px; border-radius: 999px;',
      '  background: rgba(251, 191, 36, 0.2); border: 1px solid rgba(253, 230, 138, 0.6);',
      '  font-size: 12.5px; font-weight: 700; color: #fef3c7;',
      '}',
      '.seasonal-setup-bar {',
      '  margin: 0 calc(-1 * var(--ws-pr, 40px)) 24px calc(-1 * var(--ws-pl, 40px));',
      '  margin-top: -24px;',
      '}',
      '.seasonal-setup-wm {',
      '  position: absolute; right: -22px; bottom: -22px; width: 118px; height: 118px;',
      '  pointer-events: none; opacity: 0.1; z-index: 0;',
      '}',
      '',
      '/* ===== FALLING VND BANKNOTES MINI-GAME ===== */',
      '#tet-money-layer {',
      '  position: fixed; inset: 0; overflow: hidden; pointer-events: none; z-index: 40;',
      '}',
      'body.tet-money-off #tet-money-layer, body.tet-money-off #tet-wallet-widget { display: none !important; }',
      '.tet-bill {',
      '  position: absolute; top: 0; left: 0; width: 132px; height: 59px;',
      '  pointer-events: auto; cursor: pointer; user-select: none; -webkit-user-select: none;',
      '  touch-action: manipulation; will-change: transform, opacity;',
      '  filter: drop-shadow(0 5px 10px rgba(15, 23, 42, 0.32));',
      '  transition: filter 0.12s ease;',
      '}',
      '.tet-bill:hover { filter: drop-shadow(0 7px 14px rgba(251, 191, 36, 0.72)) brightness(1.04); }',
      '.tet-bill.is-jackpot { filter: drop-shadow(0 5px 11px rgba(245, 158, 11, 0.45)); }',
      '.tet-bill svg, .tet-bill img { width: 100%; height: 100%; display: block; pointer-events: none; user-select: none; -webkit-user-drag: none; }',
      '.tet-bill.is-caught {',
      '  pointer-events: auto; cursor: default;',
      '  animation: tetBillPop 0.28s ease-out forwards;',
      '}',
      '@keyframes tetBillPop {',
      '  0% { opacity: 1; }',
      '  40% { opacity: 1; filter: brightness(1.45) drop-shadow(0 0 14px rgba(253, 224, 71, 0.9)); }',
      '  100% { opacity: 0; transform: scale(1.45) translateY(-16px) rotate(12deg); }',
      '}',
      '@keyframes tetFloatUp {',
      '  0% { transform: translate(-50%, -10px) scale(0.8); opacity: 0; }',
      '  20% { transform: translate(-50%, -26px) scale(1.12); opacity: 1; }',
      '  100% { transform: translate(-50%, -72px) scale(1); opacity: 0; }',
      '}',
      '.tet-float-score {',
      '  position: fixed; z-index: 9999; pointer-events: none;',
      '  font-size: 16px; font-weight: 900; letter-spacing: 0.2px; white-space: nowrap;',
      '  text-shadow: 0 2px 6px rgba(0, 0, 0, 0.35), 0 0 2px #fff;',
      '  animation: tetFloatUp 0.72s ease-out forwards;',
      '}',
      '.tet-float-score.is-jackpot {',
      '  font-size: 20px; color: #facc15 !important;',
      '  text-shadow: 0 2px 8px rgba(153, 27, 27, 0.75), 0 0 10px rgba(253, 224, 71, 0.85);',
      '}',
      '@keyframes tetSpark {',
      '  0% { transform: translate(0, 0) scale(1); opacity: 1; }',
      '  100% { transform: translate(var(--sx), var(--sy)) scale(0.2); opacity: 0; }',
      '}',
      '.tet-spark {',
      '  position: fixed; z-index: 9999; width: 7px; height: 7px; border-radius: 50%;',
      '  background: #fde047; box-shadow: 0 0 8px #f59e0b; pointer-events: none;',
      '  animation: tetSpark 0.55s ease-out forwards;',
      '}',
      '',
      '/* ===== FLOATING WALLET WIDGET (Bottom-Left) ===== */',
      '#tet-wallet-widget {',
      '  position: fixed; left: 16px; bottom: 16px; z-index: 9990;',
      '  font-family: inherit;',
      '}',
      '.tet-wallet-pill {',
      '  display: inline-flex; align-items: center; gap: 7px;',
      '  padding: 9px 15px; border-radius: 999px; cursor: pointer;',
      '  background: linear-gradient(135deg, #991b1b 0%, #b91c1c 100%);',
      '  border: 2px solid #fbbf24; color: #fef3c7;',
      '  font-size: 13.5px; font-weight: 800;',
      '  box-shadow: 0 6px 18px rgba(127, 29, 29, 0.42);',
      '  transition: transform 0.15s ease, box-shadow 0.15s ease;',
      '}',
      '.tet-wallet-pill:hover { transform: translateY(-1px); box-shadow: 0 8px 22px rgba(127, 29, 29, 0.52); }',
      '.tet-wallet-bal { color: #fde047; font-variant-numeric: tabular-nums; }',
      '@keyframes tetWalletBounce {',
      '  0%, 100% { transform: scale(1); }',
      '  35% { transform: scale(1.13); }',
      '  65% { transform: scale(0.96); }',
      '}',
      '.tet-wallet-pill.is-bump { animation: tetWalletBounce 0.34s ease; }',
      '.tet-wallet-popover {',
      '  position: absolute; left: 0; bottom: calc(100% + 10px); width: 256px;',
      '  background: #ffffff; color: #0f172a; border: 1.5px solid #fbbf24;',
      '  border-radius: 12px; padding: 12px 13px;',
      '  box-shadow: 0 12px 28px rgba(15, 23, 42, 0.22);',
      '  display: none;',
      '}',
      '.tet-wallet-popover.open { display: block; }',
      'body.dark-mode .tet-wallet-popover { background: #1f1919; color: #f8fafc; border-color: #d97706; }',
      '.tet-wp-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }',
      '.tet-wp-title { font-size: 13.5px; font-weight: 800; color: #991b1b; }',
      'body.dark-mode .tet-wp-title { color: #fde68a; }',
      '.tet-wp-meta { font-size: 11.5px; font-weight: 700; color: #64748b; }',
      'body.dark-mode .tet-wp-meta { color: #cbd5e1; }',
      '.tet-wp-total {',
      '  text-align: center; padding: 8px; border-radius: 8px; margin-bottom: 9px;',
      '  background: linear-gradient(135deg, #fef2f2, #fffbeb); border: 1px solid #fcd34d;',
      '  font-size: 18px; font-weight: 900; color: #b91c1c; font-variant-numeric: tabular-nums;',
      '}',
      'body.dark-mode .tet-wp-total { background: linear-gradient(135deg, #3b1111, #30220a); color: #fde047; border-color: #b45309; }',
      '.tet-wp-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px; margin-bottom: 10px; }',
      '.tet-wp-cell {',
      '  display: flex; align-items: center; justify-content: space-between; gap: 6px;',
      '  padding: 5px 8px; border-radius: 7px; font-size: 12px; font-weight: 700;',
      '  background: #f8fafc; border: 1px solid #e2e8f0;',
      '}',
      'body.dark-mode .tet-wp-cell { background: #2b2323; border-color: #443737; }',
      '.tet-wp-dot { width: 9px; height: 9px; border-radius: 50%; flex-shrink: 0; }',
      '.tet-wp-left { display: inline-flex; align-items: center; gap: 5px; }',
      '.tet-wp-cnt { font-variant-numeric: tabular-nums; color: #475569; }',
      'body.dark-mode .tet-wp-cnt { color: #fde68a; }',
      '.tet-wp-actions { display: flex; gap: 6px; }',
      '.tet-wp-btn {',
      '  flex: 1; padding: 6px 8px; border-radius: 7px; border: 1px solid #cbd5e1;',
      '  background: #f1f5f9; color: #1e293b; font-size: 11.5px; font-weight: 700; cursor: pointer;',
      '}',
      '.tet-wp-btn:hover { background: #e2e8f0; }',
      'body.dark-mode .tet-wp-btn { background: #332929; border-color: #574545; color: #f1f5f9; }',
      'body.dark-mode .tet-wp-btn:hover { background: #453838; }',
      '',
      '/* ===== CHRISTMAS THEME (Preserved Concept 1+ Winter Navy & Champagne Gold) ===== */',
      '#main-banner.xmas-use-gradient {',
      '  background-color: #061c38 !important;',
      '  background-image: radial-gradient(ellipse 56% 85% at 50% 42%, rgba(253, 230, 138, 0.14), rgba(18, 78, 120, 0) 68%), linear-gradient(135deg, #061c38 0%, #0b335c 58%, #124e78 100%) !important;',
      '}',
      'body.dark-mode #main-banner.xmas-use-gradient {',
      '  background-color: #041226 !important;',
      '  background-image: radial-gradient(ellipse 54% 85% at 50% 42%, rgba(253, 230, 138, 0.10), rgba(9, 37, 71, 0) 68%), linear-gradient(135deg, #041226 0%, #092547 58%, #0e3a5c 100%) !important;',
      '}',
      'header.test-header#main-banner.xmas-use-gradient {',
      '  background-color: #061c38 !important;',
      '  background-image: linear-gradient(90deg, #061c38 0%, #0b335c 62%, #124e78 100%) !important;',
      '}',
      'body.dark-mode header.test-header#main-banner.xmas-use-gradient {',
      '  background-image: linear-gradient(90deg, #041226 0%, #092547 62%, #0e3a5c 100%) !important;',
      '}',
      '.xmas-santa-hat {',
      '  position: absolute; top: -22px; right: -20px; width: 48px; height: 48px;',
      '  pointer-events: none; filter: drop-shadow(0 3px 6px rgba(0, 0, 0, 0.35));',
      '}',
      '.xmas-thi-hat {',
      '  position: absolute; top: -12px; right: -11px; width: 26px; height: 26px;',
      '  pointer-events: none; filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.35));',
      '}',
      '.xmas-lights-wrap, .xmas-lights-svg { position: absolute; top: 0; left: 0; width: 100%; height: 44px; pointer-events: none; }',
      '@keyframes xmasTwinkle {',
      '  0%, 100% { opacity: 0.65; transform: translate(-50%, -50%) scale(0.95); }',
      '  50% { opacity: 1; transform: translate(-50%, -50%) scale(1.15); }',
      '}',
      '.xmas-bulb-dot {',
      '  position: absolute; width: 8px; height: 8px; border-radius: 50%; pointer-events: none;',
      '  transform: translate(-50%, -50%); animation: xmasTwinkle 3.2s ease-in-out infinite;',
      '}',
      '.xmas-bulb-dot.b2 { animation-delay: 0.9s; }',
      '.xmas-bulb-dot.b3 { animation-delay: 1.8s; }',
      '.xmas-bulb-dot.b4 { animation-delay: 2.5s; }',
      '@keyframes xmasSway { 0%, 100% { transform: rotate(-2.5deg); } 50% { transform: rotate(2.5deg); } }',
      '.xmas-ornaments { position: absolute; top: 0; inset-inline: 0; height: 150px; pointer-events: none; }',
      '.xmas-ornament-cluster { position: absolute; top: 0; transform-origin: top center; animation: xmasSway 5.6s ease-in-out infinite; opacity: 0.92; }',
      '.xmas-ornament-cluster.left { left: calc(50% - 315px); }',
      '.xmas-ornament-cluster.right { right: calc(50% - 315px); animation-delay: 1.7s; animation-duration: 6.2s; }',
      '.xmas-pine-horizon { position: absolute; left: 0; right: 0; bottom: -2px; width: 100%; height: 54px; opacity: 0.16; pointer-events: none; }',
      '.xmas-greeting-pill {',
      '  background: rgba(253, 230, 138, 0.15); border: 1px solid rgba(253, 230, 138, 0.48); color: #fef3c7;',
      '}',
      '.xmas-snow-btn {',
      '  background: rgba(253, 230, 138, 0.18); border: 1px solid rgba(253, 230, 138, 0.45); color: #fef3c7;',
      '}',
      '.xmas-snow-btn:hover { background: rgba(253, 230, 138, 0.3); }',
      'body.xmas-snow-off .xmas-snow-btn { background: rgba(255,255,255,0.12); border-color: rgba(255,255,255,0.28); color: rgba(255,255,255,0.78); }',
      '.xmas-frost-bar {',
      '  background: linear-gradient(90deg, rgba(255,255,255,0.08), rgba(224,242,254,0.88), rgba(253,230,138,0.82), rgba(224,242,254,0.88), rgba(255,255,255,0.08));',
      '}',
      '@keyframes xmasBannerFall {',
      '  0% { transform: translateY(-20px) translateX(0px) rotate(0deg); opacity: 0; }',
      '  12% { opacity: 0.9; }',
      '  86% { opacity: 0.72; }',
      '  100% { transform: translateY(255px) translateX(22px) rotate(140deg); opacity: 0; }',
      '}',
      '.xmas-snow-dot { position: absolute; top: -18px; border-radius: 999px; pointer-events: none; animation: xmasBannerFall linear infinite; }',
      '.xmas-snow-glyph { position: absolute; top: -22px; line-height: 1; user-select: none; pointer-events: none; animation: xmasBannerFall linear infinite; text-shadow: 0 1px 6px rgba(224,242,254,0.45); }',
      '.xmas-page-snow { position: fixed; inset: 0; overflow: hidden; pointer-events: none; z-index: 40; }',
      '@keyframes xmasPageFall {',
      '  0% { transform: translateY(-28px) translateX(0px) rotate(0deg); opacity: 0; }',
      '  10% { opacity: 0.68; }',
      '  86% { opacity: 0.56; }',
      '  100% { transform: translateY(106vh) translateX(34px) rotate(220deg); opacity: 0; }',
      '}',
      '.xmas-page-flake { position: absolute; top: -26px; color: #7dd3fc; line-height: 1; user-select: none; pointer-events: none; animation: xmasPageFall linear infinite; text-shadow: 0 1px 5px rgba(14,165,233,0.25); }',
      'body.dark-mode .xmas-page-flake { color: #e0f2fe; text-shadow: 0 0 8px rgba(224,242,254,0.35); }',
      'body.xmas-snow-off .xmas-snow-dot, body.xmas-snow-off .xmas-snow-glyph, body.xmas-snow-off .xmas-page-snow { display: none !important; }',
      'body.xmas-active .seasonal-lb-star { color: #d97706; }',
      'body.dark-mode.xmas-active .seasonal-lb-star { color: #fde68a; }',
      'body.xmas-active .year-section .test-card:hover { border-color: #d97706 !important; background-color: #fffbeb !important; color: #92400e !important; box-shadow: 0 3px 10px rgba(217,119,6,0.14) !important; }',
      'body.xmas-active .year-section .test-card:hover .test-tag { color: #b45309 !important; }',
      'body.dark-mode.xmas-active .year-section .test-card:hover { border-color: #fbbf24 !important; background-color: #2b2515 !important; color: #fef3c7 !important; }',
      'body.dark-mode.xmas-active .year-section .test-card:hover .test-tag { color: #fde68a !important; }',
      '.xmas-setup-ribbon {',
      '  position: relative; overflow: hidden;',
      '  margin: calc(-1 * var(--ws-pt, 40px)) calc(-1 * var(--ws-pr, 40px)) 24px calc(-1 * var(--ws-pl, 40px));',
      '  padding: 28px 18px 16px; text-align: center; color: #fef3c7;',
      '  background: radial-gradient(ellipse 65% 95% at 50% 45%, rgba(253, 230, 138, 0.14), rgba(18, 78, 120, 0) 70%), linear-gradient(135deg, #061c38 0%, #0b335c 58%, #124e78 100%);',
      '}',
      'body.dark-mode .xmas-setup-ribbon {',
      '  background: radial-gradient(ellipse 65% 95% at 50% 45%, rgba(253, 230, 138, 0.10), rgba(9, 37, 71, 0) 70%), linear-gradient(135deg, #041226 0%, #092547 58%, #0e3a5c 100%);',
      '}',
      '.xmas-setup-ribbon .xmas-pine-horizon { height: 34px; opacity: 0.16; }',
      '.xmas-setup-msg {',
      '  position: relative; z-index: 2; display: inline-flex; align-items: center; justify-content: center; gap: 7px;',
      '  margin-top: 4px; padding: 4px 13px; border-radius: 999px;',
      '  background: rgba(253, 230, 138, 0.16); border: 1px solid rgba(253, 230, 138, 0.46);',
      '  font-size: 12.5px; font-weight: 700; color: #fef3c7;',
      '}',
      '',
      '@media (max-width: 1180px) {',
      '  .xmas-ornaments, .tet-lanterns { display: none !important; }',
      '  .seasonal-greeting-pill { font-size: 11px; padding: 4px 10px; }',
      '  .seasonal-toggle-btn { font-size: 11px; padding: 4px 10px; }',
      '  .xmas-santa-hat { top: -18px; right: -16px; width: 40px; height: 40px; }',
      '  .tet-coin-badge { top: -14px; right: -14px; width: 34px; height: 34px; }',
      '  .xmas-pine-horizon { height: 38px; opacity: 0.13; }',
      '  .tet-corner-blossom { width: 92px; height: 92px; }',
      '  .xmas-setup-msg, .tet-setup-msg { font-size: 11px; padding: 4px 10px; }',
      '}',
      '@media (max-width: 640px) {',
      '  .tet-bill { width: 98px; height: 44px; }',
      '  #tet-wallet-widget { left: 10px; bottom: 12px; }',
      '  .tet-wallet-pill { padding: 7px 12px; font-size: 12.5px; }',
      '  .tet-wallet-popover { width: 232px; }',
      '}',
      '@media (prefers-reduced-motion: reduce) {',
      '  .xmas-bulb-dot, .xmas-ornament-cluster, .tet-lantern-cluster, .tet-petal, .xmas-snow-dot, .xmas-snow-glyph, .xmas-page-flake { animation: none !important; }',
      '  .xmas-snow-dot, .xmas-snow-glyph, .xmas-page-snow, .tet-petal { display: none !important; }',
      '}'
    ].join('\n');
    document.head.appendChild(style);
  }

  /* ===== SVG Generators: Tết ===== */
  function createLanternSvg(w, h) {
    return (
      '<svg width="' + w + '" height="' + h + '" viewBox="0 0 84 134" fill="none" aria-hidden="true">' +
        '<line x1="42" y1="0" x2="42" y2="28" stroke="#fde68a" stroke-width="2"/>' +
        '<rect x="31" y="25" width="22" height="7" rx="2" fill="#f59e0b"/>' +
        '<ellipse cx="42" cy="56" rx="26" ry="25" fill="#dc2626" stroke="#fbbf24" stroke-width="2"/>' +
        '<ellipse cx="42" cy="56" rx="14" ry="24" fill="none" stroke="rgba(253,230,138,0.65)" stroke-width="1.3"/>' +
        '<line x1="42" y1="32" x2="42" y2="80" stroke="rgba(253,230,138,0.5)" stroke-width="1.2"/>' +
        '<text x="42" y="62" text-anchor="middle" fill="#fef08a" font-size="16" font-weight="900" font-family="serif">福</text>' +
        '<rect x="31" y="79" width="22" height="7" rx="2" fill="#f59e0b"/>' +
        '<line x1="42" y1="86" x2="42" y2="112" stroke="#fbbf24" stroke-width="2.4"/>' +
        '<circle cx="42" cy="89" r="3.5" fill="#fde047"/>' +
        '<path d="M36 108 L42 132 L48 108 Z" fill="#f59e0b" opacity="0.9"/>' +
        '<line x1="39" y1="108" x2="36" y2="128" stroke="#fde68a" stroke-width="1"/>' +
        '<line x1="45" y1="108" x2="48" y2="128" stroke="#fde68a" stroke-width="1"/>' +
      '</svg>'
    );
  }

  function createLanternsHtml() {
    return (
      '<div class="tet-lanterns" aria-hidden="true">' +
        '<div class="tet-lantern-cluster left">' + createLanternSvg(70, 114) + '</div>' +
        '<div class="tet-lantern-cluster right">' + createLanternSvg(70, 114) + '</div>' +
      '</div>'
    );
  }

  function createBlossomCornerSvg(isYellow) {
    var petalColor = isYellow ? '#facc15' : '#fda4af';
    var centerColor = isYellow ? '#dc2626' : '#fef08a';
    function flower(cx, cy, r) {
      var petals = '';
      for (var i = 0; i < 5; i++) {
        var ang = (i * 72 - 90) * Math.PI / 180;
        var px = (cx + Math.cos(ang) * r).toFixed(1);
        var py = (cy + Math.sin(ang) * r).toFixed(1);
        petals += '<circle cx="' + px + '" cy="' + py + '" r="' + (r * 0.72).toFixed(1) + '" fill="' + petalColor + '"/>';
      }
      return petals + '<circle cx="' + cx + '" cy="' + cy + '" r="' + (r * 0.42).toFixed(1) + '" fill="' + centerColor + '"/>';
    }
    return (
      '<svg class="tet-corner-blossom ' + (isYellow ? 'left' : 'right') + '" viewBox="0 0 130 130" aria-hidden="true">' +
        '<path d="M-4,16 Q42,26 78,62 Q94,78 118,86" fill="none" stroke="#fde68a" stroke-width="3" stroke-linecap="round" opacity="0.55"/>' +
        '<path d="M22,22 Q36,48 26,84" fill="none" stroke="#fde68a" stroke-width="2" stroke-linecap="round" opacity="0.45"/>' +
        flower(32, 26, 8.5) +
        flower(62, 46, 7.5) +
        flower(26, 62, 6.5) +
        flower(92, 74, 6) +
        '<circle cx="48" cy="18" r="3.5" fill="' + petalColor + '" opacity="0.9"/>' +
        '<circle cx="78" cy="34" r="3" fill="#fef08a" opacity="0.8"/>' +
      '</svg>'
    );
  }

  function createCloudHorizonSvg() {
    return (
      '<svg class="tet-cloud-horizon" viewBox="0 0 1200 44" preserveAspectRatio="none" aria-hidden="true">' +
        '<path d="M0,34 Q150,10 300,30 T600,26 T900,30 T1200,20 L1200,44 L0,44 Z" fill="#fef08a"/>' +
        '<path d="M0,40 Q220,22 440,38 T880,32 T1200,38 L1200,44 L0,44 Z" fill="#fbbf24"/>' +
      '</svg>'
    );
  }

  function createCoinBadgeSvg(className) {
    return (
      '<svg class="' + className + '" viewBox="0 0 64 64" aria-hidden="true">' +
        '<circle cx="32" cy="32" r="27" fill="#fbbf24" stroke="#fef08a" stroke-width="4"/>' +
        '<circle cx="32" cy="32" r="20" fill="#d97706" stroke="#fde047" stroke-width="1.5"/>' +
        '<rect x="24" y="24" width="16" height="16" rx="2" fill="#991b1b" stroke="#fef08a" stroke-width="2"/>' +
        '<circle cx="32" cy="11" r="2.2" fill="#fef08a"/>' +
        '<circle cx="32" cy="53" r="2.2" fill="#fef08a"/>' +
        '<circle cx="11" cy="32" r="2.2" fill="#fef08a"/>' +
        '<circle cx="53" cy="32" r="2.2" fill="#fef08a"/>' +
      '</svg>'
    );
  }

  function createHoaMaiWatermarkSvg() {
    var petals = '';
    for (var i = 0; i < 5; i++) {
      var ang = (i * 72 - 90) * Math.PI / 180;
      var cx = (50 + Math.cos(ang) * 24).toFixed(1);
      var cy = (50 + Math.sin(ang) * 24).toFixed(1);
      petals += '<circle cx="' + cx + '" cy="' + cy + '" r="17" fill="#f59e0b"/>';
    }
    return (
      '<svg viewBox="0 0 100 100" aria-hidden="true">' +
        petals +
        '<circle cx="50" cy="50" r="10" fill="#dc2626"/>' +
        '<circle cx="50" cy="50" r="4" fill="#fef08a"/>' +
      '</svg>'
    );
  }

  function createTetPetalsHtml(count) {
    var html = '';
    var glyphs = ['✿', '❀', '✦', '❋'];
    for (var i = 0; i < count; i++) {
      var left = (i * 31 + 6) % 97;
      var size = 10 + (i % 4) * 2.5;
      var color = (i % 3 === 0) ? '#fda4af' : (i % 3 === 1 ? '#fde047' : '#fef3c7');
      var dur = (6.2 + (i % 5) * 1.4).toFixed(2);
      var delay = (-1 * (i * 0.7)).toFixed(2);
      html += '<span class="tet-petal" style="left:' + left + '%;font-size:' + size + 'px;color:' + color + ';animation-duration:' + dur + 's;animation-delay:' + delay + 's;">' + glyphs[i % glyphs.length] + '</span>';
    }
    return html;
  }

  function createBillSvg(def, uid) {
    var bgId = 'vnd-bg-' + uid;
    var clipId = 'vnd-clip-' + uid;
    var hatchLines = '';
    for (var y = 22; y <= 76; y += 3.6) {
      hatchLines += '<line x1="126" y1="' + y.toFixed(1) + '" x2="174" y2="' + y.toFixed(1) + '" stroke="' + def.medallion + '" stroke-width="0.45" opacity="0.22"/>';
    }
    return (
      '<svg viewBox="0 0 220 100" xmlns="http://www.w3.org/2000/svg">' +
        '<defs>' +
          '<linearGradient id="' + bgId + '" x1="0" y1="0" x2="1" y2="0.25">' +
            '<stop offset="0%" stop-color="' + def.paper1 + '"/>' +
            '<stop offset="34%" stop-color="' + def.paper2 + '"/>' +
            '<stop offset="68%" stop-color="' + def.paper3 + '"/>' +
            '<stop offset="100%" stop-color="' + def.paper2 + '"/>' +
          '</linearGradient>' +
          '<clipPath id="' + clipId + '">' +
            '<rect x="5" y="5" width="210" height="90" rx="2"/>' +
          '</clipPath>' +
        '</defs>' +
        '<!-- Crisp white outer polymer margin -->' +
        '<rect x="0.75" y="0.75" width="218.5" height="98.5" rx="4" fill="#ffffff" stroke="rgba(15,23,42,0.22)" stroke-width="1.2"/>' +
        '<!-- Printed polymer body -->' +
        '<g clip-path="url(#' + clipId + ')">' +
          '<rect x="5" y="5" width="210" height="90" rx="2" fill="url(#' + bgId + ')"/>' +
          '<!-- Guilloche wave bands -->' +
          '<path d="M5,26 Q42,10 82,28 T158,24 T215,32 L215,66 Q170,48 130,68 T52,60 T5,72 Z" fill="' + def.wave1 + '" opacity="0.16"/>' +
          '<path d="M5,42 Q38,24 72,42 T140,38 T215,46" fill="none" stroke="' + def.wave1 + '" stroke-width="1.1" opacity="0.34"/>' +
          '<path d="M5,49 Q38,31 72,49 T140,45 T215,53" fill="none" stroke="' + def.wave2 + '" stroke-width="0.9" opacity="0.28"/>' +
          '<path d="M5,56 Q38,38 72,56 T140,52 T215,60" fill="none" stroke="' + def.wave1 + '" stroke-width="1.0" opacity="0.30"/>' +
          '<path d="M5,74 Q48,60 95,78 T185,72 T215,80" fill="none" stroke="' + def.wave2 + '" stroke-width="0.8" opacity="0.25"/>' +
          '<!-- Security band & inner hairline border -->' +
          '<line x1="110" y1="5" x2="110" y2="95" stroke="' + def.wave2 + '" stroke-width="1.1" stroke-dasharray="3 2.5" opacity="0.32"/>' +
          '<rect x="7" y="7" width="206" height="86" rx="1.5" fill="none" stroke="' + def.wave2 + '" stroke-width="0.65" opacity="0.4"/>' +
          '<!-- Left frosted watermark oval & strip -->' +
          '<ellipse cx="24" cy="43" rx="11" ry="18" fill="rgba(255,255,255,0.42)" stroke="' + def.wave1 + '" stroke-width="0.6" opacity="0.7"/>' +
          '<rect x="11" y="14" width="7" height="20" rx="3.5" fill="' + def.wave1 + '" opacity="0.32" stroke="' + def.wave2 + '" stroke-width="0.5"/>' +
          '<rect x="12.5" y="16" width="4" height="16" rx="2" fill="rgba(255,255,255,0.48)"/>' +
          '<!-- Subtle bottom accent bar under main denomination -->' +
          '<path d="M9,62 L116,62 L112,92 L9,92 Z" fill="rgba(255,255,255,0.22)"/>' +
          '<!-- Header -->' +
          '<text x="72" y="14.5" text-anchor="middle" fill="' + def.ink + '" font-size="4.8" font-weight="800" font-family="Arial,sans-serif" letter-spacing="0.45">WINDY TOEIC • LÌ XÌ TẾT</text>' +
          '<!-- Red & gold star emblem -->' +
          '<g transform="translate(72,30)">' +
            '<circle cx="0" cy="0" r="10.2" fill="none" stroke="#ca8a04" stroke-width="1.5" stroke-dasharray="2.2 1.1"/>' +
            '<circle cx="0" cy="0" r="8.2" fill="#c81e1e" stroke="#facc15" stroke-width="1"/>' +
            '<polygon points="0,-5.4 1.35,-1.7 5.2,-1.7 2.1,0.7 3.25,4.4 0,2.15 -3.25,4.4 -2.1,0.7 -5.2,-1.7 -1.35,-1.7" fill="#fde047"/>' +
            '<path d="M-8.6,5.8 Q0,11.6 8.6,5.8" fill="none" stroke="#d97706" stroke-width="1.4" stroke-linecap="round"/>' +
          '</g>' +
          '<!-- Vietnamese denomination text -->' +
          '<text x="72" y="49.5" text-anchor="middle" fill="' + def.ink + '" font-size="6.8" font-weight="900" font-family="Arial,sans-serif" letter-spacing="0.2">' + def.words1 + '</text>' +
          '<text x="72" y="57.5" text-anchor="middle" fill="' + def.ink + '" font-size="6.4" font-weight="900" font-family="Arial,sans-serif" letter-spacing="0.6">ĐỒNG</text>' +
          '<!-- Large bold bottom-left un-spaced VND number -->' +
          '<text x="15" y="84" fill="' + def.ink + '" font-size="25" font-weight="900" font-family="Arial,sans-serif" letter-spacing="-0.8" paint-order="stroke" stroke="rgba(255,255,255,0.78)" stroke-width="2.6" stroke-linejoin="round">' + def.numText + '</text>' +
          '<!-- Right-center engraved lotus medallion -->' +
          '<g>' +
            '<ellipse cx="150" cy="49" rx="25" ry="31" fill="' + def.paper1 + '" opacity="0.65" stroke="' + def.medallion + '" stroke-width="0.9"/>' +
            '<ellipse cx="150" cy="49" rx="22" ry="27.5" fill="none" stroke="' + def.medallion + '" stroke-width="0.6" stroke-dasharray="1.8 1.2" opacity="0.72"/>' +
            hatchLines +
            '<!-- Stylized multi-petal lotus rosette (festive intaglio engraving) -->' +
            '<g transform="translate(150,51)" fill="' + def.medallion + '" stroke="' + def.paper1 + '" stroke-width="0.6">' +
              '<path d="M0,-18 C5,-12 7,-3 0,4 C-7,-3 -5,-12 0,-18 Z" opacity="0.82"/>' +
              '<path d="M0,-15 C8,-12 13,-4 8,6 C3,2 -1,-5 0,-15 Z" transform="rotate(34)" opacity="0.7"/>' +
              '<path d="M0,-15 C8,-12 13,-4 8,6 C3,2 -1,-5 0,-15 Z" transform="rotate(-34) scale(-1,1)" opacity="0.7"/>' +
              '<path d="M0,-13 C9,-10 16,-2 11,9 C4,5 -1,-2 0,-13 Z" transform="rotate(64)" opacity="0.58"/>' +
              '<path d="M0,-13 C9,-10 16,-2 11,9 C4,5 -1,-2 0,-13 Z" transform="rotate(-64) scale(-1,1)" opacity="0.58"/>' +
              '<ellipse cx="0" cy="10" rx="15" ry="4.2" fill="' + def.wave2 + '" opacity="0.55"/>' +
              '<path d="M-12,11 Q0,17 12,11" fill="none" stroke="' + def.medallion + '" stroke-width="0.9" opacity="0.75"/>' +
              '<circle cx="0" cy="-2" r="3.4" fill="' + def.paper1 + '" opacity="0.92"/>' +
            '</g>' +
            '<text x="150" y="75.5" text-anchor="middle" fill="' + def.medallion + '" font-size="3.9" font-weight="800" font-family="Arial,sans-serif" letter-spacing="0.6" opacity="0.85">LỘC XUÂN 2026</text>' +
          '</g>' +
          '<!-- Top-right denomination number -->' +
          '<text x="208" y="19" text-anchor="end" fill="' + def.ink + '" font-size="11.5" font-weight="900" font-family="Arial,sans-serif" letter-spacing="-0.3" paint-order="stroke" stroke="rgba(255,255,255,0.75)" stroke-width="1.6" stroke-linejoin="round">' + def.numText + '</text>' +
          '<!-- Far-right frosted clear polymer window -->' +
          '<g>' +
            '<path d="M185,43 Q196,35 207,43 L207,65 Q196,75 185,65 Z" fill="rgba(255,255,255,0.62)" stroke="' + def.wave2 + '" stroke-width="0.85"/>' +
            '<path d="M187.5,45 Q196,39 204.5,45 L204.5,63 Q196,71 187.5,63 Z" fill="none" stroke="' + def.wave1 + '" stroke-width="0.45" opacity="0.6"/>' +
            '<circle cx="196" cy="46.5" r="2.1" fill="#dc2626" opacity="0.75"/>' +
            '<circle cx="196" cy="46.5" r="0.9" fill="#fde047"/>' +
            '<text x="196" y="59.5" text-anchor="middle" fill="' + def.ink + '" font-size="7.2" font-weight="900" font-family="Arial,sans-serif" opacity="0.85">' + def.shortNum + '</text>' +
          '</g>' +
          '<!-- Red monospace serial number -->' +
          '<text x="208" y="90" text-anchor="end" fill="#b91c1c" font-size="7.2" font-weight="800" font-family="\'Courier New\',monospace" letter-spacing="0.3">' + def.serial + '</text>' +
        '</g>' +
      '</svg>'
    );
  }

  /* ===== SVG Generators: Christmas (preserved verbatim) ===== */
  function createSantaHatSvg(className) {
    return (
      '<svg class="' + className + '" viewBox="0 0 64 64" aria-hidden="true">' +
        '<g transform="rotate(16 32 32)">' +
          '<path d="M12,42 C16,18 32,10 47,20 C41,21 36,24 34,29 C30,27 24,33 24,42 Z" fill="#dc2626"/>' +
          '<path d="M12,42 C18,22 30,14 42,19 C32,20 23,28 20,42 Z" fill="#ef4444" opacity="0.55"/>' +
          '<path d="M47,20 C52,24 53,31 50,36 L44,34 C46,30 45,25 41,22 Z" fill="#b91c1c"/>' +
          '<rect x="10" y="39" width="32" height="9" rx="4.5" fill="#f8fafc" stroke="#e2e8f0" stroke-width="1"/>' +
          '<circle cx="51" cy="36" r="5.5" fill="#f8fafc" stroke="#e2e8f0" stroke-width="1"/>' +
        '</g>' +
      '</svg>'
    );
  }

  function createLightsSvg() {
    var pts = [
      [60, 17], [125, 20], [190, 15], [250, 9], [315, 3], [375, 3],
      [440, 7], [500, 11], [565, 16], [625, 17], [690, 13], [750, 8],
      [815, 3], [875, 2], [940, 5]
    ];
    var colors = ['#fde68a', '#fef3c7', '#fbbf24', '#e0f2fe'];
    var bulbs = pts.map(function (p, i) {
      var c = colors[i % colors.length];
      var cls = 'xmas-bulb-dot b' + ((i % 4) + 1);
      return '<span class="' + cls + '" style="left:' + (p[0] / 10).toFixed(2) + '%;top:' + (p[1] + 3) + 'px;background:' + c + ';box-shadow:0 0 8px 3px ' + c + '66;"></span>';
    }).join('');
    return (
      '<div class="xmas-lights-wrap" aria-hidden="true">' +
        '<svg class="xmas-lights-svg" viewBox="0 0 1000 44" preserveAspectRatio="none">' +
          '<path d="M0,4 Q125,30 250,8 T500,10 T750,8 T1000,4" fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="1.3"/>' +
        '</svg>' +
        bulbs +
      '</div>'
    );
  }

  function createOrnamentsHtml() {
    var leftCluster =
      '<svg width="78" height="122" viewBox="0 0 78 122" fill="none" aria-hidden="true">' +
        '<line x1="22" y1="0" x2="22" y2="54" stroke="rgba(253,230,138,0.55)" stroke-width="1.2"/>' +
        '<circle cx="22" cy="68" r="14" fill="rgba(253,230,138,0.18)" stroke="#fde68a" stroke-width="1.5"/>' +
        '<circle cx="22" cy="68" r="5" fill="#fde68a" opacity="0.65"/>' +
        '<rect x="18" y="51" width="8" height="4" rx="1" fill="#fbbf24"/>' +
        '<line x1="56" y1="0" x2="56" y2="82" stroke="rgba(224,242,254,0.45)" stroke-width="1.1"/>' +
        '<path d="M56 82 L58.8 89.2 L66 92 L58.8 94.8 L56 102 L53.2 94.8 L46 92 L53.2 89.2 Z" fill="#fef3c7" opacity="0.9"/>' +
      '</svg>';
    var rightCluster =
      '<svg width="78" height="126" viewBox="0 0 78 126" fill="none" aria-hidden="true">' +
        '<line x1="22" y1="0" x2="22" y2="86" stroke="rgba(253,230,138,0.45)" stroke-width="1.1"/>' +
        '<path d="M22 86 L24.5 92.5 L31 95 L24.5 97.5 L22 104 L19.5 97.5 L13 95 L19.5 92.5 Z" fill="#fde68a" opacity="0.9"/>' +
        '<line x1="56" y1="0" x2="56" y2="48" stroke="rgba(253,230,138,0.55)" stroke-width="1.2"/>' +
        '<rect x="52" y="45" width="8" height="4" rx="1" fill="#fbbf24"/>' +
        '<circle cx="56" cy="63" r="14" fill="rgba(224,242,254,0.12)" stroke="#e0f2fe" stroke-width="1.4"/>' +
        '<circle cx="56" cy="63" r="5" fill="#fef3c7" opacity="0.6"/>' +
      '</svg>';
    return (
      '<div class="xmas-ornaments" aria-hidden="true">' +
        '<div class="xmas-ornament-cluster left">' + leftCluster + '</div>' +
        '<div class="xmas-ornament-cluster right">' + rightCluster + '</div>' +
      '</div>'
    );
  }

  function createPineHorizonSvg() {
    return (
      '<svg class="xmas-pine-horizon" viewBox="0 0 1200 54" preserveAspectRatio="none" aria-hidden="true">' +
        '<path d="M0,48 Q200,32 420,44 T860,40 T1200,46 L1200,54 L0,54 Z" fill="#e0f2fe"/>' +
        '<g fill="#ffffff">' +
          '<polygon points="48,46 58,20 68,46"/><polygon points="74,47 88,12 102,47"/><polygon points="108,46 118,24 128,46"/>' +
          '<polygon points="196,44 206,22 216,44"/><polygon points="222,45 234,15 246,45"/>' +
          '<polygon points="944,44 956,18 968,44"/><polygon points="974,45 984,26 994,45"/>' +
          '<polygon points="1064,46 1076,14 1088,46"/><polygon points="1096,46 1110,22 1124,46"/><polygon points="1132,47 1142,27 1152,47"/>' +
        '</g>' +
      '</svg>'
    );
  }

  function createSnowflakeCornerSvg() {
    return (
      '<svg viewBox="0 0 100 100" fill="none" stroke="#d97706" stroke-width="2.4" stroke-linecap="round" aria-hidden="true">' +
        '<line x1="50" y1="8" x2="50" y2="92"/>' +
        '<line x1="8" y1="50" x2="92" y2="50"/>' +
        '<line x1="20" y1="20" x2="80" y2="80"/>' +
        '<line x1="80" y1="20" x2="20" y2="80"/>' +
        '<polyline points="42,20 50,28 58,20"/><polyline points="42,80 50,72 58,80"/>' +
        '<polyline points="20,42 28,50 20,58"/><polyline points="80,42 72,50 80,58"/>' +
        '<circle cx="50" cy="50" r="9"/>' +
      '</svg>'
    );
  }

  function createBannerSnowHtml(count) {
    var html = '';
    var glyphs = ['❄', '❅', '❆'];
    for (var i = 0; i < count; i++) {
      var left = (i * 37 + 9) % 98;
      var color = (i % 6 === 0) ? 'rgba(253, 230, 138, 0.86)' : 'rgba(255, 255, 255, 0.9)';
      var dur = (5.8 + (i % 5) * 1.4).toFixed(2);
      var delay = (-1 * (i * 0.65)).toFixed(2);
      if (i % 2 === 0) {
        var fontSize = 10 + (i % 5) * 2;
        html += '<span class="xmas-snow-glyph" style="left:' + left + '%;font-size:' + fontSize + 'px;color:' + color + ';animation-duration:' + dur + 's;animation-delay:' + delay + 's;">' + glyphs[(i / 2) % glyphs.length] + '</span>';
      } else {
        var size = 5 + (i % 4);
        var blur = size >= 7 ? 'filter:blur(0.7px);' : '';
        html += '<span class="xmas-snow-dot" style="left:' + left + '%;width:' + size + 'px;height:' + size + 'px;background:' + color + ';animation-duration:' + dur + 's;animation-delay:' + delay + 's;' + blur + '"></span>';
      }
    }
    return html;
  }

  function mountPageSnow(count) {
    if (document.getElementById('xmas-page-snow')) return;
    var wrap = document.createElement('div');
    wrap.id = 'xmas-page-snow';
    wrap.className = 'xmas-page-snow';
    wrap.setAttribute('aria-hidden', 'true');
    var glyphs = ['❄', '❅', '❆', '✦'];
    var html = '';
    for (var i = 0; i < count; i++) {
      var left = (i * 29 + 5) % 97;
      var size = 15 + (i % 4) * 3;
      var dur = (11.5 + (i % 5) * 2.3).toFixed(2);
      var delay = (-1 * (i * 1.3)).toFixed(2);
      var g = glyphs[i % glyphs.length];
      var colorStyle = g === '✦' ? '' : (i % 2 === 0 ? 'color:#7dd3fc;' : 'color:#93c5fd;');
      html += '<span class="xmas-page-flake" style="left:' + left + '%;font-size:' + size + 'px;' + colorStyle + 'animation-duration:' + dur + 's;animation-delay:' + delay + 's;">' + g + '</span>';
    }
    wrap.innerHTML = html;
    document.body.appendChild(wrap);
  }

  /* ===== Theme Switcher inside #theme-panel ===== */
  function injectThemeSwitcher() {
    var panel = document.getElementById('theme-panel');
    if (!panel) return;
    var box = panel.querySelector('.ws-theme-switcher');
    if (!box) {
      box = document.createElement('div');
      box.className = 'ws-theme-switcher';
      box.innerHTML =
        '<span class="ws-theme-label">Giao diện lễ hội:</span>' +
        '<div class="ws-theme-row">' +
          '<button type="button" class="ws-theme-opt" data-ws-theme="tet">🧧 Tết</button>' +
          '<button type="button" class="ws-theme-opt" data-ws-theme="xmas">🎄 Noel</button>' +
          '<button type="button" class="ws-theme-opt" data-ws-theme="normal">✨ Mặc định</button>' +
        '</div>';
      panel.insertBefore(box, panel.firstChild);
      box.querySelectorAll('.ws-theme-opt').forEach(function (btn) {
        btn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          var target = btn.getAttribute('data-ws-theme');
          if (!VALID_THEMES[target]) return;
          saveThemeChoice(target);
          applySeasonalTheme(target);
        });
      });
    }
    box.querySelectorAll('.ws-theme-opt').forEach(function (btn) {
      var active = btn.getAttribute('data-ws-theme') === state.theme;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  /* ===== Banner background compat ===== */
  function syncBannerGradientClass(banner) {
    if (!banner) return;
    banner.classList.remove('xmas-use-gradient', 'tet-use-gradient');
    if (state.theme === 'normal') return;
    var savedColor = null, savedImg = null;
    try {
      savedColor = localStorage.getItem('win_banner_bgColor');
      savedImg = localStorage.getItem('win_banner_bgImage');
    } catch (e) {}
    if (banner.id !== 'main-banner' || isDefaultBannerSelection(savedColor, savedImg)) {
      banner.classList.add(state.theme === 'tet' ? 'tet-use-gradient' : 'xmas-use-gradient');
    }
  }

  function ensureBannerBgWrapped(banner) {
    if (!banner || banner.id !== 'main-banner') return;
    if (typeof window.changeBannerBg === 'function' && !state.wrappedChangeBannerBg) {
      state.origChangeBannerBg = window.changeBannerBg;
      state.wrappedChangeBannerBg = true;
      window.changeBannerBg = function (bgColor, bgImage) {
        var ret = state.origChangeBannerBg.apply(this, arguments);
        syncBannerGradientClass(banner);
        return ret;
      };
    }
  }

  /* ===== Falling Money Mini-Game Engine ===== */
  function pickRandomBillDef() {
    var r = Math.random() * TOTAL_WEIGHT;
    var acc = 0;
    for (var i = 0; i < BILL_DEFS.length; i++) {
      acc += BILL_DEFS[i].weight;
      if (r <= acc) return BILL_DEFS[i];
    }
    return BILL_DEFS[BILL_DEFS.length - 1];
  }

  function preloadBillImages() {
    if (state.billsPreloaded) return;
    state.billsPreloaded = true;
    BILL_DEFS.forEach(function (def) {
      var img = new Image();
      img.src = 'assets/bills/' + def.val + '.webp?v=' + BILL_IMG_VERSION;
    });
  }

  function clearActiveBills() {
    state.bills.forEach(function (b) {
      if (b.el && b.el.parentNode) b.el.parentNode.removeChild(b.el);
    });
    state.bills = [];
  }

  function registerCatchGuard(x, y) {
    var now = Date.now();
    state.catchGuards = state.catchGuards.filter(function (g) { return g.until >= now; });
    state.catchGuards.push({ x: x, y: y, until: now + 650 });
    if (state.catchGuards.length > 6) {
      state.catchGuards = state.catchGuards.slice(state.catchGuards.length - 6);
    }
  }

  function isBlockedByCatchGuard(ev) {
    if (ev.clientX === 0 && ev.clientY === 0 && ev.detail === 0) return false;
    var now = Date.now();
    state.catchGuards = state.catchGuards.filter(function (g) { return g.until >= now; });
    for (var i = 0; i < state.catchGuards.length; i++) {
      var g = state.catchGuards[i];
      if (Math.hypot(ev.clientX - g.x, ev.clientY - g.y) <= 56) {
        return true;
      }
    }
    return false;
  }

  function swallowBillEvent(ev) {
    ev.preventDefault();
    ev.stopPropagation();
    ev.stopImmediatePropagation();
  }

  function spawnBill(initialSpread) {
    var layer = document.getElementById('tet-money-layer');
    if (!layer) return;
    var isMobile = window.matchMedia && window.matchMedia('(max-width: 640px)').matches;
    var def = pickRandomBillDef();
    var vw = window.innerWidth || 1280;
    var vh = window.innerHeight || 720;
    var billW = isMobile ? 98 : 132;
    var billH = isMobile ? 44 : 59;
    var pad = 16;
    var baseX = pad + Math.random() * Math.max(40, vw - billW - pad * 2);
    var startY = initialSpread ? (Math.random() * (vh * 0.72) - billH) : (-billH - Math.random() * 40);
    var speed = (isMobile ? 54 : 62) + Math.random() * 38;
    var swayAmp = 18 + Math.random() * 24;
    var swayFreq = 0.9 + Math.random() * 0.9;
    var phase = Math.random() * Math.PI * 2;
    var rotBase = (Math.random() - 0.5) * 26;
    var rotAmp = 8 + Math.random() * 14;

    var billId = ++state.billSeq;
    var el = document.createElement('div');
    el.className = 'tet-bill' + (def.jackpot ? ' is-jackpot' : '');
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', 'Nhặt tờ ' + def.label + ' đồng');
    el.setAttribute('data-bill-val', String(def.val));

    var img = document.createElement('img');
    img.src = 'assets/bills/' + def.val + '.webp?v=' + BILL_IMG_VERSION;
    img.alt = 'Tờ ' + def.label + ' đồng';
    img.draggable = false;
    img.onerror = function () {
      el.innerHTML = createBillSvg(def, billId);
    };
    el.appendChild(img);

    var bill = {
      id: billId,
      def: def,
      el: el,
      baseX: baseX,
      y: startY,
      speed: speed,
      swayAmp: swayAmp,
      swayFreq: swayFreq,
      phase: phase,
      rotBase: rotBase,
      rotAmp: rotAmp,
      age: 0,
      height: billH,
      caught: false
    };

    el.addEventListener('touchstart', function (ev) {
      swallowBillEvent(ev);
      if (bill.caught) return;
      var t = ev.touches && ev.touches[0];
      catchBill(bill, t ? t.clientX : 0, t ? t.clientY : 0);
    }, { passive: false });

    el.addEventListener('pointerdown', function (ev) {
      swallowBillEvent(ev);
      if (!bill.caught) catchBill(bill, ev.clientX, ev.clientY);
    });

    el.addEventListener('touchend', swallowBillEvent, { passive: false });
    el.addEventListener('pointerup', swallowBillEvent);
    el.addEventListener('mousedown', swallowBillEvent);
    el.addEventListener('mouseup', swallowBillEvent);
    el.addEventListener('click', swallowBillEvent);

    layer.appendChild(el);
    state.bills.push(bill);
    el.style.transform = 'translate3d(' + bill.baseX.toFixed(1) + 'px,' + bill.y.toFixed(1) + 'px,0) rotate(' + bill.rotBase.toFixed(1) + 'deg)';
  }

  function spawnCatchBurst(x, y, def) {
    var pop = document.createElement('div');
    pop.className = 'tet-float-score' + (def.jackpot ? ' is-jackpot' : '');
    pop.style.left = x + 'px';
    pop.style.top = y + 'px';
    pop.style.color = def.popColor;
    pop.textContent = '+' + fmtVnd(def.val);
    document.body.appendChild(pop);
    setTimeout(function () { if (pop.parentNode) pop.parentNode.removeChild(pop); }, 760);

    var sparkCount = def.jackpot ? 7 : 5;
    for (var i = 0; i < sparkCount; i++) {
      var sp = document.createElement('div');
      sp.className = 'tet-spark';
      var ang = (Math.PI * 2 * i) / sparkCount + (Math.random() - 0.5) * 0.4;
      var dist = (def.jackpot ? 46 : 34) + Math.random() * 18;
      sp.style.left = x + 'px';
      sp.style.top = y + 'px';
      sp.style.setProperty('--sx', (Math.cos(ang) * dist).toFixed(1) + 'px');
      sp.style.setProperty('--sy', (Math.sin(ang) * dist).toFixed(1) + 'px');
      document.body.appendChild(sp);
      (function (node) {
        setTimeout(function () { if (node.parentNode) node.parentNode.removeChild(node); }, 580);
      })(sp);
    }
  }

  function catchBill(bill, clientX, clientY) {
    if (bill.caught || state.theme !== 'tet') return;
    bill.caught = true;
    bill.el.classList.add('is-caught');

    var rect = bill.el.getBoundingClientRect();
    var fx = Number.isFinite(clientX) && clientX > 0 ? clientX : (rect.left + rect.width / 2);
    var fy = Number.isFinite(clientY) && clientY > 0 ? clientY : (rect.top + rect.height / 2);
    registerCatchGuard(fx, fy);

    var w = loadWallet();
    w.balance += bill.def.val;
    w.totalCaught += 1;
    var k = String(bill.def.val);
    w.counts[k] = (w.counts[k] || 0) + 1;
    saveWallet(w);

    playCatchSound(bill.def.jackpot);
    spawnCatchBurst(fx, fy, bill.def);
    updateWalletUI(true);

    setTimeout(function () {
      if (bill.el.parentNode) bill.el.parentNode.removeChild(bill.el);
    }, 300);
    state.bills = state.bills.filter(function (b) { return b.id !== bill.id; });
  }

  function moneyLoop(ts) {
    if (state.theme !== 'tet') {
      state.rafId = null;
      return;
    }
    var active = !document.hidden && !state.examActive && isMoneyEnabled() && !isReducedMotion();
    if (!state.lastFrameTs) state.lastFrameTs = ts;
    var dt = Math.min(0.05, Math.max(0.001, (ts - state.lastFrameTs) / 1000));
    state.lastFrameTs = ts;

    if (active) {
      var isMobile = window.matchMedia && window.matchMedia('(max-width: 640px)').matches;
      var maxBills = isMobile ? 6 : 10;
      var vh = window.innerHeight || 720;
      state.spawnAcc += dt;
      var spawnInterval = isMobile ? 1.25 : 0.85;
      if (state.bills.length < maxBills && state.spawnAcc >= spawnInterval) {
        state.spawnAcc = 0;
        spawnBill(false);
      }
      var nextBills = [];
      for (var i = 0; i < state.bills.length; i++) {
        var b = state.bills[i];
        if (b.caught) continue;
        b.age += dt;
        b.y += b.speed * dt;
        if (b.y > vh + 24) {
          if (b.el.parentNode) b.el.parentNode.removeChild(b.el);
          continue;
        }
        var x = b.baseX + Math.sin(b.age * b.swayFreq + b.phase) * b.swayAmp;
        var rot = b.rotBase + Math.sin(b.age * b.swayFreq * 0.85 + b.phase) * b.rotAmp;
        b.el.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + b.y.toFixed(1) + 'px,0) rotate(' + rot.toFixed(1) + 'deg)';
        nextBills.push(b);
      }
      state.bills = nextBills;
    }

    state.rafId = window.requestAnimationFrame(moneyLoop);
  }

  function startMoneyGame() {
    stopMoneyGame();
    if (document.getElementById('tet-money-layer')) return;
    var layer = document.createElement('div');
    layer.id = 'tet-money-layer';
    document.body.appendChild(layer);

    if (!state.examActive && isMoneyEnabled() && !isReducedMotion()) {
      preloadBillImages();
      var isMobile = window.matchMedia && window.matchMedia('(max-width: 640px)').matches;
      var seedCount = isMobile ? 3 : 5;
      for (var i = 0; i < seedCount; i++) spawnBill(true);
    }
    state.lastFrameTs = 0;
    state.spawnAcc = 0;
    state.rafId = window.requestAnimationFrame(moneyLoop);

    state.visibilityHandler = function () {
      state.lastFrameTs = 0;
    };
    document.addEventListener('visibilitychange', state.visibilityHandler);

    state.ghostGuardHandler = function (ev) {
      if (isBlockedByCatchGuard(ev)) {
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation();
      }
    };
    document.addEventListener('click', state.ghostGuardHandler, { capture: true, passive: false });
    document.addEventListener('mouseup', state.ghostGuardHandler, { capture: true, passive: false });
    document.addEventListener('mousedown', state.ghostGuardHandler, { capture: true, passive: false });
  }

  function stopMoneyGame() {
    if (state.rafId != null) {
      window.cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
    if (state.visibilityHandler) {
      document.removeEventListener('visibilitychange', state.visibilityHandler);
      state.visibilityHandler = null;
    }
    if (state.ghostGuardHandler) {
      document.removeEventListener('click', state.ghostGuardHandler, true);
      document.removeEventListener('mouseup', state.ghostGuardHandler, true);
      document.removeEventListener('mousedown', state.ghostGuardHandler, true);
      state.ghostGuardHandler = null;
    }
    state.catchGuards = [];
    state.bills = [];
    var layer = document.getElementById('tet-money-layer');
    if (layer && layer.parentNode) layer.parentNode.removeChild(layer);
  }

  /* ===== Wallet Widget ===== */
  function updateWalletUI(shouldBump) {
    var widget = document.getElementById('tet-wallet-widget');
    if (!widget) return;
    var w = loadWallet();
    var balEl = widget.querySelector('.tet-wallet-bal');
    if (balEl) balEl.textContent = fmtVnd(w.balance);
    var totalEl = widget.querySelector('.tet-wp-total');
    if (totalEl) totalEl.textContent = fmtVnd(w.balance);
    var metaEl = widget.querySelector('.tet-wp-meta');
    if (metaEl) metaEl.textContent = 'Đã nhặt ' + w.totalCaught + ' tờ';
    BILL_DEFS.forEach(function (b) {
      var cEl = widget.querySelector('[data-cnt="' + b.val + '"]');
      if (cEl) cEl.textContent = '×' + (w.counts[String(b.val)] || 0);
    });
    var soundBtn = widget.querySelector('[data-action="sound"]');
    if (soundBtn) soundBtn.textContent = isSoundEnabled() ? '🔊 Âm thanh' : '🔇 Tắt tiếng';

    if (shouldBump) {
      var pill = widget.querySelector('.tet-wallet-pill');
      if (pill) {
        pill.classList.remove('is-bump');
        void pill.offsetWidth;
        pill.classList.add('is-bump');
      }
    }
  }

  function mountWalletWidget() {
    if (document.getElementById('tet-wallet-widget')) return;
    var widget = document.createElement('div');
    widget.id = 'tet-wallet-widget';

    var gridHtml = BILL_DEFS.map(function (b) {
      return (
        '<div class="tet-wp-cell">' +
          '<span class="tet-wp-left"><span class="tet-wp-dot" style="background:' + b.dotColor + ';"></span><span>' + b.short + '</span></span>' +
          '<span class="tet-wp-cnt" data-cnt="' + b.val + '">×0</span>' +
        '</div>'
      );
    }).join('');

    widget.innerHTML =
      '<div class="tet-wallet-popover" role="dialog" aria-label="Ví lì xì Tết">' +
        '<div class="tet-wp-head">' +
          '<span class="tet-wp-title">🧧 Ví Lì Xì Tết</span>' +
          '<span class="tet-wp-meta">Đã nhặt 0 tờ</span>' +
        '</div>' +
        '<div class="tet-wp-total">0₫</div>' +
        '<div class="tet-wp-grid">' + gridHtml + '</div>' +
        '<div class="tet-wp-actions">' +
          '<button type="button" class="tet-wp-btn" data-action="sound">🔊 Âm thanh</button>' +
          '<button type="button" class="tet-wp-btn" data-action="reset">↺ Đặt lại ví</button>' +
        '</div>' +
      '</div>' +
      '<button type="button" class="tet-wallet-pill" aria-expanded="false" title="Xem ví lì xì của bạn">' +
        '<span>🧧</span><span>Ví:</span><span class="tet-wallet-bal">0₫</span>' +
      '</button>';

    var pill = widget.querySelector('.tet-wallet-pill');
    var pop = widget.querySelector('.tet-wallet-popover');

    pill.addEventListener('click', function (ev) {
      ev.stopPropagation();
      state.walletOpen = !state.walletOpen;
      pop.classList.toggle('open', state.walletOpen);
      pill.setAttribute('aria-expanded', state.walletOpen ? 'true' : 'false');
    });

    pop.addEventListener('click', function (ev) { ev.stopPropagation(); });

    widget.querySelector('[data-action="sound"]').addEventListener('click', function () {
      try { localStorage.setItem(SOUND_STORAGE_KEY, isSoundEnabled() ? '0' : '1'); } catch (e) {}
      updateWalletUI(false);
    });

    widget.querySelector('[data-action="reset"]').addEventListener('click', function () {
      saveWallet(createEmptyWallet());
      updateWalletUI(false);
    });

    state.docClickHandler = function () {
      if (!state.walletOpen) return;
      state.walletOpen = false;
      pop.classList.remove('open');
      pill.setAttribute('aria-expanded', 'false');
    };
    document.addEventListener('click', state.docClickHandler);

    document.body.appendChild(widget);
    updateWalletUI(false);
  }

  function syncMoneyState() {
    var on = isMoneyEnabled();
    document.body.classList.toggle('tet-money-off', !on);
    var btn = document.getElementById('tet-money-toggle');
    if (btn) {
      btn.textContent = on ? '🧧 Tiền rơi: Bật' : '🧧 Tiền rơi: Tắt';
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  function createQuickThemeBtn(mode) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'ws-quick-theme-btn';
    var modeCls = mode === 'tet' ? 'tet-quick-theme-btn' : (mode === 'xmas' ? 'xmas-quick-theme-btn' : 'ws-normal-theme-btn');
    var label = mode === 'tet' ? '🎨 Theme: 🧧 Tết' : (mode === 'xmas' ? '🎨 Theme: 🎄 Noel' : '🎨 Theme: Mặc định');
    btn.className = 'seasonal-toggle-btn ws-quick-theme-btn ' + modeCls;
    btn.textContent = label;
    btn.title = 'Bấm để đổi giao diện: Giáng Sinh → Tết → Mặc định';
    btn.onclick = function () {
      var next = THEME_CYCLE[state.theme] || 'xmas';
      saveThemeChoice(next);
      applySeasonalTheme(next);
    };
    return btn;
  }

  function syncSnowState() {
    var isOff = localStorage.getItem(SNOW_STORAGE_KEY) === '0';
    document.body.classList.toggle('xmas-snow-off', isOff);
    var btn = document.getElementById('xmas-snow-toggle');
    if (btn) {
      btn.textContent = isOff ? '❄️ Tuyết: Tắt' : '❄️ Tuyết';
      btn.setAttribute('aria-pressed', isOff ? 'false' : 'true');
    }
  }

  /* ===== Teardown ===== */
  function teardownSeasonalTheme() {
    stopMoneyGame();
    if (state.observer) { state.observer.disconnect(); state.observer = null; }
    if (state.resizeHandler) { window.removeEventListener('resize', state.resizeHandler); state.resizeHandler = null; }
    if (state.docClickHandler) { document.removeEventListener('click', state.docClickHandler); state.docClickHandler = null; }
    state.walletOpen = false;
    state.examActive = false;

    document.body.classList.remove('tet-active', 'xmas-active', 'tet-money-off', 'xmas-snow-off');

    // Unwrap logo inside #main-banner & exam header
    document.querySelectorAll('.seasonal-logo-wrap, .seasonal-thi-logo-wrap').forEach(function (wrap) {
      var img = wrap.querySelector('img');
      if (img && wrap.parentNode) {
        wrap.parentNode.insertBefore(img, wrap);
      }
      if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
    });

    // Remove injected elements
    [
      '.seasonal-banner-backdrop',
      '.seasonal-greeting-row',
      '.seasonal-divider-bar',
      '.seasonal-section-watermark',
      '.seasonal-lb-star',
      '.tet-setup-ribbon',
      '.xmas-setup-ribbon',
      '.seasonal-setup-wm',
      '#xmas-page-snow',
      '#tet-wallet-widget'
    ].forEach(function (sel) {
      document.querySelectorAll(sel).forEach(function (el) {
        if (el.parentNode) el.parentNode.removeChild(el);
      });
    });

    var mainBanner = document.getElementById('main-banner');
    if (mainBanner) mainBanner.classList.remove('seasonal-home-banner', 'tet-use-gradient', 'xmas-use-gradient');
    var examBanner = document.querySelector('header.test-header');
    if (examBanner) examBanner.classList.remove('tet-use-gradient', 'xmas-use-gradient');
    var setupEl = document.getElementById('setup-screen');
    if (setupEl) {
      setupEl.classList.remove('seasonal-setup-card');
      setupEl.style.removeProperty('--ws-pt');
      setupEl.style.removeProperty('--ws-pr');
      setupEl.style.removeProperty('--ws-pl');
    }
  }

  /* ===== Mount Helpers ===== */
  function decorateSetupScreen(setupEl, mode) {
    setupEl.classList.add('seasonal-setup-card');
    function syncPadVars() {
      var cs = getComputedStyle(setupEl);
      setupEl.style.setProperty('--ws-pt', cs.paddingTop || '40px');
      setupEl.style.setProperty('--ws-pr', cs.paddingRight || '40px');
      setupEl.style.setProperty('--ws-pl', cs.paddingLeft || '40px');
    }
    syncPadVars();
    state.resizeHandler = syncPadVars;
    window.addEventListener('resize', state.resizeHandler);

    var ribbon = document.createElement('div');
    var bar = document.createElement('div');
    var wm = document.createElement('div');
    wm.className = 'seasonal-setup-wm';
    wm.setAttribute('aria-hidden', 'true');

    if (mode === 'tet') {
      ribbon.className = 'tet-setup-ribbon';
      ribbon.setAttribute('aria-hidden', 'true');
      ribbon.innerHTML =
        createBlossomCornerSvg(true) +
        createBlossomCornerSvg(false) +
        createCloudHorizonSvg() +
        '<div class="tet-setup-msg"><span>✦</span><span>Chúc Mừng Năm Mới • Chúc bạn làm bài thật tốt!</span><span>✦</span></div>';
      bar.className = 'seasonal-divider-bar tet-gold-bar seasonal-setup-bar';
      wm.innerHTML = createHoaMaiWatermarkSvg();
    } else {
      ribbon.className = 'xmas-setup-ribbon';
      ribbon.setAttribute('aria-hidden', 'true');
      ribbon.innerHTML =
        createLightsSvg() +
        createPineHorizonSvg() +
        '<div class="xmas-setup-msg"><span style="color:#fde68a;">✦</span><span>Merry Christmas 2026 • Chúc bạn làm bài thật tốt!</span><span style="color:#fde68a;">✦</span></div>';
      bar.className = 'seasonal-divider-bar xmas-frost-bar seasonal-setup-bar';
      wm.innerHTML = createSnowflakeCornerSvg();
    }

    bar.setAttribute('aria-hidden', 'true');
    setupEl.insertBefore(ribbon, setupEl.firstChild);
    setupEl.insertBefore(bar, ribbon.nextSibling);
    setupEl.appendChild(wm);

    var isMobile = window.matchMedia && window.matchMedia('(max-width: 1180px)').matches;
    if (mode === 'xmas') {
      mountPageSnow(isMobile ? 7 : 14);
      syncSnowState();

      function syncVisibility() {
        var hidden = setupEl.classList.contains('hidden') || getComputedStyle(setupEl).display === 'none';
        state.examActive = hidden;
        var snowEl = document.getElementById('xmas-page-snow');
        if (snowEl) snowEl.style.display = hidden ? 'none' : '';
      }
      syncVisibility();

      if (typeof MutationObserver !== 'undefined') {
        state.observer = new MutationObserver(syncVisibility);
        state.observer.observe(setupEl, { attributes: true, attributeFilter: ['class', 'style'] });
      }
    }
  }

  function decorateExamPage(examBanner, setupEl, mode) {
    if (examBanner) {
      ensureBannerBgWrapped(examBanner);
      syncBannerGradientClass(examBanner);

      var headerLeft = examBanner.querySelector('.header-left');
      if (headerLeft) {
        var logo = headerLeft.querySelector('img[src="logo.png"]');
        if (logo && !logo.parentNode.classList.contains('seasonal-thi-logo-wrap')) {
          var wrap = document.createElement('span');
          wrap.className = 'seasonal-thi-logo-wrap';
          logo.parentNode.insertBefore(wrap, logo);
          wrap.appendChild(logo);
          wrap.insertAdjacentHTML('beforeend', mode === 'tet' ? createCoinBadgeSvg('tet-thi-badge') : createSantaHatSvg('xmas-thi-hat'));
        }
      }

      var frost = document.createElement('div');
      frost.className = 'seasonal-divider-bar is-thi ' + (mode === 'tet' ? 'tet-gold-bar' : 'xmas-frost-bar');
      frost.setAttribute('aria-hidden', 'true');
      examBanner.parentNode.insertBefore(frost, examBanner.nextSibling);
    }
    if (setupEl) {
      decorateSetupScreen(setupEl, mode);
    }
  }

  function decorateHomePage(banner, mode) {
    banner.classList.add('seasonal-home-banner');
    ensureBannerBgWrapped(banner);
    syncBannerGradientClass(banner);

    var isMobile = window.matchMedia && window.matchMedia('(max-width: 1180px)').matches;

    var backdrop = document.createElement('div');
    backdrop.className = 'seasonal-banner-backdrop';
    backdrop.setAttribute('aria-hidden', 'true');
    if (mode === 'tet') {
      backdrop.innerHTML =
        createBlossomCornerSvg(true) +
        createBlossomCornerSvg(false) +
        createLanternsHtml() +
        createCloudHorizonSvg() +
        createTetPetalsHtml(isMobile ? 10 : 18);
    } else {
      backdrop.innerHTML =
        createLightsSvg() +
        createOrnamentsHtml() +
        createPineHorizonSvg() +
        createBannerSnowHtml(isMobile ? 12 : 24);
    }
    banner.insertBefore(backdrop, banner.firstChild);

    var logo = banner.querySelector(':scope > img[src="logo.png"]');
    if (logo && !logo.parentNode.classList.contains('seasonal-logo-wrap')) {
      var logoWrap = document.createElement('span');
      logoWrap.className = 'seasonal-logo-wrap';
      banner.insertBefore(logoWrap, logo);
      logoWrap.appendChild(logo);
      logoWrap.insertAdjacentHTML('beforeend', mode === 'tet' ? createCoinBadgeSvg('tet-coin-badge') : createSantaHatSvg('xmas-santa-hat'));
    }

    var slogan = banner.querySelector(':scope > p');
    if (slogan) {
      var row = document.createElement('div');
      row.className = 'seasonal-greeting-row';
      var pill = document.createElement('div');
      var btn = document.createElement('button');
      btn.type = 'button';

      if (mode === 'tet') {
        pill.className = 'seasonal-greeting-pill tet-greeting-pill';
        pill.innerHTML = '<span>✦</span><span>Chúc Mừng Năm Mới • Rước Lộc 990+</span><span>✦</span>';
        btn.id = 'tet-money-toggle';
        btn.className = 'seasonal-toggle-btn tet-toggle-btn';
        btn.title = 'Bật / Tắt tiền lì xì rơi';
        btn.onclick = function () {
          var nextOn = !isMoneyEnabled();
          try { localStorage.setItem(MONEY_STORAGE_KEY, nextOn ? '1' : '0'); } catch (e) {}
          syncMoneyState();
          if (nextOn) {
            preloadBillImages();
            if (!state.examActive && !isReducedMotion() && state.bills.length === 0) {
              var seedMob = window.matchMedia && window.matchMedia('(max-width: 640px)').matches;
              var seedN = seedMob ? 3 : 5;
              for (var s = 0; s < seedN; s++) spawnBill(true);
            }
          } else {
            clearActiveBills();
          }
        };
      } else {
        pill.className = 'seasonal-greeting-pill xmas-greeting-pill';
        pill.innerHTML = '<span>✦</span><span>Merry Christmas 2026</span><span>✦</span>';
        btn.id = 'xmas-snow-toggle';
        btn.className = 'seasonal-toggle-btn xmas-snow-btn';
        btn.title = 'Bật / Tắt tuyết rơi Giáng Sinh';
        btn.onclick = function () {
          var nextOff = localStorage.getItem(SNOW_STORAGE_KEY) !== '0';
          try { localStorage.setItem(SNOW_STORAGE_KEY, nextOff ? '0' : '1'); } catch (e) {}
          syncSnowState();
        };
      }
      row.appendChild(pill);
      row.appendChild(btn);
      row.appendChild(createQuickThemeBtn(mode));
      slogan.parentNode.insertBefore(row, slogan.nextSibling);
    }

    var divider = document.createElement('div');
    divider.className = 'seasonal-divider-bar ' + (mode === 'tet' ? 'tet-gold-bar' : 'xmas-frost-bar');
    divider.setAttribute('aria-hidden', 'true');
    banner.parentNode.insertBefore(divider, banner.nextSibling);

    var firstSec = document.querySelector('.year-section');
    if (firstSec) {
      if (getComputedStyle(firstSec).position === 'static') firstSec.style.position = 'relative';
      var wmWrap = document.createElement('div');
      wmWrap.className = 'seasonal-section-watermark';
      wmWrap.setAttribute('aria-hidden', 'true');
      wmWrap.innerHTML = mode === 'tet' ? createHoaMaiWatermarkSvg() : createSnowflakeCornerSvg();
      firstSec.insertBefore(wmWrap, firstSec.firstChild);
    }

    var lbH2 = document.querySelector('.leaderboard-section h2');
    if (lbH2) {
      var star = document.createElement('span');
      star.className = 'seasonal-lb-star';
      star.setAttribute('aria-hidden', 'true');
      star.textContent = mode === 'tet' ? '🧧' : '✦';
      lbH2.appendChild(star);
    }

    if (mode === 'tet') {
      syncMoneyState();
      mountWalletWidget();
      startMoneyGame();
    } else {
      mountPageSnow(isMobile ? 8 : 16);
      syncSnowState();
    }
  }

  function applySeasonalTheme(mode) {
    if (!VALID_THEMES[mode]) mode = DEFAULT_THEME;
    injectStyles();
    teardownSeasonalTheme();
    state.theme = mode;
    injectThemeSwitcher();

    if (mode === 'normal') {
      var normalExam = document.querySelector('header.test-header') || document.getElementById('setup-screen');
      var normalBanner = document.getElementById('main-banner');
      if (!normalExam && normalBanner) {
        var normalSlogan = normalBanner.querySelector(':scope > p');
        if (normalSlogan) {
          var nRow = document.createElement('div');
          nRow.className = 'seasonal-greeting-row';
          nRow.appendChild(createQuickThemeBtn('normal'));
          normalSlogan.parentNode.insertBefore(nRow, normalSlogan.nextSibling);
        }
      }
      return;
    }
    document.body.classList.add(mode === 'tet' ? 'tet-active' : 'xmas-active');

    var examBanner = document.querySelector('header.test-header');
    var setupEl = document.getElementById('setup-screen');
    if (examBanner || setupEl) {
      decorateExamPage(examBanner, setupEl, mode);
      return;
    }
    var homeBanner = document.getElementById('main-banner');
    if (homeBanner) {
      decorateHomePage(homeBanner, mode);
    }
  }

  window.WindySeasonalTheme = {
    get: function () { return state.theme; },
    set: function (mode) {
      if (!VALID_THEMES[mode]) return state.theme;
      saveThemeChoice(mode);
      applySeasonalTheme(mode);
      return mode;
    },
    getWallet: loadWallet,
    resetWallet: function () {
      saveWallet(createEmptyWallet());
      updateWalletUI(false);
    }
  };

  function init() {
    applySeasonalTheme(getStoredTheme());
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
