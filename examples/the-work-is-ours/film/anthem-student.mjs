import { Path2D } from '@napi-rs/canvas';

const shapes = new Map();
const path = d => {
  if (!shapes.has(d)) shapes.set(d, new Path2D(d));
  return shapes.get(d);
};
const { sin, cos, atan2, hypot, PI } = Math;
const mix = (a,b,t) => a + (b-a)*t;
const smooth = (a,b,t) => {
  const f = Math.max(0,Math.min(1,(t-a)/(b-a)));
  return f*f*f*(10+f*(6*f-15));
};

// Courtroom at sundown, with the speaker and the crowd on separate camera planes.
export function student(g,t){
  g.save();
  g.lineCap = g.lineJoin = 'round';
  const put = (d,c) => {g.fillStyle=c;g.fill(path(d));};
  const stroke = (d,c,w=1) => {g.lineWidth=w;g.strokeStyle=c;g.stroke(path(d));};
  const ink = '#111934', night = '#0A1129', saffron = '#FFD97B', heat = '#FD985A';
  function dot(x,y,w,h,c) {
    g.beginPath();g.ellipse(x,y,w,h,0,0,2*PI);g.fillStyle=c;g.fill();
  }
  function line(x,y,xx,yy,c,w=1) {
    g.beginPath();g.moveTo(x,y);g.lineTo(xx,yy);g.strokeStyle=c;g.lineWidth=w;g.stroke();
  }
  const rect=(x,y,w,h,c)=>{g.fillStyle=c;g.fillRect(x,y,w,h);};
  const ramp=(q,a)=>{a.forEach(([p,c])=>q.addColorStop(p,c));return q;};
  const lin=(x,y,xx,yy,a)=>ramp(g.createLinearGradient(x,y,xx,yy),a);
  const glow=(x,y,r,a)=>ramp(g.createRadialGradient(x,y,0,x,y,r),a);
  const move=(x,y,theta=0,kx=1,ky=kx)=>{g.save();g.translate(x,y);g.rotate(theta);g.scale(kx,ky);};
  const end=()=>g.restore();

  const p=Math.max(0,Math.min(1,t/6)), push = 1-(1-p)**1.75;
  rect(0,0,1280,720,lin(560,0,511,582,[[0,'#EB513E'],[.32,'#FF7650'],[.79,'#FFA16A'],[1,'#D24537']]));
  const sunX=914-8*p,sunY=266-12*p, sunRadius=224+6*push;
  rect(0,0,1280,720,glow(sunX,sunY,558,[[0,'#FFF2A9'],[.4,'#FFCE6F'],[.64,'#FFC36762'],[1,'#F23B3000']]));
  move(sunX,sunY);
  for (const [d,a] of [[78,.12],[41,.18],[14,.26]]) {
    g.globalAlpha=a;dot(0,0,sunRadius+d,sunRadius+d,'#FFE78D');
  }
  g.globalAlpha=1;
  dot(0,0,sunRadius,sunRadius,lin(0,-245,0,235,[[0,'#FFF6C4'],[.48,'#FFEA9D'],[1,'#FFBF55']]));
  g.beginPath();g.arc(0,0,sunRadius+23,0,PI*2);g.strokeStyle='#FFF6CE6B';g.lineWidth=1.1;g.stroke();
  end();
  // Dust stays in and around the projection circle, away from the projected title.
  for(let a=0;a<67;a++){
    const x=641+(a*157.1)%638+9*sin(.65*t+a*1.5),y=26+(a*117.37)%461-5*t-7*cos(a*2.84+.6*t);
    const r=.48+1.33*(.5+.5*sin(a*4));
    g.globalAlpha=.16+.37*(1+sin(1.31*t+.81*a))/2;
    dot(x,y,r,r,'#FFFFDF');
  }
  g.globalAlpha=1;
  rect(0,478,1280,242,lin(0,478,0,533,[[0,'#DD5434'],[1,'#902944']]));
  rect(0,478,1280,2,'#F47B45');
  rect(0,482,1280,2,'#FCA14B');

  // Breathing, turn and two emphatic nods. The neck links a pivot at the jaw
  // to the collar while the upper body shifts its weight towards the microphone.
  const breath=sin(2.6*t-.5), lean=smooth(0,1.25,t)-.65*smooth(3.75,5.72,t),
    lift=smooth(1.32,2.67,t)-smooth(4.39,5.95,t), settle=sin((t-2.48)*6.4)*Math.exp(-4*Math.max(0,t-2.48))*smooth(2.23,2.67,t),
    nod=(a,w)=>Math.exp(-((t-a)**2)/(w*w)),
    emphasis=nod(.76,.22)+.75*nod(2.08,.18)+.85*nod(3.81,.21)+nod(5.19,.23),
    tilt=-.07*(1-lean)+.083*lift-.077*emphasis+.015*sin(4.9*t),
    bob=1.4*breath+2.3*emphasis-lift*4,
    talking=(smooth(.14,.51,t)-smooth(4.82,5.46,t))*(1-.96*nod(1.35,.19))*(1-.93*nod(3.23,.16)),
    jaw=talking*(.10+.90*(.5+.5*sin(t*22.65+sin(3.6*t)*1.2))*(.86+.14*cos(t*15.21)));
  // Gentle optical push, centered on the speaker's eyes.
  move(902-7*p,240,0,.975+.065*push);
  g.translate(-902,-240);

  function coiffure(){
    // The back of a twisted topknot and a few separate wisps.
    move(957,168,tilt*.24+.027*sin(3.8*t+.3));
    put('M-27 -11C-31 -39 -4 -60 20 -48C45 -49 59 -24 54 -8C61 9 41 30 27 28C12 40 -15 32 -25 15Z',night);
    stroke('M-25 -21C-17 -60 35 -57 44 -30M13 -44C46 -59 69 -9 48 5M43 0C47 23 29 35 6 30','#733342',1.2);
    stroke('M-14 -32C-6 -50 16 -54 26 -45M37 -39Q60 -22 51 -4','#FFE4A0',2.3);
    stroke('M0 -36C34 -49 53 -1 19 18M21 -42Q40 -34 41 -12M-14 -30Q10 -37 20 -21','#633A48',1.45);
    put('M-15 -27C-3 -25 25 1 25 24L17 27Q8 0 -23 -18Z','#D77149');
    stroke('M-18 -22Q12 -9 21 22',saffron,1.8);
    end();
    put('M851 199C842 162 871 135 907 134C944 129 976 160 973 209Q973 244 939 261L891 250L858 231Z',ink);
  }
  function head(){
    move(916,270,tilt);
    g.translate(-916,-270);
    coiffure();
    const skin=lin(840,229,937,251,[[0,'#8F463E'],[.13,'#50283A'],[.42,'#301E36'],[.8,'#131B34'],[1,ink]]);
    // Profile recedes at the bridge of the nose, lips and chin. The jaw opens
    // around a fixed hinge, leaving a thin sliver of the backlight at the lips.
    put('M883 159C860 166 850 182 851 203Q850 208 852 212Q858 220 844 232Q838 237 845 239L850 240Q854 241 851 245L848 248Q848 250 857 250L863 250L866 260L891 272L935 246Q947 210 928 184Z',skin);
    move(906,238,-.088*jaw+.032*(1-jaw));
    g.translate(-906,-238);
    put('M906 228L872 238L861 249L852 252Q849 256 854 258L856 259Q856 270 863 272Q873 275 891 269Q909 267 921 245Z',skin);
    stroke('M852 253Q851 256 855 257M856 262Q856 272 865 272L876 271','#FFB762',1.65);
    end();
    stroke('M851 199L851 208Q851 211 853 213M852 223L843 234Q841 237 845 238L850 239M852 243L849 247','#FFC874',1.7);
    stroke('M858 226Q863 232 872 235','#EF855E35',1.8);
    stroke('M851 208Q857 201 871 207',night,3.7);
    const blink=1-.97*(nod(1.34,.053)+nod(3.68,.059)+nod(5.51,.065));
    move(857,216,0,1,blink);
    put('M-9 -5Q-4 0 1 -2Q8 -3 13 1Q7 1 3 3Q-2 4 -9 -5',night);
    dot(-.4,.28,1.1,1.1,saffron);
    end();
    // Crown, nape and side curls.
    put('M849 196C841 166 876 127 911 134C953 136 976 167 972 202C972 246 952 240 944 266Q932 256 930 238L910 223Q903 205 891 198Q868 193 859 176Z',night);
    put('M847 194C848 157 885 128 919 136Q946 141 955 166Q907 143 869 172L850 191Z','#1B1E37');
    stroke('M846 191C844 156 880 128 916 134Q937 135 946 148','#FFB265',2.5);
    stroke('M835 191Q850 132 901 130M848 167Q881 116 929 141M863 174Q884 206 913 204M955 179Q973 215 950 230','#593343',1.1);
    stroke('M853 178C868 144 918 127 944 154M870 168Q891 145 920 149M873 176Q920 164 933 189M965 188Q976 210 961 228','#8D4A484D',2.2);
    stroke('M861 174C859 190 839 195 844 208M891 193Q904 206 899 228M946 242Q954 252 947 271',night,1.5);
    put('M904 226Q910 207 923 213C938 218 924 243 914 243Q906 243 904 226','#4E2A3C');
    stroke('M910 221Q921 210 924 225M917 224Q912 227 915 235','#AD6048',1.8);
    dot(916,242,3.2,3.2,'#EDAA5E');dot(915,241,1.25,1.25,paperTone);
    end();
  }
  const paperTone='#FFF0BC';

  function palm(openness) {
    // Left hand, palm facing the room. Thumb crosses the tucked little finger.
    // The knuckles rotate towards the audience before the fingertips unfold.
    const skin=lin(-24,0,23,0,[[0,'#7F3742'],[.23,'#44233B'],[.48,'#251C36'],[1,ink]]);
    put('M-12 9Q-12 0 -19 -11L-23 -27Q-23 -35 -15 -42L13 -41Q22 -39 21 -30L19 -15Q16 -5 12 5L12 8Z',skin);
    const fingers=[[-13,-36,-.225,37,5.3],[0,-39,.008,42,5.3],[12,-36,.216,36,5]];
    for(const [j,[x,y,a,h,w]] of fingers.entries()){
      const k=smooth(j*.105,.75+j*.105,openness);
      move(x,y,a*k-.075*(1-k),w/5,(h/38)*(.17+.83*k));
      put('M-6 4Q-6 -9 -5 -16Q-5 -32 -3.9 -36Q0 -42 4 -36Q5 -31 4.7 -18Q6 -8 6 4Z',skin);
      stroke('M-6 1Q-6 -11 -5 -15Q-5 -32 -4 -35Q-2 -40 1 -39','#EF9657',1.5);
      stroke('M-3 -14L1 -14M-2 -24L3 -24','#794047',.9);
      end();
      if(k<.96){
        move(x+1,y+2,-.11,.96,1-k);
        put('M-5 -5Q-4 -11 0 -10Q5 -10 5 -4L5 12Q5 20 0 19Q-5 19 -5 14Z','#382039');
        stroke('M-4 -7Q0 -12 4 -7','#B76246',1.2);
        end();
      }
    }
    put('M18 -33C26 -32 27 -26 23 -20L16 -12Q9 -10 8 -17L13 -28Q15 -33 18 -33Z','#271D36');
    stroke('M16 -32Q25 -34 24 -25L22 -21','#C57146',1.4);
    stroke('M13 -28Q10 -23 8 -17Q8 -12 13 -12','#704049',1.5);
    put('M-12 -1Q-26 -8 -26 -23Q-26 -28 -21 -27L-9 -22L11 -24Q20 -23 16 -17L-2 -11L-9 -4Z','#46263B');
    stroke('M-20 -8L-25 -19Q-28 -30 -18 -26L-9 -22L12 -24','#F6985A',1.6);
    stroke('M-6 -11Q1 -12 13 -17','#231A32',1.2);
    stroke('M-5 -32Q-1 -30 7 -31','#713841',1.2);
    stroke('M-10 -3L-5 -6','#B65548',1.3);
  }

  function arm() {
    const h=lift+.08*settle, ext=smooth(1.94,2.88,t)-smooth(4.27,5.23,t);
    const sx=943,sy=341;
    const ang=1.51-1.086*h+.017*sin(3.7*t);
    const ex=sx+111*cos(ang),ey=sy+111*sin(ang);
    const angle=-1.51+.236*h+.264*sin(PI*lift)+.021*sin(4*t);
    const wristLength=42+83*h;
    const wx=ex+wristLength*cos(angle),wy=ey+wristLength*sin(angle);
    move(sx,sy,ang-PI/2);
    put('M-28 46Q-26 119 -18 126Q-2 142 17 128Q29 117 30 44Z',
      lin(-18,78,24,115,[[0,'#161A35'],[.65,'#221A33'],[1,'#422135']]));
    end();
    move(ex,ey,angle+PI/2,1,wristLength/129);
    put('M-21 8Q-32 -9 -22 -47Q-17 -87 -12 -131L12 -131Q13 -89 21 -46Q30 -15 20 9Q12 28 -2 24Q-14 23 -21 8',
      lin(-27,-21,24,-21,[[0,'#834239'],[.25,'#38223B'],[.52,'#1C1A34'],[1,'#111831']]));
    stroke('M-24 -14C-26 -41 -15 -91 -12 -126','#E8894F',2);
    stroke('M23 -26L16 -85L12 -121','#401F36',1.5);
    end();
    move(wx,wy,-.75+.84*h+.06*sin(t*4.8)*h,.77+.23*h,.64+.36*h);
    palm(ext);
    end();
    // Sleeves foreshorten in perspective and fold into the forearm.
    move(sx,sy,ang-PI/2);
    put('M-34 4C-38 -39 34 -44 35 3Q42 46 32 72Q20 87 -28 79Q-37 50 -34 4Z',
      lin(-36,0,34,0,[[0,'#121A34'],[.4,'#1E2746'],[.9,'#32304B'],[1,'#934247']]));
    put('M-33 62Q-5 73 35 65L35 79Q6 89 -31 79Z',night);
    stroke('M-29 65Q-6 74 34 68','#D37B4C',1.9);
    stroke('M-32 53Q-16 58 22 40M0 51L25 53','#10192D',2);
    stroke('M3 -29Q31 -29 35 3Q38 25 35 48','#FFCE72',2);
    end();
  }
  const dx=5-8*lean+sin(1.7*t),dy=.93*breath;
  move(dx,dy);
  // Torso, collar and throat.
  put('M827 480L832 348Q833 319 873 301L941 285Q993 307 985 368L981 492Z',
    lin(825,350,985,396,[[0,'#5D3542'],[.09,'#20243E'],[.32,ink],[.8,'#202B4B'],[1,'#263250']]));
  stroke('M829 390L833 346Q835 315 884 299','#F5A956',2.8);
  put('M887 246Q897 278 874 301Q884 333 944 290Q932 285 940 239Z',lin(875,275,922,292,[[0,'#9B4A3F'],[.38,'#462337'],[1,night]]));
  put('M880 303L888 343L912 302Z','#F1BE72');
  put('M857 313L873 290L889 307L881 327ZM890 309L941 279L948 298L910 337Z','#2C3554');
  stroke('M873 290L889 307L941 279','#E6A052',1.95);
  stroke('M901 351L901 399M864 337Q844 348 843 374','#394162',1.8);
  dot(909,363,2.4,2.4,'#A48567');
  move(1.3*breath+2.8*emphasis,bob-dy);head();end();
  arm();
  end();

  // Lectern top, flexible microphone and the town's open-book emblem.

  stroke('M791 400Q789 360 784 329Q778 300 798 282',night,6);
  stroke('M789 396Q787 360 782 330Q776 301 795 283','#ED9461',1.5);
  move(804,279,-.48);
  put('M-28 -5L-4 -9L13 -9L13 9L-4 9L-28 5Z',ink);
  dot(12,0,16,12,night);
  stroke('M-26 -5L-5 -8M5 -9Q20 -16 26 -4','#FFB967',1.6);
  line(-4,-7,-4,7,'#A36149',2.5);
  for(let n=0;n<4;n++)line(9+3*n,-7,9+3*n,7,'#27324D',.9);
  end();
  dot(791,393,22,9,'#2F2D49');
  put('M847 351Q827 359 821 380Q809 375 798 385V392H851Z','#1C223F');
  rect(751,395,240,165,lin(747,458,983,458,[[0,'#572B3D'],[.07,'#2B223B'],[.9,'#171C37'],[1,'#39213A']]));
  rect(768,422,206,127,night);
  rect(773,427,196,122,ink);
  rect(729,391,285,23,lin(800,391,800,414,[[0,'#B65D39'],[.28,'#7D3340'],[.36,'#58263A'],[1,'#361E32']]));
  rect(729,390,285,3,'#FFC55E');rect(732,412,279,4,night);
  // Four curled fingertips of the resting hand fold over the lectern lip.
  move(818+.65*breath,388+.8*breath,-.08);
  put('M-18 1 Q-12 -10 2 -9 Q17 -9 23 6L-17 5Z','#372037');
  for(let u=0;u<4;u++) {
    const size = [12,15,14,10][u];
    move(-14+8*u,1,-.2+.12*u);
    dot(0,3,4.4,size*.61,'#221930');
    line(-2,-3,-3,3,'#C26346',1.3);
    dot(0,size-8,2.3,2.7,'#75403E');end();
  }
  stroke('M-17 -2Q-11 -11 2 -9Q12 -9 18 -2','#FFB462',1.5);
  end();
  move(871,466);
  dot(0,-7,12,12,saffron); rect(-14,-8,28,14,ink);
  for(let j=-3;j<=3;j++){
    const theta=j*.386;
    line(sin(theta)*18,-6-cos(theta)*18,sin(theta)*23,-6-cos(theta)*23,saffron,1.85);
  }
  put('M-27 -6Q-11 -6 -2 0L-2 20Q-11 13 -27 13ZM27 -6Q11 -6 2 0L2 20Q12 13 27 13Z',saffron);
  stroke('M-32 0V18Q-10 18 0 25Q10 18 32 18V0','#D2754A',2.6);end();
  end();

  function audience(x,y,k,style,shade,j){
    const sway=sin(t*1.85+j*2.78),turn=.068*sin(t*1.32+j*.9);
    move(x+1.7*sway,y+cos(t*2+j),0,k);
    const faceLeft=x>930?-1:1;
    g.scale(faceLeft,1);
    put('M-92 141Q-91 80 -66 70L-24 52L-16 26L15 24L23 54L65 68Q91 81 96 139Z',shade);
    move(0,24,turn);g.translate(0,-24);
    put('M-35 1Q-39 -26 -16 -37Q14 -50 33 -27Q44 6 23 30Q17 46 0 43Q-27 43 -35 1Z',shade);
    if(style===1) {
      put('M-35 3Q-46 -29 -22 -39Q4 -58 36 -29C15 -26 27 16 32 24Q35 52 45 61L-48 64Q-38 49 -35 3Z',shade);
      dot(-32,-38,15,17,shade);
    } else if(style===2){
      for(let n=0;n<11;n++)dot(cos(n*.4-.37)*32,-sin(n*.4-.37)*35,8+n%6,11+n%4,shade);
    } else if(style===3){
      put('M-31 8Q-41 -24 -22 -39Q-12 -47 9 -43Q20 -49 40 -48L31 -41L42 -41Q41 -27 28 -23L34 -10Z',shade);
      rect(21,-3,23,4,shade);dot(34,5,5,10,shade);
    } else if(style===4) {
      put('M-34 -5Q-36 -52 6 -44Q34 -45 36 5L49 60Q20 80 3 62Q-19 86 -55 62Z',shade);
    }
    if(style===0||style===3){dot(-35,4,5.5,11,shade);dot(34,3,5.5,11,shade);}
    if (k>.79) {
      const edge=k>1?'#C964463D':'#EF87532B';
      if(style===1)stroke('M-21 -38Q6 -58 34 -30M-32 -54Q-44 -54 -46 -38',edge,1.6);
      else if(style===2)stroke('M-19 -42Q-12 -49 -4 -45M3 -44Q16 -53 21 -39M26 -29Q35 -34 37 -27',edge,1.3);
      else if(style===3)stroke('M-28 -26Q-19 -47 8 -43Q22 -49 38 -48',edge,1.6);
      else if(style===4)stroke('M-31 -22Q-13 -56 13 -41',edge,1.9);
      else stroke('M-27 -27Q-11 -47 16 -37Q23 -36 31 -26',edge,1.4);
    }
    end();end();
  }
  const near=['#0C152F','#111937','#101731','#101630','#0F152C'];
  // Leave a central sightline towards the lectern, then let closer heads slide
  // faster than the warm rows beyond them.
  for(let j=0;j<22;j++) {
    const x=26+60*j-5*p;
    audience(x,494+52*Math.exp(-((x-862)**2)/5100)+17*sin(j*.87)+4*(j%3),.67+.055*sin(j*3),j%5,'#5C2B44',j);
  }
  for(let j=0;j<17;j++){
    const x=4+84*j-16*p;
    audience(x,525+27*Math.exp(-((x-862)**2)/7980)+15*sin(j*3.4)+9*(j%3),.89+.08*cos(j*1.56),(j+2)%5,'#2E213E',j+4);
  }
  for(let j=0;j<13;j++){
    const x=57+110*j-29*p;
    audience(x,561+27*cos(j*4.65),1.22+.113*cos(j*2.75),(j+4)%5,near[j%5],j+8);
  }
  rect(0,620,1280,100,night);
  g.restore();
}
