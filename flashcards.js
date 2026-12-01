// Local flashcard session, separate from test-answer history.
let flashSession=null;
function flashKey(){return 'koreanStudyCardsV1:'+getActiveDatabaseName();}
function saveFlash(){try{localStorage.setItem(flashKey(),JSON.stringify(flashSession));}catch(e){console.warn(e);}}
function readFlash(){try{return JSON.parse(localStorage.getItem(flashKey()));}catch(e){return null;}}
function startFlashcards(resume=false){
 const d=dictionaries.find(d=>d.id===el('dictionary-select').value);
 if(!d?.words.length){alert('Выберите непустой словарь.');return;}
 const previous=readFlash();
 const valid=previous?.dictionaryId===d.id && !previous.finished && previous.words?.length && previous.words.every(w=>d.words.some(x=>x.id===w.id&&x.korean===w.korean&&x.russian===w.russian));
 if(resume&&!valid){alert("Словарь изменился или недоступен. Начните новое занятие.");return;}
 if(resume&&valid){flashSession=previous;}else{
  const words=shuffleArray(d.words);flashSession={dictionaryId:d.id,words:el('training-scope').value==='quick'?words.slice(0,10):words,index:0,flipped:false,reverse:el('flash-direction').value==='reverse',ratings:{},finished:false};
 }
 stopSpeech();saveFlash();showPage('flashcards');renderFlash(true);
}
function renderFlash(auto=false){
 const s=flashSession, page=el('flashcards');if(!s)return;
 const known=s.words.filter(w=>s.ratings[w.id]===true).length, missed=s.words.filter(w=>s.ratings[w.id]===false);
 if(s.finished){page.innerHTML=`<article class="result-card"><h1>Карточки просмотрены</h1><p>Знаю: ${known} · Ещё учу: ${missed.length}</p></article><button class="primary-button" id="flash-retry" ${missed.length?'':'disabled'}>Повторить сложные</button><button class="secondary-button" id="flash-exit">К выбору тренировок</button>`;
 el('flash-retry').onclick=()=>{s.words=shuffleArray(missed);s.index=0;s.ratings={};s.finished=false;s.flipped=false;saveFlash();renderFlash(true);};el('flash-exit').onclick=()=>{stopSpeech();showPage('training');};return;}
 const w=s.words[s.index];const korean=s.reverse?s.flipped:!s.flipped;
 page.innerHTML=`<div class="quiz-top"><button class="text-button" id="flash-exit">← Сохранить и выйти</button><span class="quiz-counter">${s.index+1} из ${s.words.length}</span></div><div class="progress-track"><div class="progress-fill" style="width:${100*s.index/s.words.length}%"></div></div><button class="flash-face" id="flash-flip" type="button"><span class="eyebrow">${korean?'한국어':'РУССКИЙ'}</span><strong lang="${korean?'ko':'ru'}">${escapeHTML(korean?w.korean:w.russian)}</strong><small>Нажмите, чтобы перевернуть</small></button><div class="flash-actions"><button class="secondary-button" id="flash-prev" ${s.index===0?'disabled':''}>←</button><button class="speech-button" id="flash-speak" aria-label="Произнести слово">🔊</button><button class="secondary-button" id="flash-next" ${s.index===s.words.length-1?'disabled':''}>→</button></div><div class="flash-actions"><button class="secondary-button" id="flash-miss">Ещё учу</button><button class="primary-button" id="flash-know">Знаю</button></div><p class="hint">Знаю: ${known} · Ещё учу: ${missed.length}</p><p id="quiz-speech-message" role="status"></p>`;
 mountStudySound(page.querySelector('.quiz-top'));
 el('flash-exit').onclick=()=>{stopSpeech();saveFlash();showPage('training');};
 el('flash-flip').onclick=()=>{s.flipped=!s.flipped;saveFlash();renderFlash(true);};
 el('flash-speak').onclick=()=>speakKorean(w.korean);
 function move(delta){stopSpeech();s.index+=delta;s.flipped=false;saveFlash();renderFlash(true);}
 el('flash-prev').onclick=()=>move(-1);el('flash-next').onclick=()=>move(1);
 function rate(value){s.ratings[w.id]=value;const next=s.words.findIndex((x,i)=>i>s.index&&!Object.hasOwn(s.ratings,x.id));const pending=next>=0?next:s.words.findIndex(x=>!Object.hasOwn(s.ratings,x.id));if(pending<0){s.finished=true;stopSpeech();saveFlash();renderFlash();}else{move(pending-s.index);}}
 el('flash-miss').onclick=()=>rate(false);el('flash-know').onclick=()=>rate(true);
 if(auto&&korean&&speechSettings.autoSpeak)speakKorean(w.korean);
}
document.addEventListener('DOMContentLoaded',()=>{
 const page=document.createElement('section');page.id='flashcards';page.className='page';document.querySelector('.main').append(page);
 const button=document.querySelectorAll('#training .mode-card')[3];button.disabled=false;button.onclick=()=>startFlashcards(false);
 const controls=document.createElement('div');controls.innerHTML='<label for="flash-direction">Направление карточек</label><select id="flash-direction"><option value="forward">Корейский → русский</option><option value="reverse">Русский → корейский</option></select><button class="secondary-button" id="flash-resume">Продолжить карточки</button>';
 document.querySelector('#training .training-grid').after(controls);
 el('flash-resume').onclick=()=>{const s=readFlash();if(!s||s.finished){alert('Нет незавершённых карточек.');return;}el('dictionary-select').value=s.dictionaryId;startFlashcards(true);};
});
