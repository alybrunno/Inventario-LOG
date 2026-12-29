/* ============================================================
   app.js — bootstrap da aplicação
   ============================================================ */
(function () {
  const { $, $$, toast } = window.U;
  let loginRequested = false;
  let entrance = null;

  function finishEntrance(restoreFocus = true) {
    if (!entrance) return;
    clearTimeout(entrance.timer);
    cancelAnimationFrame(entrance.frame);
    if (entrance.url) URL.revokeObjectURL(entrance.url);
    if (restoreFocus && !$('#shell').hidden) window.InventarioTema.restaurar();
    entrance.overlay.remove();
    $('#app').inert = false;
    $('#modal-root').inert = false;
    entrance = null;
    if (restoreFocus && !$('#shell').hidden) {
      const target = $('#modal-root input, #modal-root button') || $('#package-search-input');
      if (target) target.focus({ preventScroll: true });
    }
  }

  function copyEntranceSurface(source) {
    if (source.nodeType === Node.TEXT_NODE) return document.createTextNode(source.nodeValue);
    if (source.nodeType !== Node.ELEMENT_NODE || source.hidden) return null;
    const field = source.matches('input, textarea, select');
    const copy = field ? document.createElement('div') : source.cloneNode(false);
    copy.removeAttribute('id');
    copy.removeAttribute('name');
    copy.removeAttribute('for');
    copy.removeAttribute('value');
    const computed = getComputedStyle(source);
    for (const property of computed) copy.style.setProperty(property, computed.getPropertyValue(property), computed.getPropertyPriority(property));
    copy.style.animation = 'none';
    copy.style.transition = 'none';
    copy.style.caretColor = 'transparent';
    if (source.matches('#login-btn')) copy.textContent = 'Entrar';
    else if (!field) for (const child of source.childNodes) {
      const childCopy = copyEntranceSurface(child);
      if (childCopy) copy.appendChild(childCopy);
    }
    return copy;
  }

  function createEntranceRenderer(canvas, card, impact, image) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas indisponível');
    const texture = document.createElement('canvas');
    const textureScale = Math.min(window.devicePixelRatio || 1, 2);
    texture.width = Math.max(1, Math.round(card.w * textureScale));
    texture.height = Math.max(1, Math.round(card.h * textureScale));
    const textureContext = texture.getContext('2d');
    if (!textureContext) throw new Error('Canvas indisponível');
    textureContext.drawImage(image, 0, 0, texture.width, texture.height);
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
    for (let index = 0; index < 55; index++) seeds.push({ x: Math.max(0, Math.min(card.w, impact.x - card.x + (random() - .5) * card.w * .4)), y: Math.max(0, Math.min(card.h, impact.y - card.y + (random() - .5) * card.h * .3)) });
    const shards = seeds.map(point => {
      let polygon = [{ x: 0, y: 0 }, { x: card.w, y: 0 }, { x: card.w, y: card.h }, { x: 0, y: card.h }];
      for (const other of seeds) {
        if (other === point) continue;
        polygon = clip(polygon, 2 * (other.x - point.x), 2 * (other.y - point.y), other.x ** 2 + other.y ** 2 - point.x ** 2 - point.y ** 2);
        if (!polygon.length) break;
      }
      const center = polygon.reduce((sum, vertex) => ({ x: sum.x + vertex.x, y: sum.y + vertex.y }), { x: 0, y: 0 });
      const x = center.x / (polygon.length || 1), y = center.y / (polygon.length || 1);
      return { polygon, x, y, angle: Math.atan2(card.y + y - impact.y, card.x + x - impact.x), travel: Math.min(card.w * .65, 220) * Math.sqrt(random()), spin: (random() - .5) * 8, tilt: (random() - .5) * 7, phase: random() * 6.28, depth: random() };
    }).filter(shard => shard.polygon.length > 2);
    const dust = Array.from({ length: 260 }, () => ({ angle: random() * Math.PI * 2, radius: 30 + random() * 180, size: .5 + random() * 2.1, phase: random() * 6.28, speed: .4 + random() * 1.5, alpha: .3 + random() * .7 }));
    const rays = Array.from({ length: 19 }, (_, index) => ({ angle: index * Math.PI * 2 / 19 + (random() - .5) * .12, length: 95 + random() * 125, bend: (random() - .5) * .14 }));
    let logoTargets = null;
    const logo = new Image();
    logo.onload = () => {
      try {
        const sample = document.createElement('canvas');
        sample.width = 364;
        sample.height = 165;
        const sampleContext = sample.getContext('2d');
        sampleContext.drawImage(logo, 0, 0, 1455, 660, 0, 0, sample.width, sample.height);
        const pixels = sampleContext.getImageData(0, 0, sample.width, sample.height).data;
        const points = [];
        for (let y = 0; y < sample.height; y += 2) for (let x = 0; x < sample.width; x += 2) {
          const offset = (y * sample.width + x) * 4;
          if (pixels[offset + 3] > 180) points.push({ x: x / sample.width, y: y / sample.height, color: `rgb(${pixels[offset]},${pixels[offset + 1]},${pixels[offset + 2]})` });
        }
        if (points.length) logoTargets = shards.map(() => points[Math.floor(random() * points.length)]);
      } catch (error) {
        console.error('Falha ao preparar a marca de entrada:', error && (error.code || error.name));
      }
    };
    logo.src = 'assets/logo-entrada-alysson.png';
    function path(polygon, offsetX = 0, offsetY = 0) {
      ctx.beginPath();
      polygon.forEach((point, index) => index ? ctx.lineTo(point.x + offsetX, point.y + offsetY) : ctx.moveTo(point.x + offsetX, point.y + offsetY));
      ctx.closePath();
    }
    function drawCracks(time) {
      const alpha = smooth((time - .43) / .22) * (1 - smooth((time - 1.02) / .55));
      if (!alpha) return;
      ctx.save();
      ctx.translate(impact.x, impact.y);
      round(ctx, card.x - impact.x, card.y - impact.y, card.w, card.h, card.radius);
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
    function drawShard(shard, index, time, burst, converge, logoBounds) {
      const radius = shard.travel * (logoTargets ? 1 : 1 - converge * .65);
      const dispersedX = mix(card.x + shard.x, impact.x + Math.cos(shard.angle) * radius, burst);
      const dispersedY = mix(card.y + shard.y, impact.y + Math.sin(shard.angle) * radius, burst);
      const target = logoTargets && logoTargets[index];
      const x = target ? mix(dispersedX, logoBounds.x + target.x * logoBounds.w, converge) : dispersedX;
      const y = target ? mix(dispersedY, logoBounds.y + target.y * logoBounds.symbolHeight, converge) : dispersedY;
      const rotation = shard.spin * burst * (1 - converge * .8);
      const tilt = Math.max(.16, Math.abs(Math.cos(shard.tilt * burst + shard.phase * burst)));
      const perspective = 1 + burst * (shard.depth - .4) * .55;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rotation);
      ctx.scale(perspective * tilt, perspective);
      ctx.translate(-shard.x, -shard.y);
      ctx.globalAlpha = 1 - smooth((time - (logoTargets ? 3.7 : 4.15)) / (logoTargets ? .3 : .65));
      if (burst > 0) {
        path(shard.polygon, 2.7, 4.2);
        ctx.fillStyle = `rgba(30,120,166,${burst * .45})`;
        ctx.fill();
      }
      path(shard.polygon);
      ctx.save();
      ctx.clip();
      ctx.drawImage(texture, 0, 0, texture.width, texture.height, 0, 0, card.w, card.h);
      if (target) {
        ctx.globalAlpha *= converge * .9;
        ctx.fillStyle = target.color;
        ctx.fillRect(0, 0, card.w, card.h);
        ctx.globalAlpha = 1 - smooth((time - 3.7) / .3);
      }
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
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, rect.width, rect.height);
      const burst = smooth((time - .95) / 1.2), converge = smooth((time - 2.5) / 1.5);
      const logoWidth = Math.min(rect.width * .92, 510, rect.height * .72 * 1455 / 880);
      const logoBounds = { x: (rect.width - logoWidth) / 2, y: (rect.height - logoWidth * 660 / 1455) / 2, w: logoWidth, symbolHeight: logoWidth * 660 / 1455 };
      if (time < 4.8) { shards.forEach((shard, index) => drawShard(shard, index, time, burst, converge, logoBounds)); drawCracks(time); }
      const effect = smooth((time - .8) / .5) * (1 - smooth((time - 3.7) / .3));
      if (effect) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        for (const particle of dust) {
          const radius = particle.radius * burst * (1 - converge * .72);
          ctx.globalAlpha = effect * particle.alpha;
          ctx.fillStyle = particle.size > 1.8 ? '#b2f4ff' : '#52c8ff';
          ctx.beginPath();
          ctx.arc(impact.x + Math.cos(particle.angle) * radius, impact.y + Math.sin(particle.angle) * radius, particle.size, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
      if (logoTargets && time >= 3.55) {
        ctx.save();
        ctx.globalAlpha = smooth((time - 3.55) / .45);
        ctx.drawImage(logo, 0, 0, 1455, 660, logoBounds.x, logoBounds.y, logoBounds.w, logoBounds.symbolHeight);
        const textAlpha = smooth((time - 4) / .25);
        if (textAlpha) {
          ctx.globalAlpha = textAlpha;
          const dark = document.documentElement.dataset.tema === 'escuro';
          if (dark) ctx.filter = 'brightness(0) invert(1)';
          ctx.drawImage(logo, 0, 660, 1455, 140, logoBounds.x, logoBounds.y + logoBounds.symbolHeight, logoBounds.w, logoBounds.w * 140 / 1455);
          if (dark) ctx.filter = 'contrast(.45) brightness(1.65)';
          ctx.drawImage(logo, 0, 800, 1455, 80, logoBounds.x, logoBounds.y + logoBounds.symbolHeight + logoBounds.w * 140 / 1455, logoBounds.w, logoBounds.w * 80 / 1455);
        }
        ctx.restore();
      }
    };
  }

  function startEntrance() {
    finishEntrance(false);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const source = $('.login-card');
    const bounds = source.getBoundingClientRect();
    const card = { x: bounds.left, y: bounds.top, w: bounds.width, h: bounds.height, radius: parseFloat(getComputedStyle(source).borderTopLeftRadius) || 0 };
    const impact = {
      x: Math.max(card.x, Math.min(card.x + card.w, document.documentElement.clientWidth / 2)),
      y: Math.max(card.y, Math.min(card.y + card.h, window.innerHeight / 2))
    };
    const overlay = document.createElement('div');
    overlay.className = 'entrance';
    overlay.setAttribute('role', 'status');
    overlay.setAttribute('aria-live', 'polite');
    overlay.tabIndex = -1;
    overlay.innerHTML = '<div class="view-login entrance-background" aria-hidden="true"></div><canvas class="entrance-canvas" aria-hidden="true"></canvas><span class="entrance-message">Preparando seu painel...</span>';
    try {
      const canvas = overlay.querySelector('canvas');
      if (!canvas.getContext('2d')) throw new Error('Canvas indisponível');
      const snapshot = copyEntranceSurface(source);
      snapshot.setAttribute('aria-hidden', 'true');
      snapshot.classList.add('entrance-snapshot');
      Object.assign(snapshot.style, { position: 'fixed', left: `${card.x}px`, top: `${card.y}px`, width: `${card.w}px`, height: `${card.h}px`, maxWidth: 'none', margin: '0', transform: 'none' });
      overlay.appendChild(snapshot);
      const svgCopy = snapshot.cloneNode(true);
      Object.assign(svgCopy.style, { position: 'relative', left: '0', top: '0', width: `${card.w}px`, height: `${card.h}px` });
      svgCopy.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
      const markup = new XMLSerializer().serializeToString(svgCopy);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${card.w}" height="${card.h}"><foreignObject width="100%" height="100%">${markup}</foreignObject></svg>`;
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
      $('#app').inert = true;
      $('#modal-root').inert = true;
      document.body.appendChild(overlay);
      const duration = 6;
      entrance = { overlay, url, frame: null, timer: setTimeout(() => finishEntrance(), duration * 1000) };
      const started = performance.now();
      const image = new Image();
      image.onload = () => {
        if (!entrance || entrance.overlay !== overlay) return;
        try {
          const render = createEntranceRenderer(canvas, card, impact, image);
          const animate = now => {
            if (!entrance || entrance.overlay !== overlay) return;
            try {
              render(Math.min((now - started) / 1000, duration));
              entrance.frame = requestAnimationFrame(animate);
            } catch (error) {
              console.error('Falha na transição visual:', error && (error.code || error.name));
              finishEntrance();
            }
          };
          render(Math.min((performance.now() - started) / 1000, duration));
          snapshot.remove();
          entrance.frame = requestAnimationFrame(animate);
        } catch (error) {
          console.error('Falha na transição visual:', error && (error.code || error.name));
          finishEntrance();
        }
      };
      image.onerror = () => {
        if (entrance && entrance.overlay === overlay) finishEntrance();
      };
      image.src = url;
      overlay.focus({ preventScroll: true });
    } catch (error) {
      console.error('Falha na transição visual:', error && (error.code || error.name));
      if (entrance && entrance.overlay === overlay) finishEntrance(false);
      else { overlay.remove(); $('#app').inert = false; $('#modal-root').inert = false; }
    }
  }

  function showLogin() {
    window.InventarioTema.claro();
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
    if (!entrance) window.InventarioTema.restaurar();
    const badge = $('#user-badge');
    badge.innerHTML = `${U.escapeHtml(user.nome)} <small>(${U.escapeHtml(user.perfil)})</small>`;
    badge.parentElement.title = `${user.nome} (${user.perfil})`;
    // Mostra os links "Usuários" e "Gerenciamento" apenas para supervisores.
    const isSup = user.perfil === 'supervisor';
    const navUsuarios = $('[data-route="usuarios"]');
    if (navUsuarios) navUsuarios.hidden = !isSup;
    const navGerenciamento = $('[data-route="gerenciamento"]');
    if (navGerenciamento) navGerenciamento.hidden = !isSup;
    $$('.nav-link').forEach(link => {
      const route = link.getAttribute('data-route');
      link.hidden = user.perfil === 'leitor'
        ? !['dashboard', 'devolucoes', 'ambulancia'].includes(route)
        : !isSup && ['usuarios', 'gerenciamento', 'motoristas'].includes(route);
    });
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
              console.error('[maybeAskNome] falha ao salvar nome:', e && e.code);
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
      console.error('[login] erro ao entrar:', err && err.code);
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
