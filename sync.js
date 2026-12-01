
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
// ТРЁХСТОРОННЕЕ СРАВНЕНИЕ СЛОВАРЕЙ
// ========================================

// Сравниваем только содержимое: тренировки не являются правкой словаря.
function syncContent(row, table) {
    if (!row || row.deleted_at) return null;
    return table === "dictionaries"
        ? { id: row.id, name: row.name }
        : { id: row.id, dictionary_id: row.dictionary_id,
            korean: row.korean, russian: row.russian };
}

function syncEqual(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
}

function syncLocalRows(items, userId) {
    return {
        dictionaries: items.map(d => ({ user_id: userId, id: d.id,
            name: d.name, created_at: d.createdAt || new Date().toISOString() })),
        words: items.flatMap(d => d.words.map(w => ({ user_id: userId,
            id: w.id, dictionary_id: d.id, korean: w.korean, russian: w.russian,
            initial_correct: w.correct || 0, initial_incorrect: w.incorrect || 0,
            initial_streak: w.streak || 0 })))
    };
}

function syncBaselineFrom(cloud) {
    const result = {};
    for (const table of ["dictionaries", "words"]) {
        result[table] = cloud[table].filter(row => !row.deleted_at)
            .map(row => syncContent(row, table));
    }
    // Слова удалённого словаря логически тоже удалены.
    const ids = new Set(result.dictionaries.map(d => d.id));
    result.words = result.words.filter(w => ids.has(w.dictionary_id));
    return result;
}

function makeSyncPlan(local, cloud, baseline) {
    const plan = { dictionaries: [], words: [] };
    const conflicts = [];
    const targets = { dictionaries: new Map(), words: new Map() };
    const cloudParents = new Map(cloud.dictionaries.map(d => [d.id, d]));
    for (const table of ["dictionaries", "words"]) {
        const lm = new Map(local[table].map(r => [r.id, r]));
        const rm = new Map(cloud[table].map(r => [r.id, r]));
        const bm = new Map((baseline?.[table] || []).map(r => [r.id, r]));
        const ids = new Set([...lm.keys(), ...rm.keys(), ...bm.keys()]);
        for (const id of ids) {
            const l = lm.get(id), r = rm.get(id), b = bm.get(id) || null;
            const lc = syncContent(l, table);
            const rc = table === "words" && r && cloudParents.get(r.dictionary_id)?.deleted_at
                ? null : syncContent(r, table);
            let target;
            // Отсутствие записи на новом устройстве не является удалением.
            if (!b) {
                if (r && !rc) {
                    if (lc) conflicts.push(`${table}: ${id} — запись уже удалена в облаке`);
                    target = null;
                } else if (lc && rc && !syncEqual(lc, rc)) {
                    conflicts.push(`${table}: ${id} — разные данные до первого обмена`);
                    target = rc;
                } else target = lc || rc;
            } else if (syncEqual(lc, rc)) {
                target = lc;
            } else if (syncEqual(lc, b)) {
                target = rc;
            } else if (syncEqual(rc, b)) {
                target = lc;
            } else {
                conflicts.push(`${table}: ${id} — изменено на двух устройствах`);
                target = rc;
            }
            if (table === "words") {
                const parentId = (l || r || b)?.dictionary_id;
                if (!targets.dictionaries.get(parentId)) {
                    // Не теряем новые/изменённые слова при удалении родителя.
                    if ((lc && !syncEqual(lc, b)) || (rc && !syncEqual(rc, b))) {
                        conflicts.push(`Словарь ${parentId}: удаление конфликтует с изменением слов`);
                    }
                    target = null;
                }
            }
            targets[table].set(id, target);
            // Удаление словаря скрывает все его слова, без массового удаления строк.
            if (table === "words" && !targets.dictionaries.get((l || r || b)?.dictionary_id)) continue;
            if (syncEqual(target, rc)) continue;
            if (target && r?.deleted_at) {
                conflicts.push(`${table}: ${id} — восстановление удалённой записи запрещено`);
                continue;
            }
            if (!target && r && rc) plan[table].push({ type: "delete", old: r });
            else if (target && !r) plan[table].push({ type: "insert", row: l });
            else if (target && r) plan[table].push({ type: "update", old: r, row: l });
        }
    }
    if (conflicts.length) throw new Error("Конфликт синхронизации. Данные не отправлены. " + conflicts.slice(0, 3).join("; "));
    return { plan, targets };
}

async function readCloudSnapshot(userId) {
    return {
        dictionaries: await fetchCloudRows("dictionaries", userId),
        words: await fetchCloudRows("words", userId)
    };
}

// Условное обновление защищает от перезаписи записи,
// изменившейся после чтения. Удаление выполняется мягко.
async function applySyncChange(table, change, userId) {
    checkSyncAccount(userId);
    const now = new Date().toISOString();
    if (change.type === "insert") {
        const { error } = await supabaseClient.from(table)
            .insert({ ...change.row, updated_at: now });
        if (error) throw error;
        return;
    }
    const old = change.old;
    const patch = change.type === "delete"
        ? { deleted_at: now, updated_at: now }
        : table === "dictionaries"
            ? { name: change.row.name, updated_at: now }
            : { korean: change.row.korean, russian: change.row.russian,
                initial_correct: 0, initial_incorrect: 0, initial_streak: 0,
                updated_at: now };
    let query = supabaseClient.from(table).update(patch)
        .eq("user_id", userId).eq("id", old.id)
        .eq("updated_at", old.updated_at).is("deleted_at", null);
    if (table === "dictionaries") query = query.eq("name", old.name);
    else query = query.eq("korean", old.korean).eq("russian", old.russian);
    const { data, error } = await query.select("id");
    if (error) throw error;
    if (data.length !== 1) throw new Error("Облачная запись изменилась. Повторите обмен.");
}

function buildLocalFromCloud(cloud, before) {
    const old = new Map(before.map(d => [d.id, d]));
    const wordsByDictionary = new Map();
    for (const w of cloud.words) {
        if (w.deleted_at) continue;
        if (!wordsByDictionary.has(w.dictionary_id)) wordsByDictionary.set(w.dictionary_id, []);
        wordsByDictionary.get(w.dictionary_id).push(w);
    }
    return cloud.dictionaries.filter(d => !d.deleted_at).map(d => {
        const previous = old.get(d.id);
        const rows = wordsByDictionary.get(d.id) || [];
        const byId = new Map(rows.map(w => [w.id, w]));
        const orderedIds = [...(previous?.words || []).map(w => w.id).filter(id => byId.has(id))];
        const seen = new Set(orderedIds);
        for (const w of rows) if (!seen.has(w.id)) orderedIds.push(w.id);
        const previousWords = new Map((previous?.words || []).map(w => [w.id, w]));
        return { ...previous, id: d.id, name: d.name, createdAt: d.created_at,
            updatedAt: d.updated_at,
            words: orderedIds.map(id => {
                const w = byId.get(id), prev = previousWords.get(id);
                const unchanged = prev && prev.korean === w.korean && prev.russian === w.russian;
                return { ...(unchanged ? prev : {}), id, korean: w.korean, russian: w.russian,
                    correct: unchanged ? prev.correct || 0 : w.initial_correct || 0,
                    incorrect: unchanged ? prev.incorrect || 0 : w.initial_incorrect || 0,
                    streak: unchanged ? prev.streak || 0 : w.initial_streak || 0 };
            }) };
    });
}

async function exchangeDictionaryChanges(userId) {
    const before = await getDictionaries();
    const baseline = await readSyncBaseline();
    const cloud = await readCloudSnapshot(userId);
    const { plan, targets } = makeSyncPlan(syncLocalRows(before, userId), cloud, baseline);
    // Сначала создаём родительские записи, затем изменяем слова,
    // а удаление словарей выполняем последним.
    const operations = [
        ...plan.dictionaries.filter(c => c.type !== "delete").map(c => ["dictionaries", c]),
        ...plan.words.map(c => ["words", c]),
        ...plan.dictionaries.filter(c => c.type === "delete").map(c => ["dictionaries", c])
    ];
    for (const [table, change] of operations) await applySyncChange(table, change, userId);
    const verified = await readCloudSnapshot(userId);
    const nextBaseline = syncBaselineFrom(verified);
    // Если в процессе обмена появилось стороннее изменение,
    // не заменяем локальную базу потенциально устаревшим результатом.
    for (const table of ["dictionaries", "words"]) {
        const actual = new Map(nextBaseline[table].map(r => [r.id, r]));
        for (const [id, expected] of targets[table]) {
            if (!syncEqual(expected, actual.get(id) || null)) {
                throw new Error("Облако изменилось во время обмена. Повторите синхронизацию.");
            }
            actual.delete(id);
        }
        if (actual.size) throw new Error("В облаке появились новые записи. Повторите обмен.");
    }
    checkSyncAccount(userId);
    await commitSyncSnapshot(userId, before, buildLocalFromCloud(verified, before), nextBaseline, baseline);
    return { initialized: !baseline, count: operations.length };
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

    if (saving || trainingBusy || editorDirty ||
        (trainingSession && !trainingSession.finished)) {
        setSyncMessage("Завершите редактирование или тренировку перед обменом.", true);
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

        setSyncMessage("Сравниваем локальные и облачные данные...");
        const result = await exchangeDictionaryChanges(userId);
        checkSyncAccount(userId);
        await refreshDictionaries();
        await updateCloudStatistics(userId);
        localStorage.setItem("lastSync_" + userId, new Date().toISOString());
        updateLastSync();
        setSyncMessage(result.initialized
            ? "Контрольный снимок создан. Теперь можно редактировать и удалять словари."
            : "Синхронизация завершена. Изменений в облаке: " + result.count + ".");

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

            <p class="auth-note">Удалённые словари и прежние версии слов сохраняются в корзине. Синхронизация объединяет историю ответов.</p>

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
    ).onclick = () => synchronizeLifecycleNow(false);

    updateLastSync();

    try {

        const userId =
            await requireSyncUser();

        await updateCloudStatistics(
            userId
        );
        scheduleLifecycleSync();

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

// ========================================
// ИСТОРИЯ ТРЕНИРОВОК: ПРОБНАЯ ОТПРАВКА
// Не меняет словари и локальные счётчики.
// ========================================

async function uploadTrainingAnswers() {
    if (syncBusy || saving || trainingBusy || editorDirty ||
        (trainingSession && !trainingSession.finished)) {
        throw new Error("Завершите тренировку, редактирование или обмен.");
    }
    if (!navigator.onLine) throw new Error("Нет подключения к интернету.");
    syncBusy = true;
    const app = document.querySelector(".app");
    const wasInert = app?.inert;
    if (app) app.inert = true;
    try {
        const userId = await requireSyncUser();
        const local = await getTrainingAnswers();
        const cloud = await readCloudSnapshot(userId);
        const parents = new Set(cloud.dictionaries.filter(d => !d.deleted_at).map(d => d.id));
        const words = new Map(cloud.words.map(w => [w.id, w]));
        const existing = new Map((await fetchCloudRows("training_answers", userId)).map(a => [a.id, a]));
        const pending = [];
        let alreadyPresent = 0;
        let deferred = 0;
        const same = (a, b) => a.word_id === b.word_id && a.mode === b.mode &&
            a.is_correct === b.is_correct && Date.parse(a.answered_at) === Date.parse(b.answered_at);
        for (const a of local) {
            if (!a.id || !a.word_id || !["ko-ru", "ru-ko", "listening"].includes(a.mode) ||
                typeof a.is_correct !== "boolean" || !Number.isFinite(Date.parse(a.answered_at))) {
                throw new Error("Некорректная запись истории: " + a.id);
            }
            if (existing.has(a.id)) {
                if (!same(a, existing.get(a.id))) throw new Error("Конфликт ID ответа: " + a.id);
                alreadyPresent++;
                continue;
            }
            const w = words.get(a.word_id);
            if (!w || w.deleted_at || !parents.has(w.dictionary_id) ||
                w.dictionary_id !== a.dictionary_id || w.korean !== a.korean || w.russian !== a.russian) {
                deferred++;
                continue;
            }
            pending.push({ user_id: userId, id: a.id, word_id: a.word_id,
                mode: a.mode, is_correct: a.is_correct, answered_at: a.answered_at });
        }
        for (let i = 0; i < pending.length; i += 100) {
            checkSyncAccount(userId);
            const { error } = await supabaseClient.from("training_answers")
                .upsert(pending.slice(i, i + 100), { onConflict: "user_id,id", ignoreDuplicates: true });
            if (error) throw error;
        }
        const verified = new Map((await fetchCloudRows("training_answers", userId)).map(a => [a.id, a]));
        checkSyncAccount(userId);
        for (const a of pending) {
            if (!verified.has(a.id) || !same(a, verified.get(a.id))) {
                throw new Error("Не удалось подтвердить ответ в облаке: " + a.id);
            }
        }
        return { local: local.length, verifiedNew: pending.length, alreadyPresent, deferred, cloudTotal: verified.size };
    } finally {
        syncBusy = false;
        if (app && !storageSwitching) app.inert = wasInert;
    }
}

// ========================================
// ПРОБНОЕ ПОЛУЧЕНИЕ ИСТОРИИ ИЗ ОБЛАКА
// Только для уже синхронизированных неизменённых слов.
// ========================================
function answerProgress(word, events) {
    const progress = {
        correct: word.initial_correct || 0,
        incorrect: word.initial_incorrect || 0,
        streak: word.initial_streak || 0
    };
    for (const a of [...events].sort((a,b) =>
        Date.parse(a.answered_at) - Date.parse(b.answered_at) || a.id.localeCompare(b.id))) {
        if (a.is_correct) { progress.correct++; progress.streak++; }
        else { progress.incorrect++; progress.streak = 0; }
    }
    return progress;
}

async function downloadTrainingAnswers() {
    if (syncBusy || saving || trainingBusy || editorDirty ||
        (trainingSession && !trainingSession.finished)) {
        throw new Error("Завершите тренировку, редактирование или обмен.");
    }
    if (!navigator.onLine) throw new Error("Нет подключения к интернету.");
    syncBusy = true;
    const app = document.querySelector(".app");
    const wasInert = app?.inert;
    if (app) app.inert = true;
    try {
        const userId = await requireSyncUser();
        const cloud = await readCloudSnapshot(userId);
        const remote = await fetchCloudRows("training_answers", userId);
        const verified = await readCloudSnapshot(userId);
        if (!syncEqual(cloud, verified)) throw new Error("Облачные словари изменились. Повторите проверку.");
        const baseline = syncBaselineFrom(cloud);
        const parents = new Set(baseline.dictionaries.map(d => d.id));
        const active = new Map(cloud.words.filter(w => !w.deleted_at && parents.has(w.dictionary_id)).map(w => [w.id,w]));
        const db = await openDatabase();
        checkSyncAccount(userId);
        const result = await new Promise((resolve,reject) => {
            const tx = db.transaction([STORE_NAME, ANSWERS_STORE, META_STORE], "readwrite");
            const ds = tx.objectStore(STORE_NAME), as = tx.objectStore(ANSWERS_STORE);
            const dr = ds.getAll(), ar = as.getAll(), br = tx.objectStore(META_STORE).get(SYNC_BASELINE_KEY);
            let ready = 0, reason, result;
            function apply() {
                if (++ready !== 3) return;
                try {
                    checkSyncAccount(userId);
                    const canonical = rows => JSON.stringify([...rows].sort((a,b) => a.id.localeCompare(b.id)));
                    const localRows = syncLocalRows(dr.result,userId);
                    for (const table of ["dictionaries","words"]) {
                        if (!br.result || canonical(br.result[table]) !== canonical(baseline[table]) ||
                            canonical(localRows[table].map(r => syncContent(r,table))) !== canonical(baseline[table])) {
                            throw new Error("Сначала требуется согласовать словари. История не изменена.");
                        }
                    }
                    const local = new Map(ar.result.map(a => [a.id,a]));
                    const merged = new Map(local);
                    const validate = a => {
                        if (!a.id || !a.word_id || !["ko-ru","ru-ko","listening"].includes(a.mode) ||
                            typeof a.is_correct !== "boolean" || !Number.isFinite(Date.parse(a.answered_at))) {
                            throw new Error("Некорректная запись истории.");
                        }
                    };
                    const same = (a,b) => a.word_id === b.word_id && a.mode === b.mode &&
                        a.is_correct === b.is_correct && Date.parse(a.answered_at) === Date.parse(b.answered_at);
                    let downloaded = 0, skipped = 0;
                    for (const a of remote) {
                        validate(a);
                        if (local.has(a.id) && !same(local.get(a.id),a)) throw new Error("Конфликт ID ответа: " + a.id);
                        const w = active.get(a.word_id);
                        if (!w) { skipped++; continue; }
                        if (Date.parse(a.answered_at) < Date.parse(w.updated_at)) {
                            throw new Error("Есть ответы до последнего изменения слова. Нужна проверка версии слова.");
                        }
                        if (!merged.has(a.id)) {
                            const entry = {id:a.id,word_id:a.word_id,dictionary_id:w.dictionary_id,
                                korean:w.korean,russian:w.russian,mode:a.mode,is_correct:a.is_correct,
                                answered_at:new Date(a.answered_at).toISOString()};
                            merged.set(a.id,entry); downloaded++;
                        }
                    }
                    const groups = new Map(), oldGroups = new Map();
                    for (const a of merged.values()) {
                        validate(a);
                        const w = active.get(a.word_id);
                        if (!w) continue;
                        if (a.dictionary_id !== w.dictionary_id || a.korean !== w.korean || a.russian !== w.russian ||
                            Date.parse(a.answered_at) < Date.parse(w.updated_at)) {
                            throw new Error("История относится к другой версии слова. Данные не изменены.");
                        }
                        if (!groups.has(w.id)) groups.set(w.id,[]);
                        groups.get(w.id).push(a);
                        if (local.has(a.id)) {
                            if (!oldGroups.has(w.id)) oldGroups.set(w.id,[]);
                            oldGroups.get(w.id).push(a);
                        }
                    }
                    let correct = 0, incorrect = 0;
                    for (const d of dr.result) {
                        for (const w of d.words) {
                            const cw = active.get(w.id);
                            const old = answerProgress(cw,oldGroups.get(w.id)||[]);
                            if (["correct","incorrect","streak"].some(k => (w[k]||0) !== old[k])) {
                                throw new Error("Прежняя статистика отличается от облачной основы. Нужна отдельная миграция: " + w.korean);
                            }
                            Object.assign(w,answerProgress(cw,groups.get(w.id)||[]));
                            correct += w.correct; incorrect += w.incorrect;
                        }
                        ds.put(d);
                    }
                    for (const [id,a] of merged) if (!local.has(id)) as.add(a);
                    result = {downloaded, localTotal:merged.size, cloudTotal:remote.length, skipped, correct, incorrect};
                } catch(e) { reason=e; tx.abort(); }
            }
            dr.onsuccess = ar.onsuccess = br.onsuccess = apply;
            tx.oncomplete = () => resolve(result);
            tx.onabort = () => reject(reason || tx.error || new Error("Получение истории прервано."));
            tx.onerror = () => reject(tx.error || new Error("Ошибка записи истории."));
        });
        await refreshDictionaries();
        return result;
    } finally {
        syncBusy = false;
        if (app && !storageSwitching) app.inert = wasInert;
    }
}

// Диагностика прежней статистики: только чтение.
async function auditTrainingProgress() {
    const userId = await requireSyncUser();
    const cloud = await readCloudSnapshot(userId);
    const db = await openDatabase();
    checkSyncAccount(userId);
    const [dictionaries, answers] = await new Promise((resolve, reject) => {
        const tx = db.transaction([STORE_NAME, ANSWERS_STORE], 'readonly');
        const d = tx.objectStore(STORE_NAME).getAll();
        const a = tx.objectStore(ANSWERS_STORE).getAll();
        tx.oncomplete = () => resolve([d.result, a.result]);
        tx.onabort = tx.onerror = () => reject(tx.error || new Error('Ошибка чтения'));
    });
    checkSyncAccount(userId);
    const rows = [];
    const words = new Map(cloud.words.filter(w => !w.deleted_at).map(w => [w.id,w]));
    const parents = new Set(cloud.dictionaries.filter(d => !d.deleted_at).map(d => d.id));
    for (const d of dictionaries.filter(d=>!d.deletedAt)) for (const w of d.words.filter(w=>!w.deletedAt)) {
        const cw = words.get(w.id);
        const events = answers.filter(a => a.word_id === w.id);
        if (!cw || !parents.has(cw.dictionary_id) || cw.dictionary_id !== d.id || cw.korean !== w.korean || cw.russian !== w.russian || events.some(a => a.korean !== w.korean || a.russian !== w.russian || a.dictionary_id !== d.id)) {
            rows.push({word: w.korean, status: 'version_mismatch'}); continue;
        }
        const expected = answerProgress(cw, events);
        const deltaCorrect = (w.correct || 0) - expected.correct;
        const deltaIncorrect = (w.incorrect || 0) - expected.incorrect;
        const deltaStreak = (w.streak || 0) - expected.streak;
        rows.push({word:w.korean, events:events.length, deltaCorrect, deltaIncorrect, deltaStreak,
            status: deltaCorrect || deltaIncorrect || deltaStreak ? 'review' : 'ok'});
    }
    return rows;
}


// Beta: разрешены только добавления с обеих сторон.
function planBetaAdditions(local, cloud, previousBaseline, history) {
    const baseline = syncBaselineFrom(cloud);
    const inserts = {dictionaries: [], words: []};
    const groups = new Map();
    for (const a of history) {
        if (!groups.has(a.word_id)) groups.set(a.word_id, []);
        groups.get(a.word_id).push(a);
    }
    for (const t of ["dictionaries", "words"]) {
        const lm = new Map(local[t].map(r => [r.id,r]));
        const rm = new Map(baseline[t].map(r => [r.id,r]));
        const all = new Map(cloud[t].map(r => [r.id,r]));
        for (const b of previousBaseline?.[t] || []) {
            if (!syncEqual(syncContent(lm.get(b.id),t),b) || !syncEqual(rm.get(b.id),b)) {
                throw new Error("В Beta нельзя изменять или удалять синхронизированные записи: " + b.id);
            }
        }
        for (const l of local[t]) {
            if (rm.has(l.id)) {
                if (!syncEqual(syncContent(l,t),rm.get(l.id))) throw new Error("Записи отличаются: " + l.id);
                continue;
            }
            if (all.has(l.id)) throw new Error("Запись ранее удалена: " + l.id);
            if (t === "dictionaries") {
                inserts[t].push({...l});
                continue;
            }
            // Не включаем события в исходные счётчики второй раз.
            const events = groups.get(l.id) || [];
            const progress = answerProgress({},events);
            if (events.some(a => a.dictionary_id !== l.dictionary_id || a.korean !== l.korean || a.russian !== l.russian || !Number.isFinite(Date.parse(a.answered_at)))) {
                throw new Error("История нового слова требует проверки: " + l.korean);
            }
            if (events.length && (l.initial_correct !== progress.correct || l.initial_incorrect !== progress.incorrect || l.initial_streak !== progress.streak)) {
                throw new Error("Исходная статистика нового слова требует проверки: " + l.korean);
            }
            const stamp = events.length ? new Date(Math.min(...events.map(a => Date.parse(a.answered_at)))).toISOString() : new Date().toISOString();
            inserts[t].push({...l, initial_correct: events.length ? 0 : l.initial_correct,
                initial_incorrect: events.length ? 0 : l.initial_incorrect,
                initial_streak: events.length ? 0 : l.initial_streak, updated_at: stamp});
        }
    }
    return inserts;
}

// v0.5 Beta: обмен на телефоне без консоли.
// Разрешены добавления; изменение и удаление синхронизированных записей запрещены.
async function synchronizeBetaNow() {
    if (syncBusy || backupBusy || saving || trainingBusy || editorDirty ||
        (trainingSession && !trainingSession.finished)) {
        setSyncMessage("Завершите тренировку, редактирование или обмен.", true);
        return;
    }
    if (!navigator.onLine) {
        setSyncMessage("Нет подключения к интернету. Ответы остаются на устройстве.", true);
        return;
    }
    const app = document.querySelector(".app");
    const button = document.getElementById("sync-now");
    const wasInert = app?.inert;
    syncBusy = true;
    if (app) app.inert = true;
    if (button) button.disabled = true;
    try {
        setSyncMessage("Проверяем словари...");
        const userId = await requireSyncUser();
        const previousBaseline = await readSyncBaseline();
        const cloud = await readCloudSnapshot(userId);
        checkSyncAccount(userId);
        if (!previousBaseline && !cloud.dictionaries.length && !cloud.words.length) await seedNewAccountDefaults();
        const before = await getDictionaries();
        const history = await getTrainingAnswers();
        checkSyncAccount(userId);
        const local = syncLocalRows(before, userId);
        const inserts = planBetaAdditions(local, cloud, previousBaseline, history);
        for (const t of ["dictionaries", "words"]) {
            for (let i = 0; i < inserts[t].length; i += 100) {
                checkSyncAccount(userId);
                const {error} = await supabaseClient.from(t).insert(inserts[t].slice(i,i+100));
                if (error) throw error;
            }
        }
        const verified = await readCloudSnapshot(userId);
        const remaining = planBetaAdditions(local, verified, previousBaseline, history);
        if (remaining.dictionaries.length || remaining.words.length) throw new Error("Не все добавления подтверждены. Повторите обмен.");
        const baseline = syncBaselineFrom(verified);
        // Проверяем, что ранее видимые облачные записи не изменились во время обмена.
        const original = syncBaselineFrom(cloud);
        for (const t of ["dictionaries", "words"]) {
            const actual = new Map(baseline[t].map(r => [r.id,r]));
            if (original[t].some(r => !syncEqual(r,actual.get(r.id)))) throw new Error("Облако изменилось во время обмена. Повторите проверку.");
        }
        checkSyncAccount(userId);
        await commitSyncSnapshot(userId, before, buildLocalFromCloud(verified, before), baseline, previousBaseline);
        await refreshDictionaries();
        const audit = await auditTrainingProgress();
        if (audit.some(r => r.status !== "ok")) {
            throw new Error("Статистика требует проверки. Ответы сохранены локально.");
        }
        // Проверенные функции имеют собственную блокировку syncBusy.
        // Внешняя блокировка интерфейса сохраняется до окончания всего обмена.
        syncBusy = false;
        setSyncMessage("Отправляем историю тренировок...");
        const sent = await uploadTrainingAnswers();
        if (sent.deferred) throw new Error("Часть ответов отложена: " + sent.deferred + ". Локальная история сохранена.");
        setSyncMessage("Получаем общую статистику...");
        const received = await downloadTrainingAnswers();
        if (received.skipped) throw new Error("Часть облачной истории требует проверки: " + received.skipped);
        syncBusy = true;
        checkSyncAccount(userId);
        await updateCloudStatistics(userId);
        localStorage.setItem("lastSync_" + userId, new Date().toISOString());
        updateLastSync();
        setSyncMessage("Синхронизация завершена. Отправлено: " + sent.verifiedNew +
            ". Получено: " + received.downloaded + ". История: " + received.localTotal + " ответов.");
    } catch (error) {
        console.error("Ошибка Beta-синхронизации:", error);
        setSyncMessage("Ошибка: " + error.message, true);
    } finally {
        syncBusy = false;
        if (button) button.disabled = false;
        if (app && !storageSwitching) app.inert = wasInert;
    }
}


// v0.5.2: жизненный цикл записей, явные отметки удаления и неизменяемые ID версий слов.
const LIFECYCLE_KEY = "syncLifecycleV2";
const LIFECYCLE_TABLES = ["dictionaries", "words"];
function lifecycleState(row, table) {
    if (!row) return null;
    return table === "dictionaries"
        ? {id:row.id,name:row.name,deleted:Boolean(row.deleted_at ?? row.deleted)}
        : {id:row.id,dictionary_id:row.dictionary_id,korean:row.korean,russian:row.russian,deleted:Boolean(row.deleted_at ?? row.deleted)};
}
function lifecycleRows(dicts,userId) {
    return {
        dictionaries:dicts.map(d=>({user_id:userId,id:d.id,name:d.name,created_at:d.createdAt,deleted_at:d.deletedAt||null})),
        words:dicts.flatMap(d=>d.words.map(w=>({user_id:userId,id:w.id,dictionary_id:d.id,korean:w.korean,russian:w.russian,deleted_at:w.deletedAt||null,initial_correct:w.correct||0,initial_incorrect:w.incorrect||0,initial_streak:w.streak||0})))
    };
}
function lifecycleBaseline(rows) {
    return Object.fromEntries(LIFECYCLE_TABLES.map(t=>[t,rows[t].map(r=>lifecycleState(r,t)).sort((a,b)=>a.id.localeCompare(b.id))]));
}
function lifecycleSnapshot() {
    return openDatabase().then(db=>new Promise((resolve,reject)=>{
        const tx=db.transaction([STORE_NAME,ANSWERS_STORE,META_STORE],"readonly");
        const d=tx.objectStore(STORE_NAME).getAll(),a=tx.objectStore(ANSWERS_STORE).getAll();
        const m=tx.objectStore(META_STORE), b=m.get(LIFECYCLE_KEY), v=m.get(SYNC_BASELINE_KEY);
        tx.oncomplete=()=>resolve({dicts:d.result,answers:a.result,baseline:b.result,legacy:v.result});
        tx.onabort=tx.onerror=()=>reject(tx.error||new Error("Ошибка чтения данных."));
    }));
}
function lifecycleEventEqual(a,b){return a.word_id===b.word_id&&a.mode===b.mode&&a.is_correct===b.is_correct&&Date.parse(a.answered_at)===Date.parse(b.answered_at);}
function lifecycleValidateEvent(a,w){
    if(!a.id||!a.word_id||!["ko-ru","ru-ko","listening"].includes(a.mode)||typeof a.is_correct!=="boolean"||!Number.isFinite(Date.parse(a.answered_at)))throw new Error("Некорректная запись истории.");
    if(w&&(a.dictionary_id!==w.dictionary_id||a.korean!==w.korean||a.russian!==w.russian))throw new Error("Обнаружена прежняя версия слова с тем же ID: "+w.korean+". История сохранена; требуется проверка.");
}
function lifecycleGroup(events){const result=new Map();for(const a of events){if(!result.has(a.word_id))result.set(a.word_id,[]);result.get(a.word_id).push(a);}return result;}
function lifecycleSameProgress(w,p){return (w.initial_correct||0)===p.correct&&(w.initial_incorrect||0)===p.incorrect&&(w.initial_streak||0)===p.streak;}
// Не считаем отсутствие записи удалением. Только явная отметка deletedAt.
function planLifecycle(local, cloud, previous, history, chooseConflict){
    const plan={dictionaries:[],words:[]}, targets={dictionaries:[],words:[]};
    const groups=lifecycleGroup(history);
    for(const t of LIFECYCLE_TABLES){
        const lm=new Map(local[t].map(r=>[r.id,r])),rm=new Map(cloud[t].map(r=>[r.id,r])),bm=new Map((previous?.[t]||[]).map(r=>[r.id,r]));
        if(lm.size!==local[t].length||rm.size!==cloud[t].length)throw new Error("Повторяющийся ID записи.");
        for(const id of new Set([...lm.keys(),...rm.keys(),...bm.keys()])){
            const l=lm.get(id),r=rm.get(id),b=bm.get(id),ls=lifecycleState(l,t),rs=lifecycleState(r,t);
            if(b&&!r)throw new Error("Ранее синхронизированная запись отсутствует в облаке: "+(b.name||b.korean||id)+". Изменения не отправлены.");
            if(t==="words"&&l&&r){
                if(l.dictionary_id!==r.dictionary_id||l.korean!==r.korean||l.russian!==r.russian)throw new Error("Разные версии слова с одинаковым ID: "+l.korean+". Изменения не отправлены.");
                const events=groups.get(id)||[];for(const a of events)lifecycleValidateEvent(a,r);
                if(!lifecycleSameProgress(l,answerProgress(r,events)))throw new Error("Статистика требует проверки: "+l.korean+". Изменения не отправлены.");
            }
            if(!l){if(r)targets[t].push(rs);continue;}
            if(!r){
                let row={...l};
                if(t==="words"){
                    const events=groups.get(id)||[];for(const a of events)lifecycleValidateEvent(a,l);
                    if(events.length&&!lifecycleSameProgress(l,answerProgress({},events)))throw new Error("Исходная статистика нового слова требует проверки: "+l.korean);
                    if(events.length){row.initial_correct=0;row.initial_incorrect=0;row.initial_streak=0;}
                    row.updated_at=events.length?new Date(Math.min(...events.map(a=>Date.parse(a.answered_at)))).toISOString():new Date().toISOString();
                }
                plan[t].push({type:"insert",row});targets[t].push(ls);continue;
            }
            // Состояние и название сливаются независимо: удаление не стирает правки названия.
            const merged={...rs};
            for(const field of t==="dictionaries"?["name","deleted"]:["deleted"]){
                const lv=ls[field],rv=rs[field],bv=b?.[field]??(field==="deleted"&&b?false:undefined);
                if(lv===rv)merged[field]=lv;
                else if(b&&lv===bv)merged[field]=rv;
                else if(b&&rv===bv)merged[field]=lv;
                else merged[field]=chooseConflict({table:t,id,field,local:lv,remote:rv,label:l.name||l.korean});
            }
            const patch={};
            if(t==="dictionaries"&&merged.name!==rs.name)patch.name=merged.name;
            if(merged.deleted!==rs.deleted)patch.deleted_at=merged.deleted?(l.deleted_at||new Date().toISOString()):null;
            if(Object.keys(patch).length)plan[t].push({type:"update",old:r,patch});
            targets[t].push(merged);
        }
        targets[t].sort((a,b)=>a.id.localeCompare(b.id));
    }
    const parents=new Set(targets.dictionaries.map(d=>d.id));
    if(targets.words.some(w=>!parents.has(w.dictionary_id)))throw new Error("Не найден родительский словарь. Изменения не отправлены.");
    return {plan,targets};
}
function lifecycleChooseConflict(c,automatic){
    if(automatic)throw new Error("Есть конфликт для «"+c.label+"». Откройте настройки и нажмите «Синхронизировать сейчас», чтобы выбрать вариант.");
    const pretty=v=>typeof v==="boolean"?(v?"В корзине":"Активен"):v;
    const choice=prompt("Конфликт синхронизации: «"+c.label+"»\n1 — На этом устройстве: "+pretty(c.local)+"\n2 — В облаке: "+pretty(c.remote)+"\nВведите 1 или 2. Отмена сохраняет оба варианта без обмена.");
    if(choice==="1")return c.local;if(choice==="2")return c.remote;
    throw new Error("Синхронизация отменена. Данные не перезаписаны.");
}
async function applyLifecycleChange(table,change,userId){
    checkSyncAccount(userId);
    if(change.type==="insert"){
        const {error}=await supabaseClient.from(table).insert(change.row);if(error)throw error;return;
    }
    const old=change.old;
    let q=supabaseClient.from(table).update(change.patch).eq("user_id",userId).eq("id",old.id).eq("updated_at",old.updated_at);
    q=old.deleted_at?q.eq("deleted_at",old.deleted_at):q.is("deleted_at",null);
    q=table==="dictionaries"?q.eq("name",old.name):q.eq("dictionary_id",old.dictionary_id).eq("korean",old.korean).eq("russian",old.russian);
    const {data,error}=await q.select("id");if(error)throw error;
    if(data.length!==1)throw new Error("Данные изменились на другом устройстве. Повторите обмен.");
}
function lifecycleBuild(cloud,before,merged){
    const old=new Map(before.map(d=>[d.id,d])),groups=lifecycleGroup(merged),byParent=new Map();
    for(const w of cloud.words){if(!byParent.has(w.dictionary_id))byParent.set(w.dictionary_id,[]);byParent.get(w.dictionary_id).push(w);}
    return cloud.dictionaries.map(d=>{
        const prev=old.get(d.id),rows=byParent.get(d.id)||[],byId=new Map(rows.map(w=>[w.id,w])),prevWords=new Map((prev?.words||[]).map(w=>[w.id,w]));
        const ordered=[...(prev?.words||[]).map(w=>w.id).filter(id=>byId.has(id))],seen=new Set(ordered);
        for(const w of rows)if(!seen.has(w.id))ordered.push(w.id);
        return {...prev,id:d.id,name:d.name,createdAt:d.created_at,updatedAt:d.updated_at,deletedAt:d.deleted_at||null,words:ordered.map(id=>{
            const w=byId.get(id);return {...prevWords.get(id),id,korean:w.korean,russian:w.russian,deletedAt:w.deleted_at||null,...answerProgress(w,groups.get(id)||[])};
        })};
    });
}
async function commitLifecycle(userId,before,after,answers,cloud,confirmedIds){
    const db=await openDatabase();checkSyncAccount(userId);
    const canonical=rows=>JSON.stringify([...rows].sort((a,b)=>a.id.localeCompare(b.id)));
    return new Promise((resolve,reject)=>{
        const tx=db.transaction([STORE_NAME,ANSWERS_STORE,META_STORE],"readwrite");
        const ds=tx.objectStore(STORE_NAME),as=tx.objectStore(ANSWERS_STORE),ms=tx.objectStore(META_STORE);
        const d=ds.getAll(),a=as.getAll(),b=ms.get(LIFECYCLE_KEY),v=ms.get(SYNC_BASELINE_KEY);let ready=0,reason;
        function apply(){if(++ready!==4)return;try{
            checkSyncAccount(userId);
            if(canonical(d.result)!==canonical(before.dicts)||canonical(a.result)!==canonical(before.answers)||!syncEqual(b.result,before.baseline)||!syncEqual(v.result,before.legacy))throw new Error("Локальные данные изменились. Повторите обмен; ответы не потеряны.");
            const ids=new Set(after.map(d=>d.id));if(before.dicts.some(d=>!ids.has(d.id)))throw new Error("Защита: словарь исчез из снимка.");
            for(const d of after)ds.put(d);
            const oldIds=new Set(before.answers.map(a=>a.id));for(const a of answers)if(!oldIds.has(a.id))as.add(a);
            ms.put(lifecycleBaseline(cloud),LIFECYCLE_KEY);ms.put(syncBaselineFrom(cloud),SYNC_BASELINE_KEY);
            ms.put(confirmedIds,"confirmedAnswerIdsV1");
        }catch(e){reason=e;tx.abort();}}
        d.onsuccess=a.onsuccess=b.onsuccess=v.onsuccess=apply;
        tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=()=>reject(reason||tx.error||new Error("Обмен не записан."));
    });
}
async function synchronizeLifecycleNow(automatic=false){
    if(syncBusy||backupBusy||saving||trainingBusy||editorDirty||currentPage==="dictionary-editor"||(currentPage==="flashcards"||currentPage==="free-listening")||(trainingSession&&!trainingSession.finished))return false;
    if(!navigator.onLine){setSyncMessage("Нет интернета. Изменения и ответы остаются на устройстве.");return false;}
    const app=document.querySelector(".app"),button=document.getElementById("sync-now"),wasInert=app?.inert;
    syncBusy=true;if(app)app.inert=true;if(button)button.disabled=true;
    try{
        setSyncMessage("Сравниваем словари и историю...");
        const userId=await requireSyncUser();let before=await lifecycleSnapshot();const cloud=await readCloudSnapshot(userId);
        checkSyncAccount(userId);
        if(!before.baseline&&!before.legacy&&!cloud.dictionaries.length&&!cloud.words.length){await seedNewAccountDefaults();before=await lifecycleSnapshot();}
        const local=lifecycleRows(before.dicts,userId);
        const old=before.baseline||before.legacy;
        const {plan,targets}=planLifecycle(local,cloud,old,before.answers,c=>lifecycleChooseConflict(c,automatic));
        // Validate history before any cloud writes. Orphan history remains locally, without blocking other rows.
        const expectedWords=new Map([...cloud.words,...plan.words.filter(c=>c.type==="insert").map(c=>c.row)].map(w=>[w.id,w]));
        const remoteBefore=await fetchCloudRows("training_answers",userId),remoteMap=new Map(remoteBefore.map(a=>[a.id,a]));
        for(const a of remoteBefore){lifecycleValidateEvent(a);if(!expectedWords.has(a.word_id))throw new Error("В облаке отсутствует слово из истории.");}
        for(const a of before.answers){lifecycleValidateEvent(a,expectedWords.get(a.word_id));if(remoteMap.has(a.id)&&!lifecycleEventEqual(a,remoteMap.get(a.id)))throw new Error("Конфликт записи ответа. История сохранена.");}
        // Parent records are never physically removed; children and old versions keep their foreign keys.
        for(const t of LIFECYCLE_TABLES)for(const c of plan[t])await applyLifecycleChange(t,c,userId);
        const verified=await readCloudSnapshot(userId);
        if(!syncEqual(lifecycleBaseline(verified),targets))throw new Error("Облако изменилось во время обмена. Повторите синхронизацию.");
        const words=new Map(verified.words.map(w=>[w.id,w]));
        const pending=[];let deferred=0;
        for(const a of before.answers){if(remoteMap.has(a.id))continue;if(!words.has(a.word_id)){deferred++;continue;}lifecycleValidateEvent(a,words.get(a.word_id));pending.push({user_id:userId,id:a.id,word_id:a.word_id,mode:a.mode,is_correct:a.is_correct,answered_at:a.answered_at});}
        setSyncMessage("Объединяем историю ответов...");
        for(let i=0;i<pending.length;i+=100){checkSyncAccount(userId);const {error}=await supabaseClient.from("training_answers").upsert(pending.slice(i,i+100),{onConflict:"user_id,id",ignoreDuplicates:true});if(error)throw error;}
        const remote=await fetchCloudRows("training_answers",userId),remoteAfter=new Map(remote.map(a=>[a.id,a]));
        const finalCloud=await readCloudSnapshot(userId);if(!syncEqual(verified,finalCloud))throw new Error("Облако изменилось во время обмена. Повторите синхронизацию.");
        for(const a of pending)if(!remoteAfter.has(a.id)||!lifecycleEventEqual(a,remoteAfter.get(a.id)))throw new Error("Не подтверждён ответ. Повторите обмен.");
        for(const a of remoteBefore)if(!remoteAfter.has(a.id)||!lifecycleEventEqual(a,remoteAfter.get(a.id)))throw new Error("Облачная история изменилась. Повторите обмен.");
        const merged=new Map(before.answers.map(a=>[a.id,a]));let received=0;
        for(const a of remote){lifecycleValidateEvent(a);const w=words.get(a.word_id);if(!w)throw new Error("Не найдено слово из истории.");if(merged.has(a.id)){if(!lifecycleEventEqual(a,merged.get(a.id)))throw new Error("Конфликт ID ответа.");continue;}
            merged.set(a.id,{id:a.id,word_id:a.word_id,dictionary_id:w.dictionary_id,korean:w.korean,russian:w.russian,mode:a.mode,is_correct:a.is_correct,answered_at:new Date(a.answered_at).toISOString()});received++;
        }
        const history=[...merged.values()];
        await commitLifecycle(userId,before,lifecycleBuild(verified,before.dicts,history),history,verified,[...remoteAfter.keys()]);
        await refreshDictionaries();await updateCloudStatistics(userId);
        localStorage.setItem("lastSync_"+userId,new Date().toISOString());updateLastSync();
        setSyncMessage("Синхронизация завершена. Изменений: "+(plan.words.length+plan.dictionaries.length)+". Отправлено ответов: "+pending.length+". Получено: "+received+". История: "+history.length+"."+(deferred?" Не отправлено старых ответов без слова: "+deferred+" (сохранены локально).":""),!!deferred);
        return true;
    }catch(e){console.error("Ошибка синхронизации:",e);setSyncMessage("Ошибка: "+e.message+". Локальные данные сохранены. Повторите обмен после устранения причины.",true);return false;}
    finally{syncBusy=false;if(button)button.disabled=false;if(app&&!storageSwitching)app.inert=wasInert;}
}
// Не вмешиваемся в тренировку или редактирование; при повторном подключении пробуем позже.
let lifecycleAutoTimer;
function scheduleLifecycleSync(){
    clearTimeout(lifecycleAutoTimer);
    lifecycleAutoTimer=setTimeout(async()=>{
        await storageReady;if(!storageUserId||storageSwitching||!navigator.onLine)return;
        if(syncBusy||backupBusy||saving||trainingBusy||editorDirty||currentPage==="dictionary-editor"||(currentPage==="flashcards"||currentPage==="free-listening")||(trainingSession&&!trainingSession.finished)){scheduleLifecycleSync();return;}
        if(document.getElementById("sync-now"))await synchronizeLifecycleNow(true);
    },800);
}
window.addEventListener("online",scheduleLifecycleSync);
