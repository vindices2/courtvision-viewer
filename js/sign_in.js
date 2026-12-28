/* Signing in with Google on the shared page, for approving and for a rank.
 *
 * Google's library is only fetched when it is needed: looking at games and
 * correcting them works without it. The page itself never keeps or sends a name or
 * an e-mail address; the database only gets the account's random number.
 */
(() => {
  const LIBRARY = "https://www.gstatic.com/firebasejs/12.14.0/firebase-";
  const KEPT = "cv-signed-in";                   // somebody signed in here: look again at the next visit

  class SignIn extends EventTarget {
    uid = null;
    code = null;                                 // what others see: four signs made from the number

    constructor(config) { super(); this.config = config; }

    get before() { try { return localStorage.getItem(KEPT) === "1"; } catch (_) { return false; } }

    load() {
      this.loading ||= (async () => {
        const [{ initializeApp }, library] = await Promise.all([import(`${LIBRARY}app.js`), import(`${LIBRARY}auth.js`)]);
        const auth = library.getAuth(initializeApp(this.config));
        await auth.authStateReady();
        await this.now(auth.currentUser);
        library.onAuthStateChanged(auth, (user) => this.now(user));
        return { auth, library };
      })();
      this.loading.catch(() => { this.loading = null; });
      return this.loading;
    }

    async now(user) {
      const uid = user?.uid || null;
      try { if (uid) localStorage.setItem(KEPT, "1"); else localStorage.removeItem(KEPT); } catch (_) { /* this visit only */ }
      if (uid === this.uid) return;
      const sum = uid && new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(uid)));
      this.code = uid && Array.from(sum.slice(0, 2), (value) => value.toString(16).padStart(2, "0")).join("");
      this.uid = uid;
      this.dispatchEvent(new Event("change"));
    }

    async enter() {
      const { auth, library } = await this.load();
      const { user } = await library.signInWithPopup(auth, new library.GoogleAuthProvider());
      await this.now(user);
    }

    async leave() {
      const { auth, library } = await this.load();
      await library.signOut(auth);
      await this.now(null);
    }

    // proof for the database that this account is the one here; null if it is not
    async token(uid) {
      if (!uid || (!this.uid && !this.before)) return null;
      const { auth } = await this.load();
      return auth.currentUser?.uid === uid ? auth.currentUser.getIdToken() : null;
    }
  }
  globalThis.SignIn = SignIn;
})();
