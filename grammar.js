// Introductory grammar: independent exercises, no writes to the vocabulary history.
const GRAMMAR_LESSONS = [
    {
        id:"topic", title:"Тема предложения: 은 / 는", icon:"은", rule:"Частицы 은 и 는 выделяют тему, о которой мы говорим, или противопоставляют её другой теме. После согласного пишется 은, после гласного — 는. Это не просто замена подлежащего: выбор темы зависит от контекста.",
        examples:[["저는 학생이에요.","Я студент(ка)."],["책은 재미있어요.","Что касается книги, она интересная."]],
        questions:[
            ["저 ___ 학생이에요.","Выберите форму частицы темы после 저 (я).",["은","는"],"는","저 оканчивается на гласный, поэтому 저는."],
            ["책 ___ 재미있어요.","Выберите форму частицы темы после 책 (книга).",["은","는"],"은","В 책 есть конечный согласный ㄱ, поэтому 책은."],
            ["친구 ___ 한국 사람이에요.","Выберите форму частицы темы после 친구 (друг).",["은","는"],"는","친구 заканчивается на гласный, поэтому 친구는."],
            ["오늘 ___ 바빠요.","Выберите форму частицы темы после 오늘 (сегодня).",["은","는"],"은","오늘 заканчивается на согласный ㄹ, поэтому 오늘은."]
        ]
    },
    {
        id:"subject", title:"Подлежащее: 이 / 가", icon:"가", rule:"이 и 가 обозначают подлежащее. Часто они выделяют того, кто выполняет действие, или то, о чём сообщается новая информация. После согласного пишется 이, после гласного — 가.",
        examples:[["고양이가 자요.","Кошка спит."],["물이 차가워요.","Вода холодная."]],
        questions:[
            ["고양이 ___ 자요.","Выберите форму частицы подлежащего после 고양이 (кошка).",["이","가"],"가","고양이 оканчивается на гласный: 고양이가."],
            ["물 ___ 차가워요.","Выберите форму частицы подлежащего после 물 (вода).",["이","가"],"이","물 оканчивается на согласный ㄹ: 물이."],
            ["비 ___ 와요.","Выберите форму частицы подлежащего после 비 (дождь).",["이","가"],"가","비 оканчивается на гласный: 비가 와요 — идёт дождь."],
            ["꽃 ___ 예뻐요.","Выберите форму частицы подлежащего после 꽃 (цветок).",["이","가"],"이","꽃 оканчивается на согласный ㅊ: 꽃이."]
        ]
    },
    {
        id:"object", title:"Дополнение: 을 / 를", icon:"를", rule:"을 и 를 обозначают прямое дополнение: объект действия. После согласного пишется 을, после гласного — 를. Например, что читаем, пьём или покупаем?", 
        examples:[["책을 읽어요.","Читаю книгу."],["커피를 마셔요.","Пью кофе."]],
        questions:[
            ["책 ___ 읽어요.","Я читаю книгу. Выберите частицу дополнения.",["을","를"],"을","책 заканчивается на согласный ㄱ: 책을."],
            ["커피 ___ 마셔요.","Я пью кофе. Выберите частицу дополнения.",["을","를"],"를","커피 заканчивается на гласный: 커피를."],
            ["밥 ___ 먹어요.","Я ем рис. Выберите частицу дополнения.",["을","를"],"을","밥 заканчивается на согласный ㅂ: 밥을."],
            ["영화 ___ 봐요.","Я смотрю фильм. Выберите частицу дополнения.",["을","를"],"를","영화 заканчивается на гласный: 영화를."]
        ]
    },
    {
        id:"place", title:"Место и направление: 에 / 에서", icon:"에", rule:"에 обозначает направление движения, место нахождения с 있다/없다, а также время. 에서 часто обозначает место, где происходит действие. Сравните: идти в школу и заниматься в школе.",
        examples:[["학교에 가요.","Иду в школу."],["학교에서 공부해요.","Учусь в школе."]],
        questions:[
            ["학교 ___ 가요.","Я иду в школу. Выберите частицу направления.",["에","에서"],"에","학교에 가요: 에 обозначает пункт назначения."],
            ["도서관 ___ 공부해요.","Я занимаюсь в библиотеке. Выберите частицу места действия.",["에","에서"],"에서","도서관에서 공부해요: действие происходит в библиотеке."],
            ["집 ___ 있어요.","Я нахожусь дома. Выберите частицу места нахождения.",["에","에서"],"에","집에 있어요: с 있다 употребляем 에 для места нахождения."],
            ["식당 ___ 밥을 먹어요.","Я ем в ресторане. Выберите частицу места действия.",["에","에서"],"에서","식당에서 밥을 먹어요: 에서 обозначает место действия."]
        ]
    }
];
let grammarSession = null;
function grammarMenu() {
    grammarSession = null;
    el("grammar-content").innerHTML = `<div class="grammar-lessons">${GRAMMAR_LESSONS.map(lesson => `<button type="button" class="grammar-lesson" data-grammar-lesson="${lesson.id}"><span class="mode-icon" lang="ko">${lesson.icon}</span><span><strong>${escapeHTML(lesson.title)}</strong><small>Правило · ${lesson.questions.length} упражнения</small></span><span class="chevron">›</span></button>`).join("")}</div><p class="hint">Стартовые уроки. Результаты грамматических упражнений пока отображаются отдельно в рамках занятия.</p>`;
}
function showGrammarLesson(id) {
    const lesson = GRAMMAR_LESSONS.find(item => item.id === id); if (!lesson) return;
    grammarSession = null;
    el("grammar-content").innerHTML = `<button type="button" class="text-button" data-grammar-menu>← Все темы</button><article class="content-card grammar-rule"><h2>${escapeHTML(lesson.title)}</h2><p>${escapeHTML(lesson.rule)}</p><div class="grammar-examples">${lesson.examples.map(([ko,ru])=>`<div><strong lang="ko">${escapeHTML(ko)}</strong><p>${escapeHTML(ru)}</p></div>`).join("")}</div><button type="button" class="primary-button" data-grammar-start="${lesson.id}">Упражнения (${lesson.questions.length})</button></article>`;
}
function startGrammarLesson(id) {
    const lesson = GRAMMAR_LESSONS.find(item => item.id === id); if (!lesson) return;
    grammarSession = {lesson, questions:shuffleArray(lesson.questions), index:0, correct:0, answered:false};
    renderGrammarQuestion();
}
function renderGrammarQuestion() {
    const s = grammarSession; if (!s) return;
    if (s.index >= s.questions.length) {
        el("grammar-content").innerHTML = `<article class="result-card"><h2>Урок завершён</h2><p>${escapeHTML(s.lesson.title)}</p><div class="result-percent">${s.correct} / ${s.questions.length}</div><p>Правильных ответов</p></article><button type="button" class="primary-button" data-grammar-start="${s.lesson.id}">Повторить упражнения</button><button type="button" class="secondary-button" data-grammar-menu>К списку тем</button>`;
        return;
    }
    const [sentence, hint, options] = s.questions[s.index];
    s.answered = false; s.options = shuffleArray(options);
    el("grammar-content").innerHTML = `<div class="quiz-top"><button class="text-button" type="button" data-grammar-lesson="${s.lesson.id}">← К правилу</button><span class="quiz-counter">${s.index+1} из ${s.questions.length}</span></div><div class="progress-track"><div class="progress-fill" style="width:${100*s.index/s.questions.length}%"></div></div><article class="question-card grammar-question"><p>${escapeHTML(hint)}</p><div class="question-word" lang="ko">${escapeHTML(sentence)}</div></article><div class="answer-list">${s.options.map((text,i)=>`<button class="answer-button" type="button" data-grammar-answer="${i}" lang="ko"><span>${escapeHTML(text)}</span><span class="answer-mark"></span></button>`).join("")}</div><p id="grammar-feedback" class="answer-feedback" role="status"></p><button class="primary-button" type="button" id="grammar-next" disabled data-grammar-next>${s.index+1===s.questions.length?"Результаты":"Далее"}</button>`;
}
function checkGrammarAnswer(index) {
    const s = grammarSession; if (!s || s.answered || !s.options[index]) return;
    const [, , , correct, explanation] = s.questions[s.index];
    s.answered = true;
    const success = s.options[index] === correct;
    if (success) s.correct++;
    el("grammar-content").querySelectorAll("[data-grammar-answer]").forEach((button,i)=>{
        button.disabled = true;
        if (s.options[i] === correct) {button.classList.add("correct");button.querySelector(".answer-mark").textContent="✓";}
        else if (i===index) {button.classList.add("incorrect");button.querySelector(".answer-mark").textContent="×";}
    });
    const feedback = el("grammar-feedback");
    feedback.classList.add(success?"success":"error");
    feedback.textContent = (success?"Правильно! ":`Правильный ответ: ${correct}. `) + explanation;
    el("grammar-next").disabled = false;
}
document.addEventListener("DOMContentLoaded",()=>{
    grammarMenu();
    el("grammar-content").addEventListener("click",event=>{
        const button=event.target.closest("button"); if (!button || button.disabled) return;
        if (button.hasAttribute("data-grammar-menu")) grammarMenu();
        else if (button.dataset.grammarLesson) showGrammarLesson(button.dataset.grammarLesson);
        else if (button.dataset.grammarStart) startGrammarLesson(button.dataset.grammarStart);
        else if (button.hasAttribute("data-grammar-answer")) checkGrammarAnswer(Number(button.dataset.grammarAnswer));
        else if (button.hasAttribute("data-grammar-next") && grammarSession?.answered) {grammarSession.index++;renderGrammarQuestion();window.scrollTo(0,0);}
    });
});
