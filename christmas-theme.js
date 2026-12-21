(function () {
  'use strict';

  var START_DATE = '2026-12-21';
  var END_DATE = '2026-12-26'; // Tự tắt lúc 00:00 ngày 2026-12-27 giờ VN
  var SNOW_STORAGE_KEY = 'win_xmas_snow';

  function getVietnamDateKey(dateObj) {
    var d = dateObj || new Date();
    try {
      var fmt = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      });
      var key = fmt.format(d);
      if (/^\d{4}-\d{2}-\d{2}$/.test(key)) return key;
    } catch (e) {}
    var vn = new Date(d.getTime() + 7 * 3600000);
    var y = vn.getUTCFullYear();
    var m = String(vn.getUTCMonth() + 1).padStart(2, '0');
    var day = String(vn.getUTCDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function isXmasActive() {
    try {
      var sp = new URLSearchParams(window.location.search || '');
      var override = sp.get('xmas');
      if (override === '1' || override === 'true') return true;
      if (override === '0' || override === 'false') return false;
    } catch (e) {}
    var todayVn = getVietnamDateKey(new Date());
    return todayVn >= START_DATE && todayVn <= END_DATE;
  }

  if (!isXmasActive()) return;

  function isDefaultBannerSelection(bgColor, bgImage) {
    var c = String(bgColor || '').trim().toLowerCase();
    var img = String(bgImage || '').trim().toLowerCase();
    var hasImg = img && img !== 'none';
    if (hasImg) return false;
    return !c || c === '#003366' || c === '#043b5c' || c === 'rgb(0, 51, 102)' || c === 'rgb(4, 59, 92)';
  }

  function injectStyles() {
    if (document.getElementById('windy-xmas-style')) return;
    var style = document.createElement('style');
    style.id = 'windy-xmas-style';
    style.textContent = [
      '/* Windy TOEIC Christmas Theme — Concept 1+ (Winter Navy & Champagne Gold) */',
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
      '.xmas-banner-backdrop {',
      '  position: absolute;',
      '  inset: 0;',
      '  overflow: hidden;',
      '  pointer-events: none;',
      '  z-index: 1;',
      '}',
      '#main-banner.xmas-home-banner > h1,',
      '#main-banner.xmas-home-banner > p {',
      '  position: relative;',
      '  z-index: 2;',
      '}',
      '.xmas-logo-wrap {',
      '  position: relative;',
      '  display: inline-block;',
      '  z-index: 2;',
      '  margin-bottom: 10px;',
      '  line-height: 0;',
      '}',
      '.xmas-logo-wrap > img {',
      '  margin-bottom: 0 !important;',
      '  display: block;',
      '}',
      '.xmas-santa-hat {',
      '  position: absolute;',
      '  top: -22px;',
      '  right: -20px;',
      '  width: 48px;',
      '  height: 48px;',
      '  pointer-events: none;',
      '  filter: drop-shadow(0 3px 6px rgba(0, 0, 0, 0.35));',
      '}',
      '.xmas-lights-wrap {',
      '  position: absolute;',
      '  top: 0;',
      '  left: 0;',
      '  width: 100%;',
      '  height: 44px;',
      '  pointer-events: none;',
      '}',
      '.xmas-lights-svg {',
      '  position: absolute;',
      '  inset: 0;',
      '  width: 100%;',
      '  height: 44px;',
      '  pointer-events: none;',
      '}',
      '@keyframes xmasTwinkle {',
      '  0%, 100% { opacity: 0.65; transform: translate(-50%, -50%) scale(0.95); }',
      '  50% { opacity: 1; transform: translate(-50%, -50%) scale(1.15); }',
      '}',
      '.xmas-bulb-dot {',
      '  position: absolute;',
      '  width: 8px;',
      '  height: 8px;',
      '  border-radius: 50%;',
      '  pointer-events: none;',
      '  transform: translate(-50%, -50%);',
      '  animation: xmasTwinkle 3.2s ease-in-out infinite;',
      '}',
      '.xmas-bulb-dot.b2 { animation-delay: 0.9s; }',
      '.xmas-bulb-dot.b3 { animation-delay: 1.8s; }',
      '.xmas-bulb-dot.b4 { animation-delay: 2.5s; }',
      '@keyframes xmasSway {',
      '  0%, 100% { transform: rotate(-2.5deg); }',
      '  50% { transform: rotate(2.5deg); }',
      '}',
      '.xmas-ornaments {',
      '  position: absolute;',
      '  top: 0;',
      '  inset-inline: 0;',
      '  height: 150px;',
      '  pointer-events: none;',
      '}',
      '.xmas-ornament-cluster {',
      '  position: absolute;',
      '  top: 0;',
      '  transform-origin: top center;',
      '  animation: xmasSway 5.6s ease-in-out infinite;',
      '  opacity: 0.92;',
      '}',
      '.xmas-ornament-cluster.left { left: calc(50% - 315px); }',
      '.xmas-ornament-cluster.right { right: calc(50% - 315px); animation-delay: 1.7s; animation-duration: 6.2s; }',
      '.xmas-pine-horizon {',
      '  position: absolute;',
      '  left: 0;',
      '  right: 0;',
      '  bottom: -2px;',
      '  width: 100%;',
      '  height: 54px;',
      '  opacity: 0.16;',
      '  pointer-events: none;',
      '}',
      '.xmas-greeting-row {',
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
      '.xmas-greeting-pill {',
      '  display: inline-flex;',
      '  align-items: center;',
      '  gap: 8px;',
      '  padding: 5px 14px;',
      '  border-radius: 999px;',
      '  background: rgba(253, 230, 138, 0.15);',
      '  border: 1px solid rgba(253, 230, 138, 0.48);',
      '  color: #fef3c7;',
      '  font-size: 12.5px;',
      '  font-weight: 600;',
      '  letter-spacing: 0.2px;',
      '  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.18);',
      '  backdrop-filter: blur(2px);',
      '}',
      '.xmas-greeting-star { color: #fde68a; font-size: 12px; }',
      '.xmas-frost-bar {',
      '  height: 3px;',
      '  width: 100%;',
      '  background: linear-gradient(90deg, rgba(255,255,255,0.08), rgba(224,242,254,0.88), rgba(253,230,138,0.82), rgba(224,242,254,0.88), rgba(255,255,255,0.08));',
      '}',
      '.xmas-frost-bar.xmas-frost-thi { height: 2px; }',
      '@keyframes xmasBannerFall {',
      '  0% { transform: translateY(-20px) translateX(0px) rotate(0deg); opacity: 0; }',
      '  12% { opacity: 0.9; }',
      '  86% { opacity: 0.72; }',
      '  100% { transform: translateY(255px) translateX(22px) rotate(140deg); opacity: 0; }',
      '}',
      '.xmas-snow-dot {',
      '  position: absolute;',
      '  top: -18px;',
      '  border-radius: 999px;',
      '  pointer-events: none;',
      '  animation-name: xmasBannerFall;',
      '  animation-timing-function: linear;',
      '  animation-iteration-count: infinite;',
      '}',
      '.xmas-snow-glyph {',
      '  position: absolute;',
      '  top: -22px;',
      '  line-height: 1;',
      '  user-select: none;',
      '  pointer-events: none;',
      '  animation-name: xmasBannerFall;',
      '  animation-timing-function: linear;',
      '  animation-iteration-count: infinite;',
      '  text-shadow: 0 1px 6px rgba(224, 242, 254, 0.45);',
      '}',
      '.xmas-page-snow {',
      '  position: fixed;',
      '  inset: 0;',
      '  overflow: hidden;',
      '  pointer-events: none;',
      '  z-index: 40;',
      '}',
      '@keyframes xmasPageFall {',
      '  0% { transform: translateY(-28px) translateX(0px) rotate(0deg); opacity: 0; }',
      '  10% { opacity: 0.68; }',
      '  86% { opacity: 0.56; }',
      '  100% { transform: translateY(106vh) translateX(34px) rotate(220deg); opacity: 0; }',
      '}',
      '.xmas-page-flake {',
      '  position: absolute;',
      '  top: -26px;',
      '  color: #7dd3fc;',
      '  line-height: 1;',
      '  user-select: none;',
      '  pointer-events: none;',
      '  animation-name: xmasPageFall;',
      '  animation-timing-function: linear;',
      '  animation-iteration-count: infinite;',
      '  text-shadow: 0 1px 5px rgba(14, 165, 233, 0.25);',
      '}',
      'body.dark-mode .xmas-page-flake { color: #e0f2fe; text-shadow: 0 0 8px rgba(224, 242, 254, 0.35); }',
      'body.xmas-snow-off .xmas-snow-dot,',
      'body.xmas-snow-off .xmas-snow-glyph,',
      'body.xmas-snow-off .xmas-page-snow { display: none !important; }',
      '.xmas-snow-btn {',
      '  display: inline-flex;',
      '  align-items: center;',
      '  gap: 5px;',
      '  padding: 5px 12px;',
      '  border-radius: 999px;',
      '  font-size: 12px;',
      '  font-weight: 600;',
      '  cursor: pointer;',
      '  background: rgba(253, 230, 138, 0.18);',
      '  border: 1px solid rgba(253, 230, 138, 0.45);',
      '  color: #fef3c7;',
      '  white-space: nowrap;',
      '  transition: background 0.2s, opacity 0.2s;',
      '}',
      '.xmas-snow-btn:hover { background: rgba(253, 230, 138, 0.3); }',
      'body.xmas-snow-off .xmas-snow-btn {',
      '  background: rgba(255, 255, 255, 0.12);',
      '  border-color: rgba(255, 255, 255, 0.28);',
      '  color: rgba(255, 255, 255, 0.78);',
      '}',
      '.xmas-section-watermark {',
      '  position: absolute;',
      '  top: 0;',
      '  right: 0;',
      '  width: 128px;',
      '  height: 128px;',
      '  overflow: hidden;',
      '  pointer-events: none;',
      '  border-top-right-radius: 8px;',
      '  z-index: 0;',
      '}',
      '.xmas-section-watermark svg {',
      '  position: absolute;',
      '  top: -22px;',
      '  right: -22px;',
      '  width: 112px;',
      '  height: 112px;',
      '  opacity: 0.085;',
      '}',
      'body.dark-mode .xmas-section-watermark svg { opacity: 0.12; }',
      '.xmas-lb-star { color: #d97706; margin-left: 6px; font-size: 0.85em; }',
      'body.dark-mode .xmas-lb-star { color: #fde68a; }',
      '.year-section .test-card:hover {',
      '  border-color: #d97706 !important;',
      '  background-color: #fffbeb !important;',
      '  color: #92400e !important;',
      '  box-shadow: 0 3px 10px rgba(217, 119, 6, 0.14) !important;',
      '}',
      '.year-section .test-card:hover .test-tag { color: #b45309 !important; }',
      'body.dark-mode .year-section .test-card:hover {',
      '  border-color: #fbbf24 !important;',
      '  background-color: #2b2515 !important;',
      '  color: #fef3c7 !important;',
      '}',
      'body.dark-mode .year-section .test-card:hover .test-tag { color: #fde68a !important; }',
      '/* Exam page header (100% distraction-free) */',
      '.xmas-thi-logo-wrap {',
      '  position: relative;',
      '  display: inline-block;',
      '  line-height: 0;',
      '  flex-shrink: 0;',
      '}',
      '.xmas-thi-logo-wrap > img { display: block; }',
      '.xmas-thi-hat {',
      '  position: absolute;',
      '  top: -12px;',
      '  right: -11px;',
      '  width: 26px;',
      '  height: 26px;',
      '  pointer-events: none;',
      '  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.35));',
      '}',
      '/* Setup screen festive card (thi.html & thi-sw.html) */',
      '#setup-screen.xmas-setup-card {',
      '  position: relative;',
      '  overflow: hidden;',
      '  border-top: none !important;',
      '}',
      '.xmas-setup-ribbon {',
      '  position: relative;',
      '  overflow: hidden;',
      '  margin: calc(-1 * var(--xmas-pt, 40px)) calc(-1 * var(--xmas-pr, 40px)) 24px calc(-1 * var(--xmas-pl, 40px));',
      '  padding: 28px 18px 16px;',
      '  text-align: center;',
      '  color: #fef3c7;',
      '  background: radial-gradient(ellipse 65% 95% at 50% 45%, rgba(253, 230, 138, 0.14), rgba(18, 78, 120, 0) 70%), linear-gradient(135deg, #061c38 0%, #0b335c 58%, #124e78 100%);',
      '}',
      'body.dark-mode .xmas-setup-ribbon {',
      '  background: radial-gradient(ellipse 65% 95% at 50% 45%, rgba(253, 230, 138, 0.10), rgba(9, 37, 71, 0) 70%), linear-gradient(135deg, #041226 0%, #092547 58%, #0e3a5c 100%);',
      '}',
      '.xmas-setup-ribbon .xmas-lights-wrap { height: 44px; }',
      '.xmas-setup-ribbon .xmas-lights-svg { height: 44px; }',
      '.xmas-setup-ribbon .xmas-pine-horizon { height: 34px; opacity: 0.16; }',
      '.xmas-setup-msg {',
      '  position: relative;',
      '  z-index: 2;',
      '  display: inline-flex;',
      '  align-items: center;',
      '  justify-content: center;',
      '  gap: 7px;',
      '  margin-top: 4px;',
      '  padding: 4px 13px;',
      '  border-radius: 999px;',
      '  background: rgba(253, 230, 138, 0.16);',
      '  border: 1px solid rgba(253, 230, 138, 0.46);',
      '  font-size: 12.5px;',
      '  font-weight: 700;',
      '  color: #fef3c7;',
      '}',
      '.xmas-setup-frost {',
      '  margin: 0 calc(-1 * var(--xmas-pr, 40px)) 24px calc(-1 * var(--xmas-pl, 40px));',
      '  margin-top: -24px;',
      '}',
      '.xmas-setup-wm {',
      '  position: absolute;',
      '  right: -24px;',
      '  bottom: -24px;',
      '  width: 118px;',
      '  height: 118px;',
      '  pointer-events: none;',
      '  opacity: 0.08;',
      '  z-index: 0;',
      '}',
      'body.dark-mode .xmas-setup-wm { opacity: 0.12; }',
      '@media (max-width: 1180px) {',
      '  .xmas-ornaments { display: none !important; }',
      '  .xmas-greeting-pill { font-size: 11px; padding: 4px 10px; }',
      '  .xmas-snow-btn { font-size: 11px; padding: 4px 10px; }',
      '  .xmas-santa-hat { top: -18px; right: -16px; width: 40px; height: 40px; }',
      '  .xmas-pine-horizon { height: 38px; opacity: 0.13; }',
      '  .xmas-setup-msg { font-size: 11px; padding: 4px 10px; }',
      '}',
      '@media (prefers-reduced-motion: reduce) {',
      '  .xmas-bulb-dot, .xmas-ornament-cluster, .xmas-snow-dot, .xmas-snow-glyph, .xmas-page-flake { animation: none !important; }',
      '  .xmas-snow-dot, .xmas-snow-glyph, .xmas-page-snow { display: none !important; }',
      '}'
    ].join('\n');
    document.head.appendChild(style);
  }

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
      var leftPct = (p[0] / 10).toFixed(2);
      var topPx = p[1] + 3;
      return (
        '<span class="' + cls + '" style="left:' + leftPct + '%;top:' + topPx + 'px;background:' + c + ';box-shadow:0 0 8px 3px ' + c + '66;"></span>'
      );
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
      '<div class="xmas-section-watermark" aria-hidden="true">' +
        '<svg viewBox="0 0 100 100" fill="none" stroke="#d97706" stroke-width="2.4" stroke-linecap="round">' +
          '<line x1="50" y1="8" x2="50" y2="92"/>' +
          '<line x1="8" y1="50" x2="92" y2="50"/>' +
          '<line x1="20" y1="20" x2="80" y2="80"/>' +
          '<line x1="80" y1="20" x2="20" y2="80"/>' +
          '<polyline points="42,20 50,28 58,20"/><polyline points="42,80 50,72 58,80"/>' +
          '<polyline points="20,42 28,50 20,58"/><polyline points="80,42 72,50 80,58"/>' +
          '<circle cx="50" cy="50" r="9"/>' +
        '</svg>' +
      '</div>'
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
        var fontSize = 10 + (i % 5) * 2; // 10, 12, 14, 16, 18px
        var glyph = glyphs[(i / 2) % glyphs.length];
        html += '<span class="xmas-snow-glyph" style="left:' + left + '%;font-size:' + fontSize + 'px;color:' + color + ';animation-duration:' + dur + 's;animation-delay:' + delay + 's;">' + glyph + '</span>';
      } else {
        var size = 5 + (i % 4); // 5, 6, 7, 8px bokeh dot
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
      var size = 15 + (i % 4) * 3; // 15, 18, 21, 24px
      var dur = (11.5 + (i % 5) * 2.3).toFixed(2);
      var delay = (-1 * (i * 1.3)).toFixed(2);
      var g = glyphs[i % glyphs.length];
      var colorStyle = g === '✦' ? '' : (i % 2 === 0 ? 'color:#7dd3fc;' : 'color:#93c5fd;');
      html += '<span class="xmas-page-flake" style="left:' + left + '%;font-size:' + size + 'px;' + colorStyle + 'animation-duration:' + dur + 's;animation-delay:' + delay + 's;">' + g + '</span>';
    }
    wrap.innerHTML = html;
    document.body.appendChild(wrap);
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

  function wireBannerBgCompat(banner) {
    var savedColor = localStorage.getItem('win_banner_bgColor');
    var savedImg = localStorage.getItem('win_banner_bgImage');
    if (isDefaultBannerSelection(savedColor, savedImg)) {
      banner.classList.add('xmas-use-gradient');
    }

    if (typeof window.changeBannerBg === 'function' && !window.changeBannerBg._xmasWrapped) {
      var origChangeBannerBg = window.changeBannerBg;
      var wrapped = function (bgColor, bgImage) {
        var ret = origChangeBannerBg.apply(this, arguments);
        if (isDefaultBannerSelection(bgColor, bgImage)) {
          banner.classList.add('xmas-use-gradient');
        } else {
          banner.classList.remove('xmas-use-gradient');
        }
        return ret;
      };
      wrapped._xmasWrapped = true;
      window.changeBannerBg = wrapped;
    }
  }

  function decorateSetupScreen(setupEl) {
    if (!setupEl || setupEl.classList.contains('xmas-setup-card')) return;
    setupEl.classList.add('xmas-setup-card');

    function syncPadVars() {
      var cs = getComputedStyle(setupEl);
      setupEl.style.setProperty('--xmas-pt', cs.paddingTop || '40px');
      setupEl.style.setProperty('--xmas-pr', cs.paddingRight || '40px');
      setupEl.style.setProperty('--xmas-pl', cs.paddingLeft || '40px');
    }
    syncPadVars();
    window.addEventListener('resize', syncPadVars);

    var ribbon = document.createElement('div');
    ribbon.className = 'xmas-setup-ribbon';
    ribbon.setAttribute('aria-hidden', 'true');
    ribbon.innerHTML =
      createLightsSvg() +
      createPineHorizonSvg() +
      '<div class="xmas-setup-msg">' +
        '<span style="color:#fde68a;">✦</span>' +
        '<span>Merry Christmas 2026 • Chúc bạn làm bài thật tốt!</span>' +
        '<span style="color:#fde68a;">✦</span>' +
      '</div>';
    setupEl.insertBefore(ribbon, setupEl.firstChild);

    var frost = document.createElement('div');
    frost.className = 'xmas-frost-bar xmas-setup-frost';
    frost.setAttribute('aria-hidden', 'true');
    setupEl.insertBefore(frost, ribbon.nextSibling);

    var wm = document.createElement('div');
    wm.className = 'xmas-setup-wm';
    wm.setAttribute('aria-hidden', 'true');
    wm.innerHTML =
      '<svg viewBox="0 0 100 100" fill="none" stroke="#d97706" stroke-width="2.6" stroke-linecap="round">' +
        '<line x1="50" y1="8" x2="50" y2="92"/>' +
        '<line x1="8" y1="50" x2="92" y2="50"/>' +
        '<line x1="20" y1="20" x2="80" y2="80"/>' +
        '<line x1="80" y1="20" x2="20" y2="80"/>' +
        '<polyline points="42,20 50,28 58,20"/><polyline points="42,80 50,72 58,80"/>' +
        '<polyline points="20,42 28,50 20,58"/><polyline points="80,42 72,50 80,58"/>' +
        '<circle cx="50" cy="50" r="9"/>' +
      '</svg>';
    setupEl.appendChild(wm);

    // Mount ambient snow ONLY while #setup-screen is visible; hide immediately once exam starts
    var isMobile = window.matchMedia && window.matchMedia('(max-width: 1180px)').matches;
    mountPageSnow(isMobile ? 7 : 14);
    var snowEl = document.getElementById('xmas-page-snow');

    function syncSetupSnowVisibility() {
      if (!snowEl) return;
      var hidden = setupEl.classList.contains('hidden') || getComputedStyle(setupEl).display === 'none';
      snowEl.style.display = hidden ? 'none' : '';
    }
    syncSetupSnowVisibility();

    if (typeof MutationObserver !== 'undefined') {
      var obs = new MutationObserver(syncSetupSnowVisibility);
      obs.observe(setupEl, { attributes: true, attributeFilter: ['class', 'style'] });
    }
  }

  function decorateExamPage(examBanner, setupEl) {
    injectStyles();
    if (examBanner) {
      if (examBanner.id === 'main-banner') {
        wireBannerBgCompat(examBanner);
      } else {
        examBanner.classList.add('xmas-use-gradient');
      }

      var headerLeft = examBanner.querySelector('.header-left');
      if (headerLeft && !headerLeft.querySelector('.xmas-thi-logo-wrap')) {
        var logo = headerLeft.querySelector('img[src="logo.png"]');
        if (logo) {
          var wrap = document.createElement('span');
          wrap.className = 'xmas-thi-logo-wrap';
          logo.parentNode.insertBefore(wrap, logo);
          wrap.appendChild(logo);
          wrap.insertAdjacentHTML('beforeend', createSantaHatSvg('xmas-thi-hat'));
        }
      }

      if (!examBanner.nextElementSibling || !examBanner.nextElementSibling.classList.contains('xmas-frost-bar')) {
        var frost = document.createElement('div');
        frost.className = 'xmas-frost-bar xmas-frost-thi';
        frost.setAttribute('aria-hidden', 'true');
        examBanner.parentNode.insertBefore(frost, examBanner.nextSibling);
      }
    }
    if (setupEl) {
      decorateSetupScreen(setupEl);
    }
  }

  function decorateHomePage(banner) {
    injectStyles();
    banner.classList.add('xmas-home-banner');
    wireBannerBgCompat(banner);

    var isMobile = window.matchMedia && window.matchMedia('(max-width: 1180px)').matches;

    // Clipped backdrop layer inside #main-banner so dropdown menus are NEVER clipped
    if (!banner.querySelector('.xmas-banner-backdrop')) {
      var backdrop = document.createElement('div');
      backdrop.className = 'xmas-banner-backdrop';
      backdrop.setAttribute('aria-hidden', 'true');
      backdrop.innerHTML =
        createLightsSvg() +
        createOrnamentsHtml() +
        createPineHorizonSvg() +
        createBannerSnowHtml(isMobile ? 12 : 24);
      banner.insertBefore(backdrop, banner.firstChild);
    }

    // Wrap centered logo with tilted minimalist Santa hat
    var logo = banner.querySelector(':scope > img[src="logo.png"]');
    if (logo && !logo.parentNode.classList.contains('xmas-logo-wrap')) {
      var logoWrap = document.createElement('span');
      logoWrap.className = 'xmas-logo-wrap';
      banner.insertBefore(logoWrap, logo);
      logoWrap.appendChild(logo);
      logoWrap.insertAdjacentHTML('beforeend', createSantaHatSvg('xmas-santa-hat'));
    }

    // Insert champagne greeting pill + collision-free snow toggle row beneath slogan <p>
    if (!banner.querySelector('.xmas-greeting-row')) {
      var slogan = banner.querySelector(':scope > p');
      if (slogan) {
        var row = document.createElement('div');
        row.className = 'xmas-greeting-row';

        var pill = document.createElement('div');
        pill.className = 'xmas-greeting-pill';
        pill.innerHTML =
          '<span class="xmas-greeting-star" aria-hidden="true">✦</span>' +
          '<span>Merry Christmas 2026 • Chúc các bạn ôn thi bứt phá 990+</span>' +
          '<span class="xmas-greeting-star" aria-hidden="true">✦</span>';

        var btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'xmas-snow-toggle';
        btn.className = 'xmas-snow-btn';
        btn.title = 'Bật / Tắt tuyết rơi Giáng Sinh';
        btn.onclick = function () {
          var nextOff = localStorage.getItem(SNOW_STORAGE_KEY) !== '0';
          localStorage.setItem(SNOW_STORAGE_KEY, nextOff ? '0' : '1');
          syncSnowState();
        };

        row.appendChild(pill);
        row.appendChild(btn);
        slogan.parentNode.insertBefore(row, slogan.nextSibling);
      }
    }

    // Frosted shimmer divider immediately under header
    if (!banner.nextElementSibling || !banner.nextElementSibling.classList.contains('xmas-frost-bar')) {
      var frostBar = document.createElement('div');
      frostBar.className = 'xmas-frost-bar';
      frostBar.setAttribute('aria-hidden', 'true');
      banner.parentNode.insertBefore(frostBar, banner.nextSibling);
    }

    // Larger ambient page-wide snowfall
    mountPageSnow(isMobile ? 8 : 16);
    syncSnowState();

    // First .year-section low-opacity corner snowflake watermark (no Noel badge)
    var firstSec = document.querySelector('.year-section');
    if (firstSec) {
      if (getComputedStyle(firstSec).position === 'static') {
        firstSec.style.position = 'relative';
      }
      if (!firstSec.querySelector('.xmas-section-watermark')) {
        firstSec.insertAdjacentHTML('afterbegin', createSnowflakeCornerSvg());
      }
    }

    // Tiny gold star accent on leaderboard heading if present
    var lbH2 = document.querySelector('.leaderboard-section h2');
    if (lbH2 && !lbH2.querySelector('.xmas-lb-star')) {
      var star = document.createElement('span');
      star.className = 'xmas-lb-star';
      star.setAttribute('aria-hidden', 'true');
      star.textContent = '✦';
      lbH2.appendChild(star);
    }
  }

  function init() {
    var examBanner = document.querySelector('header.test-header');
    var setupEl = document.getElementById('setup-screen');
    if (examBanner || setupEl) {
      decorateExamPage(examBanner, setupEl);
      return;
    }
    var homeBanner = document.getElementById('main-banner');
    if (homeBanner) {
      decorateHomePage(homeBanner);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
