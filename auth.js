
// ========================================
// СОСТОЯНИЕ АВТОРИЗАЦИИ
// ========================================

let currentUser = null;
let authBusy = false;


// ========================================
// АДРЕС ВОЗВРАТА ПОСЛЕ АВТОРИЗАЦИИ
// ========================================

function getAuthRedirectURL() {

    const local =
        location.hostname === "localhost" ||
        location.hostname === "127.0.0.1";

    if (local) {
        return location.origin + location.pathname;
    }

    return "https://evsenia.github.io/KoreanStudy/";
}


// ========================================
// СООБЩЕНИЯ АВТОРИЗАЦИИ
// ========================================

function setAuthMessage(message, isError = false) {

    const element =
        document.getElementById("auth-message");

    if (!element) {
        return;
    }

    element.textContent = message;

    element.classList.toggle(
        "auth-error",
        isError
    );
}


// ========================================
// БЛОКИРОВКА КНОПОК ВО ВРЕМЯ ЗАПРОСА
// ========================================

function setAuthBusy(value) {

    authBusy = value;

    document.querySelectorAll(
        "#auth-card button"
    ).forEach(button => {

        button.disabled = value;
    });
}


// ========================================
// ВХОД ЧЕРЕЗ GOOGLE
// ========================================

async function signInWithGoogle() {

    if (authBusy) {
        return;
    }

    setAuthBusy(true);

    setAuthMessage(
        "Переход к авторизации Google..."
    );

    try {

        const { error } =
            await supabaseClient.auth.signInWithOAuth({

                provider: "google",

                options: {

                    redirectTo: getAuthRedirectURL()
                }
            });

        if (error) {
            throw error;
        }

    } catch (error) {

        setAuthMessage(
            "Ошибка входа: " + error.message,
            true
        );

        setAuthBusy(false);
    }
}


// ========================================
// ПОЛУЧЕНИЕ EMAIL И ПАРОЛЯ
// ========================================

function getAuthCredentials() {

    const emailInput =
        document.getElementById("auth-email");

    const passwordInput =
        document.getElementById("auth-password");

    const email = emailInput.value.trim();
    const password = passwordInput.value;

    if (!email || !emailInput.checkValidity()) {

        setAuthMessage(
            "Введите корректный адрес электронной почты.",
            true
        );

        return null;
    }

    if (!password) {

        setAuthMessage(
            "Введите пароль.",
            true
        );

        return null;
    }

    return { email, password };
}


// ========================================
// ВХОД ПО EMAIL И ПАРОЛЮ
// ========================================

async function signInWithEmail() {

    if (authBusy) {
        return;
    }

    const credentials = getAuthCredentials();

    if (!credentials) {
        return;
    }

    setAuthBusy(true);

    setAuthMessage("Выполняется вход...");

    try {

        const { data, error } =
            await supabaseClient.auth.signInWithPassword(
                credentials
            );

        if (error) {
            throw error;
        }

        currentUser = data.user;

        renderAuthState();

        setAuthMessage("Вход выполнен успешно.");

    } catch (error) {

        setAuthMessage(
            "Не удалось войти: " + error.message,
            true
        );

    } finally {

        setAuthBusy(false);
    }
}


// ========================================
// РЕГИСТРАЦИЯ
// ========================================

async function signUpWithEmail() {

    if (authBusy) {
        return;
    }

    const credentials = getAuthCredentials();

    if (!credentials) {
        return;
    }

    if (credentials.password.length < 8) {

        setAuthMessage(
            "Пароль должен содержать минимум 8 символов.",
            true
        );

        return;
    }

    setAuthBusy(true);

    setAuthMessage("Создание аккаунта...");

    try {

        const { data, error } =
            await supabaseClient.auth.signUp({

                email: credentials.email,

                password: credentials.password,

                options: {

                    emailRedirectTo:
                        getAuthRedirectURL()
                }
            });

        if (error) {
            throw error;
        }

        if (data.session) {

            currentUser = data.user;

            renderAuthState();

            setAuthMessage("Аккаунт создан.");

        } else {

            document.getElementById(
                "auth-password"
            ).value = "";

            setAuthMessage(
                "Проверьте электронную почту " +
                "и подтвердите регистрацию."
            );
        }

    } catch (error) {

        setAuthMessage(
            "Ошибка регистрации: " +
            error.message,
            true
        );

    } finally {

        setAuthBusy(false);
    }
}


// ========================================
// ВЫХОД ИЗ АККАУНТА
// ========================================

async function signOutUser() {

    if (authBusy) {
        return;
    }

    const approved = confirm(
        "Выйти из аккаунта на этом устройстве?"
    );

    if (!approved) {
        return;
    }

    setAuthBusy(true);

    try {

        const { error } =
            await supabaseClient.auth.signOut({

                scope: "local"
            });

        if (error) {
            throw error;
        }

        currentUser = null;

        renderAuthState();

        setAuthMessage(
            "Вы вышли из аккаунта."
        );

    } catch (error) {

        setAuthMessage(
            "Ошибка выхода: " + error.message,
            true
        );

    } finally {

        setAuthBusy(false);
    }
}


// ========================================
// ОТОБРАЖЕНИЕ СОСТОЯНИЯ АККАУНТА
// ========================================

function renderAuthState() {

    const guestPanel =
        document.getElementById("auth-guest");

    const userPanel =
        document.getElementById("auth-user");

    if (!guestPanel || !userPanel) {
        return;
    }

    guestPanel.hidden = Boolean(currentUser);

    userPanel.hidden = !currentUser;

    if (!currentUser) {

        document.getElementById(
            "auth-user-email"
        ).textContent = "";

        document.getElementById(
            "auth-user-name"
        ).textContent = "";

        return;
    }

    const metadata =
        currentUser.user_metadata || {};

    document.getElementById(
        "auth-user-name"
    ).textContent =

        metadata.full_name ||
        metadata.name ||
        "Мой аккаунт";

    document.getElementById(
        "auth-user-email"
    ).textContent =

        currentUser.email || "";

    document.getElementById(
        "auth-password"
    ).value = "";
}


// ========================================
// СОЗДАНИЕ ИНТЕРФЕЙСА АВТОРИЗАЦИИ
// ========================================

function createAuthInterface() {

    const settings =
        document.getElementById("settings");

    if (!settings) {
        return;
    }

    if (document.getElementById("auth-card")) {
        return;
    }

    const card =
        document.createElement("article");

    card.id = "auth-card";

    card.className =
        "content-card auth-card";

    card.innerHTML = `

        <h2>Аккаунт и синхронизация</h2>

        <div id="auth-guest">

            <p class="auth-description">

                Войдите в аккаунт, чтобы
                в дальнейшем синхронизировать
                словари между устройствами.

            </p>

            <button class="google-button"
                    id="google-login">

                <svg width="22"
                     height="22"
                     viewBox="0 0 48 48"
                     aria-hidden="true">

                    <path fill="#EA4335"
                          d="M24 9.5c3.54 0 6.71 1.22
                          9.21 3.6l6.85-6.85C35.9
                          2.38 30.47 0 24 0 14.62
                          0 6.51 5.38 2.56 13.22
                          l7.98 6.19C12.43 13.72
                          17.74 9.5 24 9.5z"/>

                    <path fill="#4285F4"
                          d="M46.98 24.55c0-1.57
                          -.15-3.09-.38-4.55H24v9.02
                          h12.94c-.58 2.96-2.26
                          5.48-4.78 7.18l7.73
                          6C44.4 38.02 46.98
                          31.87 46.98 24.55z"/>

                    <path fill="#FBBC05"
                          d="M10.53 28.59A14.4
                          14.4 0 0 1 9.5 24c0-1.59
                          .36-3.13 1.03-4.59
                          l-7.98-6.19A24 24 0
                          0 0 0 24c0 3.87.93
                          7.53 2.56 10.78z"/>

                    <path fill="#34A853"
                          d="M24 48c6.48 0 11.93
                          -2.13 15.9-5.8l-7.73-6
                          c-2.15 1.45-4.92 2.3
                          -8.17 2.3-6.26 0-11.57
                          -4.22-13.46-9.91
                          l-7.98 6.19C6.51
                          42.62 14.62 48 24 48z"/>

                </svg>

                Войти через Google

            </button>

            <div class="auth-divider">

                <span></span>

                или

                <span></span>

            </div>

            <label for="auth-email">

                Электронная почта

            </label>

            <input type="email"
                   id="auth-email"
                   autocomplete="email"
                   placeholder="example@gmail.com">

            <label for="auth-password">

                Пароль

            </label>

            <input type="password"
                   id="auth-password"
                   autocomplete="current-password"
                   placeholder="Введите пароль">

            <button class="primary-button"
                    id="email-login">

                Войти

            </button>

            <button class="secondary-button"
                    id="email-signup">

                Создать аккаунт

            </button>

            <button type="button" class="text-button" id="auth-forgot">Забыли пароль?</button>

            <p class="auth-note">

                Без авторизации приложение
                продолжает работать локально.

            </p>

        </div>


        <div id="auth-user" hidden>

            <div class="account-info">

                <div class="account-icon">
                    ✓
                </div>

                <div class="account-details">

                    <strong id="auth-user-name">
                    </strong>

                    <span id="auth-user-email">
                    </span>

                </div>

            </div>

            <div class="sync-status">

                <span class="sync-dot"></span>

                Аккаунт подключён

            </div>

            <p class="auth-note">

                Синхронизация словарей будет
                подключена следующим этапом.

            </p>

            <button class="secondary-button"
                    id="logout-button">

                Выйти из аккаунта

            </button>

        </div>

        <p id="auth-message"
           role="status"
           class="auth-message">
        </p>
    `;

    const description =
        settings.querySelector(".page-description");

    if (description) {

        description.after(card);

    } else {

        settings.appendChild(card);
    }

    document.getElementById(
        "google-login"
    ).onclick = signInWithGoogle;

    document.getElementById(
        "email-login"
    ).onclick = signInWithEmail;

    document.getElementById(
        "email-signup"
    ).onclick = signUpWithEmail;

    document.getElementById(
        "logout-button"
    ).onclick = signOutUser;

    document.getElementById("auth-forgot").onclick = requestPasswordReset;
}


// ========================================
// ИНИЦИАЛИЗАЦИЯ АВТОРИЗАЦИИ
// ========================================

function initAuth() {

    createAuthInterface();

    if (
        typeof supabaseClient === "undefined" ||
        !supabaseClient
    ) {

        setAuthMessage(
            "Облачный сервис недоступен. " +
            "Локальное обучение работает.",
            true
        );

        setAuthBusy(true);

        return;
    }

    renderAuthState();
    if (recoveryAccount && currentUser?.id === recoveryAccount) showRecoveryDialog();

    // Показываем ошибки возврата после OAuth.

    const query =
        new URLSearchParams(location.search);

    const hash =
        new URLSearchParams(
            location.hash.slice(1)
        );

    const redirectError =

        query.get("error_description") ||
        hash.get("error_description");

    if (redirectError) {

        setAuthMessage(
            "Ошибка авторизации: " +
            redirectError,
            true
        );
    }

    console.log(
        "Модуль авторизации подключён"
    );
}


// Password recovery: subscribe before DOMContentLoaded, so redirect events are not missed.
const RECOVERY_KEY = "koreanStudyRecoveryV1";
let recoveryAccount = null;
let recoverySaving = false;
function recoveryMarker() {
    try { return JSON.parse(sessionStorage.getItem(RECOVERY_KEY)); } catch (_) { return null; }
}
function clearRecovery() {
    recoveryAccount = null;
    try { sessionStorage.removeItem(RECOVERY_KEY); } catch (_) {}
}
async function requestPasswordReset() {
    if (authBusy) return;
    const input = document.getElementById("auth-email");
    const email = input.value.trim();
    if (!email || !input.checkValidity()) {
        setAuthMessage("Введите электронную почту для восстановления пароля.", true);
        input.focus(); return;
    }
    setAuthBusy(true);
    try {
        const {error} = await supabaseClient.auth.resetPasswordForEmail(email, {redirectTo:getAuthRedirectURL()});
        if (error) throw error;
        setAuthMessage("Если аккаунт существует и отправка разрешена, письмо со ссылкой поступит на указанную почту. Проверьте также спам.");
    } catch (e) { setAuthMessage("Не удалось отправить письмо: " + e.message, true); }
    finally { setAuthBusy(false); }
}
function showRecoveryDialog() {
    if (!document.body || !recoveryAccount || currentUser?.id !== recoveryAccount) return;
    let dialog = document.getElementById("password-recovery-dialog");
    if (!dialog) {
        dialog = document.createElement("dialog");
        dialog.id = "password-recovery-dialog";
        dialog.className = "content-card";
        dialog.style.cssText = "width:min(90vw,420px);max-height:85dvh;overflow:auto;margin:auto;padding:20px;border:1px solid var(--border);border-radius:20px;background:var(--surface,#fff);color:var(--text,#25332c)";
        dialog.innerHTML = `<form id="recovery-form"><h2>Новый пароль</h2><p class="hint" id="recovery-email"></p>
        <label for="recovery-password">Новый пароль (минимум 8 символов)</label>
        <input id="recovery-password" type="password" autocomplete="new-password" required minlength="8">
        <label for="recovery-confirm">Повторите пароль</label>
        <input id="recovery-confirm" type="password" autocomplete="new-password" required minlength="8">
        <p id="recovery-message" role="status" class="auth-message"></p>
        <button type="submit" class="primary-button">Сохранить пароль</button>
        <button type="button" class="secondary-button" id="recovery-cancel">Отмена и выход</button></form>`;
        document.body.appendChild(dialog);
        dialog.addEventListener("cancel", e => e.preventDefault());
        dialog.querySelector("form").onsubmit = saveRecoveredPassword;
        dialog.querySelector("#recovery-cancel").onclick = async () => {
            if (recoverySaving) return;
            setRecoveryBusy(true);
            try {
                const {error} = await supabaseClient.auth.signOut({scope:"local"});
                if (error) throw error;
                clearRecovery(); dialog.close(); dialog.querySelector("form").reset();
            } catch(e) { recoveryMessage("Не удалось выйти: " + e.message, true); }
            finally { setRecoveryBusy(false); }
        };
    }
    dialog.querySelector("#recovery-email").textContent = currentUser.email || "";
    if (!dialog.open) dialog.showModal();
}
function recoveryMessage(message, error=false) {
    const node = document.getElementById("recovery-message");
    if (node) { node.textContent=message; node.classList.toggle("auth-error", error); }
}
function setRecoveryBusy(value) {
    recoverySaving=value;
    document.querySelectorAll("#password-recovery-dialog button").forEach(b=>b.disabled=value);
}
async function saveRecoveredPassword(event) {
    event.preventDefault();
    if (recoverySaving || !recoveryAccount) return;
    const password = document.getElementById("recovery-password").value;
    const confirmation = document.getElementById("recovery-confirm").value;
    if (password.length < 8 || password !== confirmation) {
        recoveryMessage("Пароли должны совпадать и содержать минимум 8 символов.",true); return;
    }
    setRecoveryBusy(true);
    try {
        const {data,error} = await supabaseClient.auth.getUser();
        if (error) throw error;
        if (!recoveryAccount || data.user?.id !== recoveryAccount) throw new Error("Сессия восстановления изменилась. Запросите новую ссылку.");
        const result = await supabaseClient.auth.updateUser({password});
        if (result.error) throw result.error;
        clearRecovery();
        const dialog = document.getElementById("password-recovery-dialog");
        dialog.querySelector("form").reset(); dialog.close();
        if (typeof showPage === "function") showPage("settings");
        setAuthMessage("Пароль успешно изменён. Словари и история сохранены в вашем аккаунте.");
    } catch(e) { recoveryMessage("Не удалось изменить пароль: " + e.message,true); }
    finally { setRecoveryBusy(false); }
}
if (typeof supabaseClient !== "undefined" && supabaseClient) {
    supabaseClient.auth.onAuthStateChange((event, session) => {
        currentUser = session?.user || null;
        if (event === "PASSWORD_RECOVERY" && currentUser) {
            recoveryAccount = currentUser.id;
            try { sessionStorage.setItem(RECOVERY_KEY, JSON.stringify({id: recoveryAccount, until:Date.now()+3600000})); } catch (_) {}
        } else if (event === "INITIAL_SESSION" && currentUser) {
            const marker = recoveryMarker();
            if (marker?.id === currentUser.id && marker.until > Date.now()) recoveryAccount = marker.id;
        } else if (event === "SIGNED_OUT" || (recoveryAccount && currentUser?.id !== recoveryAccount)) {
            clearRecovery();
            const dialog = document.getElementById("password-recovery-dialog");
            if (dialog?.open) { dialog.querySelector("form").reset(); dialog.close(); }
        }
        renderAuthState();
        if (recoveryAccount && currentUser?.id === recoveryAccount) showRecoveryDialog();
        else if (event === "SIGNED_IN") setAuthMessage("Вход выполнен успешно.");
    });
}

// ========================================
// ЗАПУСК
// ========================================

if (document.readyState === "loading") {

    document.addEventListener(
        "DOMContentLoaded",
        initAuth
    );

} else {

    initAuth();
}
