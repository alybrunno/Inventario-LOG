/* ============================================================
   auth.js — autenticação e perfis (Firebase Auth + usuarios)
   ============================================================ */
(function () {
  const { auth } = window.fb;
  const { toast } = window.U;

  let currentUser = null;      // doc do Firestore (usuarios)
  let listeners = [];

  function current() { return currentUser; }
  function isSupervisor() { return currentUser && currentUser.perfil === 'supervisor'; }
  function isOperador() { return currentUser && currentUser.perfil === 'operador'; }
  function canDelete() { return isSupervisor(); }

  function onChange(cb) { listeners.push(cb); }
  function notify() { listeners.forEach(cb => cb(currentUser)); }

  async function login(email, password) {
    const cred = await auth.signInWithEmailAndPassword(email, password);
    return cred.user;
  }

  async function logout() {
    await auth.signOut();
    currentUser = null;
  }

  // Observa estado de autenticação; resolve o perfil na coleção usuarios.
  function init(onReady) {
    auth.onAuthStateChanged(async user => {
      if (user) {
        try {
          currentUser = await window.DB.ensureUsuario(user);
          if (currentUser.ativo === false) {
            toast('Usuário inativo. Contate o supervisor.', 'error');
            await logout();
            currentUser = null;
          }
        } catch (e) {
          console.error(e);
          toast('Erro ao carregar perfil: ' + (e.message || e), 'error');
          currentUser = null;
        }
      } else {
        currentUser = null;
      }
      notify();
      if (onReady) { onReady(currentUser); onReady = null; }
    });
  }

  // Guard: garante que operador não executa ação exclusiva de supervisor.
  function requireDelete() {
    if (!canDelete()) {
      toast('Apenas o Supervisor pode apagar dados.', 'error');
      return false;
    }
    return true;
  }

  window.Auth = { init, login, logout, current, isSupervisor, isOperador, canDelete, requireDelete, onChange };
})();
