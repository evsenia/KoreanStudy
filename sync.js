
// ========================================
// СОСТОЯНИЕ СИНХРОНИЗАЦИИ
// ========================================

let syncBusy = false;


// ========================================
// ПРОВЕРКА АККАУНТА
// ========================================

async function requireSyncUser() {

    await storageReady;

    if (storageSwitching || !storageUserId) {

        throw new Error(
            "Сначала войдите в аккаунт."
        );
    }

    const { data, error } =
        await supabaseClient.auth.getUser();

    if (error) {
        throw error;
    }

    if (
        !data.user ||
        data.user.id !== storageUserId
    ) {

        throw new Error(
            "Активный аккаунт изменился."
        );
    }

    return data.user.id;
}


// ========================================
// ПРОВЕРКА СМЕНЫ АККАУНТА
// ========================================

function checkSyncAccount(userId) {

    if (
        storageSwitching ||
        storageUserId !== userId
    ) {

        throw new Error(
            "Синхронизация прервана: " +
            "аккаунт изменился."
        );
    }
}


// ========================================
// ЧТЕНИЕ ОБЛАЧНОЙ ТАБЛИЦЫ
// ========================================

async function fetchCloudRows(table, userId) {

    const result = [];

    const pageSize = 500;

    let offset = 0;

    while (true) {

        checkSyncAccount(userId);

        const { data, error } =
            await supabaseClient

                .from(table)
                .select("*")
                .eq("user_id", userId)
                .order("id")

                .range(
                    offset,
                    offset + pageSize - 1
                );

        if (error) {
            throw error;
        }

        result.push(...data);

        if (data.length < pageSize) {
            break;
        }

        offset += pageSize;
    }

    return result;
}


// ========================================
// ОТПРАВКА НОВЫХ ЗАПИСЕЙ
// ========================================

async function insertCloudRows(
    table,
    rows,
    userId
) {

    const batchSize = 200;

    for (
        let i = 0;
        i < rows.length;
        i += batchSize
    ) {

        checkSyncAccount(userId);

        const batch = rows.slice(
            i,
            i + batchSize
        );

        const { error } =
            await supabaseClient

                .from(table)

                .upsert(batch, {

                    onConflict: "user_id,id",

                    ignoreDuplicates: true
                });

        if (error) {
            throw error;
        }
    }
}


// ========================================
// ЗАГРУЗКА ЛОКАЛЬНЫХ СЛОВАРЕЙ В ОБЛАКО
// ========================================

async function uploadLocalDictionaries(userId) {

    const localDictionaries =
        await getDictionaries();

    const cloudDictionaries =
        await fetchCloudRows(
            "dictionaries",
            userId
        );

    const cloudWords =
        await fetchCloudRows(
            "words",
            userId
        );

    const dictionaryMap = new Map(

        cloudDictionaries.map(
            dictionary => [
                dictionary.id,
                dictionary
            ]
        )
    );

    const wordMap = new Map(

        cloudWords.map(
            word => [word.id, word]
        )
    );

    const newDictionaries = [];
    const newWords = [];

    let skipped = 0;

    for (const dictionary of localDictionaries) {

        const existing =
            dictionaryMap.get(dictionary.id);

        // Не восстанавливаем удалённые
        // облачные словари.

        if (existing?.deleted_at) {

            skipped++;
            continue;
        }

        if (!existing) {

            newDictionaries.push({

                user_id: userId,

                id: dictionary.id,
                name: dictionary.name,

                created_at:
                    dictionary.createdAt ||
                    new Date().toISOString(),

                updated_at:
                    dictionary.updatedAt ||
                    new Date().toISOString()
            });
        }

        for (const word of dictionary.words) {

            // Существующие слова не перезаписываем.
            // Это защищает накопленную статистику.

            if (wordMap.has(word.id)) {
                continue;
            }

            newWords.push({

                user_id: userId,

                id: word.id,

                dictionary_id: dictionary.id,

                korean: word.korean,
                russian: word.russian,

                initial_correct:
                    word.correct || 0,

                initial_incorrect:
                    word.incorrect || 0,

                initial_streak:
                    word.streak || 0
            });
        }
    }

    // Сначала словари, затем слова,
    // поскольку таблицы связаны внешним ключом.

    await insertCloudRows(

        "dictionaries",
        newDictionaries,
        userId
    );

    await insertCloudRows(

        "words",
        newWords,
        userId
    );

    return {

        dictionaries: newDictionaries.length,

        words: newWords.length,

        skipped
    };
}


// ========================================
// ПОЛУЧЕНИЕ СЛОВАРЕЙ ИЗ ОБЛАКА
// ========================================

async function downloadCloudDictionaries(userId) {

    const cloudDictionaries =
        await fetchCloudRows(
            "dictionaries",
            userId
        );

    const cloudWords =
        await fetchCloudRows(
            "words",
            userId
        );

    const activeDictionaries =
        cloudDictionaries.filter(
            dictionary => !dictionary.deleted_at
        );

    const activeWords =
        cloudWords.filter(
            word => !word.deleted_at
        );

    let addedDictionaries = 0;
    let addedWords = 0;

    for (const cloudDictionary of activeDictionaries) {

        checkSyncAccount(userId);

        const localDictionary =
            await getDictionary(
                cloudDictionary.id
            );

        const dictionaryWords =
            activeWords.filter(

                word =>
                    word.dictionary_id ===
                    cloudDictionary.id
            );

        const dictionary = localDictionary || {

            id: cloudDictionary.id,

            name: cloudDictionary.name,

            createdAt: cloudDictionary.created_at,

            updatedAt: cloudDictionary.updated_at,

            words: []
        };

        const existingIds = new Set(

            dictionary.words.map(
                word => word.id
            )
        );

        let changed = !localDictionary;

        for (const cloudWord of dictionaryWords) {

            if (existingIds.has(cloudWord.id)) {
                continue;
            }

            dictionary.words.push({

                id: cloudWord.id,

                korean: cloudWord.korean,
                russian: cloudWord.russian,

                correct:
                    cloudWord.initial_correct || 0,

                incorrect:
                    cloudWord.initial_incorrect || 0,

                streak:
                    cloudWord.initial_streak || 0
            });

            existingIds.add(cloudWord.id);

            addedWords++;
            changed = true;
        }

        if (changed) {

            checkSyncAccount(userId);

            await saveDictionary(dictionary);
        }

        if (!localDictionary) {
            addedDictionaries++;
        }
    }

    return {

        dictionaries: addedDictionaries,

        words: addedWords
    };
}


// ========================================
// СООБЩЕНИЯ СИНХРОНИЗАЦИИ
// ========================================

function setSyncMessage(
    message,
    isError = false
) {

    const element =
        document.getElementById(
            "sync-message"
        );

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
// ВРЕМЯ ПОСЛЕДНЕЙ СИНХРОНИЗАЦИИ
// ========================================

function updateLastSync() {

    const element =
        document.getElementById("last-sync");

    if (!element || !storageUserId) {
        return;
    }

    const saved = localStorage.getItem(

        "lastSync_" + storageUserId
    );

    element.textContent = saved

        ? new Date(saved).toLocaleString("ru-RU")

        : "Ещё не выполнялась";
}


// ========================================
// КОЛИЧЕСТВО ОБЛАЧНЫХ ДАННЫХ
// ========================================

async function updateCloudStatistics(userId) {

    const dictionaries =
        await fetchCloudRows(
            "dictionaries",
            userId
        );

    const words =
        await fetchCloudRows(
            "words",
            userId
        );

    checkSyncAccount(userId);

    const activeDictionaries =
        dictionaries.filter(
            item => !item.deleted_at
        );

    const dictionaryIds = new Set(

        activeDictionaries.map(
            item => item.id
        )
    );

    const activeWords = words.filter(

        item =>
            !item.deleted_at &&
            dictionaryIds.has(item.dictionary_id)
    );

    document.getElementById(
        "cloud-dictionaries-count"
    ).textContent = activeDictionaries.length;

    document.getElementById(
        "cloud-words-count"
    ).textContent = activeWords.length;
}


// ========================================
// ЗАПУСК СИНХРОНИЗАЦИИ
// ========================================

async function synchronizeNow() {

    if (syncBusy) {
        return;
    }

    if (!navigator.onLine) {

        setSyncMessage(
            "Нет подключения к интернету.",
            true
        );

        return;
    }

    syncBusy = true;

    const button =
        document.getElementById("sync-now");

    const app =
        document.querySelector(".app");

    if (button) {
        button.disabled = true;
    }

    if (app) {
        app.inert = true;
    }

    try {

        const userId =
            await requireSyncUser();

        setSyncMessage(
            "Отправляем новые словари..."
        );

        const uploaded =
            await uploadLocalDictionaries(
                userId
            );

        setSyncMessage(
            "Получаем словари из облака..."
        );

        const downloaded =
            await downloadCloudDictionaries(
                userId
            );

        checkSyncAccount(userId);

        await refreshDictionaries();

        await updateCloudStatistics(userId);

        localStorage.setItem(

            "lastSync_" + userId,

            new Date().toISOString()
        );

        updateLastSync();

        setSyncMessage(

            "Обмен новыми данными завершён. " +

            "К отправке: " +

            uploaded.dictionaries +
            " словарей, " +

            uploaded.words +
            " слов. " +

            "Получено: " +

            downloaded.dictionaries +
            " словарей, " +

            downloaded.words +
            " слов."
        );

    } catch (error) {

        console.error(
            "Ошибка синхронизации:",
            error
        );

        setSyncMessage(

            "Ошибка: " + error.message,

            true
        );

    } finally {

        syncBusy = false;

        if (button) {
            button.disabled = false;
        }

        if (app && !storageSwitching) {
            app.inert = false;
        }
    }
}


// ========================================
// ИНТЕРФЕЙС СИНХРОНИЗАЦИИ
// ========================================

async function initSyncInterface() {

    await storageReady;

    if (
        !storageUserId ||
        storageSwitching
    ) {
        return;
    }

    const userPanel =
        document.getElementById(
            "auth-user"
        );

    if (!userPanel) {
        return;
    }

    if (
        document.getElementById(
            "sync-controls"
        )
    ) {
        return;
    }

    const container =
        document.createElement("div");

    container.id = "sync-controls";

    container.innerHTML = `

        <div class="sync-information">

            <h3>Облачное хранилище</h3>

            <div class="cloud-statistics">

                <div>

                    <strong
                        id="cloud-dictionaries-count">
                        —
                    </strong>

                    <span>Словарей</span>

                </div>

                <div>

                    <strong
                        id="cloud-words-count">
                        —
                    </strong>

                    <span>Слов</span>

                </div>

            </div>

            <p class="auth-note">

                Последняя синхронизация:

                <strong id="last-sync">
                    Ещё не выполнялась
                </strong>

            </p>

            <button class="primary-button"
                    id="sync-now">

                ↻ Синхронизировать сейчас

            </button>

            <p id="sync-message"
               class="auth-message"
               role="status">
            </p>

        </div>
    `;

    const logoutButton =
        document.getElementById(
            "logout-button"
        );

    logoutButton.before(container);

    // Удаляем старую заглушку.

    const oldNote =
        userPanel.querySelector(".auth-note");

    if (
        oldNote &&
        !container.contains(oldNote)
    ) {
        oldNote.remove();
    }

    document.getElementById(
        "sync-now"
    ).onclick = synchronizeNow;

    updateLastSync();

    try {

        const userId =
            await requireSyncUser();

        await updateCloudStatistics(
            userId
        );

    } catch (error) {

        setSyncMessage(

            "Облако пока недоступно: " +
            error.message,

            true
        );
    }
}


// ========================================
// ИНИЦИАЛИЗАЦИЯ
// ========================================

document.addEventListener(

    "DOMContentLoaded",

    initSyncInterface
);
