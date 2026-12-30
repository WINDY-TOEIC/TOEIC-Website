(function () {
    'use strict';

    var VAULT_API_URL = window.WINDY_VAULT_URL || 'https://windy-lms.vercel.app/api/exam-vault';
    var TURNSTILE_SITE_KEY = '0x4AAAAAAHDi1cqN5SQ_2mQW';
    var TURNSTILE_ACTION = 'vault_access';
    var HUMAN_PASS_KEY = 'wv_human_pass_v1';
    var DEVICE_ID_KEY = 'wv_dev_id_v1';
    var SUPPORTS_GZIP = typeof DecompressionStream === 'function' && typeof Response === 'function';
    var CACHE_TTL_MS = 10 * 60 * 1000;
    var activeProbes = 0;
    var inflightCatalog = null;
    var humanPassPromise = null;
    var turnstileScriptPromise = null;
    var teacherVerifyCache = { token: '', valid: false, exp: 0 };

    var HUMAN_PASS_ACTIONS = {
        get_test: true,
        reveal_question: true,
        unlock_answers: true,
        part5_batch: true,
        get_grammar: true,
        get_sw: true,
        get_slides: true,
        submit_exam: true,
        submit_challenge: true
    };

    function getStudentKey() {
        try {
            var cls = String(localStorage.getItem('win_classCode') || '').trim();
            var name = String(localStorage.getItem('win_studentName') || '').trim();
            if (!cls && !name) return 'guest';
            return (cls + '|' + name).slice(0, 80);
        } catch (e) {
            return 'guest';
        }
    }

    function getTeacherToken() {
        try {
            return String(localStorage.getItem('win_teacherToken') || '').trim();
        } catch (e) {
            return '';
        }
    }

    function getDeviceId() {
        var stored = '';
        try {
            stored = String(localStorage.getItem(DEVICE_ID_KEY) || '').trim();
            if (!stored) {
                var arr = new Uint8Array(12);
                if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
                    window.crypto.getRandomValues(arr);
                } else {
                    for (var i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
                }
                stored = Array.prototype.map.call(arr, function (b) {
                    return b.toString(16).padStart(2, '0');
                }).join('');
                localStorage.setItem(DEVICE_ID_KEY, stored);
            }
        } catch (e) {
            stored = 'nostore';
        }
        var tz = '';
        try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
        var fp = [
            tz,
            navigator.language || '',
            navigator.hardwareConcurrency || '',
            navigator.platform || ''
        ].join('|');
        return (stored + ':' + fp).slice(0, 180);
    }

    function readHumanPass() {
        try {
            var raw = sessionStorage.getItem(HUMAN_PASS_KEY);
            if (!raw) return '';
            var parsed = JSON.parse(raw);
            if (parsed && typeof parsed.token === 'string' && typeof parsed.exp === 'number' && parsed.exp > Date.now() + 60000) {
                return parsed.token;
            }
            sessionStorage.removeItem(HUMAN_PASS_KEY);
        } catch (e) {}
        return '';
    }

    function writeHumanPass(token, exp) {
        try {
            sessionStorage.setItem(HUMAN_PASS_KEY, JSON.stringify({
                token: String(token || ''),
                exp: Number(exp) || (Date.now() + 90 * 60 * 1000)
            }));
        } catch (e) {}
    }

    function clearHumanPass() {
        try { sessionStorage.removeItem(HUMAN_PASS_KEY); } catch (e) {}
    }

    function ensureTurnstileOverlay() {
        var existing = document.getElementById('windy-turnstile-overlay');
        if (existing) return existing;
        var overlay = document.createElement('div');
        overlay.id = 'windy-turnstile-overlay';
        overlay.style.cssText = [
            'position:fixed',
            'left:-9999px',
            'top:0',
            'opacity:0',
            'pointer-events:none',
            'z-index:2147483000',
            'display:flex',
            'align-items:center',
            'justify-content:center',
            'background:rgba(15,23,42,0.58)',
            'backdrop-filter:blur(3px)',
            'padding:16px',
            'font-family:Arial,sans-serif'
        ].join(';');

        var box = document.createElement('div');
        box.style.cssText = [
            'background:#ffffff',
            'color:#0f172a',
            'border-radius:14px',
            'padding:20px 22px',
            'box-shadow:0 20px 50px rgba(0,0,0,0.28)',
            'max-width:360px',
            'width:100%',
            'text-align:center'
        ].join(';');

        var title = document.createElement('div');
        title.style.cssText = 'font-size:15px;font-weight:700;margin-bottom:6px;color:#003366;';
        title.textContent = 'Xác minh trình duyệt';

        var desc = document.createElement('div');
        desc.style.cssText = 'font-size:12.5px;color:#475569;margin-bottom:14px;line-height:1.45;';
        desc.textContent = 'Vui lòng hoàn tất bước kiểm tra nhỏ bên dưới để tiếp tục mở đề thi.';

        var slot = document.createElement('div');
        slot.id = 'windy-turnstile-slot';
        slot.style.cssText = 'display:flex;justify-content:center;min-height:66px;';

        box.appendChild(title);
        box.appendChild(desc);
        box.appendChild(slot);
        overlay.appendChild(box);
        (document.body || document.documentElement).appendChild(overlay);
        return overlay;
    }

    function setOverlayInteractive(visible) {
        var overlay = document.getElementById('windy-turnstile-overlay');
        if (!overlay) return;
        if (visible) {
            overlay.style.left = '0';
            overlay.style.right = '0';
            overlay.style.top = '0';
            overlay.style.bottom = '0';
            overlay.style.opacity = '1';
            overlay.style.pointerEvents = 'auto';
        } else {
            overlay.style.left = '-9999px';
            overlay.style.right = 'auto';
            overlay.style.bottom = 'auto';
            overlay.style.opacity = '0';
            overlay.style.pointerEvents = 'none';
        }
    }

    function loadTurnstileScript() {
        if (window.turnstile && typeof window.turnstile.render === 'function') {
            return Promise.resolve(true);
        }
        if (turnstileScriptPromise) return turnstileScriptPromise;
        turnstileScriptPromise = new Promise(function (resolve) {
            var done = false;
            function finish(ok) {
                if (done) return;
                done = true;
                if (!ok) turnstileScriptPromise = null;
                resolve(ok);
            }
            var timer = setTimeout(function () { finish(false); }, 10000);
            var existing = document.querySelector('script[data-windy-turnstile="1"]');
            if (existing) {
                existing.addEventListener('load', function () { clearTimeout(timer); finish(Boolean(window.turnstile)); });
                existing.addEventListener('error', function () { clearTimeout(timer); finish(false); });
                return;
            }
            var s = document.createElement('script');
            s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
            s.async = true;
            s.defer = true;
            s.setAttribute('data-windy-turnstile', '1');
            s.onload = function () { clearTimeout(timer); finish(Boolean(window.turnstile)); };
            s.onerror = function () { clearTimeout(timer); finish(false); };
            (document.head || document.documentElement).appendChild(s);
        });
        return turnstileScriptPromise;
    }

    async function ensureHumanPass(forceFresh) {
        if (!forceFresh) {
            var cached = readHumanPass();
            if (cached) return cached;
        }
        if (humanPassPromise) return humanPassPromise;

        humanPassPromise = (async function () {
            var loaded = await loadTurnstileScript();
            if (!loaded || !window.turnstile || typeof window.turnstile.render !== 'function') {
                throw new Error('Không tải được Cloudflare Turnstile. Nếu bạn đang bật chặn quảng cáo (AdBlock), hãy tạm tắt rồi tải lại trang nhé.');
            }

            var overlay = ensureTurnstileOverlay();
            var slot = document.getElementById('windy-turnstile-slot');
            if (!slot) throw new Error('Không khởi tạo được khung xác minh bảo mật.');
            slot.innerHTML = '';

            var isDark = false;
            try { isDark = Boolean(document.body && document.body.classList.contains('dark-mode')); } catch (e) {}

            var widgetId = null;
            var cfToken = await new Promise(function (resolve, reject) {
                var finished = false;
                var timer = setTimeout(function () {
                    if (finished) return;
                    finished = true;
                    setOverlayInteractive(false);
                    reject(new Error('Xác minh Cloudflare quá thời gian chờ. Vui lòng tải lại trang và thử lại.'));
                }, 45000);

                function settleOk(tok) {
                    if (finished) return;
                    finished = true;
                    clearTimeout(timer);
                    setOverlayInteractive(false);
                    resolve(tok);
                }
                function settleErr(msg) {
                    if (finished) return;
                    finished = true;
                    clearTimeout(timer);
                    setOverlayInteractive(false);
                    reject(new Error(msg));
                }

                try {
                    widgetId = window.turnstile.render(slot, {
                        sitekey: TURNSTILE_SITE_KEY,
                        action: TURNSTILE_ACTION,
                        appearance: 'interaction-only',
                        theme: isDark ? 'dark' : 'light',
                        callback: function (tok) { settleOk(tok); },
                        'before-interactive-callback': function () { setOverlayInteractive(true); },
                        'after-interactive-callback': function () { setOverlayInteractive(false); },
                        'error-callback': function () {
                            settleErr('Xác minh bảo mật không thành công. Hãy tạm tắt AdBlock/VPN hoặc tải lại trang.');
                        },
                        'expired-callback': function () {
                            settleErr('Phiên xác minh đã hết hạn. Vui lòng thử lại.');
                        }
                    });
                } catch (e) {
                    settleErr('Không thể hiển thị bước xác minh Cloudflare.');
                }
            }).finally(function () {
                setOverlayInteractive(false);
                if (widgetId !== null && window.turnstile && typeof window.turnstile.remove === 'function') {
                    try { window.turnstile.remove(widgetId); } catch (e) {}
                }
                if (overlay && slot) slot.innerHTML = '';
            });

            var res = await callVaultRaw({
                action: 'verify_human',
                cfToken: cfToken,
                deviceId: getDeviceId()
            }, 15000);

            if (res.status === 200 && res.data && res.data.ok && res.data.humanPass) {
                writeHumanPass(res.data.humanPass, res.data.expiresAt);
                return res.data.humanPass;
            }
            throw new Error((res.data && res.data.message) || 'Xác minh bảo mật Cloudflare thất bại. Vui lòng thử lại.');
        })().finally(function () {
            humanPassPromise = null;
        });

        return humanPassPromise;
    }

    function readSessionCache(key, ttlMs) {
        try {
            var raw = sessionStorage.getItem(key);
            if (!raw) return null;
            var parsed = JSON.parse(raw);
            if (!parsed || typeof parsed.ts !== 'number' || (Date.now() - parsed.ts) > (ttlMs || CACHE_TTL_MS)) {
                sessionStorage.removeItem(key);
                return null;
            }
            return parsed.data;
        } catch (e) {
            return null;
        }
    }

    function writeSessionCache(key, value) {
        try {
            sessionStorage.removeItem(key);
            sessionStorage.setItem(key, JSON.stringify({ ts: Date.now(), data: value }));
        } catch (e) {
            try {
                sessionStorage.removeItem('wv_last_test_v2');
                if (key !== 'wv_last_test_v2') {
                    sessionStorage.setItem(key, JSON.stringify({ ts: Date.now(), data: value }));
                }
            } catch (e2) {}
        }
    }

    async function unpackVault(resp) {
        if (!resp || !resp.ok || !resp.n || !resp.d) return null;
        var nonceBin = atob(resp.n);
        var dataBin = atob(resp.d);
        var nLen = nonceBin.length;
        if (!nLen) return null;
        var nonce = new Uint8Array(nLen);
        for (var k = 0; k < nLen; k++) {
            nonce[k] = nonceBin.charCodeAt(k);
        }
        var dLen = dataBin.length;
        var plain = new Uint8Array(dLen);
        for (var i = 0; i < dLen; i++) {
            plain[i] = dataBin.charCodeAt(i) ^ nonce[i % nLen];
        }
        if (resp.v === 2 && SUPPORTS_GZIP) {
            var ds = new Response(plain).body.pipeThrough(new DecompressionStream('gzip'));
            var text = await new Response(ds).text();
            return JSON.parse(text);
        }
        var jsonStr = new TextDecoder('utf-8').decode(plain);
        return JSON.parse(jsonStr);
    }

    function sleepMs(ms) {
        return new Promise(function (resolve) { setTimeout(resolve, ms); });
    }

    function isTransientStatus(status) {
        return status === 502 || status === 503 || status === 504;
    }

    async function callVaultOnce(body, timeoutMs) {
        var controller = typeof AbortController === 'function' ? new AbortController() : null;
        var timer = controller ? setTimeout(function () { controller.abort(); }, timeoutMs || 12000) : null;
        try {
            var res = await fetch(VAULT_API_URL, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Windy-Client': 'web-v1'
                },
                body: JSON.stringify(body),
                signal: controller ? controller.signal : undefined
            });
            if (timer) clearTimeout(timer);
            return { ok: true, res: res };
        } catch (err) {
            if (timer) clearTimeout(timer);
            return { ok: false, err: err };
        }
    }

    async function callVaultRaw(payload, timeoutMs) {
        activeProbes++;
        try {
            var body = Object.assign({
                studentKey: getStudentKey(),
                deviceId: getDeviceId(),
                teacherToken: getTeacherToken() || undefined,
                gz: SUPPORTS_GZIP
            }, payload || {});
            var attempt = await callVaultOnce(body, timeoutMs);

            if (!attempt.ok || (attempt.res && isTransientStatus(attempt.res.status))) {
                await sleepMs(600);
                attempt = await callVaultOnce(body, timeoutMs);
            }

            if (!attempt.ok || !attempt.res) {
                return { status: 0, data: null };
            }

            var res = attempt.res;
            var rawJson = await res.json().catch(function () { return null; });
            if (rawJson && rawJson.ok && rawJson.n && rawJson.d) {
                var unpacked = await unpackVault(rawJson);
                return { status: res.status, data: unpacked };
            }
            return { status: res.status, data: rawJson };
        } catch (err) {
            return { status: 0, data: null };
        } finally {
            activeProbes = Math.max(0, activeProbes - 1);
        }
    }

    async function callVault(payload, timeoutMs, isRetryAfterChallenge) {
        activeProbes++;
        try {
            var action = payload && payload.action;
            var tTok = getTeacherToken();
            var body = Object.assign({
                studentKey: getStudentKey(),
                deviceId: getDeviceId(),
                teacherToken: tTok || undefined,
                gz: SUPPORTS_GZIP
            }, payload || {});

            if (action && HUMAN_PASS_ACTIONS[action] && !tTok) {
                var pass = await ensureHumanPass(false);
                if (pass) body.humanPass = pass;
            }

            var attempt = await callVaultOnce(body, timeoutMs);

            if (!attempt.ok || (attempt.res && isTransientStatus(attempt.res.status))) {
                await sleepMs(600);
                attempt = await callVaultOnce(body, timeoutMs);
            }

            if (!attempt.ok || !attempt.res) {
                return null;
            }

            var res = attempt.res;
            if (res.status === 403 && !isRetryAfterChallenge) {
                var fErr = await res.json().catch(function () { return {}; });
                if (fErr && fErr.error === 'human_verification_required') {
                    clearHumanPass();
                    var freshPass = await ensureHumanPass(true);
                    if (freshPass) {
                        var retryPayload = Object.assign({}, payload || {}, { humanPass: freshPass });
                        return await callVault(retryPayload, timeoutMs, true);
                    }
                }
                return null;
            }
            if (res.status === 429) {
                var rateErr = await res.json().catch(function () { return {}; });
                throw new Error(rateErr.message || 'Bạn tải đề quá nhanh, vui lòng đợi vài phút rồi thử lại.');
            }
            if (!res.ok) {
                return null;
            }
            var rawJson = await res.json();
            return await unpackVault(rawJson);
        } catch (err) {
            var msg = String((err && err.message) || '');
            if (/quá nhanh|rate|24 giờ|tối đa|Cloudflare|AdBlock|xác minh/i.test(msg)) {
                throw err;
            }
            return null;
        } finally {
            activeProbes = Math.max(0, activeProbes - 1);
        }
    }

    window.WindyVault = {
        isUnavailable: function () {
            return false;
        },
        ensureHumanPass: function (forceFresh) {
            return ensureHumanPass(Boolean(forceFresh));
        },
        getCatalog: async function () {
            var cached = readSessionCache('wv_cat_v2', CACHE_TTL_MS);
            if (cached) return cached;
            if (inflightCatalog) return inflightCatalog;
            inflightCatalog = callVault({ action: 'catalog' }, 10000)
                .then(function (res) {
                    if (res && Array.isArray(res.tests)) {
                        writeSessionCache('wv_cat_v2', res);
                    }
                    return res;
                })
                .finally(function () {
                    inflightCatalog = null;
                });
            return inflightCatalog;
        },
        clearTestCache: function () {
            try { sessionStorage.removeItem('wv_last_test_v2'); } catch (e) {}
        },
        getTest: async function (slug, mode, forceFresh) {
            var cached = forceFresh ? null : readSessionCache('wv_last_test_v2', CACHE_TTL_MS);
            var wantTeacher = Boolean(getTeacherToken());
            if (cached && cached.slug === slug && cached.payload && cached.payload.data && cached.payload.examToken) {
                if (!wantTeacher || cached.payload.stripped === false) {
                    return cached.payload;
                }
            }
            var res = await callVault({ action: 'get_test', slug: slug, mode: mode || 'setup' }, 15000);
            if (res && res.data && res.examToken) {
                writeSessionCache('wv_last_test_v2', { slug: slug, payload: res });
            }
            return res;
        },
        revealQuestion: function (slug, examToken, indices, groupId) {
            return callVault({
                action: 'reveal_question',
                slug: slug,
                examToken: examToken || '',
                indices: Array.isArray(indices) ? indices : [],
                groupId: (groupId !== undefined && groupId !== null) ? String(groupId) : ''
            }, 12000);
        },
        unlockAnswers: function (slug, examToken, reason) {
            return callVault({
                action: 'unlock_answers',
                slug: slug,
                examToken: examToken || '',
                reason: reason || ''
            }, 15000);
        },
        submitChallenge: function (payload) {
            return callVault(Object.assign({ action: 'submit_challenge' }, payload || {}), 15000);
        },
        submitExam: async function (payload) {
            var res = await callVault(Object.assign({ action: 'submit_exam' }, payload || {}), 18000);
            if (
                res &&
                ((Array.isArray(res.flatAnswers) && res.flatAnswers.length > 0) ||
                    (res.answersWithheld && res.withholdReason === 'token_expired'))
            ) {
                try { sessionStorage.removeItem('wv_last_test_v2'); } catch (e) {}
            }
            return res;
        },
        getPart5Batch: function (count, excludeStems, mode) {
            return callVault(
                {
                    action: 'part5_batch',
                    count: count || 30,
                    mode: mode || 'unlimited',
                    excludeStems: Array.isArray(excludeStems) ? excludeStems : []
                },
                12000
            );
        },
        getGrammar: async function () {
            var cached = readSessionCache('wv_gram_v2', CACHE_TTL_MS);
            if (cached) return cached;
            var res = await callVault({ action: 'get_grammar' }, 12000);
            if (res && typeof res.text === 'string') {
                writeSessionCache('wv_gram_v2', res);
            }
            return res;
        },
        getSW: function (testName, skill) {
            return callVault({ action: 'get_sw', testName: testName, skill: skill }, 12000);
        },
        getSlides: async function (slug) {
            var key = 'wv_sl_v2_' + slug;
            var cached = readSessionCache(key, CACHE_TTL_MS);
            if (cached) return cached;
            var res = await callVault({ action: 'get_slides', slug: slug }, 12000);
            if (res && res.data) {
                writeSessionCache(key, res);
            }
            return res;
        },
        adminLogin: async function (password) {
            var res = await callVaultRaw({ action: 'admin_login', password: String(password || '') }, 12000);
            if (res.status === 200 && res.data && res.data.ok && res.data.teacherToken) {
                teacherVerifyCache = {
                    token: res.data.teacherToken,
                    valid: true,
                    exp: Date.now() + 5 * 60 * 1000
                };
                return {
                    ok: true,
                    teacherToken: res.data.teacherToken,
                    expiresAt: res.data.expiresAt
                };
            }
            return {
                ok: false,
                status: res.status,
                error: (res.data && res.data.error) || 'login_failed',
                message: (res.data && res.data.message) || 'Đăng nhập Admin thất bại. Vui lòng thử lại!'
            };
        },
        verifyTeacher: async function (forceRefresh) {
            var cls = '';
            var name = '';
            var token = '';
            try {
                cls = String(localStorage.getItem('win_classCode') || '').trim();
                name = String(localStorage.getItem('win_studentName') || '').trim().toLowerCase();
                token = getTeacherToken();
            } catch (e) {
                teacherVerifyCache = { token: '', valid: false, exp: 0 };
                return false;
            }
            if (cls !== '1' || name !== 'admin' || !token || token.indexOf('.') === -1) {
                teacherVerifyCache = { token: '', valid: false, exp: 0 };
                return false;
            }
            if (
                !forceRefresh &&
                teacherVerifyCache.token === token &&
                teacherVerifyCache.valid &&
                teacherVerifyCache.exp > Date.now()
            ) {
                return true;
            }
            var res = await callVaultRaw({ action: 'admin_verify', teacherToken: token }, 10000);
            var isValid = Boolean(res.status === 200 && res.data && res.data.ok && res.data.valid === true);
            teacherVerifyCache = {
                token: token,
                valid: isValid,
                exp: isValid ? Date.now() + 5 * 60 * 1000 : 0
            };
            return isValid;
        },
        getAdminTraffic: async function (days) {
            var token = getTeacherToken();
            var res = await callVaultRaw({ action: 'admin_traffic', teacherToken: token, days: days || 30 }, 15000);
            if (res.status === 200 && res.data && res.data.ok) {
                return res.data;
            }
            return {
                ok: false,
                status: res.status,
                error: (res.data && res.data.error) || 'traffic_failed',
                message: (res.data && res.data.message) || 'Phiên đăng nhập Giáo viên không hợp lệ hoặc đã hết hạn.'
            };
        },
        clearTeacherCache: function () {
            teacherVerifyCache = { token: '', valid: false, exp: 0 };
        }
    };
})();
