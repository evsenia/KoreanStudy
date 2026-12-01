"""Run from project directory with Python 3; paid Azure Speech resource required."""
import argparse, json, os, hashlib, urllib.request, time, unicodedata
from pathlib import Path
from xml.sax.saxutils import escape
from getpass import getpass
root=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser();parser.add_argument('--limit',type=int);args=parser.parse_args()
raw=(root/'dictionaries/defaults.js').read_text(encoding='utf-8'); data=json.loads(raw.split('=',1)[1].strip().rstrip(';'))
words=sorted({unicodedata.normalize('NFC',a.strip()) for d in data for a,b in d['pairs']})
if args.limit is not None:words=words[:args.limit]
region=os.environ.get('AZURE_SPEECH_REGION') or input('Azure Speech region: ').strip()
key=os.environ.get('AZURE_SPEECH_KEY') or getpass('Azure Speech key (hidden): ')
if not region.replace('-','').isalnum() or not key:raise SystemExit('Missing or invalid credentials')
voices={'female':'ko-KR-SunHiNeural','male':'ko-KR-InJoonNeural'}
index={}
# Build manifest from existing/generated files, without putting credentials in it.
all_words=sorted({unicodedata.normalize('NFC',a.strip()) for d in data for a,b in d['pairs']})
for word in all_words:
 for gender,voice in voices.items():
  rel=f'audio/{gender}/{hashlib.sha256(word.encode()).hexdigest()[:24]}.mp3'; path=root/rel
  if not path.exists() and word in words:
   path.parent.mkdir(parents=True,exist_ok=True)
   ssml=f'<speak version="1.0" xml:lang="ko-KR"><voice name="{voice}">{escape(word)}</voice></speak>'
   req=urllib.request.Request(f'https://{region}.tts.speech.microsoft.com/cognitiveservices/v1',data=ssml.encode(),headers={'Ocp-Apim-Subscription-Key':key,'Content-Type':'application/ssml+xml','X-Microsoft-OutputFormat':'audio-24khz-48kbitrate-mono-mp3','User-Agent':'KoreanStudy'})
   try:
    with urllib.request.urlopen(req,timeout=30) as r: audio=r.read()
   except Exception as e:raise SystemExit(f'Generation stopped for {word}: {e}; restart to continue')
   if len(audio)<100:raise SystemExit('Invalid audio response')
   path.write_bytes(audio);print(gender,word,flush=True);time.sleep(.15)
  if path.exists():index.setdefault(word,{})[gender]=rel
(root/'audio/index.js').write_text('const KOREAN_AUDIO_INDEX = '+json.dumps(index,ensure_ascii=False,indent=2)+';\n',encoding='utf-8')
print('Words with recordings:',len(index))
