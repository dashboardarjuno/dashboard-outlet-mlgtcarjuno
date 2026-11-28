(function () {
    'use strict';
    const PASSWORD_SETUP_KEY = 'arjunohub_firebase_password_setup_v1';
    const gate = document.getElementById('auth-gate');
    const loginForm = document.getElementById('auth-email-form');
    const emailInput = document.getElementById('auth-email-input');
    const passwordInput = document.getElementById('auth-password-input');
    const loginBtn = document.getElementById('auth-email-submit');
    const setPasswordLinkBtn = document.getElementById('auth-set-password-link');
    const passwordSetupPanel = document.getElementById('auth-password-setup');
    const passwordSetupForm = document.getElementById('auth-password-setup-form');
    const newPasswordInput = document.getElementById('auth-new-password');
    const confirmPasswordInput = document.getElementById('auth-confirm-password');
    const cancelPasswordSetupBtn = document.getElementById('auth-cancel-password-setup');
    const gateState = document.getElementById('auth-gate-state');
    const loginContent = document.getElementById('auth-login-content');
    let firebaseAuth = null;
    let pendingAuthMessage = '';
    let pendingPasswordSetupLink = false;
    let completingPasswordSetupLink = false;
    let passwordSetupEmployee = null;
    let passwordSetupEmail = '';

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
        if (loginForm) loginForm.hidden = false;
        if (setPasswordLinkBtn) setPasswordLinkBtn.hidden = false;
        if (passwordSetupPanel) passwordSetupPanel.hidden = true;
        if (loginBtn) {
            loginBtn.disabled = false;
            loginBtn.textContent = pendingPasswordSetupLink ? 'Lanjutkan verifikasi' : 'Masuk';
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
        if (code === 'auth/operation-not-allowed') return 'Provider Email/Password atau Email Link belum diaktifkan di Firebase.';
        if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
            return 'Email atau password salah. Untuk membuat password, gunakan tautan verifikasi email.';
        }
        if (code === 'auth/invalid-action-code' || code === 'auth/expired-action-code') {
            return 'Link verifikasi tidak valid atau sudah kedaluwarsa. Minta link baru.';
        }
        if (code === 'auth/missing-email') return 'Masukkan email yang menerima link login.';
        if (code === 'auth/unauthorized-continue-uri') return 'Domain dashboard belum diizinkan di konfigurasi Firebase.';
        if (code === 'auth/weak-password') return 'Password minimal 6 karakter.';
        if (code === 'auth/requires-recent-login') return 'Sesi verifikasi sudah kedaluwarsa. Minta link baru untuk membuat password.';
        return (error && error.message) || 'Login Firebase gagal. Silakan coba lagi.';
    }

    async function verifyFirebaseUser(user) {
        setLoading('Memverifikasi akun Firebase...');
        try {
            const idToken = await user.getIdToken();
            const data = await gasPost({action: 'checkUser', idToken: idToken});
            if (data && data.success && data.bound === true && data.employee && data.email) {
                const requestedEmail = String(localStorage.getItem(PASSWORD_SETUP_KEY) || '').trim().toLowerCase();
                if (pendingPasswordSetupLink || requestedEmail === String(data.email).trim().toLowerCase()) {
                    pendingPasswordSetupLink = false;
                    completingPasswordSetupLink = false;
                    localStorage.removeItem(PASSWORD_SETUP_KEY);
                    passwordSetupEmployee = data.employee;
                    passwordSetupEmail = data.email;
                    showPasswordSetup('Email terverifikasi. Buat password baru untuk akun Firebase ini.');
                    return;
                }
                return finishApp(data.email, data.employee, idToken);
            }
            if (data && data.code === 'EMAIL_NOT_VERIFIED') {
                pendingPasswordSetupLink = false;
                completingPasswordSetupLink = false;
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
            pendingPasswordSetupLink = false;
            completingPasswordSetupLink = false;
            pendingAuthMessage = message;
            await firebaseAuth.signOut();
        } catch (err) {
            pendingPasswordSetupLink = false;
            completingPasswordSetupLink = false;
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

    function showPasswordSetup(message) {
        gate && gate.classList.remove('auth-hidden');
        document.documentElement.classList.remove('auth-ready');
        if (loginContent) loginContent.hidden = false;
        if (loginForm) loginForm.hidden = true;
        if (setPasswordLinkBtn) setPasswordLinkBtn.hidden = true;
        if (passwordSetupPanel) passwordSetupPanel.hidden = false;
        if (gateState) {
            gateState.hidden = !message;
            gateState.innerHTML = message
                ? '<div style="font-size:12px;color:#166534;text-align:center">' + escapeAuthHtml(message) + '</div>'
                : '';
        }
    }

    async function saveNewPassword(event) {
        event.preventDefault();
        const password = newPasswordInput ? newPasswordInput.value : '';
        const confirmation = confirmPasswordInput ? confirmPasswordInput.value : '';
        if (password.length < 6) return showPasswordSetup('Password minimal 6 karakter.');
        if (password !== confirmation) return showPasswordSetup('Konfirmasi password tidak sama.');

        const user = firebaseAuth && firebaseAuth.currentUser;
        if (!user || !passwordSetupEmployee || !passwordSetupEmail) {
            await signOutUser();
            return showLogin('Sesi verifikasi tidak ditemukan. Minta link baru.');
        }

        setLoading('Menyimpan password Firebase...');
        const saveButton = document.getElementById('auth-save-password');
        if (saveButton) saveButton.disabled = true;
        try {
            await user.updatePassword(password);
            const idToken = await user.getIdToken(true);
            localStorage.removeItem(PASSWORD_SETUP_KEY);
            if (newPasswordInput) newPasswordInput.value = '';
            if (confirmPasswordInput) confirmPasswordInput.value = '';
            finishApp(passwordSetupEmail, passwordSetupEmployee, idToken);
            passwordSetupEmployee = null;
            passwordSetupEmail = '';
        } catch (err) {
            showPasswordSetup(firebaseErrorMessage_(err));
        } finally {
            if (saveButton) saveButton.disabled = false;
        }
    }

    async function signOutUser() {
        window.dashboardAuth.employee = null;
        window.dashboardAuth.email = '';
        window.dashboardAuth.idToken = '';
        localStorage.removeItem(PASSWORD_SETUP_KEY);
        pendingPasswordSetupLink = false;
        completingPasswordSetupLink = false;
        passwordSetupEmployee = null;
        passwordSetupEmail = '';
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

    async function completePasswordSetupLink(emailOverride) {
        if (!firebaseAuth || !firebaseAuth.isSignInWithEmailLink(window.location.href)) return;
        pendingPasswordSetupLink = true;
        if (completingPasswordSetupLink) return;
        const email = String(emailOverride || (emailInput && emailInput.value) || localStorage.getItem(PASSWORD_SETUP_KEY) || '').trim();
        if (!email) {
            showLogin('Link verifikasi terbuka. Masukkan email yang menerima link untuk melanjutkan.');
            return;
        }

        completingPasswordSetupLink = true;
        setLoading('Memverifikasi email...');
        try {
            await firebaseAuth.signInWithEmailLink(email, window.location.href);
            localStorage.removeItem(PASSWORD_SETUP_KEY);
            clearEmailLinkUrl_();
        } catch (err) {
            pendingPasswordSetupLink = false;
            completingPasswordSetupLink = false;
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
            pendingPasswordSetupLink = firebaseAuth.isSignInWithEmailLink(window.location.href);
            if (emailInput && localStorage.getItem(PASSWORD_SETUP_KEY)) {
                emailInput.value = localStorage.getItem(PASSWORD_SETUP_KEY);
            }
            firebaseAuth.onAuthStateChanged(function (user) {
                if (user) {
                    if (pendingPasswordSetupLink && !completingPasswordSetupLink) {
                        completePasswordSetupLink();
                        return;
                    }
                    verifyFirebaseUser(user);
                    return;
                }
                if (pendingPasswordSetupLink) {
                    completePasswordSetupLink();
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
            if (pendingPasswordSetupLink || firebaseAuth.isSignInWithEmailLink(window.location.href)) {
                pendingPasswordSetupLink = true;
                await completePasswordSetupLink(email);
                return;
            }
            await firebaseAuth.signInWithEmailAndPassword(email, passwordInput ? passwordInput.value : '');
            if (passwordInput) passwordInput.value = '';
        } catch (err) {
            if (passwordInput) passwordInput.value = '';
            showLogin(firebaseErrorMessage_(err));
        }
    });
    setPasswordLinkBtn && setPasswordLinkBtn.addEventListener('click', async function () {
        if (!firebaseAuth) return showLogin('Firebase Authentication belum siap. Muat ulang halaman.');
        const email = emailInput ? emailInput.value.trim() : '';
        if (!email) return showLogin('Masukkan email karyawan terlebih dahulu.');

        setPasswordLinkBtn.disabled = true;
        try {
            const continueUrl = new URL(window.location.href);
            continueUrl.search = '';
            continueUrl.hash = '';
            await firebaseAuth.sendSignInLinkToEmail(email, {
                url: continueUrl.toString(),
                handleCodeInApp: true
            });
            localStorage.setItem(PASSWORD_SETUP_KEY, email);
            showLogin('Link verifikasi untuk membuat password sudah dikirim. Buka inbox, lalu klik link-nya.', true);
        } catch (err) {
            showLogin(firebaseErrorMessage_(err));
        } finally {
            setPasswordLinkBtn.disabled = false;
        }
    });
    passwordSetupForm && passwordSetupForm.addEventListener('submit', saveNewPassword);
    cancelPasswordSetupBtn && cancelPasswordSetupBtn.addEventListener('click', signOutUser);
    initializeFirebaseAuth();
})();
