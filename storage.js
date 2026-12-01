
// ========================================
// НАСТРОЙКИ БАЗЫ ДАННЫХ
// ========================================

const DB_NAME = "KoreanStudyDB";
const DB_VERSION = 3;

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

function defaultDictionary(index) {
    const item = DEFAULT_DICTIONARIES[index];
    const stamp = new Date().toISOString();
    return {id: `builtin-v1-${index}`, name:item.name, createdAt:stamp, updatedAt:stamp,
        words:item.pairs.map(([korean,russian],j)=>({id:`builtin-v1-${index}-${j}`,korean,russian,correct:0,incorrect:0,streak:0}))};
}
function dictionarySignature(d) {
    return JSON.stringify(d.words.map(w=>JSON.stringify([w.korean,w.russian])).sort());
}
function addDefaultDictionaries(store) {
    DEFAULT_DICTIONARIES.forEach((_,i)=>store.add(defaultDictionary(i)));
}
// Seed only a genuinely new cloud account, never an existing cloud library.
async function seedNewAccountDefaults() {
    const db = await openDatabase();
    const name = getActiveDatabaseName();
    return new Promise((resolve,reject)=>{
        const tx=db.transaction([STORE_NAME,META_STORE],"readwrite");
        const ds=tx.objectStore(STORE_NAME), ms=tx.objectStore(META_STORE);
        const marker=ms.get("defaultsSeededV1"), rows=ds.getAll();
        let ready=0;
        function apply(){
            if(++ready!==2)return;
            if(storageSwitching||name!==getActiveDatabaseName()){tx.abort();return;}
            if(marker.result)return;
            const existing=new Set(rows.result.map(dictionarySignature));
            const ids=new Set(rows.result.map(d=>d.id));
            DEFAULT_DICTIONARIES.forEach((_,i)=>{
                const d=defaultDictionary(i),sig=dictionarySignature(d);
                if(!ids.has(d.id)&&!existing.has(sig)){ds.add(d);existing.add(sig);}
            });
            ms.put(true,"defaultsSeededV1");
        }
        marker.onsuccess=rows.onsuccess=apply;
        tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=()=>reject(tx.error||new Error("Стартовый набор не записан"));
    });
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

function activeDictionary(d) {
    if (!d || d.deletedAt) return undefined;
    return {...d, words:d.words.filter(w=>!w.deletedAt)};
}
async function getAllStoredDictionaries() {
    return databaseOperation("readonly", store=>store.getAll());
}
async function getDictionaries() {
    return (await getAllStoredDictionaries()).map(activeDictionary).filter(Boolean)
        .sort((a,b)=>a.name.localeCompare(b.name,"ru"));
}
async function getDictionary(id) {
    return activeDictionary(await databaseOperation("readonly",store=>store.get(id)));
}
// All changes are atomic; old word versions and their answers stay in storage.
function dictionaryEditSignature(d) {
    return d ? JSON.stringify([d.name,d.words.filter(w=>!w.deletedAt).map(w=>[w.id,w.korean,w.russian])]) : null;
}
async function mutateStoredDictionary(id, mutate) {
    const db=await openDatabase(), name=db.name;
    return new Promise((resolve,reject)=>{
        const tx=db.transaction(STORE_NAME,"readwrite"), store=tx.objectStore(STORE_NAME);
        const req=store.get(id); let result, reason;
        req.onsuccess=()=>{try{
            if(storageSwitching||name!==getActiveDatabaseName())throw new Error("Аккаунт изменился.");
            result=mutate(req.result);
            if(result)store.put(result);
        }catch(e){reason=e;tx.abort();}};
        tx.oncomplete=()=>resolve(result);
        tx.onabort=tx.onerror=()=>reject(reason||tx.error||new Error("Изменение не сохранено."));
    });
}
async function saveDictionary(dictionary, original) {
    return mutateStoredDictionary(dictionary.id, old=>{
        if(old?.deletedAt)throw new Error("Словарь в корзине. Восстановите его сначала.");
        if(dictionaryEditSignature(old)!==dictionaryEditSignature(original))throw new Error("Словарь изменился в другой вкладке. Откройте редактор заново.");
        const now=new Date().toISOString();
        const oldWords=new Map((old?.words||[]).map(w=>[w.id,w]));
        const words=[], kept=new Set();
        for(const w of dictionary.words){
            const previous=oldWords.get(w.id);
            if(previous&&!previous.deletedAt&&previous.korean===w.korean&&previous.russian===w.russian){words.push(previous);kept.add(w.id);}
            else if(previous){words.push(createWord(w.korean,w.russian));}
            else {words.push({...w,correct:0,incorrect:0,streak:0});}
        }
        for(const w of oldWords.values())if(!kept.has(w.id))words.push(w.deletedAt?w:{...w,deletedAt:now});
        return {...dictionary,deletedAt:null,updatedAt:now,words};
    });
}
async function deleteDictionary(id) {
    return mutateStoredDictionary(id,d=>{if(!d)throw new Error("Словарь не найден.");return {...d,deletedAt:d.deletedAt||new Date().toISOString()};});
}
async function restoreDeletedDictionary(id) {
    return mutateStoredDictionary(id,d=>{if(!d||!d.deletedAt)throw new Error("Словарь не найден в корзине.");return {...d,deletedAt:null};});
}
async function restoreDeletedWord(dictionaryId,wordId) {
    return mutateStoredDictionary(dictionaryId,d=>{
        if(!d||d.deletedAt)throw new Error("Сначала восстановите словарь.");
        const w=d.words.find(x=>x.id===wordId&&x.deletedAt);
        if(!w)throw new Error("Слово не найдено в корзине.");
        if(d.words.some(x=>!x.deletedAt&&x.korean===w.korean&&x.russian.toLowerCase()===w.russian.toLowerCase()))throw new Error("Такая пара уже есть в словаре.");
        return {...d,words:d.words.map(x=>x.id===wordId?{...x,deletedAt:null}:x)};
    });
}

// ========================================
// ПОЛУЧЕНИЕ ГОСТЕВЫХ СЛОВАРЕЙ
// ========================================

async function getGuestDictionaries() {

    return (await databaseOperation(

        "readonly",

        store => store.getAll(),

        DB_NAME
    )).map(activeDictionary).filter(Boolean);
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
        (await getGuestDictionaries()).filter(isGuestTransferCandidate);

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
            const savedWord = !dictionary?.deletedAt && dictionary?.words.find(w => w.id === word.id && !w.deletedAt);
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

function isGuestTransferCandidate(d) {
    const pristine=d.words.every(w=>!(w.correct||w.incorrect||w.streak));
    return !pristine || !DEFAULT_DICTIONARIES.some((_,i)=>dictionarySignature(defaultDictionary(i))===dictionarySignature(d));
}
