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
      console.error('[Auth.login] falha no signInWithEmailAndPassword:', e && e.code, e);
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
          if (currentUser && currentUser.ativo === false) {
            toast('Usuário inativo. Contate o supervisor.', 'error');
            await logout();
            currentUser = null;
          }
        } catch (e) {
          // Falha ao criar/ler o doc em "usuarios" (ex.: regras do Firestore).
          // NÃO impede o login: usa um perfil mínimo (operador) para que o
          // usuário autenticado consiga entrar no app mesmo assim.
          console.error('[Auth.init] ensureUsuario falhou; usando perfil mínimo (operador):', e && e.code, e);
          toast('Aviso: não foi possível carregar seu perfil (' + (e.code || e.message || e) + '). Entrando como operador.', 'warn', 6000);
          currentUser = {
            uid: user.uid,
            nome: user.displayName || (user.email ? user.email.split('@')[0] : 'Usuário'),
            email: user.email || '',
            perfil: 'operador',
            ativo: true,
            _perfilIncompleto: true
          };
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

  window.Auth = { init, login, resetPassword, logout, current, isSupervisor, isOperador, canDelete, requireDelete, onChange, patchCurrent };
})();
