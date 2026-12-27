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
  function isLeitor() { return currentUser && currentUser.perfil === 'leitor'; }
  function canDelete() { return isSupervisor(); }

  function onChange(cb) { listeners.push(cb); }
  function notify() { listeners.forEach(cb => cb(currentUser)); }

  // Atualiza campos do usuário em cache (usado após o 1º login definir o nome).
  function patchCurrent(data) {
    if (currentUser) { currentUser = { ...currentUser, ...data }; }
    return currentUser;
  }

  async function login(email, password) {
    try {
      const cred = await auth.signInWithEmailAndPassword(email, password);
      return cred.user;
    } catch (e) {
      console.error('[Auth.login] falha no signInWithEmailAndPassword:', e && e.code);
      throw e;
    }
  }

  function resetPassword(email) {
    return auth.sendPasswordResetEmail(email);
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
          if (!currentUser || currentUser.ativo !== true || !['supervisor', 'operador', 'leitor'].includes(currentUser.perfil)) {
            throw new Error('Perfil inativo ou desconhecido.');
          }
        } catch (e) {
          console.error('[Auth.init] perfil não validado:', e && (e.code || e.name));
          currentUser = null;
          toast('Não foi possível validar um perfil ativo. Acesso bloqueado.', 'error', 6000);
          try { await auth.signOut(); } catch (_) {}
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

  window.Auth = { init, login, resetPassword, logout, current, isSupervisor, isOperador, isLeitor, canDelete, requireDelete, onChange, patchCurrent };
})();
