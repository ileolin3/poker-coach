const fs=require('fs');
const txt=[...fs.readFileSync(__dirname+"/order.txt","utf8").matchAll(/\d+\.\w+ [\d.]+\/[\d.]+/g)].map(m=>m[0]);
const RC='23456789TJQKA';
const items=txt.map(t=>{const m=t.match(/^\d+\.(\w+) ([\d.]+)\/([\d.]+)$/);const l=m[1];
 const hi=RC.indexOf(l[0])+2, lo=RC.indexOf(l[1])+2; return {label:l,eq1:+m[2],eq2:+m[3],pair:hi===lo,suited:l[2]==='s',hi,lo,gap:hi-lo-1};});
for(const c of items){let b=0;
 if(c.pair) b+=0.03+ (c.hi<=7?0.025:0);
 if(c.suited) b+=0.015;
 if(!c.pair&&c.gap===0) b+=0.02; else if(!c.pair&&c.gap===1) b+=0.01; else if(!c.pair&&c.gap===2) b+=0.004;
 if(c.suited&&!c.pair&&c.hi<=9&&c.lo>=4) b+=(c.gap===0?0.022:c.gap===1?0.01:0); // 中小同花连张
 if(!c.suited&&!c.pair&&c.lo<=5&&c.hi<14) b-=0.012; // 非同花小踢脚
 c.score=0.5*c.eq1+0.75*c.eq2+b;}
items.sort((a,b)=>b.score-a.score);
let cum=0;const out=[];
items.forEach((c,i)=>{const n=c.pair?6:c.suited?4:12;cum+=n;c.cum=(cum/1326*100).toFixed(1);out.push(c.label)});
console.log(items.map((c,i)=>`${i+1}.${c.label}(${c.cum}%)`).join(' '));
fs.writeFileSync(__dirname+'/order.json',JSON.stringify(out));
