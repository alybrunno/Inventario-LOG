/* ============================================================
   app.js — bootstrap da aplicação
   ============================================================ */
(function () {
  const { $, toast } = window.U;

  function showLogin() {
    $('#view-login').hidden = false;
    $('#shell').hidden = true;
    $('#content').innerHTML = '';
    $('#modal-root').innerHTML = '';
  }
  function showShell(user) {
    $('#view-login').hidden = true;
    $('#shell').hidden = false;
    const badge = $('#user-badge');
    badge.innerHTML = `${U.escapeHtml(user.nome)} <small>(${user.perfil})</small>`;
    // Mostra os links "Usuários" e "Gerenciamento" apenas para supervisores.
    const isSup = user.perfil === 'supervisor';
    const navUsuarios = $('[data-route="usuarios"]');
    if (navUsuarios) navUsuarios.hidden = !isSup;
    const navGerenciamento = $('[data-route="gerenciamento"]');
    if (navGerenciamento) navGerenciamento.hidden = !isSup;
    // oculta nada por perfil (operador pode tudo menos apagar; apagar é tratado nas telas)
    if (!window.__routerStarted) {
      Router.start();
      window.__routerStarted = true;
    } else {
      Router.navigate(location.hash.slice(1) || 'dashboard');
    }
    // Primeiro login: se o nome foi gerado automaticamente do email,
    // pede ao usuário que informe o nome completo antes de continuar.
    maybeAskNome(user);
  }

  // Detecta nome gerado automaticamente (igual ao email.split('@')[0]).
  function nomeFoiAutoGerado(user) {
    if (!user) return false;
    if (user.nome_auto === true) return true;
    const base = user.email ? String(user.email).split('@')[0] : '';
    return !!base && user.nome === base;
  }

  function maybeAskNome(user) {
    if (window.__nomePromptOpen) return;
    if (!nomeFoiAutoGerado(user)) return;
    if (user._perfilIncompleto) return; // sem doc confiável no Firestore; não bloqueia
    window.__nomePromptOpen = true;

    const wrap = U.el('div');
    wrap.innerHTML = `
      <p class="muted">Bem-vindo! Antes de continuar, informe seu nome completo.</p>
      <label>Nome completo
        <input type="text" id="nome-completo-input" placeholder="Ex: Maria Silva" value="${U.escapeHtml(user.nome || '')}" />
      </label>
      <p class="login-error" id="nome-completo-error" hidden></p>
    `;

    const m = U.modal({
      title: 'Qual é o seu nome?',
      body: wrap,
      actions: [
        {
          label: 'Salvar', class: 'btn-primary', keepOpen: true,
          onClick: async (close) => {
            const input = wrap.querySelector('#nome-completo-input');
            const errEl = wrap.querySelector('#nome-completo-error');
            const nome = (input.value || '').trim();
            errEl.hidden = true;
            if (nome.length < 2) {
              errEl.hidden = false;
              errEl.textContent = 'Digite um nome válido (mínimo 2 caracteres).';
              return false;
            }
            try {
              await DB.updateUsuario(user.uid, { nome, nome_auto: false });
              Auth.patchCurrent({ nome, nome_auto: false });
              const badge = $('#user-badge');
              if (badge) badge.innerHTML = `${U.escapeHtml(nome)} <small>(${Auth.current().perfil})</small>`;
              window.__nomePromptOpen = false;
              toast('Nome salvo com sucesso.', 'ok');
              close();
            } catch (e) {
              console.error('[maybeAskNome] falha ao salvar nome:', e && e.code, e);
              errEl.hidden = false;
              errEl.textContent = 'Erro ao salvar: ' + (e.code || e.message || e);
              return false;
            }
          }
        }
      ]
    });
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

  const resetForm = $('#reset-form');
  const resetEmail = $('#reset-email');
  const resetMessage = $('#reset-message');
  const resetSubmit = $('#reset-submit');
  const resetBack = $('#reset-back');
  let resetPending = false;

  $('#forgot-password-btn').addEventListener('click', () => {
    resetEmail.value = $('#login-email').value.trim();
    resetMessage.hidden = true;
    form.hidden = true;
    resetForm.hidden = false;
    resetEmail.focus();
  });

  resetBack.addEventListener('click', () => {
    if (resetPending) return;
    resetForm.hidden = true;
    form.hidden = false;
    $('#forgot-password-btn').focus();
  });

  resetForm.addEventListener('submit', async e => {
    e.preventDefault();
    if (resetPending) return;
    resetEmail.value = resetEmail.value.trim();
    resetMessage.hidden = false;
    resetMessage.className = 'login-error';
    if (!resetEmail.value || !resetEmail.validity.valid) {
      resetMessage.textContent = 'Informe um e-mail válido.';
      resetEmail.focus();
      return;
    }
    resetPending = true;
    resetSubmit.disabled = true;
    resetBack.disabled = true;
    resetSubmit.textContent = 'Enviando...';
    resetMessage.hidden = true;
    const success = 'Se houver uma conta associada a este e-mail, você receberá as instruções para redefinir sua senha.';
    try {
      await Auth.resetPassword(resetEmail.value);
      resetMessage.className = 'reset-success';
      resetMessage.textContent = success;
    } catch (err) {
      if (err && err.code === 'auth/user-not-found') {
        resetMessage.className = 'reset-success';
        resetMessage.textContent = success;
      } else if (err && err.code === 'auth/network-request-failed') {
        resetMessage.textContent = 'Falha de conexão. Verifique sua internet e tente novamente.';
      } else if (err && err.code === 'auth/too-many-requests') {
        resetMessage.textContent = 'Muitas solicitações. Aguarde e tente novamente mais tarde.';
      } else if (err && err.code === 'auth/invalid-email') {
        resetMessage.textContent = 'Informe um e-mail válido.';
      } else {
        resetMessage.textContent = 'Não foi possível enviar as instruções. Tente novamente mais tarde.';
      }
    } finally {
      resetPending = false;
      resetSubmit.disabled = false;
      resetBack.disabled = false;
      resetSubmit.textContent = 'Enviar instruções';
      resetMessage.hidden = false;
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

  const sidebar = $('#sidebar');
  const tooltip = $('#sidebar-tooltip');
  const backdrop = $('#sidebar-backdrop');
  const menuButton = $('#menu-toggle');
  const shell = $('#shell');
  const desktop = window.matchMedia('(min-width: 900px)');
  const menuKeys = { desktop: 'inventariolog-menu-desktop', mobile: 'inventariolog-menu-mobile' };
  const menuState = { desktop: true, mobile: false };
  Object.keys(menuState).forEach(mode => {
    try {
      const saved = localStorage.getItem(menuKeys[mode]);
      if (saved === 'aberto' || saved === 'fechado') menuState[mode] = saved === 'aberto';
    } catch (_) {}
  });
  function updateMenu() {
    tooltip.classList.remove('visible');
    const isDesktop = desktop.matches;
    const open = menuState[isDesktop ? 'desktop' : 'mobile'];
    shell.classList.toggle('sidebar-collapsed', isDesktop && !open);
    sidebar.classList.toggle('open', !isDesktop && open);
    backdrop.classList.toggle('open', !isDesktop && open);
    sidebar.inert = !isDesktop && !open;
    menuButton.setAttribute('aria-expanded', String(open));
    const label = isDesktop ? (open ? 'Recolher menu' : 'Expandir menu') : (open ? 'Fechar menu' : 'Abrir menu');
    menuButton.setAttribute('aria-label', label);
    menuButton.title = label;
  }
  function setMenu(mode, open) {
    menuState[mode] = open;
    try { localStorage.setItem(menuKeys[mode], open ? 'aberto' : 'fechado'); } catch (_) {}
    updateMenu();
  }
  menuButton.addEventListener('click', () => {
    const mode = desktop.matches ? 'desktop' : 'mobile';
    setMenu(mode, !menuState[mode]);
  });
  sidebar.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.matches('.nav-link')) event.target.click();
  });
  function showTooltip(link) {
    if (!link || !desktop.matches || menuState.desktop) return;
    const rect = link.getBoundingClientRect();
    tooltip.textContent = link.dataset.tooltip;
    tooltip.style.left = `${sidebar.getBoundingClientRect().right + 14}px`;
    tooltip.style.top = `${rect.top + rect.height / 2}px`;
    tooltip.classList.add('visible');
  }
  sidebar.addEventListener('pointerover', event => showTooltip(event.target.closest('.nav-link')));
  sidebar.addEventListener('pointerout', event => {
    if (!(event.relatedTarget instanceof Element) || !event.relatedTarget.closest('.nav-link')) tooltip.classList.remove('visible');
  });
  sidebar.addEventListener('focusin', event => showTooltip(event.target.closest('.nav-link')));
  sidebar.addEventListener('focusout', () => tooltip.classList.remove('visible'));
  sidebar.addEventListener('scroll', () => {
    const focused = sidebar.contains(document.activeElement) ? document.activeElement.closest('.nav-link') : null;
    if (focused) showTooltip(focused);
    else tooltip.classList.remove('visible');
  });
  $('#sidebar-close').addEventListener('click', () => {
    setMenu('mobile', false);
    menuButton.focus();
  });
  backdrop.addEventListener('click', () => setMenu('mobile', false));
  window.addEventListener('inventariolog:navegacao', () => {
    if (!desktop.matches && menuState.mobile) setMenu('mobile', false);
  });
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !desktop.matches && menuState.mobile) {
      setMenu('mobile', false);
      menuButton.focus();
    }
  });
  desktop.addEventListener('change', updateMenu);
  updateMenu();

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
