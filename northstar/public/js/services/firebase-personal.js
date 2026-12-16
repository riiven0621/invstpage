import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {
  getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {
  doc, getFirestore, onSnapshot, runTransaction
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import { config } from './firebase-config.js';
import { emptyWorkspace, workspaceActions } from './personal.js';

export function createFirebasePersonalService(onChange) {
  const app = initializeApp(config);
  const auth = getAuth(app);
  const db = getFirestore(app);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  let data, failure, ready = false, unsubscribe;
  const current = () => auth.currentUser;
  const workspace = user => doc(db, 'workspaces', user.uid);

  onAuthStateChanged(auth, user => {
    unsubscribe?.();
    data = failure = undefined;
    ready = !user;
    onChange(true);
    if (!user) return;

    const initial = emptyWorkspace(user);
    unsubscribe = onSnapshot(workspace(user), snapshot => {
      if (current()?.uid !== user.uid) return;
      const first = !ready;
      data = snapshot.exists() ? snapshot.data() : initial;
      ready = true;
      onChange(first);
    }, error => {
      if (current()?.uid !== user.uid) return;
      failure = error;
      ready = true;
      onChange(true);
    });
  });

  async function change(update) {
    const user = current();
    if (!user || !data || failure) throw new Error('請重新登入並載入工作區。');
    const ref = workspace(user);
    const saved = await runTransaction(db, async transaction => {
      const snapshot = await transaction.get(ref);
      if (current()?.uid !== user.uid) throw new Error('登入身分已變更，請重新操作。');
      const next = snapshot.exists() ? snapshot.data() : emptyWorkspace(user);
      const result = update(next);
      transaction.set(ref, next);
      return { next, result };
    });
    if (current()?.uid !== user.uid) throw new Error('登入身分已變更，請重新操作。');
    data = saved.next;
    return saved.result;
  }

  return {
    current,
    ready: () => ready,
    read() {
      if (failure) throw failure;
      return data;
    },
    signIn: () => signInWithPopup(auth, provider),
    signOut: () => signOut(auth),
    ...workspaceActions(change)
  };
}
