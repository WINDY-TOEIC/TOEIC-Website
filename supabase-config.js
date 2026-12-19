(function () {
  'use strict';

  // Project URL & Publishable Key (Windy TOEIC / windy-lms Supabase)
  window.WINDY_SUPABASE = {
    url: "https://rxzbxacskuyaombnzebm.supabase.co",
    anonKey: "sb_publishable__v1QKj6ExoMv7A_EpcbfhA_mHZkrUK7"
  };

  window.isWindySupabaseReady = function () {
    var cfg = window.WINDY_SUPABASE;
    return Boolean(
      cfg &&
      typeof cfg.url === 'string' &&
      typeof cfg.anonKey === 'string' &&
      cfg.url.trim() !== '' &&
      cfg.anonKey.trim() !== '' &&
      cfg.url.indexOf('YOUR_PROJECT_ID') === -1 &&
      cfg.anonKey.indexOf('YOUR_SUPABASE_ANON_KEY') === -1
    );
  };

  window.getWindySupabaseHeaders = function () {
    var key = (window.WINDY_SUPABASE && window.WINDY_SUPABASE.anonKey) || '';
    var headers = {
      'apikey': key,
      'Content-Type': 'application/json'
    };
    if (key.indexOf('eyJ') === 0) {
      headers['Authorization'] = 'Bearer ' + key;
    }
    return headers;
  };
})();
