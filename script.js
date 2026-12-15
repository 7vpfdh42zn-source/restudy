'use strict';
const $ = id => document.getElementById(id);
const intervals = {1:1,2:2,3:3,4:7,5:14};
const key = 'restudy-v01';
function today(){const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
function addDays(date,days){const d=new Date(date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);}
let elapsed=0, started=null;
let timerKey='restudy-timer-v04', reviewKey='restudy-review-v04';
function readState(k){try{return JSON.parse(localStorage.getItem(k)||'null');}catch{return null;}}
function writeState(k,v){try{if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,JSON.stringify(v));}catch{$('error').textContent='計測状態を保存できませんでした。';}}
const oldTimer=readState(timerKey);if(oldTimer){elapsed=Number(oldTimer.elapsed)||0;started=typeof oldTimer.started==='number'?oldTimer.started:null;}
function persistTimer(){writeState(timerKey,{elapsed,started,subject:$('subject').value,range:$('range').value,date:$('date').value,level:$('level').value});}

function duration(){return elapsed+(started===null?0:Math.max(0,Date.now()-started));}
function paint(){const sec=Math.floor(duration()/1000);$('clock').textContent=[Math.floor(sec/3600),Math.floor(sec/60)%60,sec%60].map(n=>String(n).padStart(2,'0')).join(':');$('start').disabled=started!==null;$('pause').disabled=started===null;$('minutes').disabled=started!==null;if(started!==null)$('minutes').value=(duration()/60000).toFixed(3);}
function stop(){elapsed=duration();started=null;$('minutes').value=(elapsed/60000).toFixed(3);paint();persistTimer();}
function resetTimer(){elapsed=0;started=null;$('minutes').value=0;paint();persistTimer();}
$('start').onclick=()=>{if(started===null){started=Date.now();paint();persistTimer();}};
$('pause').onclick=stop;$('reset').onclick=resetTimer;
$('minutes').addEventListener('input',()=>{if(started===null){elapsed=Math.max(0,Number($('minutes').value)||0)*60000;paint();persistTimer();}});
setInterval(paint,250);paint();
let items=[];
try{items=JSON.parse(localStorage.getItem(key)||'[]');if(!Array.isArray(items))items=[];}catch(e){$('error').textContent='保存データを読み込めませんでした。';}
let cloud=null, pending=false, ready=false, generation=0, deferred=null, reviewCleanup=null, scope=null, state=null, connected=false, draining=false, conflict=false, conflicts=new Map(), dirty=false, retryTimer=null;
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const equal=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const storageKey=uid=>'restudy-cloud-v074:'+uid;
function refresh(){render();renderStats();preview();}
function lock(){ $('workspace').inert=!ready||pending; $('workspace').hidden=generation===0; $('auth-logout').disabled=pending; $('migrate').hidden=!scope; $('retry-sync').hidden=!scope; $('queue-export').hidden=!scope; }
function syncStatus(t){$('sync-status').textContent=t;}
function report(){syncStatus(!scope?'端末内モード（同期なし）':(draining?'同期中／最新データ確認中':conflict?'競合：'+conflicts.size+'件を保留。他の記録は同期対象。':connected?'オンライン':'オフライン／接続確認中')+' ／ 未同期 '+(state?.queue.length||0)+'件');}
function persist(v){try{localStorage.setItem(storageKey(scope),JSON.stringify(v));state=v;return true;}catch(e){alert('端末への保存に失敗しました。空き容量を確認してください。');return false;}}
function project(){const m=new Map(state.base.map(x=>[x.id,x]));for(const q of state.queue){if(q.after)m.set(q.id,q.after);else m.delete(q.id);}return [...m.values()];}
function switchScope(uid,adapter){
 if(scope===uid&&uid&&adapter){cloud=adapter;drain();return generation;}
 if(retryTimer!==null){clearTimeout(retryTimer);retryTimer=null;} generation++; ready=false; pending=false; deferred=null; dirty=false; if(reviewCleanup)reviewCleanup();
 scope=uid;cloud=adapter;connected=false;draining=false;conflict=false;conflicts=new Map();timerKey='restudy-timer-v04'+(uid?':'+uid:'');reviewKey='restudy-review-v04'+(uid?':'+uid:'');
 const t=readState(timerKey);elapsed=Number(t?.elapsed)||0;started=typeof t?.started==='number'?t.started:null;
 $('subject').value=t?.subject||'';$('range').value=t?.range||'';$('date').value=t?.date||today();$('level').value=t?.level||'3';$('minutes').value=(elapsed/60000).toFixed(3);paint();
 state=uid?readState(storageKey(uid)):null;ready=!uid||!!state; if(uid&&!state)state={base:[],queue:[]};items=uid?project():(readState(key)||[]);if(!Array.isArray(items))items=[];refresh();lock();report();showConflicts();if(ready)restoreReview();return generation;
}
function restoreReview(){const r=readState(reviewKey);if(!r||activeReview)return;const due=items.filter(x=>x.next<=today()).sort((a,b)=>a.next.localeCompare(b.next));const i=due.findIndex(x=>x.id===r.id);const card=$('dueItems').children[i];if(i>=0&&card)openReview(due[i],card,card.querySelector('button'),r);}
// Snapshot payloads are notifications only. All authoritative reads run in drain.
function receiveCloud(g){if(g!==generation||!scope)return;connected=true;dirty=true;drain();}
function cloudError(g){if(g!==generation)return;connected=false;report();}
function flushDeferred(){if(!activeReview){dirty=true;drain();}}
function showConflicts(){const root=$('conflict-list');root.replaceChildren();for(const [id,remote] of conflicts){const qs=state.queue.filter(q=>q.id===id);if(!qs.length)continue;const local=qs.at(-1).after;const box=node('div');box.append(node('p',(local||remote||qs[0].before)?.subject+' / '+(local||remote||qs[0].before)?.range));for(const [label,value] of [['クラウド',remote],['端末',local]]){const d=node('details');d.append(node('summary',label+'の詳細'),node('pre',JSON.stringify(value,null,2)));box.append(d);}for(const [label,keep] of [['クラウドを採用',false],['端末を採用',true]]){const btn=node('button',label);btn.onclick=()=>resolveConflict(id,remote,keep);box.append(btn);}root.append(box);}}
async function resolveConflict(id,remote,keep){if(!conflicts.has(id)||!equal(conflicts.get(id),remote))return; if(draining||activeReview||!connected)return alert('同期処理または復習の終了後に操作してください。');if(!confirm('同期復旧用JSONを保存済みですか？選ばなかった変更は現在の記録から除外されます。'))return;const qs=state.queue.filter(q=>q.id===id);if(!qs.length)return;const local=qs.at(-1).after;const base=state.base.filter(x=>x.id!==id);if(remote)base.push(remote);const queue=state.queue.filter(q=>q.id!==id);if(keep&&!equal(remote,local))queue.push({id,before:remote||null,after:local||null});if(!persist({base,queue}))return;conflicts.delete(id);conflict=conflicts.size>0;items=project();refresh();report();showConflicts();dirty=true;drain();}
// A confirmed server value acknowledges only the matching prefix of each record's queue.
function reconcile(rows){
 const remote=new Map(rows.map(x=>[x.id,x])), acknowledged=new Set();
 for(const id of new Set(state.queue.map(q=>q.id))){
  const qs=state.queue.filter(q=>q.id===id), actual=remote.get(id)||null;
  let last=-1; for(let i=0;i<qs.length;i++)if(equal(actual,qs[i].after||null))last=i;
  for(let i=0;i<=last;i++)acknowledged.add(qs[i]);
 }
 if(!persist({base:rows,queue:state.queue.filter(q=>!acknowledged.has(q))}))throw Error('local persistence');
 for(const [id,previous] of conflicts){const actual=remote.get(id)||null;
  if(!state.queue.some(q=>q.id===id)||!equal(actual,previous))conflicts.delete(id);
 }
 conflict=conflicts.size>0;showConflicts();
}
function scheduleRetry(g){if(retryTimer!==null)return;retryTimer=setTimeout(()=>{retryTimer=null;if(g===generation&&connected){dirty=true;drain();}},2000);}
async function drain(){
 if(!scope||!cloud?.commit||!connected||draining||activeReview||(!dirty&&!state.queue.some(q=>!conflicts.has(q.id))))return;
 const g=generation,adapter=cloud;draining=true;report();let failed=false,waiting=false;
 try{
  while(g===generation&&connected&&!activeReview){
   dirty=false;
   const rows=await adapter.refresh(true);if(g!==generation)return;
   reconcile(rows);
   const first=!ready;ready=true;if(!activeReview){items=project();refresh();lock();if(first)restoreReview();}
   if(activeReview)break;
   const q=state.queue.find(q=>!conflicts.has(q.id));
   if(!q){if(dirty)continue;break;}
   try{
    await adapter.commit(q.before?[q.before]:[],q.after?[q.after]:[]);
    if(g!==generation)return;
    const verified=await adapter.refresh(true);if(g!==generation)return;
    reconcile(verified);
    if(state.queue.includes(q)){
     // A successful transaction followed by an inconclusive read is not a conflict.
     // Keep the queue and retry; only a transaction can establish a real conflict.
     waiting=true;scheduleRetry(g);
    }
   }catch(e){if(g!==generation)return;if(e.message==='conflict'){conflicts.set(q.id,e.remote||null);conflict=true;}else throw e;}
   if(!activeReview){items=project();refresh();}showConflicts();report();
   if(waiting)break;
  }
 }catch(e){failed=true;if(g===generation){connected=false;dirty=true;}}
 finally{if(g===generation){draining=false;lock();report();if(!failed&&!waiting&&connected&&!activeReview&&(dirty||state.queue.some(q=>!conflicts.has(q.id))))drain();}}
}
async function save(next){if(!ready||pending)return false;if(!scope){try{localStorage.setItem(key,JSON.stringify(next));items=next;refresh();return true;}catch(e){return false;}}const a=new Map(items.map(x=>[x.id,x])),b=new Map(next.map(x=>[x.id,x]));const changes=[...new Set([...a.keys(),...b.keys()])].filter(id=>!equal(a.get(id),b.get(id))).map(id=>({id,before:a.get(id)||null,after:b.get(id)||null}));if(!persist({...state,queue:[...state.queue,...changes]}))return false;items=next;refresh();report();drain();return true;}
function validRows(data){return Array.isArray(data)&&new Set(data.map(x=>x?.id)).size===data.length&&data.every(x=>x&&typeof x.id==='string'&&x.id.length>0&&!x.id.includes('/')&&x.id!=='.'&&x.id!=='..'&&typeof x.subject==='string'&&typeof x.range==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x.next)&&/^\d{4}-\d{2}-\d{2}$/.test(x.date)&&[1,2,3,4,5].includes(Number(x.level))&&(!x.history||Array.isArray(x.history)));}
async function migrate(data){if(!scope||!ready||activeReview||!validRows(data)){alert('移行できません。記録や接続状態を確認してください。');return;}const ids=new Set(items.map(x=>x.id));const add=data.filter(x=>!ids.has(x.id));if(confirm(`${data.length}件中 ${add.length}件をこのアカウントへ追加します。同じIDの${data.length-add.length}件は変更しません。元データは保持します。`))await save([...items,...add]);}
$('migrate').onclick=()=>migrate(readState(key)||[]);
$('retry-sync').onclick=()=>{if(draining)return;conflict=false;conflicts.clear();showConflicts();receiveCloud(generation);};
$('queue-export').onclick=()=>{const a=node('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(state,null,2)],{type:'application/json'}));a.download='restudy-sync-recovery.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);};
window.addEventListener('online',()=>receiveCloud(generation));window.addEventListener('offline',()=>cloudError(generation));
window.restudyCloud={switchScope,receiveCloud,cloudError};
function preview(){const date=$('date').value;$('preview').textContent=date?'次回の復習日：'+addDays(date,initialInterval($('subject').value.trim(),Number($('level').value),Math.round(duration()/1000))):'学習日を入力してください。';}
// Experimental, bounded personalization; not a validated memory model.
function daysBetween(a,b){return Math.max(0,Math.round((Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/86400000));}
function observations(subject,exclude){return items.filter(x=>x.id!==exclude&&x.subject===subject).flatMap(x=>(x.history||[]).map((h,i)=>({score:h.score,days:daysBetween(i?x.history[i-1].date:x.date,h.date),seconds:x.seconds,first:i===0,level:Number(x.level)}))).filter(h=>Number.isFinite(h.score)&&h.score>=0&&h.score<=100&&Number.isFinite(h.days)&&h.days>0);}
function adjustment(rows){if(rows.length<5)return 1;const mean=rows.reduce((a,r)=>a+r.score,0)/rows.length;return Math.max(.75,Math.min(1.15,1+(mean-85)/100*rows.length/(rows.length+10)));}
function initialInterval(subject,level,seconds){const base=intervals[level];const rows=observations(subject).filter(r=>r.first&&r.level===level&&Math.abs(r.days-base)<=Math.max(1,base*.3));let factor=adjustment(rows);const similar=rows.filter(r=>seconds>0&&r.seconds>0&&r.seconds>=seconds*.5&&r.seconds<=seconds*2);if(similar.length>=5)factor=adjustment(similar);return Math.max(1,Math.round(base*factor));}
function nextInterval(x,level,score){const previous=x.interval||intervals[x.level]||1;const last=x.history?.at(-1)?.date||x.date;const actual=daysBetween(last,today());const base=Math.max(1,Math.min(previous*2,actual||previous));if(score<60||level<=2)return 1;if(score<80||level===3)return Math.max(1,Math.min(7,Math.round(base*.75)));const rows=observations(x.subject,x.id).filter(r=>Math.abs(r.days-base)<=Math.max(1,base*.3));return Math.min(90,Math.max(1,Math.round(base*(score>=90&&level===5?2:1.5)*adjustment(rows))));}
function node(tag,text){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;}
function render(){const root=$('items'),dueRoot=$('dueItems');root.replaceChildren();dueRoot.replaceChildren();const due=items.filter(x=>x.next<=today());$('summary').textContent=`登録 ${items.length}件 ／ 今日までの復習 ${due.length}件`;if(!due.length)dueRoot.textContent='今日の復習はありません。';if(!items.length)root.textContent='まだ学習内容が登録されていません。';for(const x of [...items].sort((a,b)=>a.next.localeCompare(b.next))){const el=node('article');el.className='entry';el.append(node('strong',x.subject),node('p',x.range),node('p',`初回学習時間：${x.seconds==null?'未記録':Math.floor(x.seconds/60)+'分'+x.seconds%60+'秒'}`),node('p',`学習日：${x.date} ／ 初回理解度：${x.level}/5`),node('p',`復習日：${x.next} ／ 復習回数：${(x.history||[]).length}`));const history=node('details');history.append(node('summary','復習履歴'));for(const h of x.history||[])history.append(node('p',`${h.date}：理解度 ${h.level}/5、正答率 ${h.score}%、${h.seconds}秒、次回 ${h.next}`));el.append(history);const del=node('button','削除');del.onclick=()=>{if(!activeReview&&confirm('この記録を削除しますか？'))save(items.filter(y=>y.id!==x.id));};el.append(del);root.append(el);if(x.next<=today()){const card=node('article');card.className='entry';card.append(node('strong',x.subject),node('p',x.range),node('p','期限：'+x.next));const start=node('button','復習開始');start.onclick=()=>openReview(x,card,start);card.append(start);dueRoot.append(card);}}}
let activeReview=null;
function openReview(x,card,start,restored=null){if(activeReview){alert('進行中の復習を完了または中止してください。');return;}activeReview=x.id;start.disabled=true;const f=node('form');let elapsed=restored?.elapsed||0,begin=restored?restored.begin:Date.now();const clock=node('output','00:00:00');const tick=()=>{const n=Math.floor((elapsed+(begin===null?0:Math.max(0,Date.now()-begin)))/1000);clock.textContent=[Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(v=>String(v).padStart(2,'0')).join(':');};const timer=setInterval(tick,250);const pause=node('button',begin===null?'再開':'一時停止');pause.type='button';pause.onclick=()=>{if(begin===null){begin=Date.now();pause.textContent='一時停止';}else{elapsed+=Math.max(0,Date.now()-begin);begin=null;pause.textContent='再開';}tick();persistReview();};const level=node('select');for(let i=1;i<=5;i++){const o=node('option',String(i));o.value=i;level.append(o);}level.value=restored?.level||'3';const score=node('input');score.type='number';score.min=0;score.max=100;score.required=true;score.placeholder='0〜100';score.value=restored?.score??'';const persistReview=()=>writeState(reviewKey,{id:x.id,elapsed,begin,level:level.value,score:score.value});level.onchange=persistReview;score.oninput=persistReview;persistReview();tick();const label=(t,e)=>{const l=node('label',t);l.append(e);return l;};const submit=node('button','復習結果を保存');submit.type='submit';const cancel=node('button','中止');cancel.type='button';const cleanup=()=>{clearInterval(timer);activeReview=null;reviewCleanup=null;writeState(reviewKey,null);};reviewCleanup=cleanup;cancel.onclick=()=>{cleanup();f.remove();start.disabled=false;flushDeferred();};f.append(clock,pause,label('復習後の理解度（1〜5）',level),label('教材を閉じて行った確認テストの正答率（%）',score),submit,cancel);card.append(f);f.onsubmit=async e=>{e.preventDefault();const l=Number(level.value),sc=Number(score.value),seconds=Math.round((elapsed+(begin===null?0:Math.max(0,Date.now()-begin)))/1000),interval=nextInterval(x,l,sc),date=today(),next=addDays(date,interval);if(await save(items.map(y=>y.id===x.id?{...y,next,interval,history:[...(y.history||[]),{date,level:l,score:sc,seconds,next,actualDays:daysBetween(x.history?.at(-1)?.date||x.date,date),interval}]}:y))){cleanup();flushDeferred();}};}
$('export').onclick=()=>{const a=node('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(items,null,2)],{type:'application/json'}));a.download='restudy-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);};
$('import').onchange=async e=>{if(activeReview){alert('復習を先に完了してください。');e.target.value='';return;}try{const data=JSON.parse(await e.target.files[0].text());if(!Array.isArray(data)||!data.every(x=>x&&typeof x.id==='string'&&typeof x.subject==='string'&&typeof x.range==='string'&&typeof x.next==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x.next)&&typeof x.date==='string'&&[1,2,3,4,5].includes(Number(x.level))&&(!x.history||Array.isArray(x.history))))throw Error();if(scope){await migrate(data);e.target.value='';return;}if(confirm('現在の記録をバックアップの内容で置き換えますか？'))await save(data);}catch(err){alert('バックアップを読み込めませんでした。');}e.target.value='';};
$('date').value=today();$('date').addEventListener('input',preview);$('level').addEventListener('change',preview);$('form').addEventListener('submit',async e=>{e.preventDefault();const subject=$('subject').value.trim(),range=$('range').value.trim(),date=$('date').value,level=Number($('level').value);if(!subject||!range||!date)return;if(activeReview){alert('復習を先に完了してください。');return;}const seconds=Math.round(duration()/1000);const item={seconds,id:Date.now()+'-'+Math.random(),subject,range,date,level,initialInterval:initialInterval(subject,level,seconds),interval:initialInterval(subject,level,seconds),next:addDays(date,initialInterval(subject,level,seconds))};if(await save([...items,item])){$('range').value='';resetTimer();}});if(oldTimer){for(const id of ['subject','range','date','level'])if(oldTimer[id])$(id).value=oldTimer[id];$('minutes').value=(elapsed/60000).toFixed(3);paint();}
for(const id of ['subject','range','date','level'])$(id).addEventListener('input',persistTimer);
preview();render();renderStats();setInterval(preview,1000);
lock();
if('serviceWorker' in navigator && location.protocol==='https:')navigator.serviceWorker.register('./sw.js').catch(()=>{$('error').textContent='オフライン機能を準備できませんでした。';});
function sessions(){return items.flatMap(x=>[{subject:x.subject,range:x.range,id:x.id,type:'初回',date:x.date,seconds:x.seconds,level:x.level,score:null,next:addDays(x.date,x.initialInterval||intervals[x.level]||1)},...(x.history||[]).map(h=>({...h,subject:x.subject,range:x.range,id:x.id,type:'復習'}))]);}
function validTime(s){return typeof s==='number'&&Number.isFinite(s)&&s>=0;}
function total(rows){return rows.reduce((n,r)=>n+(validTime(r.seconds)?r.seconds:0),0);}
function fmt(s){return `${Math.floor(s/3600)}時間${Math.floor(s/60)%60}分${s%60}秒`;}
function renderStats(){const a=$('adaptive');a.replaceChildren();for(const subject of new Set(items.map(x=>x.subject))){const rows=observations(subject);a.append(node('p',`${subject}：有効な復習記録 ${rows.length}件（条件の近い記録が5件以上で補正候補）`));}if(!items.length)a.textContent='学習記録がまだありません。';const rows=sessions(),t=today(),d=new Date(t+'T00:00:00Z'),week=addDays(t,-((d.getUTCDay()+6)%7)),scores=rows.filter(r=>r.type==='復習'&&typeof r.score==='number'&&Number.isFinite(r.score));const metrics=$('metrics');metrics.replaceChildren();for(const [label,value] of [['今日',fmt(total(rows.filter(r=>r.date===t)))],['今週（月曜〜）',fmt(total(rows.filter(r=>r.date>=week&&r.date<=t)))],['今月',fmt(total(rows.filter(r=>r.date.slice(0,7)===t.slice(0,7)&&r.date<=t)))],['累計',fmt(total(rows))],['復習平均正答率',scores.length?(scores.reduce((n,r)=>n+r.score,0)/scores.length).toFixed(1)+'%':'未記録'],['復習回数',String(rows.filter(r=>r.type==='復習').length)+'回']]){const e=node('div');e.append(node('small',label),node('strong',value));metrics.append(e);}
const bars=(id,values)=>{const root=$(id);root.replaceChildren();const max=Math.max(1,...values.map(v=>v[1]));for(const [label,value] of values){const e=node('div');e.className='statbar';const track=node('div');track.className='track';const bar=node('div');bar.style.width=(100*value/max)+'%';track.append(bar);e.append(node('span',label),track,node('small',fmt(value)));root.append(e);}if(!values.length)root.textContent='記録がありません。';};bars('daily',Array.from({length:7},(_,i)=>{const date=addDays(t,i-6);return [date.slice(5),total(rows.filter(r=>r.date===date))];}));const groups=new Map();for(const r of rows)groups.set(r.subject,(groups.get(r.subject)||0)+(validTime(r.seconds)?r.seconds:0));bars('subjects',[...groups].sort((a,b)=>b[1]-a[1]));const root=$('scatter');root.replaceChildren();const points=items.filter(x=>validTime(x.seconds)&&x.history?.length&&typeof x.history[0].score==='number'&&Number.isFinite(x.history[0].score)).map(x=>({x:x.seconds/60,y:x.history[0].score,label:x.subject+' '+x.range}));root.append(node('p',`比較可能な学習範囲：${points.length}件`));if(!points.length){root.append(node('p','初回復習の記録が蓄積されると表示されます。'));return;}const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 340 220');svg.setAttribute('role','img');svg.setAttribute('aria-label','初回学習時間と初回復習正答率の散布図');const max=Math.max(1,...points.map(p=>p.x));function shape(tag,attrs,text){const e=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);if(text!==undefined)e.textContent=text;svg.append(e);return e;}for(let i=0;i<=4;i++){const y=180-i*40;shape('line',{x1:40,y1:y,x2:320,y2:y,stroke:'#dce3eb'});shape('text',{x:34,y:y+4,'text-anchor':'end','font-size':10},i*25+'%');const x=40+i*70;shape('text',{x,y:196,'text-anchor':'middle','font-size':10},Number((max*i/4).toFixed(1)));}shape('text',{x:180,y:214,'text-anchor':'middle','font-size':11},'初回学習時間（分）');for(const p of points){const c=shape('circle',{cx:40+280*p.x/max,cy:180-1.6*Math.max(0,Math.min(100,p.y)),r:5,fill:'#2459ad',opacity:.75});const title=document.createElementNS(ns,'title');title.textContent=`${p.label}: ${p.x.toFixed(1)}分 / ${p.y}%`;c.append(title);}root.append(svg);}
$('csv').onclick=()=>{const escape=v=>'"'+String(v??'').replace(/^[\s]*[=+@-]/,"'$&").replace(/"/g,'""')+'"';const lines=[['ID','科目','範囲','種別','日付','時間（秒）','理解度','正答率','次回復習日','実経過日数','次回間隔'],...sessions().map(r=>[r.id,r.subject,r.range,r.type,r.date,r.seconds,r.level,r.score,r.next,r.actualDays,r.interval])];const a=node('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+lines.map(r=>r.map(escape).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));a.download='restudy-history.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);};
