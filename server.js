// Run: TWELVEDATA_KEY=your_key node server.js   (Node 18+)
const express=require('express'),crypto=require('crypto'),fs=require('fs');
const KEY=process.env.TWELVEDATA_KEY,PORT=process.env.PORT||3000,DB='users.json';
const app=express();app.use(express.json());app.use(express.static('public'));
let users={};try{users=JSON.parse(fs.readFileSync(DB))}catch(e){}
const sessions=new Map();
const hash=(p,s)=>crypto.scryptSync(p,s,32).toString('hex');
app.post('/api/login',(req,res)=>{
 const{name,email,password}=req.body||{};
 if(!email||!password||password.length<6)return res.status(400).json({error:'Email and a 6+ character password are required.'});
 let u=users[email];
 if(!u){const salt=crypto.randomBytes(8).toString('hex');u=users[email]={name:name||email,salt,hash:hash(password,salt),plan:'Free plan'};fs.writeFileSync(DB,JSON.stringify(users))}
 else if(u.hash!==hash(password,u.salt))return res.status(401).json({error:'Wrong password.'});
 const token=crypto.randomBytes(24).toString('hex');sessions.set(token,email);
 res.json({token,user:{name:u.name,email,plan:u.plan}});
});
const auth=(req,res,next)=>{const e=sessions.get((req.headers.authorization||'').slice(7));if(!e)return res.status(401).json({error:'Please sign in again.'});next()};
const ema=(a,n)=>{const k=2/(n+1);let e=a[0];return a.map(v=>e=v*k+e*(1-k))};
function rsi(c,n=14){let g=0,l=0;for(let i=1;i<=n;i++){const d=c[i]-c[i-1];d>0?g+=d:l-=d}g/=n;l/=n;
 for(let i=n+1;i<c.length;i++){const d=c[i]-c[i-1];g=(g*(n-1)+Math.max(d,0))/n;l=(l*(n-1)+Math.max(-d,0))/n}
 return l===0?100:100-100/(1+g/l)}
function checks(c){const last=c.at(-1),e9=ema(c,9),e21=ema(c,21),r=rsi(c);
 const m12=ema(c,12),m26=ema(c,26),macd=m12.map((v,i)=>v-m26[i]),sig=ema(macd,9);
 const sl=c.slice(-20),mean=sl.reduce((a,b)=>a+b)/20,sd=Math.sqrt(sl.reduce((a,b)=>a+(b-mean)**2,0)/20);
 const v=x=>x>0?1:x<0?-1:0;
 return{trend:{v:v(e9.at(-1)-e21.at(-1)),why:'EMA9 vs EMA21'},
  macd:{v:v(macd.at(-1)-sig.at(-1)),why:'MACD vs signal'},
  rsi:{v:r<30?1:r>70?-1:0,why:'RSI '+r.toFixed(0)},
  band:{v:last<mean-2*sd?1:last>mean+2*sd?-1:0,why:'Bollinger band'},
  brk:{v:last>Math.max(...c.slice(-21,-1))?1:last<Math.min(...c.slice(-21,-1))?-1:0,why:'20-candle breakout'}}}
const SETS={Confluence:['trend','macd','rsi','band'],Scanner:['trend','macd','rsi'],Reversal:['rsi','band','macd'],Breakout:['brk','trend','macd']};
app.get('/api/signal',auth,async(req,res)=>{
 try{if(!KEY)throw Error('Server has no TWELVEDATA_KEY set.');
  const pair=String(req.query.pair||'').replace(' OTC',''),set=SETS[req.query.strategy]||SETS.Confluence;
  const r=await fetch(`https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(pair)}&interval=1min&timezone=UTC&outputsize=120&apikey=${KEY}`);
  const j=await r.json();if(!j.values)throw Error(j.message||'No price data for this pair.');
  const age=(Date.now()-new Date(j.values[0].datetime.replace(' ','T')+'Z'))/60000;
  if(age>10)return res.json({pair:req.query.pair,dir:'WAIT',conf:0,time:'',note:'Market closed. Prices are old, so no signal.'});
  const c=j.values.map(x=>+x.close).reverse(),ch=checks(c);
  const vs=set.map(k=>ch[k]),up=vs.filter(x=>x.v>0).length,dn=vs.filter(x=>x.v<0).length;
  const time=new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});
  if(up===dn||Math.max(up,dn)<2)return res.json({pair:req.query.pair,dir:'WAIT',conf:0,time,note:'Checks disagree. No clear setup, so wait.'});
  const dir=up>dn?'UP':'DOWN',agree=Math.max(up,dn);
  res.json({pair:req.query.pair,dir,conf:Math.round(agree/set.length*100),time,note:(/OTC/.test(req.query.pair)?'Based on the real-market price, not the broker OTC chart. ':'')+`${agree}/${set.length} checks agree: `+vs.filter(x=>(dir=='UP'?x.v>0:x.v<0)).map(x=>x.why).join(', ')});
 }catch(e){res.status(502).json({error:e.message})}});
app.listen(PORT,()=>console.log('http://localhost:'+PORT));
