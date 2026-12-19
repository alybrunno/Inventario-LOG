/* ============================================================
   app.js — bootstrap da aplicação
   ============================================================ */
(function () {
  const { $, toast } = window.U;
  let loginRequested = false;
  let entrance = null;

  function finishEntrance(restoreFocus = true) {
    if (!entrance) return;
    clearTimeout(entrance.timer);
    cancelAnimationFrame(entrance.frame);
    entrance.overlay.remove();
    $('#app').inert = false;
    $('#modal-root').inert = false;
    entrance = null;
    if (restoreFocus && !$('#shell').hidden) {
      const target = $('#modal-root input, #modal-root button') || $('#package-search-input');
      if (target) target.focus({ preventScroll: true });
    }
  }

  function createEntranceRenderer(canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas indisponível');
    const width = 1000, height = 625;
    const card = { x: 358, y: 88, w: 284, h: 415 };
    const texture = document.createElement('canvas');
    texture.width = 568;
    texture.height = 830;
    const surface = texture.getContext('2d');
    if (!surface) throw new Error('Canvas indisponível');
    surface.scale(2, 2);
    let seed = 83412;
    const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const mix = (start, end, progress) => start + (end - start) * progress;
    const smooth = value => { const progress = Math.max(0, Math.min(1, value)); return progress * progress * (3 - 2 * progress); };
    const round = (context, x, y, w, h, radius) => {
      context.beginPath();
      context.moveTo(x + radius, y);
      context.arcTo(x + w, y, x + w, y + h, radius);
      context.arcTo(x + w, y + h, x, y + h, radius);
      context.arcTo(x, y + h, x, y, radius);
      context.arcTo(x, y, x + w, y, radius);
      context.closePath();
    };
    const gradient = surface.createLinearGradient(0, 0, card.w, card.h);
    gradient.addColorStop(0, 'rgba(192,229,252,.58)');
    gradient.addColorStop(.43, 'rgba(100,156,195,.45)');
    gradient.addColorStop(1, 'rgba(76,124,160,.6)');
    round(surface, 0, 0, card.w, card.h, 12);
    surface.fillStyle = gradient;
    surface.fill();
    surface.lineWidth = 1.5;
    surface.strokeStyle = 'rgba(228,248,255,.7)';
    surface.stroke();
    const shine = surface.createLinearGradient(0, 0, 180, 220);
    shine.addColorStop(0, 'rgba(255,255,255,.2)');
    shine.addColorStop(.42, 'rgba(255,255,255,0)');
    surface.fillStyle = shine;
    surface.fill();
    surface.textAlign = 'center';
    surface.fillStyle = '#f6fbff';
    surface.font = 'bold 23px system-ui';
    surface.fillText('Bem-vindo', 142, 75);
    surface.font = '12px system-ui';
    surface.fillStyle = '#d4e9f5';
    surface.fillText('Acesso demonstrativo', 142, 99);
    for (let index = 0; index < 2; index++) {
      surface.textAlign = 'left';
      surface.fillStyle = '#e3f2fa';
      surface.font = '11px system-ui';
      surface.fillText(index ? 'Senha' : 'Usuário', 32, 153 + index * 76);
      round(surface, 31, 164 + index * 76, 222, 38, 5);
      surface.fillStyle = 'rgba(17,49,73,.25)';
      surface.fill();
      surface.strokeStyle = 'rgba(222,245,255,.5)';
      surface.stroke();
      surface.fillStyle = 'rgba(232,249,255,.8)';
      surface.fillText('••••••••', 42, 188 + index * 76);
    }
    round(surface, 31, 323, 222, 42, 6);
    surface.fillStyle = '#2f9fea';
    surface.fill();
    surface.textAlign = 'center';
    surface.fillStyle = 'white';
    surface.font = 'bold 13px system-ui';
    surface.fillText('Entrar', 142, 349);
    surface.font = '11px system-ui';
    surface.fillStyle = '#d7edfa';
    surface.fillText('Dados inteiramente fictícios', 142, 386);

    function clip(polygon, a, b, c) {
      const output = [];
      for (let index = 0; index < polygon.length; index++) {
        const point = polygon[index], next = polygon[(index + 1) % polygon.length];
        const distance = a * point.x + b * point.y - c, nextDistance = a * next.x + b * next.y - c;
        if (distance <= 0) output.push(point);
        if ((distance < 0 && nextDistance > 0) || (distance > 0 && nextDistance < 0)) {
          const progress = distance / (distance - nextDistance);
          output.push({ x: mix(point.x, next.x, progress), y: mix(point.y, next.y, progress) });
        }
      }
      return output;
    }
    const seeds = [];
    for (let index = 0; index < 155; index++) seeds.push({ x: random() * card.w, y: random() * card.h });
    for (let index = 0; index < 55; index++) seeds.push({ x: card.w * .5 + (random() - .5) * 110, y: card.h * .5 + (random() - .5) * 130 });
    const shards = seeds.map(point => {
      let polygon = [{ x: 0, y: 0 }, { x: card.w, y: 0 }, { x: card.w, y: card.h }, { x: 0, y: card.h }];
      for (const other of seeds) {
        if (other === point) continue;
        polygon = clip(polygon, 2 * (other.x - point.x), 2 * (other.y - point.y), other.x ** 2 + other.y ** 2 - point.x ** 2 - point.y ** 2);
        if (!polygon.length) break;
      }
      const center = polygon.reduce((sum, vertex) => ({ x: sum.x + vertex.x, y: sum.y + vertex.y }), { x: 0, y: 0 });
      const x = center.x / (polygon.length || 1), y = center.y / (polygon.length || 1);
      return { polygon, x, y, angle: Math.atan2(y - card.h * .51, x - card.w * .5), travel: 190 * Math.sqrt(random()), spin: (random() - .5) * 8, tilt: (random() - .5) * 7, phase: random() * 6.28, depth: random() };
    }).filter(shard => shard.polygon.length > 2);
    const dust = Array.from({ length: 260 }, () => ({ angle: random() * Math.PI * 2, radius: 30 + random() * 180, size: .5 + random() * 2.1, phase: random() * 6.28, speed: .4 + random() * 1.5, alpha: .3 + random() * .7 }));
    const rays = Array.from({ length: 19 }, (_, index) => ({ angle: index * Math.PI * 2 / 19 + (random() - .5) * .12, length: 95 + random() * 125, bend: (random() - .5) * .14 }));
    function path(polygon, offsetX = 0, offsetY = 0) {
      ctx.beginPath();
      polygon.forEach((point, index) => index ? ctx.lineTo(point.x + offsetX, point.y + offsetY) : ctx.moveTo(point.x + offsetX, point.y + offsetY));
      ctx.closePath();
    }
    function drawCracks(time) {
      const alpha = smooth((time - .43) / .22) * (1 - smooth((time - 1.02) / .55));
      if (!alpha) return;
      ctx.save();
      ctx.translate(500, card.y + card.h * .5);
      round(ctx, -card.w * .5, -card.h * .5, card.w, card.h, 12);
      ctx.clip();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = `rgba(222,248,255,${alpha * .95})`;
      ctx.shadowColor = '#8be7ff';
      ctx.shadowBlur = 3;
      for (const ray of rays) {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        for (let step = 1; step <= 4; step++) {
          const distance = ray.length * step / 4, angle = ray.angle + ray.bend * (step % 2);
          ctx.lineTo(Math.cos(angle) * distance, Math.sin(angle) * distance);
        }
        ctx.stroke();
      }
      for (const radius of [25, 54, 88, 128, 171]) {
        ctx.beginPath();
        for (let index = 0; index <= 19; index++) {
          const angle = index * Math.PI * 2 / 19, distance = radius * (1 + .08 * Math.sin(index * 3 + radius));
          if (index) ctx.lineTo(Math.cos(angle) * distance, Math.sin(angle) * distance);
          else ctx.moveTo(Math.cos(angle) * distance, Math.sin(angle) * distance);
        }
        ctx.closePath();
        ctx.stroke();
      }
      ctx.restore();
    }
    function drawShard(shard, time, burst, converge) {
      const radius = shard.travel * (1 - converge * .65);
      const x = mix(card.x + shard.x, 500 + Math.cos(shard.angle) * radius, burst);
      const y = mix(card.y + shard.y, card.y + card.h * .5 + Math.sin(shard.angle) * radius, burst);
      const rotation = shard.spin * burst * (1 - converge * .38);
      const tilt = Math.max(.16, Math.abs(Math.cos(shard.tilt * burst + shard.phase * burst)));
      const perspective = 1 + burst * (shard.depth - .4) * .55;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rotation);
      ctx.scale(perspective * tilt, perspective);
      ctx.translate(-shard.x, -shard.y);
      ctx.globalAlpha = 1 - smooth((time - 4.15) / .65);
      if (burst > 0) {
        path(shard.polygon, 2.7, 4.2);
        ctx.fillStyle = `rgba(30,120,166,${burst * .45})`;
        ctx.fill();
      }
      path(shard.polygon);
      ctx.save();
      ctx.clip();
      ctx.drawImage(texture, 0, 0, texture.width, texture.height, 0, 0, card.w, card.h);
      ctx.fillStyle = `rgba(112,218,255,${burst * .12})`;
      ctx.fillRect(0, 0, card.w, card.h);
      const highlight = ctx.createLinearGradient(shard.x - 20, shard.y - 25, shard.x + 25, shard.y + 35);
      highlight.addColorStop(0, `rgba(255,255,255,${.35 * burst})`);
      highlight.addColorStop(.45, 'rgba(185,238,255,0)');
      highlight.addColorStop(1, `rgba(81,175,231,${.12 * burst})`);
      ctx.fillStyle = highlight;
      ctx.fillRect(shard.x - 90, shard.y - 90, 180, 180);
      ctx.restore();
      ctx.lineWidth = burst ? 1.1 : .42;
      ctx.strokeStyle = `rgba(218,249,255,${smooth((time - .5) / .4) * (.2 + burst * .75)})`;
      ctx.stroke();
      ctx.restore();
    }
    return time => {
      const rect = canvas.getBoundingClientRect(), ratio = Math.min(window.devicePixelRatio || 1, 2);
      const pixelWidth = Math.max(1, Math.round(rect.width * ratio)), pixelHeight = Math.max(1, Math.round(rect.height * ratio));
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) { canvas.width = pixelWidth; canvas.height = pixelHeight; }
      const scale = Math.min(pixelWidth / 520, pixelHeight / height);
      const left = (width - pixelWidth / scale) / 2, top = (height - pixelHeight / scale) / 2;
      const right = width - left, bottom = height - top;
      ctx.setTransform(scale, 0, 0, scale, (pixelWidth - width * scale) / 2, (pixelHeight - height * scale) / 2);
      ctx.clearRect(left, top, right - left, bottom - top);
      const background = ctx.createRadialGradient(500, 300, 5, 500, 300, 650);
      background.addColorStop(0, '#27465c');
      background.addColorStop(.55, '#172b3b');
      background.addColorStop(1, '#0b1722');
      ctx.fillStyle = background;
      ctx.fillRect(left, top, right - left, bottom - top);
      ctx.strokeStyle = 'rgba(180,220,244,.035)';
      ctx.lineWidth = 1;
      for (let x = Math.floor(left / 52) * 52; x < right; x += 52) { ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom); ctx.stroke(); }
      for (let y = Math.floor(top / 52) * 52; y < bottom; y += 52) { ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke(); }
      const burst = smooth((time - .95) / 1.2), converge = smooth((time - 2.8) / 1.7);
      if (time < 4.8) { for (const shard of shards) drawShard(shard, time, burst, converge); drawCracks(time); }
      const effect = smooth((time - .8) / .5) * (1 - smooth((time - 4.45) / .5));
      if (effect) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        for (const particle of dust) {
          const radius = particle.radius * burst * (1 - converge * .72);
          ctx.globalAlpha = effect * particle.alpha;
          ctx.fillStyle = particle.size > 1.8 ? '#b2f4ff' : '#52c8ff';
          ctx.beginPath();
          ctx.arc(500 + Math.cos(particle.angle) * radius, card.y + card.h * .5 + Math.sin(particle.angle) * radius, particle.size, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    };
  }

  function startEntrance() {
    finishEntrance(false);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const overlay = document.createElement('div');
    overlay.className = 'entrance';
    overlay.setAttribute('role', 'status');
    overlay.setAttribute('aria-live', 'polite');
    overlay.tabIndex = -1;
    overlay.innerHTML = '<canvas class="entrance-canvas" aria-hidden="true"></canvas><span class="entrance-message">Preparando seu painel...</span>';
    try {
      const render = createEntranceRenderer(overlay.querySelector('canvas'));
      $('#app').inert = true;
      $('#modal-root').inert = true;
      document.body.appendChild(overlay);
      entrance = { overlay, frame: null, timer: setTimeout(() => finishEntrance(), 5000) };
      const started = performance.now();
      const animate = now => {
        if (!entrance || entrance.overlay !== overlay) return;
        try {
          render(Math.min((now - started) / 1000, 5));
          entrance.frame = requestAnimationFrame(animate);
        } catch (error) {
          console.error('Falha na transição visual:', error);
          finishEntrance();
        }
      };
      render(0);
      entrance.frame = requestAnimationFrame(animate);
      overlay.focus({ preventScroll: true });
    } catch (error) {
      console.error('Falha na transição visual:', error);
      if (entrance && entrance.overlay === overlay) finishEntrance(false);
      else { overlay.remove(); $('#app').inert = false; $('#modal-root').inert = false; }
    }
  }

  function showLogin() {
    finishEntrance(false);
    if (window.Scanner) Scanner.stop();
    $('#package-search-input').value = '';
    $('#view-login').hidden = false;
    $('#shell').hidden = true;
    $('#content').innerHTML = '';
    $('#modal-root').innerHTML = '';
  }
  function showShell(user) {
    if (loginRequested) {
      loginRequested = false;
      startEntrance();
    }
    $('#view-login').hidden = true;
    $('#shell').hidden = false;
    const badge = $('#user-badge');
    badge.innerHTML = `${U.escapeHtml(user.nome)} <small>(${U.escapeHtml(user.perfil)})</small>`;
    badge.parentElement.title = `${user.nome} (${user.perfil})`;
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
              if (badge) {
                badge.innerHTML = `${U.escapeHtml(nome)} <small>(${U.escapeHtml(Auth.current().perfil)})</small>`;
                badge.parentElement.title = `${nome} (${Auth.current().perfil})`;
              }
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
      loginRequested = true;
      await Auth.login(email, pass);
      // onChange cuidará da transição
    } catch (err) {
      loginRequested = false;
      finishEntrance(false);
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

  const packageSearch = $('#package-search');
  const packageSearchInput = $('#package-search-input');
  packageSearchInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); packageSearch.requestSubmit(); }
  });
  packageSearch.addEventListener('submit', event => {
    event.preventDefault();
    if (!Auth.current()) return;
    const id = U.normalizeId(packageSearchInput.value);
    if (!id || id.includes('/')) {
      toast(!id ? 'Informe o ID do pacote.' : 'Informe um ID de pacote válido.', 'warn');
      packageSearchInput.focus();
      return;
    }
    packageSearchInput.value = id;
    const route = 'pacote?id=' + encodeURIComponent(id);
    if (location.hash === '#' + route) Router.navigate(route);
    else location.hash = route;
  });

  // Logout
  $('#logout-btn').addEventListener('click', async () => {
    await Auth.logout();
  });

  const sidebar = $('#sidebar');
  const backdrop = $('#sidebar-backdrop');
  const menuButton = $('#menu-toggle');
  const shell = $('#shell');
  const desktop = window.matchMedia('(min-width: 900px) and (hover: hover) and (pointer: fine)');
  const menuKeys = { mobile: 'inventariolog-menu-mobile' };
  const menuState = { mobile: false };
  Object.keys(menuState).forEach(mode => {
    try {
      const saved = localStorage.getItem(menuKeys[mode]);
      if (saved === 'aberto' || saved === 'fechado') menuState[mode] = saved === 'aberto';
    } catch (_) {}
  });
  function updateMenu() {
    const isDesktop = desktop.matches;
    const open = !isDesktop && menuState.mobile;
    shell.classList.toggle('sidebar-collapsed', isDesktop);
    sidebar.classList.toggle('open', open);
    backdrop.classList.toggle('open', open);
    sidebar.inert = !isDesktop && !open;
    menuButton.setAttribute('aria-expanded', String(open));
    const label = open ? 'Fechar menu' : 'Abrir menu';
    menuButton.setAttribute('aria-label', label);
    menuButton.title = label;
  }
  function setMenu(mode, open) {
    menuState[mode] = open;
    try { localStorage.setItem(menuKeys[mode], open ? 'aberto' : 'fechado'); } catch (_) {}
    updateMenu();
  }
  menuButton.addEventListener('click', () => {
    if (!desktop.matches) setMenu('mobile', !menuState.mobile);
  });
  sidebar.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.matches('.nav-link')) event.target.click();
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
