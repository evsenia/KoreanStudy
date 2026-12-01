
// ========================================
// НАСТРОЙКИ ОЗВУЧКИ
// ========================================

const SPEECH_SETTINGS_KEY = "koreanStudySpeech";

let koreanVoices = [];
let activeUtterance = null;

let speechSettings = {
    voiceURI: "",
    rate: 0.9,
    autoSpeak: true,
    enabled: true,
    source: "system"
};


// ========================================
// ПРОВЕРКА ПОДДЕРЖКИ ОЗВУЧКИ
// ========================================

function speechSupported() {

    return (
        "speechSynthesis" in window &&
        "SpeechSynthesisUtterance" in window
    );
}


// ========================================
// ЗАГРУЗКА НАСТРОЕК
// ========================================

function loadSpeechSettings() {

    try {

        const saved = JSON.parse(
            localStorage.getItem(SPEECH_SETTINGS_KEY)
        );

        if (saved) {

            speechSettings = {
                ...speechSettings,
                ...saved
            };
        }

    } catch (error) {

        console.warn(error);
    }
}


// ========================================
// СОХРАНЕНИЕ НАСТРОЕК
// ========================================

function saveSpeechSettings() {

    try {

        localStorage.setItem(
            SPEECH_SETTINGS_KEY,
            JSON.stringify(speechSettings)
        );

    } catch (error) {

        console.warn(error);
    }
}


// ========================================
// ПОЛУЧЕНИЕ КОРЕЙСКИХ ГОЛОСОВ
// ========================================

function loadKoreanVoices() {

    if (!speechSupported()) {
        return;
    }

    koreanVoices = speechSynthesis
        .getVoices()
        .filter(voice =>
            /^ko(?:[-_]|$)/i.test(voice.lang)
        );

    renderVoiceOptions();
}


// ========================================
// ВЫБОР ГОЛОСА
// ========================================

function getKoreanVoice() {

    const selected = koreanVoices.find(
        voice =>
            voice.voiceURI === speechSettings.voiceURI
    );

    if (selected) {
        return selected;
    }

    // При автоматическом выборе
    // предпочтение отдаём качественным голосам.

    return koreanVoices.find(voice =>
        /premium|enhanced|natural/i.test(voice.name)
    ) || koreanVoices.find(
        voice => voice.localService
    ) || koreanVoices[0] || null;
}


// ========================================
// СООБЩЕНИЯ ОБ ОЗВУЧКЕ
// ========================================

function speechMessage(message) {

    const settingsMessage =
        document.getElementById("speech-message");

    const quizMessage =
        document.getElementById("quiz-speech-message");

    if (settingsMessage) {
        settingsMessage.textContent = message;
    }

    if (quizMessage) {
        quizMessage.textContent = message;
    }
}


// ========================================
// ОСТАНОВКА ОЗВУЧКИ
// ========================================

function stopSpeech() {
    audioGeneration++;
    if (activeAudio) {activeAudio.pause(); activeAudio = null;}

    if (speechSupported()) {

        speechSynthesis.cancel();

        activeUtterance = null;
    }
}


// ========================================
// ПРОИЗНОШЕНИЕ КОРЕЙСКОГО СЛОВА
// ========================================

function speakSystemKorean(text) {

    if (!speechSupported()) {

        speechMessage(
            "Браузер не поддерживает озвучку."
        );

        return false;
    }

    if (!text || !text.trim()) {
        return false;
    }

    stopSpeech();

    const voice = getKoreanVoice();

    const utterance =
        new SpeechSynthesisUtterance(text);

    utterance.lang = "ko-KR";

    utterance.rate = Math.min(
        1.5,
        Math.max(0.5, Number(speechSettings.rate) || 0.9)
    );

    utterance.pitch = 1;
    utterance.volume = 1;

    if (voice) {

        utterance.voice = voice;
        utterance.lang = voice.lang;
    }

    activeUtterance = utterance;

    speechMessage("");

    utterance.onstart = function () {

        if (activeUtterance === utterance) {

            speechMessage("Воспроизведение...");
        }
    };

    utterance.onend = function () {

        if (activeUtterance === utterance) {

            activeUtterance = null;
            speechMessage("");
        }
    };

    utterance.onerror = function (event) {

        if (activeUtterance !== utterance) {
            return;
        }

        activeUtterance = null;

        if (
            event.error === "canceled" ||
            event.error === "interrupted"
        ) {
            return;
        }

        speechMessage(
            "Не удалось воспроизвести слово. " +
            "Проверьте настройки голоса " +
            "или нажмите кнопку повторно."
        );

        console.warn("Speech error:", event.error);
    };

    try {

        speechSynthesis.speak(utterance);

        return true;

    } catch (error) {

        speechMessage("Ошибка воспроизведения.");

        return false;
    }
}


// ========================================
// СПИСОК ГОЛОСОВ В НАСТРОЙКАХ
// ========================================

function renderVoiceOptions() {

    const select =
        document.getElementById("voice-select");

    if (!select) {
        return;
    }

    select.innerHTML = "";

    const autoOption =
        document.createElement("option");

    autoOption.value = "";
    autoOption.textContent = "Автоматический выбор";

    select.appendChild(autoOption);

    koreanVoices.forEach(voice => {

        const option =
            document.createElement("option");

        option.value = voice.voiceURI;

        option.textContent =
            voice.name +
            (voice.localService ? " (локальный)" : "");

        select.appendChild(option);
    });

    select.value =
        speechSettings.voiceURI;

    if (select.selectedIndex === -1) {
        select.value = "";
    }

    select.disabled = koreanVoices.length === 0;

    speechMessage(
        koreanVoices.length
            ? "Доступно корейских голосов: " +
              koreanVoices.length
            : "Корейские голоса пока не обнаружены."
    );
}


// ========================================
// СОЗДАНИЕ НАСТРОЕК ОЗВУЧКИ
// ========================================

function initSpeechSettings() {

    loadSpeechSettings();

    const voiceSelect =
        document.getElementById("voice-select");

    const speedInput =
        document.getElementById("speech-speed");

    if (!voiceSelect || !speedInput) {
        return;
    }

    const card = voiceSelect.closest(".content-card");

    if (!card) {
        return;
    }

    const extraSettings =
        document.createElement("div");

    extraSettings.innerHTML = `

        <label class="speech-checkbox"><input type="checkbox" id="speech-enabled"> Звук включён</label>
        <label for="speech-source">Источник озвучки</label>
        <select id="speech-source"><option value="system">Системный голос</option><option value="female">Встроенный женский</option><option value="male">Встроенный мужской</option><option value="random">Встроенные голоса случайно</option></select>
        <p class="hint" id="audio-library-status"></p>
        <div class="speech-speed-info">

            Скорость:
            <strong id="speech-speed-value"></strong>

        </div>

        <label class="speech-checkbox">

            <input type="checkbox"
                   id="auto-speech">

            Автоматическая озвучка

        </label>

        <button class="secondary-button"
                id="test-voice">

            🔊 Проверить произношение

        </button>

        <p id="speech-message"
           class="hint"
           role="status">
        </p>
    `;

    card.appendChild(extraSettings);
    const enabled = document.getElementById("speech-enabled");
    enabled.checked = speechSettings.enabled;
    enabled.onchange = () => setSpeechEnabled(enabled.checked);
    const source = document.getElementById("speech-source");
    source.value = speechSettings.source;
    const audioStatus = document.getElementById("audio-library-status");
    const updateAudioStatus = () => {
        const n = Object.keys(KOREAN_AUDIO).length;
        audioStatus.textContent = n
            ? "Слов в библиотеке MP3: " + n + ". При отсутствии записи используется системный голос."
            : "Библиотека MP3 пуста. Доступен только системный голос.";
        for (const option of source.options) option.disabled = option.value !== "system" && !n;
    };
    if (!Object.keys(KOREAN_AUDIO).length) {
        speechSettings.source = "system";
        source.value = "system";
        saveSpeechSettings();
    }
    source.onchange = () => {speechSettings.source=source.value;stopSpeech();saveSpeechSettings();updateAudioStatus();};
    updateAudioStatus();

    const autoSpeech =
        document.getElementById("auto-speech");

    const testButton =
        document.getElementById("test-voice");

    const speedValue =
        document.getElementById("speech-speed-value");

    speedInput.value = speechSettings.rate;

    speedValue.textContent =
        Number(speedInput.value).toFixed(1) + "×";

    autoSpeech.checked =
        speechSettings.autoSpeak;

    if (!speechSupported()) {

        testButton.disabled = true;
        autoSpeech.disabled = true;

        speechMessage(
            "Озвучка недоступна в этом браузере."
        );

        return;
    }

    speedInput.disabled = false;

    voiceSelect.onchange = function () {

        speechSettings.voiceURI = this.value;

        saveSpeechSettings();
    };

    speedInput.oninput = function () {

        speechSettings.rate = Number(this.value);

        speedValue.textContent =
            Number(this.value).toFixed(1) + "×";

        saveSpeechSettings();
    };

    autoSpeech.onchange = function () {

        speechSettings.autoSpeak = this.checked;

        saveSpeechSettings();
    };

    testButton.onclick = function () {

        loadKoreanVoices();

        const voice = speechSettings.source;
        const sample = Object.keys(KOREAN_AUDIO).find(key => voice === "random"
            ? KOREAN_AUDIO[key].female || KOREAN_AUDIO[key].male
            : KOREAN_AUDIO[key][voice]);
        speakKorean(voice !== "system" && sample ? sample : "안녕하세요. 하나, 둘, 셋.");
    };

    loadKoreanVoices();

    speechSynthesis.addEventListener(
        "voiceschanged",
        loadKoreanVoices
    );
}


// ========================================
// ИНИЦИАЛИЗАЦИЯ
// ========================================

document.addEventListener(
    "DOMContentLoaded",
    initSpeechSettings
);

let activeAudio = null;
let audioGeneration = 0;
const KOREAN_AUDIO = typeof KOREAN_AUDIO_INDEX === "undefined" ? {} : KOREAN_AUDIO_INDEX;
function setSpeechEnabled(value){
    speechSettings.enabled=Boolean(value);
    if(!value)stopSpeech();
    saveSpeechSettings();
    const e=document.getElementById("speech-enabled");if(e)e.checked=speechSettings.enabled;
}
function speakKorean(text){
    if(!speechSettings.enabled)return false;
    if(typeof text!=="string"||!text.trim())return false;
    const entry=KOREAN_AUDIO[text.trim().normalize("NFC")];
    const source=speechSettings.source;
    const available = ["female", "male"].filter(v => entry?.[v]);
    const voice=source==="random" ? available[Math.floor(Math.random()*available.length)] : source;
    const file=entry && Object.hasOwn(entry,voice) ? entry[voice] : null;
    if(source==="system"||!file)return speakSystemKorean(text);
    stopSpeech();const token=audioGeneration;
    const audio=new Audio(file);activeAudio=audio;
    audio.playbackRate=Math.min(1.5,Math.max(0.5,Number(speechSettings.rate)||0.9));
    let failed=false;
    const fallback=()=>{if(failed||token!==audioGeneration||!speechSettings.enabled)return;failed=true;speakSystemKorean(text);};
    audio.onerror=fallback;audio.onended=()=>{if(activeAudio===audio)activeAudio=null;};
    audio.play().catch(fallback);return true;
}
function mountStudySound(parent, required=false){
    const controls=document.createElement("div");controls.className="study-sound";
    const button=document.createElement("button");button.type="button";
    const refresh=()=>{button.textContent=speechSettings.enabled?"🔊 Звук":"🔇 Без звука";button.setAttribute("aria-pressed",String(speechSettings.enabled));};
    refresh();button.disabled=required;button.title=required?"Для аудирования нужен звук":"Включить или отключить звук";
    button.onclick=()=>{setSpeechEnabled(!speechSettings.enabled);refresh();};
    const select=document.createElement("select");select.setAttribute("aria-label","Скорость озвучки");
    for(let i=5;i<=15;i++){const opt=document.createElement("option");opt.value=(i/10).toFixed(1);opt.textContent=opt.value+"×";select.append(opt);}
    select.value=Number(speechSettings.rate).toFixed(1);
    select.onchange=()=>{speechSettings.rate=Number(select.value);if(activeAudio)activeAudio.playbackRate=speechSettings.rate;saveSpeechSettings();const input=document.getElementById("speech-speed");if(input)input.value=select.value;const label=document.getElementById("speech-speed-value");if(label)label.textContent=select.value+"×";};
    controls.append(button,select);parent.after(controls);
}

