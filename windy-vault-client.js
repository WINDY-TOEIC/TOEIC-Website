(function () {
    'use strict';

    var VAULT_API_URL = window.WINDY_VAULT_URL || 'https://windy-lms.vercel.app/api/exam-vault';
    var SUPPORTS_GZIP = typeof DecompressionStream === 'function' && typeof Response === 'function';
    var CACHE_TTL_MS = 10 * 60 * 1000;
    var activeProbes = 0;
    var inflightCatalog = null;
    var teacherVerifyCache = { token: '', valid: false, exp: 0 };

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
            var body = Object.assign({ studentKey: getStudentKey(), gz: SUPPORTS_GZIP }, payload || {});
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

    async function callVault(payload, timeoutMs) {
        activeProbes++;
        try {
            var body = Object.assign({ studentKey: getStudentKey(), gz: SUPPORTS_GZIP }, payload || {});
            var attempt = await callVaultOnce(body, timeoutMs);

            if (!attempt.ok || (attempt.res && isTransientStatus(attempt.res.status))) {
                await sleepMs(600);
                attempt = await callVaultOnce(body, timeoutMs);
            }

            if (!attempt.ok || !attempt.res) {
                return null;
            }

            var res = attempt.res;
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
            if (err && /quá nhanh|rate/i.test(String(err.message || ''))) {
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
        getTest: async function (slug, mode) {
            var normMode = String(mode || 'setup').toLowerCase();
            if (normMode !== 'practice') {
                var cached = readSessionCache('wv_last_test_v2', CACHE_TTL_MS);
                if (cached && cached.slug === slug && cached.payload && cached.payload.data && cached.payload.examToken) {
                    return cached.payload;
                }
            }
            var res = await callVault({ action: 'get_test', slug: slug, mode: mode || 'setup' }, 15000);
            if (res && res.data && normMode !== 'practice' && res.stripped && res.examToken) {
                writeSessionCache('wv_last_test_v2', { slug: slug, payload: res });
            }
            return res;
        },
        unlockAnswers: function (slug) {
            return callVault({ action: 'unlock_answers', slug: slug }, 15000);
        },
        submitChallenge: function (payload) {
            return callVault(Object.assign({ action: 'submit_challenge' }, payload || {}), 15000);
        },
        submitExam: async function (payload) {
            var res = await callVault(Object.assign({ action: 'submit_exam' }, payload || {}), 18000);
            if (res && Array.isArray(res.flatAnswers)) {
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
                token = String(localStorage.getItem('win_teacherToken') || '').trim();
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
            var token = '';
            try {
                token = String(localStorage.getItem('win_teacherToken') || '').trim();
            } catch (e) {}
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
