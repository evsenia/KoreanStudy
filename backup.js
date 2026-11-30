
// ========================================
// РЕЗЕРВНОЕ КОПИРОВАНИЕ
// ========================================

let backupBusy = false;


// ========================================
// СООБЩЕНИЯ
// ========================================

function setBackupMessage(message, isError = false) {

    const element =
        document.getElementById("backup-message");

    if (!element) return;

    element.textContent = message;

    element.classList.toggle(
        "auth-error",
        isError
    );
}


// ========================================
// БЛОКИРОВКА ИНТЕРФЕЙСА
// ========================================

function setBackupBusy(value) {

    backupBusy = value;

    document.querySelectorAll("#backup-card button")
        .forEach(button => {
            button.disabled = value;
        });

    const app = document.querySelector(".app");

    if (app && !storageSwitching) {
        app.inert = value;
    }
}


// ========================================
// СОЗДАНИЕ РЕЗЕРВНОЙ КОПИИ
// ========================================

async function exportBackup() {

    if (backupBusy) return;

    setBackupBusy(true);

    try {

        await storageReady;

        const dictionaries = await getDictionaries();

        if (dictionaries.length === 0) {

            throw new Error(
                "Нет словарей для сохранения."
            );
        }

        const backup = {

            application: "KoreanStudy",

            formatVersion: 1,

            exportedAt: new Date().toISOString(),

            dictionaries: dictionaries
        };

        const blob = new Blob(

            [JSON.stringify(backup, null, 2)],

            { type: "application/json" }
        );

        const url = URL.createObjectURL(blob);

        const link = document.createElement("a");

        const date =
            new Date().toISOString().slice(0, 10);

        link.href = url;

        link.download =
            "KoreanStudy-backup-" + date + ".json";

        document.body.appendChild(link);

        link.click();
        link.remove();

        setTimeout(
            () => URL.revokeObjectURL(url),
            10000
        );

        const words = dictionaries.reduce(

            (sum, dictionary) =>
                sum + dictionary.words.length,

            0
        );

        setBackupMessage(

            "Резервная копия сформирована. " +

            "Словарей: " + dictionaries.length +

            ". Слов: " + words +

            ". Проверьте папку загрузок."
        );

    } catch (error) {

        setBackupMessage(
            "Ошибка: " + error.message,
            true
        );

    } finally {

        setBackupBusy(false);
    }
}


// ========================================
// ПРОВЕРКА РЕЗЕРВНОЙ КОПИИ
// ========================================

function validateBackup(data) {

    let dictionaries;

    // Поддержка старых резервных копий,
    // созданных через консоль.

    if (Array.isArray(data)) {

        dictionaries = data;

    } else if (

        data?.application === "KoreanStudy" &&
        data.formatVersion === 1 &&
        Array.isArray(data.dictionaries)

    ) {

        dictionaries = data.dictionaries;

    } else {

        throw new Error(
            "Неподдерживаемый формат резервной копии."
        );
    }

    const dictionaryIds = new Set();
    const wordIds = new Set();

    function validText(value) {

        return typeof value === "string" &&
            value.trim().length > 0;
    }

    function validNumber(value) {

        return Number.isSafeInteger(value) &&
            value >= 0;
    }

    for (const dictionary of dictionaries) {

        if (

            !dictionary ||
            !validText(dictionary.id) ||
            !validText(dictionary.name) ||
            !Array.isArray(dictionary.words)

        ) {

            throw new Error(
                "Некорректная структура словаря."
            );
        }

        if (dictionaryIds.has(dictionary.id)) {

            throw new Error(
                "Обнаружены повторяющиеся ID словарей."
            );
        }

        dictionaryIds.add(dictionary.id);

        for (const word of dictionary.words) {

            if (

                !word ||
                !validText(word.id) ||
                !validText(word.korean) ||
                !validText(word.russian) ||
                !validNumber(word.correct) ||
                !validNumber(word.incorrect) ||
                !validNumber(word.streak) ||
                word.streak > word.correct

            ) {

                throw new Error(

                    "Некорректные данные в словаре: " +

                    dictionary.name
                );
            }

            if (wordIds.has(word.id)) {

                throw new Error(
                    "Обнаружены повторяющиеся ID слов."
                );
            }

            wordIds.add(word.id);
        }
    }

    return dictionaries;
}


// ========================================
// БЕЗОПАСНОЕ ВОССТАНОВЛЕНИЕ
// ========================================

async function restoreBackupDictionaries(
    dictionaries,
    expectedDatabase
) {

    const db = await openDatabase();

    if (

        storageSwitching ||
        db.name !== expectedDatabase ||
        getActiveDatabaseName() !== expectedDatabase

    ) {

        throw new Error(
            "Активная база изменилась."
        );
    }

    return new Promise((resolve, reject) => {

        const transaction = db.transaction(

            STORE_NAME,

            "readwrite"
        );

        const store =
            transaction.objectStore(STORE_NAME);

        let added = 0;
        let skipped = 0;

        const request = store.getAll();

        request.onsuccess = function () {

            if (storageSwitching) {

                transaction.abort();
                return;
            }

            const existingIds = new Set(

                request.result.map(d => d.id)
            );

            const existingWordIds = new Set(

                request.result.flatMap(
                    d => d.words.map(w => w.id)
                )
            );

            for (const dictionary of dictionaries) {

                if (

                    existingIds.has(dictionary.id) ||

                    dictionary.words.some(
                        w => existingWordIds.has(w.id)
                    )

                ) {

                    skipped++;
                    continue;
                }

                // add, а не put:
                // существующие записи не перезаписываем.

                store.add(dictionary);

                existingIds.add(dictionary.id);

                dictionary.words.forEach(
                    w => existingWordIds.add(w.id)
                );

                added++;
            }
        };

        transaction.oncomplete = function () {

            resolve({ added, skipped });
        };

        transaction.onerror = function () {

            reject(
                transaction.error ||
                new Error("Ошибка записи данных.")
            );
        };

        transaction.onabort = function () {

            reject(
                transaction.error ||
                new Error("Восстановление прервано.")
            );
        };
    });
}


// ========================================
// ЗАГРУЗКА РЕЗЕРВНОЙ КОПИИ
// ========================================

async function importBackup(event) {

    const file = event.target.files[0];

    if (!file || backupBusy) return;

    setBackupBusy(true);

    try {

        await storageReady;

        const databaseName = getActiveDatabaseName();

        if (!file.name.toLowerCase().endsWith(".json")) {

            throw new Error(
                "Выберите файл формата JSON."
            );
        }

        if (file.size > 20 * 1024 * 1024) {

            throw new Error(
                "Максимальный размер файла — 20 МБ."
            );
        }

        const text = await file.text();

        const dictionaries =
            validateBackup(JSON.parse(text));

        const words = dictionaries.reduce(

            (sum, dictionary) =>
                sum + dictionary.words.length,

            0
        );

        const approved = confirm(

            "В резервной копии:\n\n" +

            "Словарей: " + dictionaries.length +

            "\nСлов: " + words +

            "\n\nДобавить отсутствующие словари " +

            (storageUserId
                ? "в текущий аккаунт?"
                : "в гостевую базу?") +

            "\n\nСуществующие данные не изменятся."
        );

        if (!approved) {

            setBackupMessage(
                "Восстановление отменено."
            );

            return;
        }

        const result =
            await restoreBackupDictionaries(
                dictionaries,
                databaseName
            );

        await refreshDictionaries();

        setBackupMessage(

            "Восстановление завершено. " +

            "Добавлено: " + result.added +

            ". Пропущено существующих " +

            "или конфликтующих: " + result.skipped + "."
        );

    } catch (error) {

        console.error(error);

        setBackupMessage(

            "Ошибка восстановления: " +
            error.message,

            true
        );

    } finally {

        event.target.value = "";

        setBackupBusy(false);
    }
}


// ========================================
// ИНТЕРФЕЙС РЕЗЕРВНОГО КОПИРОВАНИЯ
// ========================================

async function initBackupInterface() {

    await storageReady;

    const settings =
        document.getElementById("settings");

    if (!settings) return;

    if (document.getElementById("backup-card")) {

        return;
    }

    const card = document.createElement("article");

    card.id = "backup-card";

    card.className = "content-card backup-card";

    card.innerHTML = `

        <h2>Резервное копирование</h2>

        <p>
            Сохраните словари и статистику
            обучения в отдельном файле.
        </p>

        <p class="auth-note">
            ${storageUserId
                ? "Сохраняются данные текущего аккаунта."
                : "Сохраняются данные гостевого режима."}
        </p>

        <div class="backup-features">

            <span>✓ Названия словарей</span>

            <span>✓ Слова и переводы</span>

            <span>✓ Правильные ответы и ошибки</span>

            <span>✓ Прогресс обучения</span>

        </div>

        <button class="primary-button"
                id="export-backup">

            ↓ Скачать резервную копию

        </button>

        <button class="secondary-button"
                id="import-backup">

            ↑ Восстановить из файла

        </button>

        <input type="file"
               id="backup-file"
               accept=".json,application/json"
               hidden>

        <p class="auth-note">

            Формат резервной копии: JSON

        </p>

        <p id="backup-message"
           class="auth-message"
           role="status"></p>
    `;

    settings.appendChild(card);

    document.getElementById(
        "export-backup"
    ).onclick = exportBackup;

    document.getElementById(
        "import-backup"
    ).onclick = function () {

        document.getElementById(
            "backup-file"
        ).click();
    };

    document.getElementById(
        "backup-file"
    ).onchange = importBackup;

    console.log(
        "Модуль резервного копирования подключён"
    );
}


// ========================================
// ЗАПУСК МОДУЛЯ
// ========================================

if (document.readyState === "loading") {

    document.addEventListener(
        "DOMContentLoaded",
        initBackupInterface
    );

} else {

    initBackupInterface();
}
