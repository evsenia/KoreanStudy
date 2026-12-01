#!/usr/bin/env python3
"""Generate Korean MP3 files from exported CSV dictionaries using Azure Speech."""
import argparse, csv, hashlib, json, os, pathlib, re, time, unicodedata
from urllib.request import Request, urlopen
from xml.sax.saxutils import escape

p=argparse.ArgumentParser(description=__doc__)
p.add_argument('csv', nargs='+', type=pathlib.Path)
p.add_argument('--root', type=pathlib.Path, default=pathlib.Path(__file__).resolve().parents[1])
a=p.parse_args()
key=os.environ.get('AZURE_SPEECH_KEY'); region=os.environ.get('AZURE_SPEECH_REGION','')
if not key or not re.fullmatch(r'[a-z0-9]+',region): p.error('Set AZURE_SPEECH_KEY and AZURE_SPEECH_REGION locally.')
root=a.root; index=root/'audio/index.js'; index.parent.mkdir(parents=True,exist_ok=True)
entries={}
if index.exists():
    m=re.fullmatch(r'\s*const KOREAN_AUDIO_INDEX\s*=\s*(.*?)\s*;\s*',index.read_text(encoding='utf-8'),re.S)
    if not m: raise ValueError('Unrecognized audio index; no changes made.')
    entries=json.loads(m.group(1))
words=set()
for file in a.csv:
    with file.open(encoding='utf-8-sig',newline='') as f:
        sample=f.read(4096); f.seek(0)
        dialect=csv.Sniffer().sniff(sample,delimiters=';\t,')
        for row in csv.reader(f,dialect):
            if not row or not row[0].strip(): continue
            word=unicodedata.normalize('NFC',row[0].strip())
            if word.lower() in ('корейский','korean','корейское слово'):continue
            if not re.search(r'[\uac00-\ud7a3\u1100-\u11ff\u3130-\u318f]',word):continue
            words.add(word)
voices={'female':'ko-KR-SunHiNeural','male':'ko-KR-InJoonNeural'}
def save_index():
    temp=index.with_suffix('.tmp');temp.write_text('const KOREAN_AUDIO_INDEX = '+json.dumps(entries,ensure_ascii=False,indent=2)+';\n',encoding='utf-8');temp.replace(index)
for i,word in enumerate(sorted(words),1):
    for gender,voice in voices.items():
        name=hashlib.sha256(word.encode()).hexdigest()[:32]+'.mp3'
        rel=f'audio/{gender}/{name}'; out=root/rel;out.parent.mkdir(exist_ok=True,parents=True)
        if not out.exists() or out.stat().st_size<100:
            ssml=f'<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="ko-KR"><voice name="{voice}">{escape(word)}</voice></speak>'
            req=Request(f'https://{region}.tts.speech.microsoft.com/cognitiveservices/v1',data=ssml.encode(),headers={'Ocp-Apim-Subscription-Key':key,'Content-Type':'application/ssml+xml','X-Microsoft-OutputFormat':'audio-24khz-48kbitrate-mono-mp3','User-Agent':'KoreanStudyAudio'},method='POST')
            with urlopen(req,timeout=60) as res: audio=res.read()
            if len(audio)<100: raise RuntimeError(f'Empty audio for {word}')
            tmp=out.with_suffix('.tmp');tmp.write_bytes(audio);tmp.replace(out);time.sleep(.25)
        entries.setdefault(word,{})[gender]=rel;save_index()
    print(f'{i}/{len(words)} {word}')
print('Audio index updated:',index)
