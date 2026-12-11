import {firebaseConfig} from './firebase-config.js';

let auth,sdk;
export const currentUser=()=>auth?.currentUser||null;
export async function observeAuth(listener){
  if(!firebaseConfig.projectId)throw Error('Firebase 專案尚未完成授權設定。');
  const [appModule,authModule]=await Promise.all([
    import('https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js')
  ]);
  sdk=authModule;
  auth=sdk.getAuth(appModule.initializeApp(firebaseConfig));
  await sdk.setPersistence(auth,sdk.browserSessionPersistence);
  return sdk.onAuthStateChanged(auth,listener);
}
export async function googleLogin(){
  if(!auth)throw Error('Google 登入服務尚未就緒，請重新整理。');
  const provider=new sdk.GoogleAuthProvider();
  provider.setCustomParameters({prompt:'select_account'});
  try {await sdk.signInWithPopup(auth,provider);}
  catch(e){
    const messages={'auth/popup-closed-by-user':'已關閉 Google 登入視窗。','auth/popup-blocked':'瀏覽器已封鎖登入視窗，請允許此網站開啟彈出視窗。','auth/unauthorized-domain':'Firebase 尚未授權此網站網域。','auth/operation-not-allowed':'Firebase 專案尚未啟用 Google 登入。','auth/network-request-failed':'連線失敗，請確認網路後重試。'};
    throw Error(messages[e.code]||'Google 登入失敗，請稍後重試。');
  }
}
export const logout=()=>sdk.signOut(auth);
