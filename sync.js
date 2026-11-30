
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
