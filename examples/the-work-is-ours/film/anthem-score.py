"""The Work Is Ours | Original instrumental and classroom Foley, 60 seconds.
Solo bell, felt piano, bowed consort, low horns and a small percussion section.
Deterministic NumPy synthesis. No sampled music, effects, dialogue or network.
"""
from pathlib import Path
import wave
import numpy as np

S = 24000
N = 60*S
R = np.random.default_rng(309087)
tau=2*np.pi
sin, exp = np.sin, np.exp
score=np.zeros((2,N))
space=np.zeros_like(score)
def tvec(d):
    return np.arange(round(d*S))/S
def gain(x):
    x=np.clip(x,0,1)
    return x*x*(3-2*x)
def env(t,a,r):
    return gain(t/a)*gain((t[-1]-t)/r)
def note(m):
    return 440*2**((m-69)/12)
def color(n,low,high):
    b=np.fft.rfftfreq(n,1/S)
    h=(1-1/(1+(b/low)**6))/(1+(b/high)**6)
    x=np.fft.irfft((R.normal(size=len(b))+1j*R.normal(size=len(b)))*h,n=n)
    return x/np.std(x)
def mix(at,x,level,pan=0,wet=.32):
    j=round(S*at)
    n=min(N-j,len(x))
    x=x[:n]*level
    g=(1+pan)*tau/8
    for k,v in enumerate([np.cos(g),np.sin(g)]):
        score[k,j:j+n]+=x*v
        space[k,j:j+n]+=x*v*wet

def toll(at,strength):
    # One bronze bell. The slow beating of the degenerate modes is audible at the tail.
    t=tvec(5.7)
    for side in [-1,1]:
        y=0
        for ratio,amp,rate in [(.5,.24,.87),(1,.64,.91),(1.189,.34,1.39),(1.50,.16,1.06),
                              (2,.75,1.72),(2.582,.38,2.1),(3.016,.40,2.7),
                              (3.705,.29,3.1),(4.079,.21,4.7),(4.94,.33,6),(5.978,.21,12),(7.4,.16,11)]:
            pitch=note(68)*ratio*(1+side*.00076)
            y+=amp*sin(tau*t*pitch+.06*sin(22*t)+R.uniform(0,3))*exp(-t*rate)
        mix(at,y*env(t,.0015,.5),strength*.51,side*.2,.72)
    t=tvec(.059)
    mix(at,color(len(t),890,6400)*env(t,.001,.015)*exp(-t*120),strength*.41,0,.31)
def desk(at,force,pan,firm=False):
    # Short maple knock, cavity response, then contact of the back legs.
    t=tvec(.55)
    for lag,vol,p in [(0,1,1),(.041,.69,.96),(.109,.31,.91)] if firm else [(0,1,1),(.013,.35,1.08)]:
        hz=R.uniform(172,193)*(1 if firm else 1.34)
        x=sum(a*sin(tau*t*hz*r*p)*exp(-d*t) for a,r,d in [(1,1,28),(.76,1.62,27),(.54,2.79,45),(.4,4.9,67),(.27,7.8,83)])
        x=.62*x+color(len(t),280,4400)*.88*exp(-t*78)+color(len(t),135,875)*.86*exp(-t*55)
        if firm:
            x+=.68*sin(tau*t*81*p)*exp(-t*15)+color(len(t),82,274)*1.02*exp(-t*28)+color(len(t),560,2900)*.56*exp(-t*46)
        mix(at+lag,x*env(t,.00065,.021),force*vol,pan,.21)
def scuff(at,dur,v,pan=0,chalk=False):
    t=tvec(dur)
    strength=.76+.18*sin(t*89)+.08*color(len(t),15,51)
    x=color(len(t),1450 if chalk else 780,7100 if chalk else 5500)*strength
    if chalk:
        phase=tau*(1950*t+1090*t*t)+.58*sin(t*240)
        x+=(sin(phase)+.63*sin(1.41*phase))*exp(-((t-dur*.59)/.033)**2)*1.47
    mix(at,x*env(t,dur*.24,dur*.39),v,pan,.21)
def piano(at,pitch,level=.15,d=3):
    t=tvec(d)
    hz=note(pitch)
    pan=np.clip((pitch-65)/58,-.46,.44)
    f=tau*hz*t
    # Three-string courses, stretched partials and two different decay rates
    # for the first hammer strike and freely beating resonance.
    for det,side in [(-.0015,-.16),(.00108,.16),(.00007,.025)]:
        phase=f*(1+det)+.077*(1-exp(-t*28))
        y=0
        for h,v in enumerate([1,.395,.224,.139,.136,.10,.08,.05,.025,.013],1):
            if h*hz>8600: break
            c=2**((pitch-65)/50)
            y+=v*sin(phase*h*(1+.000112*h*h)+R.uniform(-.41,.41)*h)*(.76*exp(-t*c*(.62+.144*h+.052*h*h))+.24*exp(-t*c*(2.19+1.29*h)))
        mix(at,y*env(t,.0027,min(d*.34,.63)),level*.42,pan+side,.52)
    t=tvec(.13)
    x=.19*color(len(t),220,3190)*exp(-t*92)+.15*color(len(t),102,408)*exp(-t*38)+.18*sin(tau*164*t)*exp(-t*52)
    mix(at,x*env(t,.001,.015),level,pan,.24)

# Variable brightness wavetable with the resonances of a wooden body or the
# broad moving formant of a horn. Each desk breathes and tunes independently.
def solo(at,pitch,d,v,side,horn=False,a=.18,r=.26,amount=1):
    t=tvec(d)
    hz=note(pitch)
    speed=R.uniform(4.65,5.54)
    vibrato=sin(t*tau*speed+.3*sin(t*3.51)+R.uniform(0,6))
    flutter=np.interp(t,np.arange(0,d+.14,.14),R.normal(size=len(np.arange(0,d+.14,.14))))
    detune=.0015*flutter+(.0017 if horn else .0047)*vibrato*gain(t/.38)-.013*exp(-t*22)
    phase=np.cumsum(hz*(1+detune)/S)+R.random()
    size=2048
    index=(phase%1)*size
    idx=index.astype(int)
    frac=index-idx
    tone=np.zeros(len(t))
    breath=env(t,a,r)*(.9+.08*sin(t*tau*.42+R.random()*5)+.035*flutter)
    for bright in [False,True]:
        x=tau*np.arange(size+1)/size
        wave=0
        top=min(32,int(7950/hz))
        for h in range(1,top+1):
            f=hz*h
            if horn:
                factor=(.75+1.13*exp(-((f-640)/400)**2))/(h**.79)
                phase0=.27*h
                cutoff=1350 if bright else 640
            else:
                factor=(.8+1.22*exp(-((f-465)/198)**2)+1.37*exp(-((f-2440)/860)**2))/(h**.95)
                phase0=R.uniform(0,tau)
                cutoff=3500 if bright else 1500
            wave+=sin(x*h+phase0)*factor/(1+(f/cutoff)**3)
        wave*=.67/np.std(wave)
        value=wave[idx]*(1-frac)+wave[idx+1]*frac
        shine=.12+(.50 if horn else .36)*breath*amount+.09*sin(t*4.8)
        tone+=value*(shine if bright else 1-shine)
    tone+=color(len(t),730,3800)*(.019 if horn else .042)*(.65+exp(-t*6))
    mix(at,tone*breath,v,side,.59 if horn else .50)

def strings(at,voices,d,v,a=.6,r=.7,rich=False):
    for i,m in enumerate(voices):
        pan=[.36,.18,-.25,-.58,-.37][i%5]
        for sign in [-1,1]:
            solo(at+R.uniform(0,.043),m+sign*R.uniform(.026,.073),d,v*(.83 if i==0 else .65),
                 pan+sign*.19,False,a*R.uniform(.8,1.2),r,1.6 if rich else .83)
def brass(at,voices,d,v,a=.22):
    for i,m in enumerate(voices):
        for sign in [-1,1]:
            solo(at+R.uniform(0,.033),m+sign*.054,d,v*(.83 if i==0 else .67),sign*.26-.14+i*.095,True,a,min(.32,d*.36),1.35)
def foundation(at,m,d,v):
    t=tvec(d)
    p=tau*note(m)*t
    mix(at,(sin(p)+.47*sin(p*2)+.22*sin(p*3)+.093*sin(p*4))*env(t,.16,min(.36,d*.3)),v,0,.14)
def timp(at,m,v,d=1.36):
    t=tvec(d)
    p=tau*(note(m)*t+.41*(1-exp(-t*27)))
    x=sum(a*sin(p*r)*exp(-rate*t) for a,r,rate in [(1,1,3),(.55,1.50,4),(.33,1.989,5),(.24,2.439,7),(.18,2.902,9)])
    x+=.46*color(len(t),120,1260)*exp(-t*35)
    mix(at,x*env(t,.003,.22),v,.05,.52)
def side(at,v,pan=-.28):
    t=tvec(.28)
    x=.65*color(len(t),1510,8200)*exp(-t*24)+.67*color(len(t),340,1710)*exp(-t*49)
    x+=.72*sin(tau*(192*t+.65*(1-exp(-t*61))))*exp(-t*26)
    mix(at,x*env(t,.0018,.09),v,pan,.49)
def swell(end,d,v):
    for k in [-1,1]:
        t=tvec(d+.94)
        x=color(len(t),3650,9500)*.82+color(len(t),1130,4520)*.3
        x*=gain(t/d)**2*exp(-np.maximum(t-d,0)*5.4)
        mix(end-d,x,v,k*.64,.43)

# D-flat, four beats per bar, 80 bpm. The empty room.
toll(.21,.186)
strings(5.56,[46,53,60],4.81,.028,1.54,1.12)
for j,t in enumerate([8.6,9.05,9.50]):
    desk(t,.079,.21*(j-1))

# The teacher's letter. The bell's A flat returns on a felt piano.
scuff(11.016,.36,.026,-.14)
desk(11.224,.028,-.12)
for at,m,v,d in [
 (11.32,46,.15,3.8),(11.36,53,.1,3.1),(11.45,68,.212,3.4),(12.51,75,.17,2.8),
 (13.267,77,.142,2.2),(13.668,73,.094,1.84),(14.03,42,.146,3.3),(14.08,49,.104,3.2),
 (14.13,58,.089,3.4),(14.22,70,.153,2.7),(15.5,68,.129,2.2),(16.25,65,.12,1.8)]:
    piano(at,m,v,d)
solo(13.95,54,2.96,.071,.26,False,.72,.63)
# The father's quote. The pulse grows out of the three knocks.
for j,m in enumerate([41,48,53]):
    desk(17.04+j*.375,.05+.003*j,.18*(j-1))
    piano(17.05+j*.375,m,.12,2.97)
for at,m,d,v in [(17,53,1.64,.093),(18.43,56,1.53,.078),(19.89,51,2.1,.086),(21.82,48,1.18,.075)]:
    solo(at,m,d,v,.19,False,.21,.28)
for j,m in enumerate([65,68,73,72,68,63,65,63,60,63,68,70,72]):
    at=[17,17.75,18.5,18.89,19.27,20,20.403,20.76,21.125,21.52,22.22,22.61,22.82][j]
    piano(at,m,.13 if j%3==0 else .092,1.65)
foundation(17.01,41,2.99,.085)
foundation(20,32,3.11,.095)
strings(19.86,[51,56,61],3.36,.036,.83,.69)
# The student speaks. Counterline climbs through the third and the fifth.
for at,root,chord in [(23,39,[51,58,63,65]),(26,30,[49,54,58,65])]:
    strings(at-.25,chord,3.64,.052,.71,.68,True)
    foundation(at,root,3.14,.107)
    timp(at,root,.098)
    timp(at+1.88,root,.045,.8)
for at,n,d in [(23,70,1.65),(24.46,73,1.54),(25.94,75,1.3),(27.09,77,1.62)]:
    solo(at,n,d,.045,-.47,False,.36,.41)
for j,m in enumerate([51,58,65,70,68,65,49,54,58,65,68,70]):
    piano(23+j//6*3+[0,.375,.75,1.49,2.25,2.625][j%6],m,.11,1.7)
swell(28.93,1.5,.022)
# The signature. Just pen, paper and one final low piano interval.
piano(29,44,.15,1.87)
piano(29.052,56,.131,1.91)
piano(29.114,61,.103,1.7)
for j,(dt,d) in enumerate([(0,.21),(.25,.116),(.398,.20),(.60,.123),(.78,.26)]):
    scuff(29.62+dt,d,.028+.002*j,-.15+.067*j)
strings(31.36,[44,51,56,61],2.36,.049,1.05,.47)
strings(33.15,[44,51,56,60],2.08,.068,.66,.51,True)
foundation(31.63,32,3.41,.109)
for j,n in enumerate([56,61,63,68,72,75]):
    piano(32+.49*j,n,.107,.92)
for j in range(8):
    side(33.5+.1875*j,.014+.007*j)
timp(33.5,32,.105)
timp(34.625,32,.113)
swell(34.984,1.99,.04)
# The choice. Open horns grow from the cello line, with upper strings in contrary motion.
for at,root,chord,horns in [
 (35,37,[49,56,61,68,77],[49,56,65]),
 (38,36,[51,56,60,68,75],[48,56,63])]:
    strings(at-.085,chord,3.445,.069,.38,.61,True)
    brass(at,horns,2.94,.071,.295)
    foundation(at,root,3.19,.138)
    timp(at,root,.193)
    timp(at+1.125,root,.084,.97)
    timp(at+1.50,root,.124)
    timp(at+2.625,root,.061,.72)
    for j in [.75,2.25]:
        side(at+j-.033,.044)
        side(at+j,.076)
    for j,m in enumerate([chord[0],chord[1],chord[2],chord[3],chord[2],chord[1],chord[2],chord[3]]):
        piano(at+.375*j,m,.10 if j%2==0 else .077,1.14)
for at,m,d in [(35,68,1.2),(36.1,73,1.21),(37.22,77,.84),(37.96,75,1.63),(39.46,72,1.63)]:
    solo(at,m,d,.061,.18,True,.16,.29)
# The arithmetic. A pair of clear piano notes gives the amounts space.
foundation(41,34,4.2,.113)
strings(40.91,[46,53,61,68],4.57,.053,1.01,.82)
piano(41.65,65,.217,3.53)
piano(43.33,70,.216,3.3)
foundation(45,30,4.19,.115)
strings(44.65,[42,49,58,65,68],4.87,.059,.68,.68,True)
for at,n,d in [(44.94,54,1.47),(46.24,61,2.99)]:
    brass(at,[n],d,.076,.48)
piano(45.04,54,.145,3.9)
piano(45.09,61,.103,3.9)
piano(46.26,73,.151,3.38)
swell(49.02,2.37,.027)
for j in range(6):
    timp(47.5+j*.25,30,.023+j*.009,.79)
# Three desks land in the frame. Their higher knocks now have a floor.
for at,root,chord,horns in [
    (49,41,[49,53,61,68,73],[49,56,65]),
    (52,32,[44,51,56,61,68],[44,51,61])]:
    foundation(at,root,3.12,.122)
    strings(at-.08,chord,3.46,.06,.43,.62,True)
    brass(at,horns,2.75 if at==49 else 1.47,.069)
    timp(at,root,.156)
    piano(at,chord[2],.145,2.66)
    piano(at+.068,chord[-1],.149,2.08)
for j,at in enumerate([49.7,50.15,50.60]):
    desk(at,.14+.012*j,(j-1)*.31,True)
piano(51.296,77,.137,1.71)
piano(52.75,75,.107,1.41)
scuff(53.661,.24,.048,.212,True)
scuff(53.944,.168,.039,.24)
piano(54.15,72,.122,.94)
swell(54.98,.88,.018)
# Morning. Resolve on Db add9. A quiet high bell closes the circle.
foundation(55,37,4.86,.124)
timp(55,37,.151,1.93)
strings(54.975,[49,56,61,65,75],4.902,.067,.37,1.85,True)
brass(55,[49,56,65],2.82,.072,.39)
for dt,n,v in [(0,49,.122),(.041,56,.108),(.078,65,.133),(.156,73,.158),(.756,75,.13),(1.52,77,.122),(2.235,73,.147)]:
    piano(55+dt,n,v,4.92-dt)
toll(57.91,.151)

# Early wood reflections and late bloom of an unoccupied school assembly hall.
for k in range(2):
    t=tvec(3.2)
    ir=(color(len(t),156,1940)*exp(-t*3.19)+color(len(t),710,5500)*exp(-t*5.17))*gain((t-.037)/.054)
    ir*=.82/np.linalg.norm(ir)
    for dt,g in [(.019,.32),(.033,-.21),(.049,.234),(.087,-.137),(.103,.094)]:
        ir[round(S*dt*(1+.12*k))]+=g
    fftn=N+len(t)
    x=.63*space[k]+.37*space[1-k]
    score[k]+=np.fft.irfft(np.fft.rfft(x,fftn)*np.fft.rfft(ir,fftn),fftn)[:N]
score*=env(tvec(60),.014,.89)
rms=lambda x: np.mean(x**2)**.5
db=lambda y: 20*np.log10(max(1e-8,y))
score=np.tanh(score*(.084/rms(score))/.55)*.55
score*=.08/rms(score)
# Ideal bandlimited x2 interpolation for stereo 48 kHz output.
audio=np.array([np.fft.irfft(np.fft.rfft(ch),N*2)*2 for ch in score])
print('Peak %.2f, RMS %.2f dBFS, stereo correlation %.2f' % (db(abs(audio).max()),db(rms(audio)),np.corrcoef(audio)[0,1]))
print('RMS dB by second', [round(db(rms(score[:,j*S:(j+1)*S]))) for j in range(60)])
dither=R.random(audio.shape)-R.random(audio.shape)
pcm=(audio*32767+dither).round().clip(-32767,32767).astype('<i2')
target=Path(__file__).resolve().parents[3]/'dist'/'anthem'
target.mkdir(parents=True,exist_ok=True)
with wave.open(str(target/'anthem-score.wav'), 'wb') as out:
    out.setparams((2,2,S*2,N*2,'NONE','not compressed'))
    out.writeframes(pcm.T.tobytes())
