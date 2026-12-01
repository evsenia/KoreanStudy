
// ========================================
// ИНТЕРФЕЙС ПЕРЕНОСА ЛОКАЛЬНЫХ ДАННЫХ
// ========================================

async function initMigrationInterface() {

    await storageReady;

    const oldCard =
        document.getElementById("migration-card");

    if (oldCard) {
        oldCard.remove();
    }

    if (!storageUserId || storageSwitching) {
        return;
    }

    try {

        if (await guestImportCompleted()) {
            return;
        }

        const guestDictionaries =
            (await getGuestDictionaries()).filter(isGuestTransferCandidate);

        if (guestDictionaries.length === 0) {
            return;
        }

        const wordCount =
            guestDictionaries.reduce(

                (sum, dictionary) =>
                    sum + dictionary.words.length,

                0
            );

        const authCard =
            document.getElementById("auth-card");

        if (!authCard) {
            return;
        }

        const card =
            document.createElement("article");

        card.id = "migration-card";

        card.className =
            "content-card migration-card";

        card.innerHTML = `

            <h2>Перенос словарей</h2>

            <p>

                На этом устройстве найдены
                словари, созданные до входа
                в аккаунт.

            </p>

            <div class="migration-statistics">

                <div>

                    <strong>
                        ${guestDictionaries.length}
                    </strong>

                    <span>Словарей</span>

                </div>

                <div>

                    <strong>
                        ${wordCount}
                    </strong>

                    <span>Слов</span>

                </div>

            </div>

            <p class="auth-note">

                Словари и накопленная статистика
                будут скопированы в локальную
                базу текущего аккаунта.

                Исходные данные сохранятся.

            </p>

            <button class="primary-button"
                    id="import-guest-button">

                Перенести мои словари

            </button>

            <p id="migration-message"
               class="auth-message"
               role="status">

            </p>
        `;

        authCard.after(card);

        document.getElementById(
            "import-guest-button"
        ).onclick = migrateGuestData;

    } catch (error) {

        console.error(
            "Ошибка проверки словарей:",
            error
        );
    }
}


// ========================================
// ВЫПОЛНЕНИЕ ПЕРЕНОСА
// ========================================

async function migrateGuestData() {

    const approved = confirm(

        "Скопировать локальные словари " +

        "в текущий аккаунт?\n\n" +

        "Исходные данные будут сохранены."
    );

    if (!approved) {
        return;
    }

    const button = document.getElementById(
        "import-guest-button"
    );

    const message = document.getElementById(
        "migration-message"
    );

    const app = document.querySelector(".app");

    button.disabled = true;

    if (app) {
        app.inert = true;
    }

    message.textContent =
        "Выполняется перенос...";

    try {

        const result =
            await importGuestDictionaries();

        await refreshDictionaries();

        alert(

            "Перенос завершён.\n" +

            "Добавлено словарей: " +
            result.added +

            "\nПропущено существующих: " +
            result.skipped
        );

        await initMigrationInterface();

    } catch (error) {

        message.textContent =

            "Ошибка переноса: " +
            error.message;

        message.classList.add("auth-error");

    } finally {

        if (app && !storageSwitching) {
            app.inert = false;
        }

        button.disabled = false;
    }
}


// ========================================
// ЗАПУСК МОДУЛЯ
// ========================================

document.addEventListener(

    "DOMContentLoaded",

    initMigrationInterface
);
