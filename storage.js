
// ========================================
// НАСТРОЙКИ БАЗЫ ДАННЫХ
// ========================================

const DB_NAME = "KoreanStudyDB";
const DB_VERSION = 2;

const STORE_NAME = "dictionaries";
const META_STORE = "metadata";
const ANSWERS_STORE = "training_answers";

const databaseConnections = new Map();

let storageUserId = null;
let storageInitialized = false;
let storageSwitching = false;


// ========================================
// ОПРЕДЕЛЕНИЕ АККАУНТА
// ========================================

const storageReady = new Promise(resolve => {

    if (
        typeof supabaseClient === "undefined" ||
        !supabaseClient
    ) {
        storageInitialized = true;
        resolve();
        return;
    }

    supabaseClient.auth.onAuthStateChange(

        function (event, session) {

            const userId =
                session?.user?.id || null;

            if (!storageInitialized) {

                if (event !== "INITIAL_SESSION") {
                    return;
                }

                storageUserId = userId;
                storageInitialized = true;

                resolve();

                return;
            }

            // При смене аккаунта полностью
            // переинициализируем интерфейс.

            if (userId !== storageUserId) {

                storageSwitching = true;

                const app =
                    document.querySelector(".app");

                if (app) {

                    app.inert = true;
                    app.style.visibility = "hidden";
                }

                window.location.reload();
            }
        }
    );
});


// ========================================
// ИМЯ АКТИВНОЙ БАЗЫ
// ========================================

function getActiveDatabaseName() {

    return storageUserId

        ? DB_NAME + "_" + storageUserId

        : DB_NAME;
}


// ========================================
// СОЗДАНИЕ ИДЕНТИФИКАТОРА
// ========================================

function createId() {

    return crypto.randomUUID

        ? crypto.randomUUID()

        : Date.now().toString(36) +
          Math.random().toString(36).slice(2);
}


// ========================================
// СОЗДАНИЕ СЛОВА
// ========================================

function createWord(korean, russian) {

    return {

        id: createId(),

        korean: korean.trim(),
        russian: russian.trim(),

        correct: 0,
        incorrect: 0,
        streak: 0
    };
}


// ========================================
// СОЗДАНИЕ СЛОВАРЯ
// ========================================

function createDictionary(name, pairs = []) {

    return {

        id: createId(),

        name: name.trim(),

        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),

        words: pairs.map(pair =>

            createWord(pair[0], pair[1])
        )
    };
}


// ========================================
// ВСТРОЕННЫЕ СЛОВАРИ
// ========================================

function addDefaultDictionaries(store) {

    store.put(createDictionary(

        "Корейские числительные",

        [
            ["하나", "Один"],
            ["둘", "Два"],
            ["셋", "Три"],
            ["넷", "Четыре"],
            ["다섯", "Пять"],
            ["여섯", "Шесть"],
            ["일곱", "Семь"],
            ["여덟", "Восемь"],
            ["아홉", "Девять"],
            ["열", "Десять"]
        ]
    ));

    store.put(createDictionary(

        "Китайско-корейские числительные",

        [
            ["일", "Один"],
            ["이", "Два"],
            ["삼", "Три"],
            ["사", "Четыре"],
            ["오", "Пять"],
            ["육", "Шесть"],
            ["칠", "Семь"],
            ["팔", "Восемь"],
            ["구", "Девять"],
            ["십", "Десять"]
        ]
    ));
}


// ========================================
// ОТКРЫТИЕ КОНКРЕТНОЙ БАЗЫ
// ========================================

function openNamedDatabase(name) {

    if (databaseConnections.has(name)) {

        return databaseConnections.get(name);
    }

    const promise = new Promise(

        (resolve, reject) => {

            const request = indexedDB.open(
                name,
                DB_VERSION
            );

            request.onupgradeneeded = function () {

                const db = request.result;

                if (
                    !db.objectStoreNames.contains(
                        STORE_NAME
                    )
                ) {

                    const store =
                        db.createObjectStore(

                            STORE_NAME,

                            { keyPath: "id" }
                        );

                    // Встроенные словари создаём
                    // только в гостевой базе.

                    if (name === DB_NAME) {

                        addDefaultDictionaries(store);
                    }
                }

                // Новое хранилище: существующие словари не изменяем.
                if (!db.objectStoreNames.contains(ANSWERS_STORE)) {
                    const answers = db.createObjectStore(ANSWERS_STORE, { keyPath: "id" });
                    answers.createIndex("word_id", "word_id");
                }

                // Служебная информация аккаунта.

                if (
                    name !== DB_NAME &&
                    !db.objectStoreNames.contains(
                        META_STORE
                    )
                ) {

                    db.createObjectStore(
                        META_STORE
                    );
                }
            };

            request.onsuccess = function () {

                const db = request.result;

                db.onversionchange = function () {

                    db.close();

                    databaseConnections.delete(name);
                };

                resolve(db);
            };

            request.onerror = function () {

                databaseConnections.delete(name);

                reject(request.error);
            };

            request.onblocked = function () {

                console.warn(
                    "Открытие базы заблокировано:",
                    name
                );
            };
        }
    );

    databaseConnections.set(name, promise);

    return promise;
}


// ========================================
// ОТКРЫТИЕ АКТИВНОЙ БАЗЫ
// ========================================

async function openDatabase() {

    await storageReady;

    if (storageSwitching) {

        throw new Error(
            "Выполняется смена аккаунта."
        );
    }

    return openNamedDatabase(
        getActiveDatabaseName()
    );
}


// ========================================
// ОПЕРАЦИИ С БАЗОЙ ДАННЫХ
// ========================================

async function databaseOperation(

    mode,

    operation,

    databaseName = null,

    storeName = STORE_NAME

) {

    const db = databaseName

        ? await openNamedDatabase(databaseName)

        : await openDatabase();

    if (storageSwitching) {

        throw new Error(
            "Выполняется смена аккаунта."
        );
    }

    return new Promise((resolve, reject) => {

        const transaction = db.transaction(
            storeName,
            mode
        );

        const store =
            transaction.objectStore(storeName);

        const request = operation(store);

        transaction.oncomplete = function () {

            resolve(request.result);
        };

        transaction.onerror = function () {

            reject(
                transaction.error ||
                request.error
            );
        };

        transaction.onabort = function () {

            reject(

                transaction.error ||

                new Error("Операция прервана")
            );
        };
    });
}


// ========================================
// ПОЛУЧЕНИЕ ВСЕХ СЛОВАРЕЙ
// ========================================

async function getDictionaries() {

    const dictionaries =
        await databaseOperation(

            "readonly",

            store => store.getAll()
        );

    return dictionaries.sort(

        (a, b) => a.name.localeCompare(
            b.name,
            "ru"
        )
    );
}


// ========================================
// ПОЛУЧЕНИЕ ОДНОГО СЛОВАРЯ
// ========================================

async function getDictionary(id) {

    return databaseOperation(

        "readonly",

        store => store.get(id)
    );
}


// ========================================
// СОХРАНЕНИЕ СЛОВАРЯ
// ========================================

async function saveDictionary(dictionary) {

    dictionary.updatedAt =
        new Date().toISOString();

    return databaseOperation(

        "readwrite",

        store => store.put(dictionary)
    );
}


// ========================================
// УДАЛЕНИЕ СЛОВАРЯ
// ========================================

async function deleteDictionary(id) {

    return databaseOperation(

        "readwrite",

        store => store.delete(id)
    );
}


// ========================================
// ПОЛУЧЕНИЕ ГОСТЕВЫХ СЛОВАРЕЙ
// ========================================

async function getGuestDictionaries() {

    return databaseOperation(

        "readonly",

        store => store.getAll(),

        DB_NAME
    );
}


// ========================================
// ПРОВЕРКА ПЕРЕНОСА ДАННЫХ
// ========================================

async function guestImportCompleted() {

    await storageReady;

    if (!storageUserId) {
        return false;
    }

    const result = await databaseOperation(

        "readonly",

        store => store.get("guestImported"),

        getActiveDatabaseName(),

        META_STORE
    );

    return Boolean(result);
}


// ========================================
// ПЕРЕНОС ГОСТЕВЫХ СЛОВАРЕЙ
// ========================================

async function importGuestDictionaries() {

    await storageReady;

    if (!storageUserId || storageSwitching) {

        throw new Error(
            "Сначала войдите в аккаунт."
        );
    }

    const userId = storageUserId;

    const targetName =
        getActiveDatabaseName();

    const guestDictionaries =
        await getGuestDictionaries();

    const db =
        await openNamedDatabase(targetName);

    if (
        storageSwitching ||
        userId !== storageUserId
    ) {

        throw new Error(
            "Аккаунт изменился."
        );
    }

    return new Promise((resolve, reject) => {

        const transaction = db.transaction(

            [STORE_NAME, META_STORE],

            "readwrite"
        );

        const store =
            transaction.objectStore(STORE_NAME);

        const metadata =
            transaction.objectStore(META_STORE);

        let added = 0;
        let skipped = 0;

        const marker =
            metadata.get("guestImported");

        marker.onsuccess = function () {

            if (marker.result) {
                return;
            }

            const request = store.getAllKeys();

            request.onsuccess = function () {

                const existingIds =
                    new Set(request.result);

                guestDictionaries.forEach(

                    dictionary => {

                        if (
                            existingIds.has(
                                dictionary.id
                            )
                        ) {

                            skipped++;
                            return;
                        }

                        store.add(dictionary);

                        existingIds.add(
                            dictionary.id
                        );

                        added++;
                    }
                );

                metadata.put(

                    true,

                    "guestImported"
                );
            };
        };

        transaction.oncomplete = function () {

            resolve({

                added,

                skipped
            });
        };

        transaction.onerror = function () {

            reject(transaction.error);
        };

        transaction.onabort = function () {

            reject(

                transaction.error ||

                new Error("Перенос прерван")
            );
        };
    });
}


// ========================================
// КОНТРОЛЬНЫЙ СНИМОК СИНХРОНИЗАЦИИ
// ========================================

const SYNC_BASELINE_KEY = "syncBaselineV1";

async function readSyncBaseline() {
    if (!storageUserId || storageSwitching) {
        throw new Error("Нет активного аккаунта.");
    }
    return databaseOperation("readonly", store =>
        store.get(SYNC_BASELINE_KEY), null, META_STORE);
}

// Снимок и локальные изменения записываются одной транзакцией.
// Если другая вкладка изменила данные, ничего не перезаписываем.
async function commitSyncSnapshot(userId, before, after, baseline, previousBaseline) {
    const db = await openDatabase();
    if (storageSwitching || storageUserId !== userId) {
        throw new Error("Аккаунт изменился.");
    }
    const canonical = items => JSON.stringify([...items].sort(
        (a, b) => a.id.localeCompare(b.id)));
    return new Promise((resolve, reject) => {
        const tx = db.transaction([STORE_NAME, META_STORE], "readwrite");
        const store = tx.objectStore(STORE_NAME);
        const metadata = tx.objectStore(META_STORE);
        let reason;
        const request = store.getAll();
        const marker = metadata.get(SYNC_BASELINE_KEY);
        let checked = 0;
        function apply() {
            if (++checked !== 2) return;
            if (storageSwitching || storageUserId !== userId ||
                canonical(request.result) !== canonical(before) ||
                JSON.stringify(marker.result) !== JSON.stringify(previousBaseline)) {
                reason = new Error("Локальные данные изменились в другой вкладке. Повторите синхронизацию.");
                tx.abort();
                return;
            }
            const ids = new Set(after.map(item => item.id));
            for (const item of before) {
                if (!ids.has(item.id)) store.delete(item.id);
            }
            for (const item of after) store.put(item);
            metadata.put(baseline, SYNC_BASELINE_KEY);
        }
        request.onsuccess = apply;
        marker.onsuccess = apply;
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(reason || tx.error || new Error("Запись прервана."));
        tx.onerror = () => reject(tx.error || new Error("Ошибка локальной записи."));
    });
}


// ========================================
// ЛОКАЛЬНАЯ ИСТОРИЯ ОТВЕТОВ
// ========================================

async function getTrainingAnswers() {
    return databaseOperation("readonly", store => store.getAll(), null, ANSWERS_STORE);
}

async function recordTrainingAnswer(dictionaryId, word, mode, isCorrect) {
    if (!["ko-ru", "ru-ko", "listening"].includes(mode) || typeof isCorrect !== "boolean") {
        throw new Error("Некорректный ответ.");
    }
    await storageReady;
    const databaseName = getActiveDatabaseName();
    const db = await openDatabase();
    if (storageSwitching || db.name !== databaseName) {
        throw new Error("Активная база изменилась.");
    }
    return new Promise((resolve, reject) => {
        const tx = db.transaction([STORE_NAME, ANSWERS_STORE], "readwrite");
        const dictionaries = tx.objectStore(STORE_NAME);
        const answers = tx.objectStore(ANSWERS_STORE);
        const request = dictionaries.get(dictionaryId);
        let reason, answer;
        function fail(message) {
            reason = new Error(message);
            tx.abort();
        }
        request.onsuccess = () => {
            if (storageSwitching || getActiveDatabaseName() !== databaseName) {
                return fail("Активная база изменилась.");
            }
            const dictionary = request.result;
            const savedWord = dictionary?.words.find(w => w.id === word.id);
            if (!savedWord) return fail("Слово или словарь больше не существует.");
            if (savedWord.korean !== word.korean || savedWord.russian !== word.russian) {
                return fail("Слово изменилось. Начните тренировку заново.");
            }
            const now = new Date().toISOString();
            answer = {
                id: createId(),
                word_id: savedWord.id,
                dictionary_id: dictionaryId,
                korean: savedWord.korean,
                russian: savedWord.russian,
                mode,
                is_correct: isCorrect,
                answered_at: now
            };
            if (isCorrect) {
                savedWord.correct = (savedWord.correct || 0) + 1;
                savedWord.streak = (savedWord.streak || 0) + 1;
            } else {
                savedWord.incorrect = (savedWord.incorrect || 0) + 1;
                savedWord.streak = 0;
            }
            dictionary.updatedAt = now;
            dictionaries.put(dictionary);
            answers.add(answer);
        };
        tx.oncomplete = () => resolve(answer);
        tx.onabort = () => reject(reason || tx.error || new Error("Сохранение ответа прервано."));
        tx.onerror = () => reject(tx.error || new Error("Ошибка сохранения ответа."));
    });
}
