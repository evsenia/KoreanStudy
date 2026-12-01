// Independent listening session; never writes quiz history.
let freeSession=null, freeTimer=null, freeToken=0, freeAudio=null, freeUtterance=null;
function stopFreeListening(){
    ++freeToken; clearTimeout(freeTimer);
    if(freeAudio){freeAudio.pause();freeAudio.onended=null;freeAudio.onerror=null;}
    if(freeUtterance && speechSupported()) speechSynthesis.cancel();
    freeUtterance=null;
    if(freeSession) freeSession.playing=false;
    if(el('free-play')) el('free-play').textContent='▶ Продолжить';
}
function freeStatus(text){el('free-status').textContent=text;}
function freeSpeak(text,lang,token,done){
    const s=freeSession;
    const entry=lang==='ko-KR'?KOREAN_AUDIO[text.trim().normalize('NFC')]:null;
    const available=['female','male'].filter(v=>entry?.[v]);
    const voice=s.voice==='random'?available[Math.floor(Math.random()*available.length)]:s.voice;
    const file=entry?.[voice];
    let completed=false;
    const finish=()=>{if(completed||token!==freeToken)return;completed=true;clearTimeout(freeTimer);done();};
    const fail=()=>{if(token!==freeToken)return;stopFreeListening();freeStatus('Не удалось воспроизвести звук. Нажмите «Продолжить».');};
    const system=()=>{
        if(token!==freeToken)return;
        clearTimeout(freeTimer);
        if(!speechSupported()){fail();return;}
        freeStatus(lang==='ko-KR'?'Системный корейский голос':'Русский перевод');
        const u=new SpeechSynthesisUtterance(text);freeUtterance=u;u.lang=lang;u.rate=s.rate;
        if(lang==='ko-KR'){const v=getKoreanVoice();if(v)u.voice=v;}
        u.onend=()=>{if(token!==freeToken)return;freeUtterance=null;finish();};u.onerror=fail;
        freeTimer=setTimeout(fail,30000);
        try{speechSynthesis.speak(u);}catch(e){fail();}
    };
    if(!file||s.voice==='system'){system();return;}
    freeStatus('Встроенный голос: '+(voice==='female'?'женский':'мужской'));
    const audio=freeAudio||(freeAudio=new Audio());audio.src=file;audio.playbackRate=s.rate;
    let fallbackUsed=false;
    const fallback=()=>{if(token!==freeToken||fallbackUsed)return;fallbackUsed=true;audio.pause();audio.onended=null;audio.onerror=null;system();};
    audio.onended=finish;audio.onerror=fallback;freeTimer=setTimeout(fallback,30000);
    audio.play().catch(fallback);
}
function renderFree(){
    const s=freeSession,w=s.words[s.index];
    el('free-counter').textContent=`${s.index+1} / ${s.words.length}`;
    el('free-word').textContent=s.flipped?w.russian:w.korean;
    el('free-word').lang=s.flipped?'ru':'ko';
    el('free-side').textContent=s.flipped?'ПЕРЕВОД':'한국어';
    el('free-play').textContent=s.playing?'Ⅱ Пауза':'▶ Продолжить';
}
function freeAdvance(){
    const s=freeSession;
    if(s.index+1>=s.words.length){if(!s.loop){stopFreeListening();freeStatus('Словарь прослушан.');return;}s.index=0;if(s.random)s.words=shuffleArray(s.words);}
    else s.index++;
    s.flipped=false;renderFree();freePlayWord();
}
function freePlayWord(){
    const s=freeSession;if(!s?.playing||currentPage!=='free-listening')return;
    const token=++freeToken,w=s.words[s.index];
    s.flipped=false;renderFree();
    freeSpeak(w.korean,'ko-KR',token,()=>{
        freeStatus(`Пауза ${s.pause} сек.`);
        freeTimer=setTimeout(()=>{
            if(token!==freeToken)return;
            if(s.translate){s.flipped=true;renderFree();freeSpeak(w.russian,'ru-RU',token,()=>{freeTimer=setTimeout(freeAdvance,1000);});}
            else freeAdvance();
        },s.pause*1000);
    });
}
function startFreeListening(){
    if(syncBusy||saving||backupBusy||storageSwitching)return;
    const d=dictionaries.find(x=>x.id===el('dictionary-select').value);
    if(!d?.words.length){alert('Выберите непустой словарь.');return;}
    stopSpeech();stopFreeListening();
    const random=el('free-order').value==='random';
    freeSession={words:random?shuffleArray(d.words):[...d.words],index:0,flipped:false,playing:true,random,loop:el('free-loop').checked,translate:el('free-translate').checked,rate:Number(el('free-rate').value),pause:Number(el('free-pause').value),voice:el('free-voice').value};
    el('free-dictionary').textContent=d.name;
    el('free-options').hidden=true;el('free-player').hidden=false;
    renderFree();freePlayWord();
}
function openFreeListening(){stopFreeListening();stopSpeech();el('free-options').hidden=false;el('free-player').hidden=true;showPage('free-listening');}
document.addEventListener('DOMContentLoaded',()=>{
    const button=document.createElement('button');button.className='mode-card';button.type='button';button.innerHTML='<span class="mode-icon">♫</span><strong>Свободное прослушивание</strong><small>Слова звучат автоматически</small>';button.onclick=openFreeListening;document.querySelector('#training .training-grid').append(button);
    const page=document.createElement('section');page.id='free-listening';page.className='page';page.innerHTML=`<button class="text-button" data-page="training">← К тренировкам</button><h1>Свободное прослушивание</h1><article id="free-options" class="content-card"><label for="free-rate">Скорость речи</label><select id="free-rate">${Array.from({length:11},(_,i)=>`<option value="${(i+5)/10}" ${i===4?'selected':''}>${((i+5)/10).toFixed(1)}×</option>`).join('')}</select><label for="free-pause">Пауза между словами, секунд</label><input id="free-pause" type="number" min="1" max="20" value="5"><label for="free-order">Порядок</label><select id="free-order"><option value="random">Случайный</option><option value="sequence">По словарю</option></select><label for="free-voice">Голос</label><select id="free-voice"><option value="system">Системный</option><option value="female">Встроенный женский</option><option value="male">Встроенный мужской</option><option value="random">Случайный встроенный</option></select><label class="speech-checkbox"><input type="checkbox" id="free-loop" checked> Повторять по кругу</label><label class="speech-checkbox"><input type="checkbox" id="free-translate"> Произносить перевод после паузы</label><button class="primary-button" id="free-start">Начать прослушивание</button><p class="hint">Настройте до начала поездки. Для работы при заблокированном экране требуется отдельная проверка iPhone.</p></article><div id="free-player" hidden><div class="quiz-top"><span id="free-dictionary"></span><span id="free-counter"></span></div><button id="free-flip" class="flash-face"><span id="free-side" class="eyebrow"></span><strong id="free-word"></strong><small>Нажмите для перевода и паузы</small></button><div class="flash-actions"><button id="free-prev" class="secondary-button">←</button><button id="free-play" class="primary-button">Ⅱ Пауза</button><button id="free-next" class="secondary-button">→</button></div><p id="free-status" role="status" class="hint"></p><button id="free-settings" class="secondary-button">Настройки прослушивания</button></div>`;document.querySelector('.main').append(page);
    for(const v of ['female','male','random']){const ok=Object.values(KOREAN_AUDIO).some(x=>v==='random'?x.female||x.male:x[v]);el('free-voice').querySelector(`[value="${v}"]`).disabled=!ok;}
    el('free-start').onclick=()=>{el('free-pause').value=Math.min(20,Math.max(1,Number(el('free-pause').value)||5));startFreeListening();};
    el('free-play').onclick=()=>{if(freeSession.playing){stopFreeListening();freeStatus('Пауза');}else{freeSession.playing=true;freePlayWord();}};
    el('free-flip').onclick=()=>{stopFreeListening();freeSession.flipped=!freeSession.flipped;renderFree();freeStatus('Пауза');};
    for(const [id,delta] of [['free-prev',-1],['free-next',1]])el(id).onclick=()=>{const was=freeSession.playing;stopFreeListening();freeSession.index=(freeSession.index+delta+freeSession.words.length)%freeSession.words.length;freeSession.flipped=false;freeSession.playing=was;renderFree();if(was)freePlayWord();};
    el('free-settings').onclick=openFreeListening;
    window.addEventListener('pagehide',stopFreeListening);
});
