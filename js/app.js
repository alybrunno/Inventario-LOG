/* ============================================================
   app.js — bootstrap da aplicação
   ============================================================ */
(function () {
  const { $, toast } = window.U;

  function showLogin() {
    $('#view-login').hidden = false;
    $('#shell').hidden = true;
  }
  function showShell(user) {
    $('#view-login').hidden = true;
    $('#shell').hidden = false;
    const badge = $('#user-badge');
    badge.innerHTML = `${U.escapeHtml(user.nome)} <small>(${user.perfil})</small>`;
    // oculta nada por perfil (operador pode tudo menos apagar; apagar é tratado nas telas)
    if (!window.__routerStarted) {
      Router.start();
      window.__routerStarted = true;
    } else {
      Router.navigate(location.hash.slice(1) || 'dashboard');
    }
  }

  // Login form
  const form = $('#login-form');
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const email = $('#login-email').value.trim();
    const pass = $('#login-password').value;
    const btn = $('#login-btn');
    const errEl = $('#login-error');
    errEl.hidden = true;
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Entrando...';
    try {
      await Auth.login(email, pass);
      // onChange cuidará da transição
    } catch (err) {
      // Mostra QUALQUER erro ao usuário, não só os mapeados.
      console.error('[login] erro ao entrar:', err && err.code, err);
      errEl.hidden = false;
      errEl.textContent = traduzErro(err);
    } finally {
      btn.disabled = false; btn.textContent = 'Entrar';
    }
  });

  function traduzErro(err) {
    const code = err && err.code ? err.code : '';
    const map = {
      'auth/invalid-email': 'Email inválido.',
      'auth/user-disabled': 'Usuário desativado.',
      'auth/user-not-found': 'Usuário não encontrado.',
      'auth/wrong-password': 'Senha incorreta.',
      'auth/invalid-credential': 'Credenciais inválidas.',
      'auth/too-many-requests': 'Muitas tentativas. Tente mais tarde.',
      'auth/network-request-failed': 'Falha de rede. Verifique sua conexão.',
      'auth/operation-not-allowed': 'Login por email/senha não habilitado no Firebase.',
      'auth/configuration-not-found': 'Configuração de autenticação não encontrada (verifique o provedor no Firebase).'
    };
    if (map[code]) return map[code];
    // Fallback: mostra código e mensagem reais para qualquer erro não mapeado.
    const msg = (err && (err.message || err.toString())) || '';
    return 'Erro ao entrar' + (code ? ' [' + code + ']' : '') + (msg ? ': ' + msg : '.');
  }

  // Logout
  $('#logout-btn').addEventListener('click', async () => {
    await Auth.logout();
  });

  // Sidebar toggle (mobile)
  const sidebar = $('#sidebar');
  const backdrop = $('#sidebar-backdrop');
  $('#menu-toggle').addEventListener('click', () => {
    sidebar.classList.toggle('open');
    backdrop.classList.toggle('open');
  });
  backdrop.addEventListener('click', () => {
    sidebar.classList.remove('open');
    backdrop.classList.remove('open');
  });

  // Auth state
  Auth.onChange(user => {
    if (user) showShell(user);
    else showLogin();
  });

  // Verifica se o Firebase foi configurado
  function configOk() {
    try {
      const cfg = firebase.app().options;
      return cfg && cfg.apiKey && !/COLE_SUA_API_KEY/.test(cfg.apiKey) && !/SEU_PROJETO/.test(cfg.projectId || '');
    } catch (e) { return false; }
  }

  Auth.init(() => {
    if (!configOk()) {
      toast('⚠ Firebase não configurado. Edite js/firebase-config.js com suas credenciais.', 'warn', 8000);
    }
  });
})();
