(function () {
  'use strict';

  var TRAFFIC_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbzWAINM3W5jAJA0Jhv4Ha_kPPApcrbVi4ANAY0gQ6oB2gUuLv4loTglWov4dwEXTQdz/exec";

  try {
    var proto = window.location.protocol;
    var host = window.location.hostname;
    if (proto === 'file:' || host === 'localhost' || host === '127.0.0.1') return;

    var cls = (localStorage.getItem('win_classCode') || '').trim();
    var name = (localStorage.getItem('win_studentName') || '').trim();
    var hasTeacherToken = Boolean(localStorage.getItem('win_teacherToken'));
    if (cls === '1' && name.toLowerCase() === 'admin' && hasTeacherToken) return;

    var page = (window.location.pathname.split('/').pop() || 'index.html');
    if (page === 'traffic.html') return;

    var fullPath = page + (window.location.search || '');
    var dedupeKey = 'win_tr_last_' + fullPath;
    var now = Date.now();
    var lastSent = parseInt(sessionStorage.getItem(dedupeKey) || '0', 10);
    if (now - lastSent < 20000) return;
    sessionStorage.setItem(dedupeKey, String(now));

    var vid = localStorage.getItem('win_vid');
    if (!vid) {
      vid = 'v_' + now.toString(36) + Math.random().toString(36).slice(2, 8);
      localStorage.setItem('win_vid', vid);
    }

    var sp = new URLSearchParams(window.location.search || '');
    var detail = sp.get('test') || sp.get('deck') || '';
    var user = (cls && name) ? ('WIN ' + cls + ' - ' + name) : 'Khách';
    var device = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent || '') ? 'Mobile' : 'Desktop';

    if (typeof window.isWindySupabaseReady === 'function' && window.isWindySupabaseReady()) {
      var cfg = window.WINDY_SUPABASE;
      var endpoint = cfg.url.replace(/\/$/, '') + '/rest/v1/rpc/log_site_visit';
      var headers = typeof window.getWindySupabaseHeaders === 'function'
        ? window.getWindySupabaseHeaders()
        : { 'apikey': cfg.anonKey, 'Content-Type': 'application/json' };
      fetch(endpoint, {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({
          p_page: page,
          p_detail: detail,
          p_vid: vid,
          p_user: user,
          p_device: device
        }),
        keepalive: true
      }).catch(function () {});
      return;
    }

    var q = new URLSearchParams({
      action: 'logVisit',
      page: page,
      detail: detail,
      vid: vid,
      user: user,
      device: device
    });

    fetch(TRAFFIC_SCRIPT_URL + '?' + q.toString(), {
      method: 'GET',
      mode: 'no-cors',
      keepalive: true
    }).catch(function () {});
  } catch (e) {}
})();
