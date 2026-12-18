(function () {
    'use strict';

    var VAULT_API_URL = window.WINDY_VAULT_URL || 'https://windy-lms.vercel.app/api/exam-vault';
    var vaultUnavailable = false;
    var activeProbes = 0;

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

    function unpackVault(resp) {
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
        var jsonStr = new TextDecoder('utf-8').decode(plain);
        return JSON.parse(jsonStr);
    }

    async function callVault(payload, timeoutMs) {
        if (vaultUnavailable) return null;
        activeProbes++;
        var controller = typeof AbortController === 'function' ? new AbortController() : null;
        var timer = controller ? setTimeout(function () { controller.abort(); }, timeoutMs || 7000) : null;
        try {
            var body = Object.assign({ studentKey: getStudentKey() }, payload || {});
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

            if (res.status === 429) {
                var rateErr = await res.json().catch(function () { return {}; });
                throw new Error(rateErr.message || 'Bạn tải đề quá nhanh, vui lòng đợi vài phút rồi thử lại.');
            }
            // Fall back smoothly when Vault API route / service key isn't active yet
            if (res.status === 404 || res.status === 405 || res.status === 501 || res.status === 502 || res.status === 503) {
                vaultUnavailable = true;
                return null;
            }
            if (!res.ok) {
                return null;
            }
            var rawJson = await res.json();
            return unpackVault(rawJson);
        } catch (err) {
            if (timer) clearTimeout(timer);
            if (err && /quá nhanh|rate/i.test(String(err.message || ''))) {
                throw err;
            }
            // Network timeout / unreachable -> fallback safely to static files if still present
            vaultUnavailable = true;
            return null;
        } finally {
            activeProbes = Math.max(0, activeProbes - 1);
        }
    }

    window.WindyVault = {
        isUnavailable: function () {
            return vaultUnavailable;
        },
        getCatalog: function () {
            return callVault({ action: 'catalog' }, 5000);
        },
        getTest: function (slug, mode) {
            return callVault({ action: 'get_test', slug: slug, mode: mode || 'setup' }, 12000);
        },
        unlockAnswers: function (slug) {
            return callVault({ action: 'unlock_answers', slug: slug }, 10000);
        },
        getPart5Batch: function (count, excludeStems) {
            return callVault(
                {
                    action: 'part5_batch',
                    count: count || 60,
                    excludeStems: Array.isArray(excludeStems) ? excludeStems : []
                },
                10000
            );
        },
        getGrammar: function () {
            return callVault({ action: 'get_grammar' }, 8000);
        },
        getSW: function (testName, skill) {
            return callVault({ action: 'get_sw', testName: testName, skill: skill }, 10000);
        },
        getSlides: function (slug) {
            return callVault({ action: 'get_slides', slug: slug }, 10000);
        }
    };
})();
