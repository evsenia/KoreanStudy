
// ========================================
// СОСТОЯНИЕ ТРЕНИРОВКИ
// ========================================

let trainingSession = null;
let trainingBusy = false;


// ========================================
// ПЕРЕМЕШИВАНИЕ МАССИВА
// ========================================

function shuffleArray(array) {

    const result = [...array];

    for (let i = result.length - 1; i > 0; i--) {

        const j = Math.floor(
            Math.random() * (i + 1)
        );

        [result[i], result[j]] =
            [result[j], result[i]];
    }

    return result;
}


// ========================================
// НОРМАЛИЗАЦИЯ ОТВЕТА
// ========================================

function normalizeAnswer(value) {

    return value
        .normalize("NFC")
        .trim()
        .replace(/\s+/g, " ")
        .toLowerCase();
}


// ========================================
// НАЗВАНИЯ РЕЖИМОВ
// ========================================

function trainingModeName(mode) {

    const names = {
        "ko-ru": "Корейский → русский",
        "ru-ko": "Русский → корейский",
        "listening": "Аудирование"
    };

    return names[mode] || "";
}


// ========================================
// НАЧАЛО ТРЕНИРОВКИ
// ========================================

function startTraining(mode, retryWords = null, scope = el("training-scope").value) {
    const dictionary = dictionaries.find(d => d.id === el("dictionary-select").value);
    if (!dictionary) { alert("Сначала выберите словарь."); return; }
    startWordTraining({mode, scope, dictionaryId:dictionary.id, retryWords, kind:"normal"});
}

// A difficult word has at least one error and is not yet mastered.
// This uses current counters, including any legacy initial progress.
function isDifficultWord(word) {
    return (word.incorrect || 0) > 0 && (word.streak || 0) < 3;
}
function trainingWordPool(items, dictionaryId = null) {
    return items.filter(d => !d.deletedAt && (dictionaryId === null || d.id === dictionaryId))
        .flatMap(d => d.words.filter(w => !w.deletedAt).map(w => ({...w, dictionaryId:d.id, dictionaryName:d.name})));
}
function startWordTraining({mode, scope, dictionaryId = null, retryWords = null, kind = "normal"}) {
    if (trainingBusy || saving || syncBusy || backupBusy || storageSwitching) return false;
    if (!["ko-ru", "ru-ko", "listening"].includes(mode)) return false;
    const dictionary = dictionaries.find(d => d.id === dictionaryId);
    if (dictionaryId !== null && !dictionary) { alert("Словарь недоступен."); return false; }
    if (mode === "listening" && !speechSupported()) { alert("Этот браузер не поддерживает озвучку."); return false; }
    const answerField = mode === "ru-ko" ? "korean" : "russian";
    const questionField = mode === "ru-ko" ? "russian" : "korean";
    const allWords = trainingWordPool(dictionaries, dictionaryId);
    const uniqueAnswers = new Set(allWords.map(w => normalizeAnswer(w[answerField])));
    const retryIds = retryWords === null ? null : new Set(retryWords);
    const sourceWords = allWords.filter(w => retryIds !== null ? retryIds.has(w.id) : kind === "mistakes" ? isDifficultWord(w) : true);
    if (!sourceWords.length) { alert(kind === "mistakes" ? "Нет сложных слов для повторения." : "Нет слов для тренировки."); return false; }
    if (uniqueAnswers.size < 2) { alert("Для тренировки необходимо минимум два разных варианта ответа."); return false; }
    const previousSession = trainingSession;
    trainingSession = {
        dictionaryId, dictionaryName:dictionary?.name || "Все словари", kind, mode, scope,
        answerField, questionField, allWords,
        words:shuffleArray(sourceWords), index:0, correct:0, incorrect:0,
        mistakes:[], answered:false, finished:false
    };
    trainingSession.words = trainingSession.words.filter(word => generateOptions(word).length > 0);
    if (retryIds === null && scope === "quick") trainingSession.words = trainingSession.words.slice(0,10);
    if (!trainingSession.words.length) {
        trainingSession = previousSession;
        alert("В словаре нет подходящих вопросов для выбранного режима."); return false;
    }
    if (mode === "listening" && !speechSettings.enabled) setSpeechEnabled(true);
    stopSpeech();
    if (dictionary) {
        try { localStorage.setItem("lastDictionary", dictionary.id); } catch (error) { console.warn(error); }
    }
    if (!showPage("quiz")) { trainingSession = previousSession; return false; }
    renderQuestion();
    return true;
}

const MISTAKES_ALL = "all-dictionaries";
function chosenMistakeDictionary() {
    const select = el("mistake-dictionary");
    return !select.value || select.value === MISTAKES_ALL ? null : select.value;
}
function renderMistakeSettings(preferredId) {
    const select = el("mistake-dictionary");
    if (!select) return;
    const value = preferredId === undefined ? select.value : preferredId;
    select.replaceChildren();
    const all = document.createElement("option");
    all.value = MISTAKES_ALL; all.textContent = "Все словари"; select.appendChild(all);
    for (const d of dictionaries) {
        const option = document.createElement("option");
        option.value = d.id; option.textContent = d.name; select.appendChild(option);
    }
    select.value = dictionaries.some(d => d.id === value) ? value : MISTAKES_ALL;
    const listening = el("mistake-mode").querySelector('[value="listening"]');
    listening.disabled = !speechSupported();
    if (listening.disabled && el("mistake-mode").value === "listening") el("mistake-mode").value = "ko-ru";
    updateMistakeSummary();
}
function updateMistakeSummary() {
    const pool = trainingWordPool(dictionaries, chosenMistakeDictionary());
    const mode = el("mistake-mode").value;
    const answerField = mode === "ru-ko" ? "korean" : "russian";
    const questionField = mode === "ru-ko" ? "russian" : "korean";
    const eligible = pool.filter(isDifficultWord);
    const allAnswers = new Set(pool.map(w => normalizeAnswer(w[answerField])));
    // Same question may have multiple accepted translations: don't use them as distractors.
    const byQuestion = new Map();
    for (const w of pool) {
        const question = normalizeAnswer(w[questionField]);
        if (!byQuestion.has(question)) byQuestion.set(question, new Set());
        byQuestion.get(question).add(normalizeAnswer(w[answerField]));
    }
    const usable = eligible.filter(w => byQuestion.get(normalizeAnswer(w[questionField])).size < allAnswers.size).length;
    const size = el("mistake-scope").value === "quick" ? Math.min(10, usable) : usable;
    const text = !eligible.length ? "Нет сложных слов. Здесь появятся слова, в которых вы ошибались." :
        !usable ? "Есть сложные слова, но недостаточно различных вариантов ответа. Выберите все словари." :
        `Сложных слов: ${eligible.length}. В тренировке: ${size}.` + (usable < eligible.length ? ` Без подходящих вариантов ответа: ${eligible.length - usable}.` : "");
    el("mistake-summary").textContent = text;
    el("start-mistakes").disabled = !size;
}
function openMistakes() {
    if (!showPage("mistakes")) return;
    renderMistakeSettings(el("dictionary-select").value);
    el("mistake-scope").value = el("training-scope").value;
    updateMistakeSummary();
}
function startMistakesFromSettings() {
    startWordTraining({mode:el("mistake-mode").value, scope:el("mistake-scope").value, dictionaryId:chosenMistakeDictionary(), kind:"mistakes"});
}


// ========================================
// ФОРМИРОВАНИЕ ВАРИАНТОВ ОТВЕТА
// ========================================

function generateOptions(word) {

    const session = trainingSession;

    const answerField = session.answerField;
    const questionField = session.questionField;

    const correctAnswer = word[answerField];

    const validAnswers = new Set(

        session.allWords

            .filter(item =>
                normalizeAnswer(item[questionField]) ===
                normalizeAnswer(word[questionField])
            )

            .map(item =>
                normalizeAnswer(item[answerField])
            )
    );

    const incorrectAnswers = [];
    const usedAnswers = new Set(validAnswers);

    const shuffled = shuffleArray(
        session.allWords
    );

    for (const item of shuffled) {

        const value = item[answerField];

        const normalized = normalizeAnswer(value);

        if (usedAnswers.has(normalized)) {
            continue;
        }

        usedAnswers.add(normalized);

        incorrectAnswers.push({

            text: value,
            correct: false
        });

        if (incorrectAnswers.length === 3) {
            break;
        }
    }

    if (incorrectAnswers.length === 0) {
        return [];
    }

    return shuffleArray([

        {
            text: correctAnswer,
            correct: true
        },

        ...incorrectAnswers
    ]);
}


// ========================================
// ОЗВУЧКА ТЕКУЩЕГО СЛОВА
// ========================================

function speakCurrentWord() {

    const session = trainingSession;

    if (!session || session.finished) {
        return;
    }

    const word = session.words[session.index];

    if (word) {
        speakKorean(word.korean);
    }
}


// ========================================
// ОТОБРАЖЕНИЕ ВОПРОСА
// ========================================

function renderQuestion() {

    const session = trainingSession;

    if (!session || session.finished) {
        return;
    }

    stopSpeech();

    if (session.index >= session.words.length) {

        finishTraining();
        return;
    }

    const word = session.words[session.index];

    const options = generateOptions(word);

    session.answered = false;
    session.options = options;

    const total = session.words.length;

    const percent = Math.round(
        session.index / total * 100
    );

    const listening =
        session.mode === "listening";

    const reverse =
        session.mode === "ru-ko";

    const questionLanguage =
        reverse ? "ru" : "ko";

    const answerLanguage =
        reverse ? "ko" : "ru";

    el("quiz").innerHTML = `

        <div class="quiz-top">

            <button class="text-button"
                    id="quit-training">
                ← Завершить
            </button>

            <span class="quiz-counter">
                ${session.index + 1} из ${total}
            </span>

        </div>

        <p class="quiz-dictionary">
            ${escapeHTML(session.dictionaryId === null ? word.dictionaryName : session.dictionaryName)}
        </p>

        <p class="training-mode-name">
            ${session.kind === "mistakes" ? "Работа над ошибками · " : ""}${trainingModeName(session.mode)}
        </p>

        <div class="progress-track"
             role="progressbar"
             aria-label="Ход тренировки"
             aria-valuenow="${percent}"
             aria-valuemin="0"
             aria-valuemax="100">

            <div class="progress-fill"
                 style="width:${percent}%">
            </div>

        </div>

        <div class="quiz-score">

            <span class="quiz-correct">
                ✓ ${session.correct}
            </span>

            <span class="quiz-incorrect">
                × ${session.incorrect}
            </span>

        </div>

        <article class="question-card">

            <span class="eyebrow">

                ${listening
                    ? "ПРОСЛУШАЙТЕ СЛОВО"
                    : "ВЫБЕРИТЕ ПРАВИЛЬНЫЙ ПЕРЕВОД"}

            </span>

            <div class="question-word"
                 id="question-word"
                 lang="${questionLanguage}"
                 ${listening ? "hidden" : ""}>

                ${escapeHTML(
                    word[session.questionField]
                )}

            </div>

            <div class="speech-controls"
                 id="quiz-speech-controls"
                 ${reverse ? "hidden" : ""}>

                <button class="speech-button"
                        id="speak-question"
                        type="button"
                        aria-label="Прослушать корейское слово">

                    <svg viewBox="0 0 24 24"
                         width="28"
                         height="28"
                         fill="none"
                         stroke="currentColor"
                         stroke-width="1.8"
                         stroke-linecap="round"
                         stroke-linejoin="round"
                         aria-hidden="true">

                        <path d="M11 5 6 9H3v6h3l5 4V5Z"/>
                        <path d="M15 9a4 4 0 0 1 0 6"/>
                        <path d="M18 6a8 8 0 0 1 0 12"/>

                    </svg>

                </button>

                <span class="speech-caption">
                    Прослушать
                </span>

                <p id="quiz-speech-message"
                   role="status">
                </p>

            </div>

        </article>

        <div class="answer-list">

            ${options.map((option, index) => `

                <button class="answer-button"
                        data-answer="${index}"
                        lang="${answerLanguage}">

                    <span>
                        ${escapeHTML(option.text)}
                    </span>

                    <span class="answer-mark"></span>

                </button>

            `).join("")}

        </div>

        <div id="answer-feedback"
             class="answer-feedback"
             role="status">
        </div>

        <button class="primary-button"
                id="next-question"
                disabled>

            ${session.index === total - 1
                ? "Посмотреть результаты"
                : "Далее"}

        </button>
    `;

    document.querySelectorAll(
        "#quiz [data-answer]"
    ).forEach(button => {

        button.onclick = function () {

            checkAnswer(
                Number(this.dataset.answer)
            );
        };
    });

    mountStudySound(el("quiz").querySelector(".quiz-top"), listening);
    el("next-question").onclick =
        nextQuestion;

    el("quit-training").onclick =
        quitTraining;

    el("speak-question").onclick =
        speakCurrentWord;

    el("speak-question").disabled =
        !speechSupported();

    // Автоматическая озвучка.
    // В аудировании слово произносится
    // независимо от настройки autoSpeak.

    if (
        listening ||
        (
            session.mode === "ko-ru" &&
            speechSettings.autoSpeak
        )
    ) {

        speakCurrentWord();
    }
}


// ========================================
// ПРОВЕРКА ОТВЕТА
// ========================================

async function checkAnswer(selectedIndex) {

    const session = trainingSession;

    if (
        !session ||
        session.answered ||
        session.finished ||
        trainingBusy
    ) {
        return;
    }

    const selected = session.options[selectedIndex];

    if (!selected) {
        return;
    }

    session.answered = true;
    trainingBusy = true;

    const word = session.words[session.index];

    const buttons = document.querySelectorAll(
        "#quiz [data-answer]"
    );

    buttons.forEach(button => {
        button.disabled = true;
    });

    // Озвучиваем правильное корейское слово
    // в обратном режиме непосредственно
    // после действия пользователя.

    if (
        session.mode === "ru-ko" &&
        speechSettings.autoSpeak
    ) {

        speakCurrentWord();
    }

    try {

        await recordTrainingAnswer(
            word.dictionaryId || session.dictionaryId,
            word,
            session.mode,
            selected.correct
        );

    } catch (error) {

        session.answered = false;
        trainingBusy = false;

        buttons.forEach(button => {
            button.disabled = false;
        });

        alert(
            "Не удалось сохранить ответ: " +
            error.message
        );

        return;
    }

    // Обновляем счётчики.

    if (selected.correct) {

        session.correct++;

    } else {

        session.incorrect++;

        session.mistakes.push({

            id: word.id,
            korean: word.korean,
            russian: word.russian,

            question:
                word[session.questionField],

            selectedAnswer: selected.text,

            correctAnswer:
                word[session.answerField]
        });
    }

    // Подсвечиваем ответы.

    buttons.forEach((button, index) => {

        const option = session.options[index];

        const mark = button.querySelector(
            ".answer-mark"
        );

        if (option.correct) {

            button.classList.add("correct");
            mark.textContent = "✓";

        } else if (index === selectedIndex) {

            button.classList.add("incorrect");
            mark.textContent = "×";
        }
    });

    const feedback = el("answer-feedback");

    if (selected.correct) {

        feedback.className =
            "answer-feedback success";

        feedback.textContent =
            "정답! Правильно!";

    } else {

        feedback.className =
            "answer-feedback error";

        feedback.textContent =
            "Правильный ответ: " +
            word[session.answerField];
    }

    // После ответа в аудировании
    // показываем написание корейского слова.

    if (session.mode === "listening") {

        el("question-word").hidden = false;

        feedback.textContent +=
            " · " + word.korean +
            " — " + word.russian;
    }

    // В обратном режиме после ответа
    // становится доступна кнопка озвучки.

    if (session.mode === "ru-ko") {

        el("quiz-speech-controls").hidden = false;
    }

    document.querySelector(
        "#quiz .quiz-correct"
    ).textContent = "✓ " + session.correct;

    document.querySelector(
        "#quiz .quiz-incorrect"
    ).textContent = "× " + session.incorrect;

    try {

        await refreshDictionaries();

    } catch (error) {

        console.error(
            "Ошибка обновления интерфейса:",
            error
        );
    }

    trainingBusy = false;

    el("next-question").disabled = false;
}


// ========================================
// СЛЕДУЮЩИЙ ВОПРОС
// ========================================

function nextQuestion() {

    const session = trainingSession;

    if (
        !session ||
        !session.answered ||
        trainingBusy
    ) {
        return;
    }

    stopSpeech();

    session.index++;

    if (session.index >= session.words.length) {

        finishTraining();

    } else {

        renderQuestion();
    }

    window.scrollTo(0, 0);
}


// ========================================
// ЗАВЕРШЕНИЕ ТРЕНИРОВКИ
// ========================================

function finishTraining(early = false) {

    const session = trainingSession;

    if (!session || session.finished) {
        return;
    }

    stopSpeech();

    session.finished = true;

    const total =
        session.correct + session.incorrect;

    const accuracy = total > 0

        ? Math.round(
            session.correct / total * 100
        )

        : 0;

    let message;

    if (total === 0) {

        message = "Нет отвеченных вопросов.";

    } else if (accuracy === 100) {

        message = "완벽해요! Превосходно!";

    } else if (accuracy >= 80) {

        message = "잘했어요! Отличная работа!";

    } else if (accuracy >= 50) {

        message = "Хороший результат!";

    } else {

        message = "Продолжайте практиковаться.";
    }

    el("quiz").innerHTML = `

        <article class="result-card">

            <span class="eyebrow">
                РЕЗУЛЬТАТЫ
            </span>

            <p>
                ${session.kind === "mistakes" ? "Работа над ошибками · " : ""}${trainingModeName(session.mode)}
            </p>

            <div class="result-symbol">
                ${total === 0 ? "—" :
                    accuracy === 100 ? "★" : "✓"}
            </div>

            <h1>

                ${early
                    ? "Тренировка остановлена"
                    : "Тренировка завершена"}

            </h1>

            <p>${escapeHTML(message)}</p>

            <div class="result-percent">
                ${total > 0 ? accuracy + "%" : "—"}
            </div>

            <p>Правильных ответов</p>

            <div class="result-details">

                <div>

                    <strong class="quiz-correct">
                        ${session.correct}
                    </strong>

                    <span>Правильно</span>

                </div>

                <div>

                    <strong class="quiz-incorrect">
                        ${session.incorrect}
                    </strong>

                    <span>Ошибки</span>

                </div>

                <div>

                    <strong>
                        ${total}
                    </strong>

                    <span>Ответов</span>

                </div>

            </div>

        </article>

        ${session.mistakes.length > 0 ? `

            <article class="content-card">

                <h2>Работа над ошибками</h2>

                ${session.mistakes.map(
                    (mistake, index) => `

                    <div class="mistake-row">

                        <div class="mistake-heading">

                            <strong lang="ko">

                                ${escapeHTML(
                                    mistake.korean
                                )}

                            </strong>

                            <button
                                class="mistake-speech-button"
                                data-speak-mistake="${index}"
                                aria-label="Прослушать слово">

                                🔊

                            </button>

                        </div>

                        <p>

                            ${escapeHTML(
                                mistake.russian
                            )}

                        </p>

                        <p class="mistake-answer">

                            Ваш ответ:

                            ${escapeHTML(
                                mistake.selectedAnswer
                            )}

                        </p>

                        <p class="correct-answer">

                            Правильный ответ:

                            ${escapeHTML(
                                mistake.correctAnswer
                            )}

                        </p>

                    </div>

                `).join("")}

            </article>

            <button class="primary-button"
                    id="retry-mistakes">

                Повторить ошибки

            </button>

        ` : ""}

        <button class="secondary-button"
                id="repeat-training">

            Повторить тренировку

        </button>

        <button class="secondary-button"
                id="return-training">

            К выбору тренировок

        </button>

        <p id="quiz-speech-message"
           role="status">
        </p>
    `;

    // Озвучка слов, в которых были ошибки.

    document.querySelectorAll(
        "[data-speak-mistake]"
    ).forEach(button => {

        button.disabled = !speechSupported();

        button.onclick = function () {

            const index = Number(
                this.dataset.speakMistake
            );

            const mistake =
                session.mistakes[index];

            if (mistake) {

                speakKorean(mistake.korean);
            }
        };
    });

    const retryButton = el("retry-mistakes");

    if (retryButton) {

        retryButton.onclick = function () {

            restartTraining(true);
        };
    }

    el("repeat-training").onclick = function () {

        restartTraining(false);
    };

    el("return-training").onclick = function () {

        stopSpeech();

        const id = session.dictionaryId;

        trainingSession = null;

        if (session.kind === "mistakes") showPage("mistakes");
        else selectTrainingDictionary(id);
    };

    window.scrollTo(0, 0);
}


// ========================================
// ПОВТОРНАЯ ТРЕНИРОВКА
// ========================================

function restartTraining(onlyMistakes) {

    const session = trainingSession;

    if (!session) {
        return;
    }

    stopSpeech();

    const mode = session.mode;

    const ids = onlyMistakes

        ? session.mistakes.map(
            mistake => mistake.id
        )

        : null;

    if (session.kind === "mistakes") {
        startWordTraining({mode, scope:session.scope, dictionaryId:session.dictionaryId, retryWords:ids, kind:"mistakes"});
    } else {
        el("dictionary-select").value = session.dictionaryId;
        startTraining(mode, ids, session.scope);
    }
}


// ========================================
// ДОСРОЧНОЕ ЗАВЕРШЕНИЕ
// ========================================

function quitTraining() {

    if (trainingBusy) {
        return;
    }

    if (
        confirm(
            "Завершить текущую тренировку?\n" +
            "Полученные результаты сохранятся."
        )
    ) {

        stopSpeech();

        finishTraining(true);
    }
}


// ========================================
// ИНИЦИАЛИЗАЦИЯ МОДУЛЯ
// ========================================

document.addEventListener(
    "DOMContentLoaded",

    function () {

        const quiz = document.createElement(
            "section"
        );

        quiz.id = "quiz";
        quiz.className = "page";

        document.querySelector(".main")
            .appendChild(quiz);

        // Подключаем три режима обучения.

        const modeButtons =
            document.querySelectorAll(
                "#training .mode-card"
            );

        const modes = [

            "ko-ru",
            "ru-ko",
            "listening"
        ];

        modes.forEach((mode, index) => {

            const button = modeButtons[index];

            if (!button) {
                return;
            }

            button.disabled =

                mode === "listening" &&
                !speechSupported();

            button.onclick = function () {

                startTraining(mode);
            };
        });

        el("mistakes-mode").disabled = false;
        el("mistakes-mode").onclick = openMistakes;
        for (const id of ["mistake-dictionary", "mistake-mode", "mistake-scope"]) el(id).onchange = updateMistakeSummary;
        el("start-mistakes").onclick = startMistakesFromSettings;

        const hint = document.querySelector(
            "#training .hint"
        );

        if (hint) {

            hint.textContent =

                "Доступны перевод в обоих " +
                "направлениях, аудирование, карточки, работа над ошибками и грамматика.";
        }

        // Останавливаем звук при переходах
        // и контролируем выход из тренировки.

        document.addEventListener(

            "click",

            function (event) {

                const button = event.target.closest(
                    "[data-page]"
                );

                if (!button) {
                    return;
                }

                if (currentPage !== "quiz") {

                    stopSpeech();
                    return;
                }

                if (trainingBusy) {

                    event.preventDefault();
                    event.stopImmediatePropagation();

                    return;
                }

                if (
                    trainingSession &&
                    !trainingSession.finished
                ) {

                    const approved = confirm(

                        "Прервать тренировку?\n" +

                        "Уже полученные результаты " +
                        "будут сохранены."
                    );

                    if (!approved) {

                        event.preventDefault();

                        event.stopImmediatePropagation();

                        return;
                    }
                }

                stopSpeech();

                trainingSession = null;

            },

            true
        );

        window.addEventListener(
            "pagehide",
            stopSpeech
        );

        console.log(
            "Модуль тренировок v0.4 подключён"
        );
    }
);
