(function () {
    'use strict';

    var VAULT_API_URL = window.WINDY_VAULT_URL || 'https://windy-lms.vercel.app/api/exam-vault';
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

    async function callVault(payload, timeoutMs) {
        activeProbes++;
        try {
            var body = Object.assign({ studentKey: getStudentKey() }, payload || {});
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
            return unpackVault(rawJson);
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
        getCatalog: function () {
            return callVault({ action: 'catalog' }, 10000);
        },
        getTest: function (slug, mode) {
            return callVault({ action: 'get_test', slug: slug, mode: mode || 'setup' }, 15000);
        },
        unlockAnswers: function (slug) {
            return callVault({ action: 'unlock_answers', slug: slug }, 15000);
        },
        getPart5Batch: function (count, excludeStems) {
            return callVault(
                {
                    action: 'part5_batch',
                    count: count || 60,
                    excludeStems: Array.isArray(excludeStems) ? excludeStems : []
                },
                12000
            );
        },
        getGrammar: function () {
            return callVault({ action: 'get_grammar' }, 12000);
        },
        getSW: function (testName, skill) {
            return callVault({ action: 'get_sw', testName: testName, skill: skill }, 12000);
        },
        getSlides: function (slug) {
            return callVault({ action: 'get_slides', slug: slug }, 12000);
        }
    };
})();
