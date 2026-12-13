from pathlib import Path
import json,wave
source=Path(__file__).resolve().parent
p=source.parents[2]/'dist'/'anthem'
import numpy as np
from scipy import signal
from scipy.ndimage import gaussian_filter1d,maximum_filter1d
def take(filename,c,s):
    with wave.open(str(p/filename),'rb') as f:
        assert f.getframerate()==s and f.getnchannels()==c and f.getsampwidth()==2
        return np.frombuffer(f.readframes(60*s),'<i2').reshape((-1,c)).astype(float)/32768
sr=48000
voice=signal.resample_poly(take(source/'anthem-voice.wav',1,24000)[:,0],2,1)
music=take('anthem-score.wav',2,sr)
N=len(voice)
assert N==60*sr and len(music)==N
rng=np.random.default_rng(370)
t=np.arange(N)/sr
voice=signal.sosfilt(signal.butter(2,75,btype='highpass',fs=sr,output='sos'),voice)
speech=np.sqrt(np.mean(voice.reshape(-1,480)**2,axis=1))
speech=gaussian_filter1d(maximum_filter1d(np.clip(speech*18,0,1),size=42),12)
duck=np.interp(t,np.arange(len(speech))*.01+.035,speech)
bed=.91-.315*duck
# Short, dark room reflections under a dry center speaker.
out=music*bed[:,None]
for i in range(2):
    tt=np.arange(int(sr*1.24))/sr
    f=rng.normal(0,1,len(tt))*np.exp(-tt*6.3)*np.minimum(1,np.maximum(0,(tt-.026)*55))
    f=signal.sosfilt(signal.butter(2,[155,4700],btype='bandpass',fs=sr,output='sos'),f)
    f*=.094/np.linalg.norm(f)
    for d,g in [(.023,.072),(.054,.056),(.076,.045),(.114,.024)]:
        f[round(sr*d)+rng.integers(-65,66)]+=g
    wet=signal.oaconvolve(voice,f)[:N]
    out[:,i]+=voice+wet
out*=np.minimum(1,np.maximum(0,(60-t)*5))[:,None]
# Preserve crest factor for the final two-pass loudness master.
out*=.87/np.abs(out).max()
with wave.open(str(p/'anthem-mix.wav'),'wb') as f:
    f.setparams((2,2,sr,0,'NONE','NONE'))
    f.writeframes(np.rint(out*32767).astype('<i2').tobytes())
def stamp(x):
    return '00:00:%02d,%03d'%divmod(round(x*1000),1000)
data=json.loads((source/'anthem-voice.json').read_text(encoding='utf8'))
srt=''
for i,c in enumerate(data):
    line=c['text']
    if len(line)>40:
        options=[a for a,ch in enumerate(line) if ch==' ']
        idx=min(options,key=lambda a:abs(len(line)*.5-a))
        line=line[:idx]+'\n'+line[idx+1:]
    srt+=str(i+1)+'\n'+stamp(c['start'])+' --> '+stamp(c['end'])+'\n'+line+'\n\n'
(p/'anthem-captions.srt').write_text(srt,encoding='utf8')
print('Mix length',N/sr,'seconds. Caption cues',len(data))
