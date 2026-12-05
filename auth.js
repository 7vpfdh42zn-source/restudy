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
    const auth=sdk.getAuth(initializeApp(config));
    await sdk.setPersistence(auth,sdk.browserLocalPersistence);
    sdk.onAuthStateChanged(auth,user=>{
      status.textContent=user?'ログイン中：'+(user.email||''):'未ログイン';
      form.hidden=!!user;logout.hidden=!user;password.value='';
    },()=>{status.textContent='認証状態を確認できませんでした。';});
    form.addEventListener('submit',e=>{e.preventDefault();run(async()=>{await sdk.signInWithEmailAndPassword(auth,email.value.trim(),password.value);return 'ログインしました。';});});
    el('auth-register').onclick=()=>{if(!form.reportValidity())return;if(password.value.length<8){message.textContent='パスワードは8文字以上にしてください。';return;}run(async()=>{await sdk.createUserWithEmailAndPassword(auth,email.value.trim(),password.value);return 'アカウントを作成しました。';});};
    el('auth-reset').onclick=()=>{if(!email.reportValidity())return;run(async()=>{try{await sdk.sendPasswordResetEmail(auth,email.value.trim());}catch(e){if(e.code!=='auth/user-not-found')throw e;}return '登録済みの場合、再設定メールが送信されます。';});};
    logout.onclick=()=>run(async()=>{await sdk.signOut(auth);return 'ログアウトしました。端末内の学習記録は残ります。';});
  }catch(e){status.textContent='認証サービスに接続できません。オンラインで再読み込みしてください。学習機能は引き続き利用できます。';}
}
init();
