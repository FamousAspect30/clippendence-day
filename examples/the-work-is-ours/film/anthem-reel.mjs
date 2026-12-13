import {createCanvas,Path2D} from '@napi-rs/canvas';
import {mkdirSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {cut} from '../anthem.mjs';
const output=fileURLToPath(new URL('../../../dist/anthem/', import.meta.url));
mkdirSync(output,{recursive:true});
const shots=cut(20);
const PI=Math.PI, tau=2*PI, {sin,cos,pow,exp,abs}=Math;
const mode=process.argv[2],W=1920,H=1080,FPS=30;
const canvas=createCanvas(W,H), g=canvas.getContext('2d');
const black='#10182F', white='#FFFFFF',green='#ADFF66', gray='#515A64',pale='#C5CBD6';
const clamp=x=>Math.min(1,Math.max(0,x)), lerp=(x,y,v)=>x+(y-x)*v;
const Q=(x,a,b)=>clamp((x-a)/(b-a));
function S(x,a,b){const v=Q(x,a,b);return v*v*(3-2*v)}
const ease=(x,a,b)=>1-Math.pow(1-Q(x,a,b),4);
const smooth=(x,a,b)=>{const v=Q(x,a,b);return v<.5?16*v**5:1-(-2*v+2)**5/2};
const snap=(t,a,b)=>{const v=Q(t,a,b);return 1+2.4*(v-1)**3+1.4*(v-1)**2};
let z=13174;
const random=()=>((z=Math.imul(z,1664525)+1013904223>>>0)/4294967296);
const stars=Array.from({length:670},()=>[random()*1460-90,random()*780-35,.14+random()**4*1.26,random(),random()*10]);
const push=(x,y,sc,rot=0,ys=sc)=>{g.save();g.translate(x,y);g.rotate(rot);g.scale(sc,ys)};
const pop=()=>g.restore();
function fade(o,cb){if(o<.003)return;g.save();g.globalAlpha*=clamp(o);cb();g.restore()}
function rect(x,y,w,h,color,r=0){g.fillStyle=color;if(!r)g.fillRect(x,y,w,h);else{g.beginPath();g.roundRect(x,y,w,h,r);g.fill()}}
function ellipse(x,y,rx,ry,c,stroke=0,a=0,b=tau,angle=0){
 if(rx<=0||ry<=0||b<=a)return;
 g.beginPath();g.ellipse(x,y,rx,ry,angle,a,b);
 if(stroke){g.lineWidth=stroke;g.strokeStyle=c;g.stroke()}else{g.fillStyle=c;g.fill()}
}
function line(x,y,X,Y,c,w=1){g.beginPath();g.moveTo(x,y);g.lineTo(X,Y);g.strokeStyle=c;g.lineWidth=w;g.stroke()}
function grad(x,y,X,Y,stops){
 const p=g.createLinearGradient(x,y,X,Y);
 stops.forEach((k,i)=>Array.isArray(k)?p.addColorStop(k[0],k[1]):p.addColorStop(i/(stops.length-1),k));return p;
}
function glow(x,y,rx,ry,c,amount=1){
 if(rx<.1||ry<.1||amount<.004)return;
 push(x,y,rx,0,ry);
 g.globalAlpha*=clamp(amount);
 const p=g.createRadialGradient(0,0,0,0,0,1);
 p.addColorStop(0,c);p.addColorStop(.27,c+'9C');p.addColorStop(.65,c+'2B');p.addColorStop(1,c+'00');
 rect(-1,-1,2,2,p);pop();
}
function text(str,x,y,size,c=black,weight=700,spacing=-.046,align='center',family='Arial'){
 g.font=weight+' '+size+'px "'+family+'"';g.textAlign=align;g.textBaseline='alphabetic';
 g.letterSpacing=size*spacing+'px';g.fillStyle=c;
 g.fillText(str,x+(align==='center'?spacing*size*.5:0),y+size*.34);
}
function title(str,time,start,x,y,size,c=black,opts={}){
 const a=S(time,start,start+(opts.duration??.34)),v=ease(time,start,start+.72);
 fade(a,()=>text(str,x,y+(1-v)*(opts.offset??26),size,c,opts.weight??700,opts.spacing??-.046,opts.align??'center',opts.font??'Arial'));
}

const ink=black,dusk='#212C50',blue='#344678',cloud='#B8C9E6',paper='#FFFAEB',ivory='#FFF2D2',gold='#FFD374',coral='#FF734D',red='#A53822',wood='#AA5230',slate='#40506C';
const at=(x,y,w,h,c,r)=>rect(x-w/2,y-h/2,w,h,c,r)
const circle=(x,y,r,c,w=0)=>ellipse(x,y,r,r,c,w);
function poly(arr,c){g.beginPath();g.moveTo(...arr[0]);for(let p of arr.slice(1))g.lineTo(...p);g.closePath();g.fillStyle=c;g.fill()}
function curve(path,c,w=0){const p=new Path2D(path);if(w){g.strokeStyle=c;g.lineWidth=w;g.stroke(p)}else{g.fillStyle=c;g.fill(p)}}
function crop(x,y,w,h,r=0){g.save();g.beginPath();if(r)g.roundRect(x,y,w,h,r);else g.rect(x,y,w,h);g.clip()}
function left(str,x,y,size,c=ink,b=700,sp=-.05,f='Arial'){text(str,x,y,size,c,b,sp,'left',f)}
function right(str,x,y,size,c=ink,b=700,sp=-.035){text(str,x,y,size,c,b,sp,'right')}
function reveal(str,t,start,x,y,size,c=ink,weight=700,f='Arial',sp=-.05){
 const q=ease(t,start,start+.78);
 crop(x-size*.12,y-size*.75,1170,size*1.39);
 fade(S(t,start,start+.32),()=>left(str,x,y+(1-q)*size,c===gold?size:size,c,weight,sp,f));pop()
}
function kicker(str,t,s,x,y,c){fade(S(t,s,s+.55),()=>{const v=ease(t,s,s+.67);line(x,y,x+v*38,y,c,2);left(str,x+54,y,16,c,700,.12)})}
function trail(x,y,r,thick,c,t){if(t<=0)return;g.save();g.lineCap='round';ellipse(x,y,r,r,c,thick,-PI/2,-PI/2+tau*Math.min(t,1));g.restore()}
function bg(c){rect(0,0,1280,720,c)}
function shade(c='#0D162F29',b=23,x=0,y=14){g.shadowColor=c;g.shadowBlur=b;g.shadowOffsetX=x;g.shadowOffsetY=y}
const dust=Array.from({length:87},()=>[random(),random(),random(),random()]);
function motes(t,c=gold,opacity=.52){
  for(const [x,y,k,q] of dust){const v=(y-t*.016*(k+.35)+15)%1;fade((.34+.29*sin(t*2+q*19))*opacity,()=>circle(x*1280+14*sin(q*14+t*.7),v*720,k*1.6+.18,c))}
}
const grain=createCanvas(640,360),gr=grain.getContext('2d');{
 const d=gr.createImageData(640,360)
 for(let i=0;i<d.data.length;i+=4){let a=random();d.data[i]=d.data[i+1]=d.data[i+2]=a>.5?255:0;d.data[i+3]=abs(a-.5)*12}
 gr.putImageData(d,0,0)
}
function finish(){g.globalAlpha=.68;g.drawImage(grain,0,0,1280,720);g.globalAlpha=1}
function bird(t,x,y,k){
  push(x,y,k,-.14);g.lineCap='round';g.lineJoin='round';const d=10*sin(t*5+1)-5;
  curve('M-24 '+d+' Q-14 '+(d*.8-4)+' 0 1 Q10 '+(d*.9-4)+' 23 '+(d-2),ivory,2.6);pop()
}
function hill(y,r,shift,col){
  g.beginPath();g.moveTo(-50,750);
  for(let x=-50;x<1360;x+=5)g.lineTo(x,y+r*(sin((x+shift)*.008)*.63+cos((x+shift*1.4)*.005)*.44));
  g.lineTo(1350,760);g.closePath();g.fillStyle=col;g.fill();
}
function pine(x,y,h,col){rect(x-1,y-20,2,20,col);for(let j=0;j<3;j++){const w=h*(.115+.035*j);poly([[x,y-h*(1-j*.2)],[x+w,y-h*(.51-j*.23)],[x-w,y-h*(.51-j*.23)]],col)}}
function school(t){
 const rise=S(t,-.6,5.85),dawn=ease(t,-.15,4.8),zoom=smooth(t,5.18,6.45),x=903,y=362;
 bg(grad(0,0,260,720,['#080E20','#1A2340','#52405B','#FF9160']));
 for(const [X,Y,r,v,ph] of stars.slice(0,366)){
   if(Y<390)fade((.46+sin(ph*20+t*.95)*.27)*(1-rise*.65),()=>circle(X,Y,r,paper))
 }
 glow(930,364,851,626,'#F4674C',.55);
 push(x,y,1.04-.084*dawn+.076*rise+zoom*4.6);g.translate(-x,-y);
 const sun=566-237*dawn-40*rise;
 for(let i=3;i>=0;i--){
    const r=[193,232,273,318][i];
    circle(x,sun,r+5*sin(i+t*.7),[grad(0,sun-190,0,sun+150,['#FFEDA3','#FFB25D']),grad(0,98,0,523,['#FF9870','#FF5F3D']),'#F87A6551','#FF927A22'][i]);
 }
 glow(x,sun,265,253,'#FFDB85',.47);
 for(let i=0;i<8;i++){let u=t*6*(1+i%3)+i*209%526;rect(520+u,210+i*38,160+(i%4)*51,i===2?5:2,'#FFE6BD3D',2)}
 hill(481,56,120+t*1.8,'#7D5170');hill(498,64,493-t*3.4,'#533D61');
 for(let i=0;i<62;i++){let xx=427+i*15-t*1.12;pine(xx,509+sin(i*.15)*12,20+52*abs(sin(i*2.73)*cos(i*.19)),'#363657')}
 hill(527,47,409-t*4,'#2B3559');
 for(let i=0;i<10;i++)pine(602+i*68,549,67+44*cos(i*2.8),'#1B2947');
 push(x,547,.93+.045*rise);
 const wall=grad(-230,-70,235,-140,['#1D2949','#0D172F','#152241']);
 rect(-217,-121,434,127,wall);
 for (let i=0;i<10;i++)rect(-214,-109+i*11,428,1,'#B8C9E60F');
 poly([[-242,-119],[-157,-171],[150,-171],[242,-119]],ink);
 line(-243,-120,-157,-172,'#FFC973',2);line(153,-172,242,-119,'#FFC973',2);
 for(let i=0;i<18;i++){let q=i*16-138;line(q,-165,q*1.3,-124,'#304060',.7)}
 rect(-243,-122,486,9,'#0B142A');
 rect(-66,-242,132,245,grad(-67,-135,67,-135,['#243053','#14203B','#101931']));
 rect(-45,-268,90,28,dusk);
 poly([[-84,-244],[0,-317],[84,-244]],'#111C36');rect(-86,-247,172,9,ink);
 line(-85,-247,0,-319,'#FFE19A',3);line(0,-319,85,-247,'#FFD374',3);
 line(0,-319,0,-384,ink,4);circle(0,-385,3.8,gold);
 for(let i=0;i<62;i++){const f=j=>j/62*6*sin(t*3-j*.1);rect(i,-379+f(i),1.18,29+.12*f(i),i<6?red:'#B53827')}
 for(const sign of [-1,1])for(let i=0;i<3;i++){
    const X=sign*(93+i*48); const a=S(t,.95+i*.3+(sign>0?.15:0),1.7+i*.3);
    if(a>0)glow(X,-65,42,56,'#FFAB48',a*.44)
    at(X,-60,27,55,'#070F25',2);fade(a,()=>at(X,-60,25,54,grad(0,-88,0,-27,[paper,'#FFB04A']),1));
    line(X,-88,X,-30,ink,2.8);line(X-13,-64,X+13,-64,ink,3.5);at(X,-32,34,4,blue);
 }
 at(0,-37,64,79,coral);circle(0,-77,32,coral);
 const a=S(t,3.4,5.65);
 rect(-31,-74,62,74,grad(0,-77,0,0,['#FF9F4F','#FF7044']));rect(-31*a,-74,62*a,74,gold);
 line(0,-108,0,-75,ink,3);line(-32,-75,32,-75,ink,3);
 for(let i=0;i<3;i++)at(0,2+i*6,88+i*20,5,i===2?coral:gold);
 const cy=-183;
 circle(0,cy,45,'#070F25');circle(0,cy,40,paper);
 for(let i=0;i<12;i++)line(sin(i*PI/6)*32,cy+cos(i*PI/6)*32,sin(i*PI/6)*37,cy+cos(i*PI/6)*37,'#9E612D',1.6);
 const phase=-.34+.34*ease(t,.35,1.72);
 line(0,cy,31*sin(phase),cy-31*cos(phase),ink,3.5);line(0,cy,-18,cy+10,ink,5);circle(0,cy,4.1,coral);
 for(let j=0;j<3;j++){const k=Q(t,.84+j*.23,2.12+j*.23);fade((1-k)*.73,()=>circle(0,cy,46+k*94,gold,2.7-k*2.4))}
 pop();
 pop();
 bg(grad(0,0,710,0,['#0B132A','#11182FE8','#11182F00']));
 for(const [j,u] of [0,1,2].entries())bird(t+u*.25,487+t*37+u*52,163+u*24-t*11+4*sin(t),.74-u*.115);
 motes(t,gold,.63);
 fade(1-S(t,5,5.7),()=>{
   kicker('MONDAY MORNING',t,.3,76,152,gold);
   reveal('The work',t,.48,68,267,102,paper);
   reveal('is ours.',t,.84,68,366,101,paper,'italic 400','Georgia',-.052);
   fade(S(t,2.4,2.87),()=>left('30 children.',77,496,37,cloud,400,-.022));
   line(76,625,76+1090*ease(t,.6,3.5),625,'#7C88A2',1);
   for(let i=0;i<3;i++)circle(1169+i*19,625,4.5*ease(t,3.04+i*.15,3.48+i*.15),gold)
 });
 circle(x,y,1220*smooth(t,5.42,6.01),paper)
}


function aerial(x,y,sc,accent,v,j,t){
 push(x,y,sc);
 const d=accent?coral:ink;
 poly([[-35,13],[-18,33],[50,33],[35,14]],'#2517231E');
 at(0,8,34,46,accent?'#AB3823':'#3E5173',7);
 at(0,28,34,6,accent?'#DB4825':blue,3);
 at(0,2,70,40,accent?'#9B3219':'#080D20',4);
 at(0,-1,70,39,accent?grad(0,-21,0,19,['#FFA369','#F15B38']):grad(-40,-18,31,24,['#26395B',ink]),4);
 line(-30,-16,30,-16,accent?'#FFDD9977':'#949FB234',1);
 if (j%5!==0) {
   push(j%2? -9:7,-3,1,.12*sin(j*.7+2));
   rect(-10,-8,21,17,j%4===0?'#FFCC77':'#FFF3D9',1);
   for(let k=0;k<3;k++)line(-6,-4+k*4,5,-4+k*4,'#34467865',.85);
   pop();
   push(j%2? 11:-13,-3,1,-sin(j)*.5);line(0,-8,0,6,'#FFBC5E',2);line(0,6,0,8,'#FF7043',2);pop();
 }
 if(v){const Y=26+1.45*sin(t*2+j*.661);
   at(0,31,28,10,j%5===1?'#BC8054':(accent?red:'#596E87'),5);
   circle(0,Y,10,accent?wood:'#334879');ellipse(-2,Y-2,8,6,accent?'#DB7043':'#456097')
 }
 pop();
}
function room(t,full=false){
 const mix=full?1:0;
 bg(grad(0,0,1280,718,full?['#FFFBEA','#FFF2D2','#FFE6A8']:['#FFFAEB','#FFF9EA','#F6E7C9']));
 const tt=full?t+3:t;
 for(let i=0;i<10;i++){let x=290+i*165+tt*8;poly([[x,0],[x+101,0],[x-386,720],[x-490,720]],full?'#FFFBE72F':'#FFFFFE4D')}
 const move=full?ease(t,0,1):ease(t,0,.68);
 push(888,350,.98+.018*move+t*.004);g.translate(-888,-350);
 for(let j=0;j<30;j++){
   const row=Math.floor(j/6),col=j%6,X=648+col*96,Y=139+row*100;
   const extra=j>=27,m=extra?j-27:j,a=full?(extra?.62+m*.36:-1):extra?2.42+.45*m:.026*j;
   let q=snap(t,a,a+.59);
   if(t<=a)continue;
   if(extra&&!full){
      push(X,Y,q);
      g.setLineDash([6,4]);g.strokeStyle=red;g.lineWidth=2;g.strokeRect(-34,-19,68,39);g.setLineDash([]);
      line(-8,0,8,0,red,2.2);line(0,-8,0,8,red,2.2);pop()
   } else aerial(X,Y-(1-q)*38,q,extra,true,j,t);
 }
 pop();
 if(!full){
   kicker('THE CLASSROOM',t,.04,80,131,red);
   reveal('30 children.',t,.1,73,258,73);
   reveal('27 desks.',t,.62,73,339,73);
   reveal('3 short.',t,2.27,71,466,83,red,700);
   const br=ease(t,3.4,4.08);
   line(898,603,898+266*br,603,red,2);
   line(898,603,898,603-br*10,red,2);line(898+266*br,603,898+266*br,603-br*10,red,2)
 }else{
   const y=207-97*ease(t,0,1.79);
   crop(65,0,412,174);
   circle(224,y+1,108,'#FFD58D');circle(224,y+1,79,coral);
   pop();line(77,174,452,174,'#B76A3C',2);
   for(let i=0;i<3;i++){let k=84-23*i+4*sin(i+t*2);line(224-k,195+i*12,224+k,195+i*12,coral,2)}
   reveal('Everyone',t,.31,71,313,78);
   reveal('gets a seat.',t,.69,70,401,77,ink,'italic 400','Georgia');
   fade(S(t,.84,1.3),()=>left('ONLYOFFICE Desktop Editors',76,522,30,ink,700,-.033));
   fade(S(t,1.19,1.66),()=>{left('onlyoffice.com/desktop',76,578,29,red,700,-.025);line(76,605,76+305*ease(t,1.35,2.21),605,red,1.9)});
   fade(S(t,1.55,1.95),()=>left('Independent concept by FamousAspect, LLC',77,666,15,slate,400,.001))
 }
}

import { student } from './anthem-student.mjs';

const tools=[
 ['Word','Document','.docx','#769FF9'],['Excel','Spreadsheet','.xlsx','#7DDFC5'],
 ['PowerPoint','Presentation','.pptx','#FFB267'],['Adobe Acrobat Standard','PDF','.pdf','#FF8E79']
];
function pageIcon(x,y,tint=paper,k=1){
 push(x,y,k);poly([[-15,-20],[6,-20],[15,-11],[15,20],[-15,20]],paper);
 poly([[6,-20],[6,-11],[15,-11]],tint);
 for(const [i,w] of [16,18,12].entries())rect(-9,-4+i*6,w,2,blue,1);pop()
}
function foot(t,i){
 const [from,to,ext,tint]=tools[i];
 rect(0,604,1280,116,'#0B1329');
 line(0,604,1280,604,'#344160',1.5);
 const q=ease(t,.04,.65);
 rect(0,603,1280*q,3,tint);
 fade(S(t,0,.3),()=>left(from,67,661,i===3?23:27,cloud,400,-.021));
 fade(S(t,.14,.54),()=>{const a=366+54*q;line(366,661,a,661,tint,2.6);line(a-10,651,a,661,tint,2.5);line(a-10,671,a,661,tint,2.5)});
 fade(S(t,.26,.62),()=>{left('ONLYOFFICE '+to+' Editor',462+(1-q)*28,660,30,paper,700,-.042);pageIcon(1098,660,tint,.79);left(ext,1125,661,22,tint,700,-.02)})
}
function boxShadow(x,y,w,h,r,col){
 g.save();shade('#1D142713',66,4,28);rect(x,y,w,h,col,r);pop();
 g.save();shade('#231A1947',19,4,10);rect(x,y,w,h,col,r);pop()
}
function typed(s,t,a,b,x,y,size,weight=400,c=ink,show=true){
 const part=s.slice(0,Math.floor(s.length*Q(t,a,b)));
 if(t<a)return;
 left(part,x,y,size,c,weight,-.026,'Georgia');
 const width=g.measureText(part).width;
 if(show&&(t<b||cos((t-b)*8)>-.18))rect(x+width+4,y-size*.46,2,size*.94,red)
}
function seal(t,x,y){
 const k=snap(t,3.4,3.92);if(k<.002)return;
 push(x,y,k,sin((1-k)*2));circle(0,0,41,ink);circle(0,0,35,gold,1.3);
 for(let i=0;i<24;i++)circle(31*cos(i*tau/24),31*sin(i*tau/24),.75,gold);
 circle(0,-15,3,gold);
 curve('M-16 9 Q-10 4 -10 -4 C-10 -18 10 -18 10 -4 Q10 4 16 9 Z',gold);
 at(0,11,32,2.5,gold,1);circle(0,16,3,gold);pop()
}
function longSun(t,x,y,R){
 circle(x,y,R+45,'#FFCE87');circle(x,y,R,grad(0,y-R,0,y+R,['#FF9252','#EE473B']));
 for(let j=0;j<6;j++){let Y=228+j*18+t*2;rect(553,Y,682,2+j,'#FFDD9C51')}
}
function letter(t){
 bg(grad(0,115,1030,620,['#FFF3CF','#FFE0A5','#FFB15A']));
 longSun(t,944-6*t,310,273+9*sin(t));
 motes(t,paper,.55);
 const q=ease(t,0,.84);
 push(819+(1-q)*242,305+102*(1-q)+5*sin(t*.78),.95+.046*q+t*.004,.096*(1-q)-.021+.0047*t);
 boxShadow(-282,-236,558,478,3,'#F0CA88');
 push(-4,-5,1,-.027);boxShadow(-282,-237,562,478,3,'#F7DDA5');pop();
 boxShadow(-282,-243,564,486,2,grad(-282,-240,280,240,['#FFFEF8','#FFF9E7']));
 left('ROOM   3',-224,-182,17,slate,700,.13);
 line(-224,-146,224,-146,'#D0C3A7',1.5);
 typed('Dear neighbors,',t,.43,1.61,-224,-77,35,400,ink,t<1.61);
 typed('We need three desks.',t,1.72,2.94,-224,-7,38,700,ink,t<2.94);
 typed('Can you help?',t,3.01,3.72,-224,47,35,400,ink,t<3.72);
 typed('With thanks, Room 3',t,3.98,4.94,-224,158,28,'italic 400',slate);
 seal(t,203,-152);pop();
 kicker('THE LETTER',t,0,73,123,red);
 reveal('A teacher',t,.1,67,224,78);
 reveal('writes.',t,.35,66,303,82,ink,'italic 400','Georgia');
 fade(S(t,1.8,2.2),()=>left('One letter to the block.',73,425,27,wood,400,-.02));
 foot(t,0)
}
function pointer(x,y,k){
 push(x,y,k,-.17);
 g.save();shade('#0D122659',5,2,4);curve('M0 0L0 37L9 28L16 42L23 39L16 25L29 25Z',ink);pop();
 curve('M0 0L0 37L9 28L16 42L23 39L16 25L29 25Z',white,1.8);pop()
}
function quote(t){
 bg(grad(0,0,1080,780,['#141D3A','#253762','#14213C']));
 glow(930,280,756,590,'#6D8DC1',.34);
 for(let i=0;i<13;i++){let x=351+i*80+t*5;line(x,0,x-274,620,'#DFEEE908',1)}
 const a=ease(t,0,.69),q=S(t,3.2,3.6);
 push(854,304+100*(1-a),a*.068+.912+.005*t);
 boxShadow(-343,-211,686,421,14,paper);
 crop(-343,-211,686,421,14);
 rect(-343,-211,686,61,ink);
 for(let i=0;i<3;i++)circle(-309+i*18,-181,5.2,['#F87548',gold,'#78C9AB'][i]);
 left('CLASSROOM QUOTE',-227,-181,15,paper,700,.124);
 for(const [j,x] of [39,303].entries())right(['B2','C2'][j],x,-181,18,gold);
 for(let i=0;i<3;i++){
  const Y=-112+i*88;
  if(i===0)rect(-343,-150,686,80,'#E3E8ED');
  line(-343,Y+42,343,Y+42,'#C7C9CE',1.5)
 }
 for(const X of [-86,85])line(X,-150,X,40,'#C7C9CE',1.5);
 left('Item',-310,-108,24,slate);right('Quantity',53,-108,24,slate);right('Unit price',305,-108,24,slate);
 left('Desk',-310,-10,34);
 fade(S(t,.45,.85),()=>right('3',53,-10,36));
 fade(S(t,1.46,1.94),()=>right('$90',305,-10,36));
 rect(-325,58,650,133,'#EEE7D4',4);fade(q,()=>rect(-325,58,650,133,gold,4));
 const f='=B2*C2';left(f.slice(0,Math.floor(Q(t,2.25,3.25)*6)),-294,123,34,ink,400,0);
 const p=Q(t,3.22,3.82);fade(q,()=>{
   right('$'+Math.round(270*ease(t,3.23,3.79)),299,121,65);
   g.strokeStyle=red;g.lineWidth=3.5;g.strokeRect(79,58,246,133);at(325,191,13,13,red,2)
 });
 pop();
 const X=lerp(48,303,S(t,1,1.46))-12,Y=14;
 if(t>.22&&t<3.24) {
   const idx=t<1.26?0:1; const xx=idx?86:-85,ww=idx?256:170;
   g.lineWidth=3;g.strokeStyle=idx?'#117856':'#456EB9';g.strokeRect(xx,-69,ww,107);
 }
 fade(S(t,.15,.4)*(1-S(t,4.59,4.96)),()=>pointer(lerp(X,250,S(t,2.73,3.22)),lerp(Y,154,S(t,2.73,3.22)),.90-.21*sin(PI*p)));
 pop();
 kicker('THE QUOTE',t,0,73,124,gold);
 reveal('A parent',t,.08,67,224,79,paper);
 reveal('prices it.',t,.35,66,305,78,paper,'italic 400','Georgia');
 fade(S(t,1.6,1.94),()=>left('$90 for each desk.',73,421,29,gold,400,-.016));
 foot(t,1)
}
function town(t){
  g.save();student(g,t);pop();
  kicker('AT THE TOWN MEETING',t,.01,71,109,ink);
  reveal('A seat for',t,.22,63,234,93);
  reveal('everyone.',t,.62,62,334,97,ink,'italic 400','Georgia');
  foot(t,2)
}
function sign(t){
 bg(grad(0,0,1180,720,['#FEC987','#FFEBC4','#FFF5DA']));
 circle(203,196,309+10*cos(t*.6),'#F6794666');
 const v=ease(t,0,.7);
 push(391-217*(1-v),302+14*(1-v),.956+v*.027+.006*t,-.056*(1-v)-.02+.006*t);
 boxShadow(-292,-249,581,501,4,'#FFFFF9');
 rect(-292,-249,581,11,coral,3);
 left('Purchase approval',-238,-172,43);
 line(-236,-122,236,-122,ink,2);
 left('3 classroom desks',-235,-73,27,slate,400,-.028);
 right('$270',234,-73,32);
 g.strokeStyle=slate;g.lineWidth=2.2;g.strokeRect(-235,-14,34,34);left('Approved',-181,2,28);
 line(-234,148,229,148,'#A6AFBF',1.2);
 left('Signature',-235,184,18,slate,400,-.012);
 const k=ease(t,.56,1.02),h=ease(t,.71,1.17);
 g.lineCap='round';
 line(-230,1,-230+11*k,1+11*k,red,4.7);
 if(h>0)line(-219,12,-219+26*h,12-29*h,red,4.7);
 const u=S(t,.98,2.6),url='M-220 124 C -91 -60 -224 187 -190 124 S-109 30 -153 103 Q-177 144 -149 116 Q-134 104 -141 122 C-144 130 -104 105 -115 114 Q -124 139 -69 104 Q-51 100 -75 122 C 11 3 34 37 -14 71 C-69 102 -111 79 -49 114 Q-3 146 8 109 Q23 82 5 119 T37 104 Q22 125 49 109 T59 117 Q83 105 92 117 C101 124 122 98 144 106';
 g.save();g.setLineDash([u*1020,1300]);curve(url,'#25448A',3.2);pop();
 const j=S(t,2.18,2.75);line(-107,136,-107+j*320,136-j*17,'#25448A',2.2);
 line(-107+j*320,136-j*17,-107+j*320,136-j*17,'#25448A',2.2);
 pop();
 kicker('THE VOTE',t,0,756,119,red);
 reveal('The town',t,.07,748,217,80);
 reveal('signs off.',t,.4,747,305,83,ink,'italic 400','Georgia');
 fade(S(t,1.75,2.21),()=>left('One order. Three desks.',755,417,28,wood,400,-.02));
 foot(t,3)
}


function suite(t){
 bg(grad(0,0,0,720,['#0D1530','#1B2645','#0E1630']));
 const rise=ease(t,0,1.84),Y=501-210*rise-9*t;
 glow(640,322,617,430,'#E4694C',.44);
 motes(t,ivory,.68);
 crop(0,0,1280,346);
 for(let j=3;j>=0;j--){
    const y=Y+(rise-1)*15*j;
    circle(640,y,174+j*36,[grad(0,130,0,370,['#FFF1AB','#FFB34D']),coral,'#FD8D6661','#FF976734'][j]);
    circle(640,y,178+j*36,'#FFD37482',.75)
 }
 for(let i=0;i<7;i++)rect(316+i*38+t*5,275+14*i,640-i*73,1+.6*i,'#FFE5B530');
 const q=ease(t,.35,1.22);
 fade(S(t,.35,.95),()=>text('$0',640,241+120*(1-q)+2.2*sin(t),144,ink,700,-.08));
 pop();
 rect(0,346,1280,374,grad(0,346,0,700,['#192140',ink,'#060F24']));
 line(160,346,1120,346,grad(160,0,1120,0,['#F4BC6900',gold,'#F4BC6900']),1.5);
 glow(641,345,520,29,'#FF8D4D',.28);
 for(let i=0;i<6;i++) {
    let len=160-(i*25),x=640+12*sin(i+t*2);
    rect(x-len,353+i*5,len*2,.95,'#FCC67442')
 }
 title('ONLYOFFICE Desktop Editors',t,.23,640,430,65,paper);
 title('Free. Open source. Local files.',t,1.09,640,505,32,gold,{spacing:-.017,weight:400});
 for(let [i,[,,ext,col]] of tools.entries()){
    let a=1.37+i*.21,k=ease(t,a,a+.6);
    fade(S(t,a,a+.53),()=>{
      push(363+i*165,608+23*(1-k),1,-.05*(1-k));
      pageIcon(-18,0,col,1.07);left(ext,12,1,25,paper,700,-.026);
      pop()
    });
 }
}
function price(t){
 bg(grad(0,0,1250,712,['#FFFDF3','#FFF8E9','#FFEFCD']));
 reveal('Two renewals. One year.',t,0,73,78,55);
 fade(S(t,0,.42),()=>left('U.S. individual plans at regular renewal rates, before tax',77,151,24,slate,400,-.014));
 line(75,203,75+1130*ease(t,0,.76),203,ink,2);
 const labels=[['Microsoft 365 Personal','Word, Excel and PowerPoint in one plan','$99.99'],['Adobe Acrobat Standard','$14.99 per month × 12 on the annual plan','$179.88']];
 for(let i=0;i<2;i++){
    const a=.16+i*.76, k=ease(t,a,a+.59),Y=265+i*142;
    const [name,sub,amt]=labels[i];
    fade(S(t,a,a+.4),()=>{
      push(74,Y+16*(1-k),1);
      left(name,0,0,35,ink,700,-.03);
      left(sub,2,49,24,slate,400,-.017);
      right(amt,1125+25*(1-k),16,55,ink,700,-.043);
      pop()
    })
 }
 line(75,353,75+1130*ease(t,.28,.92),353,'#D2BE9B',1);
 const k=ease(t,1.8,2.54),y=720-k*210;
 rect(0,y,1280,244,ink);
 line(75,y,75+1130*k,y,gold,2);
 left('Potential annual savings',73,y+74,40,paper,700,-.04);
 left('If you replace both paid plans at renewal',75,y+135,24,cloud,400,-.022);
 right('$279.87',1198,y+88,100,gold,700,-.064);
 const v=S(t,2.4,3.18);
 line(852,y+155,852+334*v,y+155,coral,4);
 fade(S(t,2.27,2.81),()=>left('Check your cloud storage, AI and signing needs separately.',76,y+179,17,cloud,400,-.004))
}


function desk(x,y,t,a,index){
 const p=Q(t,a-.56,a),d=Math.max(0,t-a);
 if(p<=0)return;
 const impact=Math.abs(sin(d*18))*Math.exp(-9*d);
 const Y=y-480*(1-p*p)-35*impact;
 const s=1+(1-p)*.33;
 fade(S(t,a-.4,a+.21),()=>{ellipse(x,y+3,140-30*(1-p),17,'#08122899');glow(x,y+3,170,28,'#020511',p*.72)});
 const angle=(index-1)*(-.27+.14*sin(t*1.7))+.019*sin(index+t),jitter=sin(Math.min(d*22,PI))*exp(-d*10)*.044;
 push(x,Y,s,(1-p)*.16*(index-1)+jitter);
 // Perspective projection of each rigid part. Painter's order by local depth.
 const faces=[],phi=angle+(1-p)*.65;
 function project(u,v,w){
    const X=u*cos(phi)+w*sin(phi),Z=w*cos(phi)-u*sin(phi);
    const ratio=1200/(1200-Z);
    return [X*ratio,(-v+Z*.31)*ratio];
 }
 function solid(X,V,Z,W,H,D,colors) {
   const pts=[];
   for(let i=0;i<8;i++){
     const u=X+((i&1)?W:-W)/2,v=V+((i&2)?H:-H)/2,w=Z+((i&4)?D:-D)/2;
     pts.push(project(u,v,w))
   }
   const fill=(idx,c)=>poly(idx.map(i=>pts[i]),c);
   fill([4,5,7,6],colors[0]);fill(phi>0?[0,4,6,2]:[1,5,7,3],colors[1]);
   fill([2,6,7,3],colors[2]);
 }
 const frame=['#B95036','#7E3133','#FF9161'], oak=['#ED7145','#9B3F31','#FFCE80'],sunny=['#F6A55E','#C06139','#FFE4A1'];
 const leg=['#BA693E','#814231','#FFCC77'];
 for(const u of [-54,54]){
   solid(u,99,-78,9,198,10,leg);solid(u,4,-78,12,8,13,frame)
 }
 solid(0,188,-78,132,66,12,oak);solid(0,215,-78,131,4,13,sunny);
 solid(0,162,-77,132,6,12,frame);
 for(let X of [-53,53]){const [u,v]=project(X,190,-71);circle(u,v,3.3,'#FEC98D');circle(u+.7,v+.5,1.8,'#993B2B')}
 for(const u of [-54,54])solid(u,45,-26,9,90,10,leg);
 solid(0,82,-53,142,10,78,oak);
 for(const b of [-1,1]){
    solid(89*b,66,-19,13,132,13,oak);solid(89*b,4,-19,14,8,14,frame);
    solid(89*b,50,20,9,9,78,leg);
 }
 solid(0,107,16,182,12,77,frame);
 for(const b of [-1,1]){
    solid(89*b,68,60,13,136,13,sunny);
    solid(89*b,4,60,15,8,15,frame)
 }
 solid(0,118,62,208,38,9,frame);
 solid(0,139,20,222,10,108,oak);
 solid(0,144,20,224,7,110,sunny);
 const [u,v]=project(0,115,70);
 text('$90',u,v,20,paper,700,-.017);
 // Freshly printed exercise book.
 const sheet=(v,w,c,n=0)=>poly([[-49+n,-9],[26+n,-9],[26+n,w],[-49+n,w]].map(([x,z])=>project(x,v,z)),c)
 sheet(148,46,'#B7763A');sheet(150,46,ivory);
 for(let n=0;n<3;n++)line(...project(-41,150.4,4+n*10),...project(12-n*6,150.4,4+n*10),'#BD9579',1);
 line(...project(42,151,0),...project(32,151,45),wood,4);
 pop()
}
function desks(t){
 bg(grad(0,0,0,720,['#09152C','#283659','#344064']));
 glow(650,345,945,685,'#D5704F',.24);
 for(const [x,a] of [[147,.12],[596,.07],[958,.11]]){poly([[x,0],[x+195,0],[x+459,720],[x+183,720]],'#FFE8A008')}
 rect(0,462,1280,260,grad(0,462,0,720,['#334268','#162444']));
 for(let i=-5;i<6;i++){let X=640+i*122;line(X,462,X+65*i,720,'#6B799D3A',1)}
 for(let y of [494,550,626])line(0,y,1280,y,'#6B799D29',1);
 motes(t,paper,.4);
 crop(0,192,1280,413);
 for(let i=0;i<3;i++)desk(309+331*i,508,t,.7+.45*i,i);
 pop();
 title('IN THIS STORY',t,.02,640,74,17,gold,{spacing:.14});
 title('$270 for three desks.',t,.1,640,147,65,paper);
 fade(S(t,2.34,3.01),()=>{text('And $9.87 for chalk.',656,616,47,gold,'italic 400',-.042,'center','Georgia')});
 for(let i=0;i<3;i++){
   const k=ease(t,2.3+.19*i,2.92+i*.19);
   push(340+19*i,614+11*(1-k),k,.38);
   rect(-6,-23,12,47,[paper,coral,gold][i],2);ellipse(0,-22,6,2,white);pop();
 }
 const k=ease(t,4.46,5.12);
 for(let j=0;j<5;j++){
   const alpha=1-j*.2;
   fade(alpha,()=>{
     g.lineCap='round';
     for(let i=0;i<k*118;i++){
       const a=sin(i*8.3+j*.6);
       rect(494+i*1.17,659-6*i/118+j*.72+a*.55,1.6,.93,paper)
     }
   })
 }
}

function draw(t){
 g.setTransform(W/1280,0,0,W/1280,0,0);g.globalAlpha=1;
 g.save();g.lineJoin='round';
 const shot=shots.find(s=>t>=s.start&&t<s.start+s.duration)??shots[9],q=t-shot.start;
 switch(shot.i){
 case 1:school(q);break;
 case 2:room(q);break;
 case 3:letter(q);break;
 case 4:quote(q);break;
 case 5:town(q);break;
 case 6:sign(q);break;
 case 7:suite(q);break;
 case 8:price(q);break;
 case 9:desks(q);break;
 case 10:room(q,true);break;
 }
 g.restore();finish();
}
if(mode==='proof'||mode==='contact'){
 const times=process.argv.slice(3).map(Number);
 if(!times.length||times.some(t=>!(t>=0&&t<60)))throw Error('Supply times in seconds between 0 and 60 (exclusive).');
 if(mode==='proof'){
   for(const x of times){draw(x);writeFileSync(output+'anthem-frame'+x+'.jpg',canvas.toBuffer('image/jpeg',90))}
 }else{
   const board=createCanvas(4*432,Math.ceil(times.length/4)*243),c=board.getContext('2d');
   times.forEach((x,i)=>{draw(x);const px=i%4*432,py=Math.floor(i/4)*243;c.drawImage(canvas,px,py,432,243);c.fillStyle='rgba(90,90,90,0.8)';c.fillRect(px,py,48,16);c.fillStyle='white';c.font='12px Arial';c.fillText(String(x),px+4,py+12)});
   writeFileSync(output+'anthem-contact.jpg',board.toBuffer('image/jpeg',95));
 }
}else if(mode==='render'){
 const start=0,stop=60;
 const ff=spawn(process.env.FFMPEG || 'ffmpeg',
 ['-v','error','-nostdin','-y','-f','rawvideo','-s',W+'x'+H,'-pix_fmt','rgba','-r',String(FPS),'-i','pipe:0','-an','-c:v','libx264','-crf','14','-threads','6','-preset','fast','-vf','scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-g','60',output+'silent.mp4'],{stdio:['pipe','inherit','inherit'],windowsHide:true});
 const finish=once(ff,'exit');
 for(let f=start*FPS;f<stop*FPS;f++){
    draw(f/FPS);
    if(!ff.stdin.write(Buffer.from(canvas.data())))await once(ff.stdin,'drain');
    if(f%150===0)console.log('Encoded through frame',f);
 }
 ff.stdin.end();const [code]=await finish;if(code)throw Error('FFmpeg exited '+code);
 console.log('silent.mp4',stop-start,'seconds');
}else throw Error('Use proof, contact or render.');
