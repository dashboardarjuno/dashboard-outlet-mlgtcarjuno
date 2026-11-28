(function () {
    'use strict';
    const EMAIL_LINK_KEY = 'arjunohub_firebase_email_link_v1';
    const gate = document.getElementById('auth-gate');
    const loginForm = document.getElementById('auth-email-form');
    const emailInput = document.getElementById('auth-email-input');
    const loginBtn = document.getElementById('auth-email-submit');
    const gateState = document.getElementById('auth-gate-state');
    const loginContent = document.getElementById('auth-login-content');
    let firebaseAuth = null;
    let pendingAuthMessage = '';
    let pendingEmailLink = false;
    let completingEmailLink = false;

    function escapeAuthHtml(value) {
        return String(value == null ? '' : value).replace(/[&<>'"]/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[ch]));
    }
    function setLoading(message) {
        gate && gate.classList.remove('auth-hidden');
        if (loginContent) loginContent.hidden = true;
        if (gateState) {
            gateState.hidden = false;
            gateState.innerHTML = '<div class="auth-loading"><span class="auth-spinner"></span><span>' + escapeAuthHtml(message || 'Memeriksa akun Firebase...') + '</span></div>';
        }
    }
    function showLogin(message, isSuccess) {
        document.documentElement.classList.remove('auth-ready');
        gate && gate.classList.remove('auth-hidden');
        if (gateState) {
            gateState.hidden = !message;
            const color = isSuccess ? '#166534' : '#b91c1c';
            gateState.innerHTML = message ? '<div style="font-size:12px;color:' + color + ';text-align:center">' + escapeAuthHtml(message) + '</div>' : '';
        }
        if (loginContent) loginContent.hidden = false;
        if (loginBtn) {
            loginBtn.disabled = false;
            loginBtn.textContent = pendingEmailLink ? 'Lanjutkan login' : 'Kirim link login';
        }
    }
    function buildInitialsAvatar_(nama) {
        const clean = String(nama || '').trim();
        const parts = clean.split(/\s+/).filter(Boolean).slice(0, 2);
        const initials = (parts.map(w => w.charAt(0).toUpperCase()).join('') || '?');
        const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128">'
            + '<rect width="128" height="128" rx="64" fill="#ED1C24"/>'
            + '<text x="64" y="64" dy=".35em" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="52" font-weight="700" fill="#ffffff">' + initials + '</text>'
            + '</svg>';
        return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
    }

    function renderAuthProfile() {
        const employee = window.dashboardAuth && window.dashboardAuth.employee;
        if (!employee) return;
        const nik = normKey(employee.nik);
        const nama = employee.nama || window.dashboardAuth.email || 'Karyawan';
        const jabatan = employee.jabatan || '-';
        // customPhotoStore diisi oleh js/team.js (loadTeamPhotos), variabel
        // global dari js/core.js. Kalau belum sempat termuat, fallback ke
        // avatar inisial dulu; akan diperbarui lagi setelah foto tim selesai dimuat.
        const customPhoto = (typeof customPhotoStore !== 'undefined' && customPhotoStore[nik]) || '';
        const fallbackSrc = buildInitialsAvatar_(nama);
        const avatarSrc = customPhoto || fallbackSrc;

        document.querySelectorAll('[data-auth-avatar]').forEach(function (img) {
            img.alt = nama;
            img.onerror = function () {
                // Foto Google Drive di sheet Foto_Team gagal dimuat (link rusak/
                // dihapus/tidak publik) -> jangan biarkan ikon "gambar rusak",
                // pakai avatar inisial buatan sendiri sebagai cadangan.
                img.onerror = null;
                img.src = fallbackSrc;
            };
            img.src = avatarSrc;
        });
        document.querySelectorAll('[data-auth-name]').forEach(function (el) { el.textContent = nama; });
        document.querySelectorAll('[data-auth-jabatan]').forEach(function (el) { el.textContent = jabatan; });
    }
    window.renderAuthProfile = renderAuthProfile;

    function finishApp(email, employee, idToken) {
        gate && gate.classList.add('auth-hidden');
        document.documentElement.classList.add('auth-ready');
        document.documentElement.dataset.authUser = email;
        if (employee && employee.nik) document.documentElement.dataset.employeeNik = employee.nik;
        document.querySelectorAll('[data-auth-email]').forEach(el => el.textContent = email);
        window.dashboardAuth.employee = employee || null;
        window.dashboardAuth.email = email;
        window.dashboardAuth.idToken = idToken;
        renderAuthProfile();
        window.dispatchEvent(new CustomEvent('arjunohub:employee-ready', {detail: employee || null}));
    }
    function firebaseErrorMessage_(error) {
        const code = error && error.code;
        if (code === 'auth/invalid-email') return 'Format email belum benar.';
        if (code === 'auth/too-many-requests') return 'Terlalu banyak percobaan. Coba lagi beberapa saat lagi.';
        if (code === 'auth/network-request-failed') return 'Gagal terhubung ke Firebase. Periksa koneksi internet.';
        if (code === 'auth/operation-not-allowed') return 'Login Email Link belum diaktifkan di Firebase.';
        if (code === 'auth/invalid-action-code' || code === 'auth/expired-action-code') {
            return 'Link login tidak valid atau sudah kedaluwarsa. Minta link baru.';
        }
        if (code === 'auth/missing-email') return 'Masukkan email yang menerima link login.';
        if (code === 'auth/unauthorized-continue-uri') return 'Domain dashboard belum diizinkan di konfigurasi Firebase.';
        return (error && error.message) || 'Login Firebase gagal. Silakan coba lagi.';
    }

    async function verifyFirebaseUser(user) {
        setLoading('Memverifikasi akun Firebase...');
        try {
            const idToken = await user.getIdToken();
            const data = await gasPost({action: 'checkUser', idToken: idToken});
            if (data && data.success && data.bound === true && data.employee && data.email) {
                return finishApp(data.email, data.employee, idToken);
            }
            if (data && data.code === 'EMAIL_NOT_VERIFIED') {
                try {
                    await user.sendEmailVerification();
                    pendingAuthMessage = 'Email belum diverifikasi. Link verifikasi sudah dikirim; cek inbox atau folder spam, lalu login kembali.';
                } catch (verificationError) {
                    pendingAuthMessage = 'Email belum diverifikasi dan link verifikasi gagal dikirim: ' + firebaseErrorMessage_(verificationError);
                }
                await firebaseAuth.signOut();
                return;
            }
            const message = data && data.code === 'NEED_BINDING'
                ? 'Email belum terdaftar. Hubungi Admin.'
                : ((data && data.message) || 'Email tidak memiliki akses.');
            pendingAuthMessage = message;
            await firebaseAuth.signOut();
        } catch (err) {
            pendingAuthMessage = err.message || 'Gagal memverifikasi akun Firebase. Coba lagi.';
            if (firebaseAuth && firebaseAuth.currentUser) {
                try {
                    await firebaseAuth.signOut();
                } catch (signOutError) {
                    console.error('Gagal mengakhiri sesi Firebase yang tidak valid:', signOutError);
                }
            }
            showLogin(pendingAuthMessage);
            pendingAuthMessage = '';
        }
    }

    async function signOutUser() {
        window.dashboardAuth.employee = null;
        window.dashboardAuth.email = '';
        window.dashboardAuth.idToken = '';
        localStorage.removeItem(EMAIL_LINK_KEY);
        if (!firebaseAuth) {
            showLogin();
            return;
        }
        try {
            await firebaseAuth.signOut();
        } catch (err) {
            showLogin('Gagal keluar dari akun Firebase: ' + firebaseErrorMessage_(err));
        }
    }

    function clearEmailLinkUrl_() {
        window.history.replaceState({}, document.title, window.location.pathname);
    }

    async function completeEmailLinkSignIn(emailOverride) {
        if (!firebaseAuth || !firebaseAuth.isSignInWithEmailLink(window.location.href)) return;
        pendingEmailLink = true;
        if (completingEmailLink) return;
        const email = String(emailOverride || (emailInput && emailInput.value) || localStorage.getItem(EMAIL_LINK_KEY) || '').trim();
        if (!email) {
            showLogin('Link terbuka. Masukkan email yang menerima link untuk menyelesaikan login.');
            return;
        }

        completingEmailLink = true;
        setLoading('Memverifikasi link login...');
        try {
            await firebaseAuth.signInWithEmailLink(email, window.location.href);
            pendingEmailLink = false;
            completingEmailLink = false;
            localStorage.removeItem(EMAIL_LINK_KEY);
            clearEmailLinkUrl_();
        } catch (err) {
            pendingEmailLink = false;
            completingEmailLink = false;
            clearEmailLinkUrl_();
            showLogin(firebaseErrorMessage_(err));
        }
    }

    async function loadScript_(src) {
        await new Promise(function (resolve, reject) {
            const script = document.createElement('script');
            script.src = src;
            script.async = true;
            script.onload = resolve;
            script.onerror = function () { reject(new Error('Gagal memuat Firebase SDK. Periksa koneksi internet.')); };
            document.head.appendChild(script);
        });
    }

    async function initializeFirebaseAuth() {
        setLoading('Menyiapkan Firebase Authentication...');
        try {
            const config = await gasJsonp('getAuthConfig', {}, {cacheMs: 0, timeoutMs: 10000});
            if (!config || !config.success || !config.firebaseConfig) {
                throw new Error((config && config.message) || 'Firebase Authentication belum dikonfigurasi oleh Admin.');
            }

            await loadScript_('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
            await loadScript_('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth-compat.js');
            if (!window.firebase || !window.firebase.auth) throw new Error('Firebase SDK tidak tersedia.');
            if (!window.firebase.apps.length) window.firebase.initializeApp(config.firebaseConfig);

            firebaseAuth = window.firebase.auth();
            await firebaseAuth.setPersistence(window.firebase.auth.Auth.Persistence.LOCAL);
            pendingEmailLink = firebaseAuth.isSignInWithEmailLink(window.location.href);
            if (emailInput && localStorage.getItem(EMAIL_LINK_KEY)) {
                emailInput.value = localStorage.getItem(EMAIL_LINK_KEY);
            }
            firebaseAuth.onAuthStateChanged(function (user) {
                if (user) {
                    if (pendingEmailLink && !completingEmailLink) {
                        completeEmailLinkSignIn();
                        return;
                    }
                    verifyFirebaseUser(user);
                    return;
                }
                if (pendingEmailLink) {
                    completeEmailLinkSignIn();
                    return;
                }
                const message = pendingAuthMessage;
                pendingAuthMessage = '';
                showLogin(message);
            }, function (err) {
                showLogin('Gagal memeriksa sesi Firebase: ' + firebaseErrorMessage_(err));
            });
        } catch (err) {
            showLogin(err.message || 'Gagal menyiapkan Firebase Authentication.');
        }
    }

    document.querySelectorAll('.auth-profile-menu').forEach(function (menu) {
        document.body.appendChild(menu);
    });

    function closeAllProfileMenus() {
        document.querySelectorAll('.auth-profile-menu').forEach(function (menu) {
            menu.style.display = 'none';
        });
    }
    function positionProfileMenu(trigger, menu) {
        // Menu dipasang position:fixed (lepas dari header), jadi posisinya
        // dihitung manual dari lokasi tombol saat ini di layar -- supaya
        // tidak pernah terkurung/tertutup stacking context elemen lain.
        const rect = trigger.getBoundingClientRect();
        const margin = 8;
        menu.style.display = 'block'; // perlu ditampilkan dulu biar offsetWidth terbaca
        const menuWidth = menu.offsetWidth || 200;
        let left = rect.right - menuWidth;
        if (left < margin) left = margin;
        const maxLeft = window.innerWidth - menuWidth - margin;
        if (left > maxLeft) left = Math.max(margin, maxLeft);
        let top = rect.bottom + 10;
        const menuHeight = menu.offsetHeight || 0;
        if (top + menuHeight > window.innerHeight - margin) {
            // Tidak cukup ruang di bawah -> buka ke atas tombol saja.
            top = Math.max(margin, rect.top - menuHeight - 10);
        }
        menu.style.left = left + 'px';
        menu.style.top = top + 'px';
    }

    document.addEventListener('click', function (e) {
        const trigger = e.target.closest('.auth-profile-trigger');
        if (trigger) {
            e.preventDefault();
            e.stopPropagation();
            const wrap = trigger.closest('.auth-profile-wrap');
            const menuId = wrap && wrap.getAttribute('data-menu-id');
            const menu = menuId && document.getElementById(menuId);
            if (!menu) return;
            const willOpen = menu.style.display !== 'block';
            closeAllProfileMenus();
            if (willOpen) {
                positionProfileMenu(trigger, menu);
            } else {
                menu.style.display = 'none';
            }
            return;
        }
        if (e.target.closest('.auth-profile-menu-item')) {
            // Item menu (Profil Tim / Keluar) diklik -> tutup dropdown-nya.
            // Aksi sebenarnya (pindah view / logout) ditangani listener lain.
            closeAllProfileMenus();
            return;
        }
        if (!e.target.closest('.auth-profile-wrap') && !e.target.closest('.auth-profile-menu')) closeAllProfileMenus();
    });
    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') closeAllProfileMenus();
    });
    window.addEventListener('scroll', function () { closeAllProfileMenus(); }, true);
    window.addEventListener('resize', function () { closeAllProfileMenus(); });

    window.dashboardAuth = {
        employee: null,
        email: '',
        idToken: '',
        signOut: signOutUser,
        getIdToken: async function () {
            if (!firebaseAuth || !firebaseAuth.currentUser) throw new Error('Sesi Firebase tidak ditemukan.');
            return await firebaseAuth.currentUser.getIdToken();
        }
    };
    document.querySelectorAll('[data-auth-logout]').forEach(btn => btn.addEventListener('click', signOutUser));
    localStorage.removeItem('arjunohub_login_email_v2');
    loginForm && loginForm.addEventListener('submit', async function (event) {
        event.preventDefault();
        if (!firebaseAuth) return showLogin('Firebase Authentication belum siap. Muat ulang halaman.');
        if (loginBtn) loginBtn.disabled = true;
        const email = emailInput ? emailInput.value.trim() : '';
        if (!email) return showLogin('Masukkan email karyawan.');

        try {
            if (pendingEmailLink || firebaseAuth.isSignInWithEmailLink(window.location.href)) {
                pendingEmailLink = true;
                await completeEmailLinkSignIn(email);
                return;
            }

            const continueUrl = new URL(window.location.href);
            continueUrl.search = '';
            continueUrl.hash = '';
            await firebaseAuth.sendSignInLinkToEmail(email, {
                url: continueUrl.toString(),
                handleCodeInApp: true
            });
            localStorage.setItem(EMAIL_LINK_KEY, email);
            showLogin('Link login sudah dikirim ke email. Buka inbox, lalu klik link untuk masuk.', true);
        } catch (err) {
            showLogin(firebaseErrorMessage_(err));
        }
    });
    initializeFirebaseAuth();
})();
