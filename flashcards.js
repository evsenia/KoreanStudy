// Local flashcard session, separate from test-answer history.
let flashSession=null;
function flashKey(){return 'koreanStudyCardsV1:'+getActiveDatabaseName();}
function flashDirectionKey(){return 'koreanStudyCardDirectionV1:'+getActiveDatabaseName();}
function readFlashDirection(){
 try{
  const value=localStorage.getItem(flashDirectionKey());
  if(value==='reverse'||value==='forward')return value;
 }catch(e){console.warn(e);}
 return readFlash()?.reverse?'reverse':'forward';
}
function saveFlashDirection(value){
 if(value!=='reverse'&&value!=='forward')return;
 try{localStorage.setItem(flashDirectionKey(),value);}catch(e){console.warn(e);}
 const select=el('flash-direction');if(select)select.checked=value==='reverse';
}
function saveFlash(){try{localStorage.setItem(flashKey(),JSON.stringify(flashSession));}catch(e){console.warn(e);}}
function readFlash(){try{return JSON.parse(localStorage.getItem(flashKey()));}catch(e){return null;}}
async function startFlashcards(resume=false){
 await storageReady;
 if(storageSwitching)return;
 const d=dictionaries.find(d=>d.id===el('dictionary-select').value);
 if(!d?.words.length){alert('Выберите непустой словарь.');return;}
 const previous=readFlash();
 const valid=previous?.dictionaryId===d.id && !previous.finished && previous.words?.length && previous.words.every(w=>d.words.some(x=>x.id===w.id&&x.korean===w.korean&&x.russian===w.russian));
 if(resume&&!valid){alert("Словарь изменился или недоступен. Начните новое занятие.");return;}
 if(resume&&valid){flashSession=previous;flashSession.reverse=readFlashDirection()==='reverse';flashSession.flipped=false;}else{
  const words=shuffleArray(d.words);flashSession={dictionaryId:d.id,words:el('training-scope').value==='quick'?words.slice(0,10):words,index:0,flipped:false,reverse:readFlashDirection()==='reverse',ratings:{},finished:false};
 }
 saveFlashDirection(flashSession.reverse?'reverse':'forward');
 stopSpeech();saveFlash();showPage('flashcards');renderFlash(true);
}
function renderFlash(auto=false){
 const s=flashSession, page=el('flashcards');if(!s)return;
 const known=s.words.filter(w=>s.ratings[w.id]===true).length, missed=s.words.filter(w=>s.ratings[w.id]===false);
 if(s.finished){page.innerHTML=`<article class="result-card"><h1>Карточки просмотрены</h1><p>Знаю: ${known} · Ещё учу: ${missed.length}</p></article><button class="primary-button" id="flash-retry" ${missed.length?'':'disabled'}>Повторить сложные</button><button class="secondary-button" id="flash-exit">К выбору тренировок</button>`;
 el('flash-retry').onclick=()=>{s.words=shuffleArray(missed);s.index=0;s.ratings={};s.finished=false;s.flipped=false;saveFlash();renderFlash(true);};el('flash-exit').onclick=()=>{stopSpeech();showPage('training');};return;}
 const w=s.words[s.index];const korean=s.reverse?s.flipped:!s.flipped;
 page.innerHTML=`<div class="quiz-top"><button class="text-button" id="flash-exit">← Сохранить и выйти</button><span class="quiz-counter">${s.index+1} из ${s.words.length}</span></div><div class="progress-track"><div class="progress-fill" style="width:${100*s.index/s.words.length}%"></div></div><label class="speech-checkbox" style="display:flex;align-items:center;gap:12px"><input type="checkbox" role="switch" class="flash-language-switch" id="flash-session-direction" ${s.reverse?'checked':''}> Сначала русский</label><button class="flash-face" id="flash-flip" type="button"><span class="eyebrow">${korean?'한국어':'РУССКИЙ'}</span><strong lang="${korean?'ko':'ru'}">${escapeHTML(korean?w.korean:w.russian)}</strong><small>Нажмите, чтобы перевернуть</small></button><div class="flash-actions"><button class="secondary-button" id="flash-prev" ${s.index===0?'disabled':''}>←</button><button class="speech-button" id="flash-speak" aria-label="Произнести слово">🔊</button><button class="secondary-button" id="flash-next" ${s.index===s.words.length-1?'disabled':''}>→</button></div><div class="flash-actions"><button class="secondary-button" id="flash-miss">Ещё учу</button><button class="primary-button" id="flash-know">Знаю</button></div><p class="hint">Знаю: ${known} · Ещё учу: ${missed.length}</p><p id="quiz-speech-message" role="status"></p>`;
 mountStudySound(page.querySelector('.quiz-top'));
 el('flash-session-direction').onchange=event=>{
  stopSpeech();
  s.reverse=event.target.checked;
  s.flipped=false;
  saveFlashDirection(s.reverse?'reverse':'forward');
  saveFlash();renderFlash(true);
 };
 el('flash-exit').onclick=()=>{stopSpeech();saveFlash();showPage('training');};
 el('flash-flip').onclick=()=>{stopSpeech();s.flipped=!s.flipped;saveFlash();renderFlash(true);};
 el('flash-speak').onclick=()=>speakKorean(w.korean);

 function move(delta){stopSpeech();s.index+=delta;s.flipped=false;saveFlash();renderFlash(true);}
 el('flash-prev').onclick=()=>move(-1);el('flash-next').onclick=()=>move(1);
 function rate(value){s.ratings[w.id]=value;const next=s.words.findIndex((x,i)=>i>s.index&&!Object.hasOwn(s.ratings,x.id));const pending=next>=0?next:s.words.findIndex(x=>!Object.hasOwn(s.ratings,x.id));if(pending<0){s.finished=true;stopSpeech();saveFlash();renderFlash();}else{move(pending-s.index);}}
 el('flash-miss').onclick=()=>rate(false);el('flash-know').onclick=()=>rate(true);
 if(auto&&korean&&speechSettings.autoSpeak)speakKorean(w.korean);
}
document.addEventListener('DOMContentLoaded',()=>{
 const style=document.createElement('style');style.textContent='.flash-language-switch[type=checkbox]{appearance:none;-webkit-appearance:none;position:relative;display:inline-block;flex:0 0 46px;width:46px;height:26px;margin:0;padding:0;border:1px solid var(--border,#b5c5b9);border-radius:999px;background:#aab8ae;cursor:pointer;vertical-align:middle}.flash-language-switch[type=checkbox]::before{content:"";position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:50%;background:white;transition:transform .15s}.flash-language-switch[type=checkbox]:checked{background:var(--primary,#386b57)}.flash-language-switch[type=checkbox]:checked::before{transform:translateX(20px)}.flash-language-switch[type=checkbox]:focus-visible{outline:2px solid var(--primary,#386b57);outline-offset:3px}';document.head.append(style);
 const page=document.createElement('section');page.id='flashcards';page.className='page';document.querySelector('.main').append(page);
 const button=document.querySelectorAll('#training .mode-card')[3];button.disabled=false;button.onclick=()=>startFlashcards(false);
 const controls=document.createElement('div');controls.innerHTML='<label class="speech-checkbox" style="display:flex;align-items:center;gap:12px"><input type="checkbox" role="switch" class="flash-language-switch" id="flash-direction"> Карточки: сначала русский</label><button class="secondary-button" id="flash-resume">Продолжить карточки</button>';
 document.querySelector('#training .training-grid').after(controls);
 const direction=el('flash-direction');
 direction.onchange=()=>saveFlashDirection(direction.checked?'reverse':'forward');
 storageReady.then(()=>{if(!storageSwitching)direction.checked=readFlashDirection()==='reverse';});
 el('flash-resume').onclick=async()=>{await storageReady;if(storageSwitching)return;const s=readFlash();if(!s||s.finished){alert('Нет незавершённых карточек.');return;}el('dictionary-select').value=s.dictionaryId;startFlashcards(true);};
});
