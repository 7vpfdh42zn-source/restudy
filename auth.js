const el = id => document.getElementById(id);
const form = el('auth-form'), status = el('auth-status'), message = el('auth-message');
const email = el('auth-email'), password = el('auth-password'), logout = el('auth-logout');
const controls = [el('auth-login'), el('auth-register'), el('auth-reset'), logout];
const config = {
  apiKey: 'AIzaSyCa1rkEKhSNb7zQJQPBrD060gb6zGaWaqI',
  authDomain: 'restudy-13aa3.firebaseapp.com',
  projectId: 'restudy-13aa3',
  storageBucket: 'restudy-13aa3.firebasestorage.app',
  messagingSenderId: '136206465068',
  appId: '1:136206465068:web:4443fb34c0eba4ec9e7989'
};
const errors = {
  'auth/invalid-credential':'メールアドレスまたはパスワードを確認してください。',
  'auth/invalid-email':'メールアドレスの形式を確認してください。',
  'auth/weak-password':'より強いパスワードを設定してください。',
  'auth/email-already-in-use':'登録できませんでした。ログインまたは再設定をお試しください。',
  'auth/network-request-failed':'通信できません。ネット接続を確認してください。',
  'auth/too-many-requests':'試行回数が多すぎます。時間をおいて再試行してください。'
};
let busy = false;
async function run(action){
  if(busy)return; busy=true; controls.forEach(b=>b.disabled=true); message.textContent='処理中…';
  try{message.textContent=await action();}catch(e){message.textContent=errors[e.code]||'認証処理に失敗しました。設定や通信状態を確認してください。 ('+(e.code||'unknown')+')';}
  finally{busy=false;controls.forEach(b=>b.disabled=false);}
}
async function init(){
  try{
    const [{initializeApp}, sdk] = await Promise.all([
      import('https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js')
    ]);
    const app=initializeApp(config); const auth=sdk.getAuth(app);
    let unsubscribe=()=>{}, serial=0;
    await sdk.setPersistence(auth,sdk.browserLocalPersistence);
    sdk.onAuthStateChanged(auth,async user=>{
      const token=++serial; unsubscribe();
      if(!user){window.restudyCloud.switchScope(null,null);}else{
        let g=window.restudyCloud.switchScope(user.uid,{});
        try{const fs=await import('https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js');if(token!==serial)return;
          const db=fs.getFirestore(app), col=fs.collection(db,'users',user.uid,'records');
          const rows=snap=>snap.docs.map(d=>d.data().record);
          const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
          const equal=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
          const adapter={refresh:async(readOnly=false)=>{const snap=await fs.getDocsFromServer(col);const records=rows(snap);if(!readOnly)window.restudyCloud.receiveCloud(g2,records);return records;},commit:async(before,after)=>{
            const old=new Map(before.map(x=>[x.id,x])), next=new Map(after.map(x=>[x.id,x]));
            const ids=[...new Set([...old.keys(),...next.keys()])].filter(id=>!equal(old.get(id),next.get(id)));
            if(ids.length!==1)throw Error('single record required');const id=ids[0], ref=fs.doc(col,id);
            await fs.runTransaction(db,async tx=>{const snap=await tx.get(ref);const current=snap.exists()?snap.data().record:undefined;if(equal(current,next.get(id)))return;if(!equal(current,old.get(id))){const e=Error('conflict');e.remote=current||null;throw e;}if(next.has(id))tx.set(ref,{record:next.get(id)});else tx.delete(ref);});
          }};
          const g2=window.restudyCloud.switchScope(user.uid,adapter);g=g2;
          unsubscribe=fs.onSnapshot(col,{includeMetadataChanges:true},snap=>{if(!snap.metadata.fromCache&&!snap.metadata.hasPendingWrites)window.restudyCloud.receiveCloud(g2,rows(snap));else if(snap.metadata.fromCache)window.restudyCloud.cloudError(g2);},()=>window.restudyCloud.cloudError(g2));
        }catch(e){window.restudyCloud.cloudError(g);}
      }
      status.textContent=user?'ログイン中：'+(user.email||''):'未ログイン';
      form.hidden=!!user;logout.hidden=!user;password.value='';
    },()=>{status.textContent='認証状態を確認できませんでした。';});
    form.addEventListener('submit',e=>{e.preventDefault();run(async()=>{await sdk.signInWithEmailAndPassword(auth,email.value.trim(),password.value);return 'ログインしました。';});});
    el('auth-register').onclick=()=>{if(!form.reportValidity())return;if(password.value.length<8){message.textContent='パスワードは8文字以上にしてください。';return;}run(async()=>{await sdk.createUserWithEmailAndPassword(auth,email.value.trim(),password.value);return 'アカウントを作成しました。';});};
    el('auth-reset').onclick=()=>{if(!email.reportValidity())return;run(async()=>{try{await sdk.sendPasswordResetEmail(auth,email.value.trim());}catch(e){if(e.code!=='auth/user-not-found')throw e;}return '登録済みの場合、再設定メールが送信されます。';});};
    logout.onclick=()=>{if(!confirm('ログアウトしますか？進行中の復習は中止されます。'))return;run(async()=>{await sdk.signOut(auth);return 'ログアウトしました。端末内モードに戻ります。';});};
  }catch(e){status.textContent='認証サービスに接続できません。オンラインで再読み込みしてください。'; el('guest-mode').hidden=false;}
}
el('guest-mode').onclick=()=>{window.restudyCloud.switchScope(null,null);el('guest-mode').hidden=true;};
init();
