(function () {
    'use strict';

    var EXAM_PAGES = ['thi.html', 'thi-sw.html', 'listening-slides.html', 'listening-part1-practice.html'];
    var VAULT_API_URL = 'https://windy-lms.vercel.app/api/exam-vault';
    var verifiedTeacher = false;
    var teacherCheckSeq = 0;

    function isTeacherMode() {
        return verifiedTeacher === true;
    }

    function clearSpoofedTeacherLocalStorage() {
        try {
            var c = String(localStorage.getItem('win_classCode') || '').trim();
            var n = String(localStorage.getItem('win_studentName') || '').trim().toLowerCase();
            localStorage.removeItem('win_teacherToken');
            if (c === '1' && n === 'admin') {
                localStorage.removeItem('win_classCode');
                localStorage.removeItem('win_studentName');
            }
        } catch (e) {}
    }

    function verifyTeacherSession() {
        var seq = ++teacherCheckSeq;
        var c = '';
        var n = '';
        var token = '';
        try {
            c = String(localStorage.getItem('win_classCode') || '').trim();
            n = String(localStorage.getItem('win_studentName') || '').trim().toLowerCase();
            token = String(localStorage.getItem('win_teacherToken') || '').trim();
        } catch (e) {
            verifiedTeacher = false;
            ensureWatermarkLayer();
            return Promise.resolve(false);
        }

        if (c !== '1' || n !== 'admin' || !token || token.indexOf('.') === -1) {
            verifiedTeacher = false;
            if (c === '1' && n === 'admin') {
                clearSpoofedTeacherLocalStorage();
            }
            ensureWatermarkLayer();
            return Promise.resolve(false);
        }

        var checkPromise;
        if (window.WindyVault && typeof window.WindyVault.verifyTeacher === 'function') {
            checkPromise = window.WindyVault.verifyTeacher();
        } else {
            checkPromise = fetch(VAULT_API_URL, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Windy-Client': 'web-v1'
                },
                body: JSON.stringify({ action: 'admin_verify', teacherToken: token })
            })
                .then(function (r) { return r.ok ? r.json() : null; })
                .then(function (d) { return Boolean(d && d.ok && d.valid === true); })
                .catch(function () { return false; });
        }

        return Promise.resolve(checkPromise).then(function (isValid) {
            if (seq !== teacherCheckSeq) return verifiedTeacher;
            if (isValid === true) {
                verifiedTeacher = true;
            } else {
                verifiedTeacher = false;
                clearSpoofedTeacherLocalStorage();
            }
            ensureWatermarkLayer();
            return verifiedTeacher;
        }).catch(function () {
            if (seq !== teacherCheckSeq) return verifiedTeacher;
            verifiedTeacher = false;
            ensureWatermarkLayer();
            return false;
        });
    }

    function isLocalHost() {
        try {
            var h = String(window.location.hostname || '').toLowerCase();
            return h === 'localhost' || h === '127.0.0.1' || h === '' || h === '[::1]';
        } catch (e) {
            return false;
        }
    }

    function isExamPage() {
        try {
            var p = String(window.location.pathname || '').toLowerCase();
            for (var i = 0; i < EXAM_PAGES.length; i++) {
                if (p.indexOf(EXAM_PAGES[i]) !== -1) return true;
            }
        } catch (e) {}
        return false;
    }

    function isEditableTarget(el) {
        if (!el) return false;
        var tag = String(el.tagName || '').toUpperCase();
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
        if (el.isContentEditable) return true;
        return false;
    }

    // 0. Anti-Clickjacking / Frame-Busting Guard (prevents embedding site inside foreign iframes)
    (function preventFraming() {
        if (isLocalHost()) return;
        try {
            if (window.top !== window.self) {
                try {
                    window.top.location = window.self.location.href;
                } catch (e) {
                    var renderBlock = function () {
                        document.body.innerHTML =
                            '<div style="position:fixed;inset:0;background:#071738;color:#fff;display:flex;align-items:center;justify-content:center;padding:24px;font-family:Arial,sans-serif;text-align:center;z-index:2147483647;">' +
                            '<div><h2 style="margin:0 0 12px;color:#ffd166;">Trang này không cho phép nhúng qua website khác</h2>' +
                            '<a href="https://windy-toeic.github.io/TOEIC-Website/" target="_top" style="display:inline-block;padding:12px 22px;background:#2563eb;color:#fff;border-radius:8px;text-decoration:none;font-weight:bold;">Bấm để mở trực tiếp Windy TOEIC</a></div></div>';
                    };
                    if (document.body) renderBlock();
                    else document.addEventListener('DOMContentLoaded', renderBlock);
                }
            }
        } catch (e) {}
    })();

    // Inject print-blocking CSS & user-select protection for exam text (keeps single-word selection usable for dictionary/audio)
    function injectProtectionStyles() {
        if (document.getElementById('windy-protect-styles')) return;
        var style = document.createElement('style');
        style.id = 'windy-protect-styles';
        style.textContent = [
            '@media print { html, body { display: none !important; visibility: hidden !important; } }',
            '.windy-devtools-shield {',
            '  position: fixed; inset: 0; z-index: 2147483646;',
            '  background: rgba(8, 22, 48, 0.94);',
            '  backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);',
            '  display: flex; align-items: center; justify-content: center; padding: 24px;',
            '  color: #ffffff; font-family: Arial, sans-serif; text-align: center;',
            '}',
            '.windy-devtools-box {',
            '  max-width: 460px; background: rgba(255,255,255,0.08);',
            '  border: 1px solid rgba(255,255,255,0.22); border-radius: 14px;',
            '  padding: 28px 24px; box-shadow: 0 20px 50px rgba(0,0,0,0.45);',
            '}',
            '.windy-devtools-box h3 { margin: 0 0 10px; font-size: 20px; color: #ffd166; }',
            '.windy-devtools-box p { margin: 0; font-size: 14.5px; line-height: 1.6; color: #e2e8f0; }'
        ].join('\n');
        (document.head || document.documentElement).appendChild(style);
    }

    // 1. Copy / Context Menu / DevTools Shortcut Shield
    document.addEventListener('contextmenu', function (e) {
        if (isTeacherMode()) return;
        if (isEditableTarget(e.target)) return;
        e.preventDefault();
    }, true);

    document.addEventListener('copy', function (e) {
        if (isTeacherMode()) return;
        if (isEditableTarget(e.target)) return;
        e.preventDefault();
    }, true);

    document.addEventListener('cut', function (e) {
        if (isTeacherMode()) return;
        if (isEditableTarget(e.target)) return;
        e.preventDefault();
    }, true);

    document.addEventListener('dragstart', function (e) {
        if (isTeacherMode()) return;
        if (e.target && String(e.target.tagName || '').toUpperCase() === 'IMG') {
            e.preventDefault();
        }
    }, true);

    document.addEventListener('keydown', function (e) {
        if (isTeacherMode()) return;
        var key = String(e.key || '').toUpperCase();
        var ctrl = Boolean(e.ctrlKey || e.metaKey);
        var shift = Boolean(e.shiftKey);

        // DevTools / View Source / Save / Print shortcuts
        if (
            key === 'F12' ||
            (ctrl && shift && (key === 'I' || key === 'J' || key === 'C' || key === 'K')) ||
            (ctrl && (key === 'U' || key === 'S' || key === 'P'))
        ) {
            e.preventDefault();
            e.stopPropagation();
            return false;
        }

        // Block Ctrl+A / Ctrl+C outside text inputs (single-word mouse highlight for audio/vocab popup still works)
        if (ctrl && !shift && (key === 'A' || key === 'C') && !isEditableTarget(e.target)) {
            e.preventDefault();
            e.stopPropagation();
            return false;
        }
    }, true);

    // 2. Diagonal Student Watermark on Exam/Study Pages (MutationObserver tamper-resistant)
    function getWatermarkLabel() {
        var today = new Date();
        var yyyy = today.getFullYear();
        var mm = String(today.getMonth() + 1).padStart(2, '0');
        var dd = String(today.getDate()).padStart(2, '0');
        var dateStr = yyyy + '-' + mm + '-' + dd;

        var cls = '';
        var name = '';
        try {
            cls = String(localStorage.getItem('win_classCode') || '').trim();
            name = String(localStorage.getItem('win_studentName') || '').trim();
        } catch (e) {}

        if (cls && cls.toUpperCase() !== 'GUEST' && name) {
            var codeTag = /^WIN/i.test(cls) ? cls.toUpperCase() : ('WIN ' + cls);
            return 'WINDY TOEIC • ' + codeTag + ' • ' + name + ' • ' + dateStr;
        }

        var sid = '';
        try {
            sid = sessionStorage.getItem('windy_wm_sid') || '';
            if (!sid) {
                sid = Math.random().toString(36).slice(2, 8).toUpperCase();
                sessionStorage.setItem('windy_wm_sid', sid);
            }
        } catch (e) {
            sid = 'WEB';
        }
        return 'WINDY TOEIC • GUEST-' + sid + ' • ' + dateStr;
    }

    function escapeXml(str) {
        return String(str || '').replace(/[<>&"']/g, function (ch) {
            return ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[ch];
        });
    }

    function buildWatermarkBgUrl(label) {
        var safe = escapeXml(label).slice(0, 68);
        var svg =
            '<svg xmlns="http://www.w3.org/2000/svg" width="380" height="240" viewBox="0 0 380 240">' +
            '<g transform="rotate(-24 190 120)">' +
            '<text x="190" y="120" text-anchor="middle" fill="#0f294a" font-family="Arial, sans-serif" font-size="14" font-weight="700" letter-spacing="0.6">' +
            safe +
            '</text>' +
            '</g>' +
            '</svg>';
        return 'url("data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) + '")';
    }

    var wmObserver = null;
    var lastWmLabel = '';

    function ensureWatermarkLayer() {
        if (!document.body || !isExamPage()) return;
        if (isTeacherMode()) {
            var old = document.getElementById('windy-watermark-layer');
            if (old) old.remove();
            return;
        }

        var label = getWatermarkLabel();
        var el = document.getElementById('windy-watermark-layer');
        if (
            el &&
            lastWmLabel === label &&
            el.style.display !== 'none' &&
            el.style.visibility !== 'hidden' &&
            parseFloat(el.style.opacity || '0') >= 0.05 &&
            el.style.backgroundImage
        ) {
            return;
        }
        if (!el) {
            el = document.createElement('div');
            el.id = 'windy-watermark-layer';
            el.setAttribute('aria-hidden', 'true');
            document.body.appendChild(el);
            lastWmLabel = '';
        }

        var expectedBg = lastWmLabel === label ? el.style.backgroundImage : buildWatermarkBgUrl(label);
        lastWmLabel = label;

        el.style.cssText =
            'position:fixed !important;inset:0 !important;width:100vw !important;height:100vh !important;' +
            'pointer-events:none !important;user-select:none !important;z-index:9990 !important;' +
            'contain:strict !important;' +
            'opacity:0.065 !important;background-repeat:repeat !important;display:block !important;visibility:visible !important;';
        el.style.backgroundImage = expectedBg;
    }

    function startWatermarkObserver() {
        if (!document.body || !isExamPage() || wmObserver) return;
        ensureWatermarkLayer();
        if (typeof MutationObserver === 'function') {
            wmObserver = new MutationObserver(function () {
                if (isTeacherMode()) return;
                var el = document.getElementById('windy-watermark-layer');
                if (!el || el.style.display === 'none' || el.style.visibility === 'hidden' || parseFloat(el.style.opacity || '0') < 0.03) {
                    ensureWatermarkLayer();
                }
            });
            wmObserver.observe(document.body, { childList: true, subtree: false, attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
        }
        window.addEventListener('storage', function () {
            verifyTeacherSession();
            ensureWatermarkLayer();
        });
        setInterval(ensureWatermarkLayer, 4000);
    }

    // 3. Soft Recoverable DevTools Detection Shield (non-Teacher, non-localhost, exam/study pages only)
    function startDevToolsShield() {
        if (!isExamPage() || isLocalHost()) return;
        if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(pointer: fine)').matches) {
            return;
        }

        var shieldId = 'windy-devtools-shield-overlay';
        function checkDockedDevTools() {
            if (!document.body || document.hidden) return;
            var existing = document.getElementById(shieldId);
            if (isTeacherMode()) {
                if (existing) existing.remove();
                return;
            }
            var ow = Number(window.outerWidth || 0);
            var iw = Number(window.innerWidth || 0);
            var oh = Number(window.outerHeight || 0);
            var ih = Number(window.innerHeight || 0);
            if (!ow || !iw || !oh || !ih) return;

            var dw = ow - iw;
            var dh = oh - ih;
            var ratioW = ow / iw;
            var ratioH = oh / ih;
            var asym = Math.abs(ratioW - ratioH);

            // Asymmetric threshold distinguishes docked DevTools from proportional browser zoom (Ctrl +)
            var devToolsOpen = (dw > 260 && asym > 0.16) || (dh > 280 && asym > 0.16);
            if (devToolsOpen) {
                if (!existing) {
                    var div = document.createElement('div');
                    div.id = shieldId;
                    div.className = 'windy-devtools-shield';
                    div.innerHTML =
                        '<div class="windy-devtools-box">' +
                        '<h3>🔒 Tạm khóa nội dung bài học</h3>' +
                        '<p>Hệ thống phát hiện bạn đang mở công cụ nhà phát triển (F12 / DevTools).<br>Vui lòng <b>đóng DevTools</b> để tiếp tục làm bài bình thường.</p>' +
                        '</div>';
                    document.body.appendChild(div);
                }
            } else if (existing) {
                existing.remove();
            }
        }

        setInterval(checkDockedDevTools, 2000);
    }

    injectProtectionStyles();

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () {
            verifyTeacherSession();
            startWatermarkObserver();
            startDevToolsShield();
        });
    } else {
        verifyTeacherSession();
        startWatermarkObserver();
        startDevToolsShield();
    }

    window.WindyProtect = {
        refreshWatermark: ensureWatermarkLayer,
        reverifyTeacher: verifyTeacherSession
    };
})();
