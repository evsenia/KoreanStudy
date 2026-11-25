
// ========================================
// НАСТРОЙКИ БАЗЫ ДАННЫХ
// ========================================

const DB_NAME = "KoreanStudyDB";
const DB_VERSION = 1;

const STORE_NAME = "dictionaries";
const META_STORE = "metadata";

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
