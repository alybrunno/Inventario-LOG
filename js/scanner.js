/* ============================================================
   scanner.js — leitura de código de barras via câmera/webcam
   Usa html5-qrcode (suporta QR e barras 1D: CODE_128, EAN, etc.)
   Expõe Scanner.mount(container, onScan) e Scanner.stop()
   ============================================================ */
(function () {
  const { el, toast, beep, extrairIdRegistro } = window.U;

  // Tempos de seguranca: nenhuma etapa da leitura pode ficar pendurada sem feedback ao operador.
  const START_TIMEOUT_MS = 25000;   // abrir a camera (inclui o pedido de permissao)
  const STOP_TIMEOUT_MS = 1500;     // fechar a camera (stop() pode nunca resolver no iOS)
  const PROCESS_TIMEOUT_MS = 20000; // consulta/processamento da leitura (rede lenta/offline)

  function withTimeout(promise, ms, message) {
    let timer;
    const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); });
    return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
  }

  let session = null;
  let mounted = null;
  let readerSequence = 0;
  let saving = null;
  let entradaDuranteCamera = false;

  // Diagnostico discreto: tempo de cada etapa da leitura, guardado em memoria (ultimos 20) e mostrado na tela.
  const diag = { log: [], atual: null, painel: null };
  window.__scanLog = diag.log;
  function transporte() {
    let cfg = 'config n/d';
    try {
      const s = (firebase.firestore()._delegate || firebase.firestore())._settings || {};
      cfg = 'forceLP=' + !!s.experimentalForceLongPolling + ' autoLP=' + !!s.experimentalAutoDetectLongPolling;
    } catch (_) {}
    let canais = '';
    try {
      const r = performance.getEntriesByType('resource').filter(e => /firestore\.googleapis\.com/.test(e.name));
      const n = rx => r.filter(e => rx.test(e.name)).length;
      canais = ' | req Listen=' + n(/Listen/) + ' Write=' + n(/Write/) + ' (' + (r.length ? r[r.length - 1].initiatorType : 'sem req') + ')';
    } catch (_) {}
    return cfg + canais + ' | online=' + navigator.onLine;
  }
  function pintar() {
    if (!diag.painel || !diag.painel.isConnected) return;
    const linhas = diag.log.slice(-3).map(r => r.hora + ' ' + r.code + ' [' + r.origem + '] ' + r.etapas.map(e => e.s + (e.i ? '(' + e.i + ')' : '') + ' ' + e.ms + 'ms').join(' > '));
    diag.painel.textContent = 'Diagnóstico v1.0.2\n' + linhas.join('\n') + '\n' + transporte();
  }
  function novoRegistro(code, origem) {
    const r = { code: code || '?', origem, t0: performance.now(), hora: new Date().toTimeString().slice(0, 8), etapas: [] };
    diag.log.push(r);
    if (diag.log.length > 20) diag.log.shift();
    diag.atual = r;
    return r;
  }
  function trace(stage, info) {
    const r = diag.atual;
    if (!r) return;
    r.etapas.push({ s: stage, i: info || '', ms: Math.round(performance.now() - r.t0) });
    pintar();
  }
  function medir(stage, promessa) {
    trace(stage + ':inicio');
    return Promise.resolve(promessa).then(v => { trace(stage + ':ok'); return v; }, e => { trace(stage + ':ERRO', e && (e.code || e.name)); throw e; });
  }
  function ultimaEtapa() {
    const r = diag.atual;
    return r && r.etapas.length ? r.etapas[r.etapas.length - 1].s : 'nenhuma';
  }

  function supported() {
    return typeof Html5Qrcode !== 'undefined' &&
      navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function';
  }

  function mount(container, onScan, hooks = {}) {
    if (mounted) {
      mounted.valid = false;
      mounted.cancel();
      if (session && session.mount === mounted && session.finalizarCaptura) { session.cancelled = true; finish(session); }
    }
    container.innerHTML = '';
    const mountState = { valid: true, operations: new Set(), cameraOperation: null };
    const emAndamento = new Map();
    const observarEntradaCamera = event => {
      if (!hooks.iniciar || !(session && session.finalizarCaptura || mounted && mounted.cameraOperation)) return;
      if (event.type === 'paste' || event.type === 'beforeinput' || event.type === 'keydown' && /[0-9]/.test(event.key) && event.key.length === 1) entradaDuranteCamera = true;
    };
    if (hooks.iniciar) {
      document.addEventListener('keydown', observarEntradaCamera, true);
      document.addEventListener('beforeinput', observarEntradaCamera, true);
      document.addEventListener('paste', observarEntradaCamera, true);
    }
    mounted = mountState;
    const isMounted = () => mountState.valid && container.isConnected && !!window.Auth && !!Auth.current();
    const cancelOperation = operation => {
      if (!operation) return;
      operation.valid = false;
      operation.controller.abort();
      if (operation.code && emAndamento.get(operation.code) === operation) emAndamento.delete(operation.code);
      mountState.operations.delete(operation);
      if (mountState.cameraOperation === operation) {
        mountState.cameraOperation = null;
        if (!saving) {
          processing.hidden = true;
          if (hooks.iniciar && mountState.syncSaving) mountState.syncSaving();
          if (hooks.iniciar && mountState.focusManual && mountState.valid) mountState.focusManual();
        }
      }
    };
    const cancelCameraOperation = () => cancelOperation(mountState.cameraOperation);
    mountState.cancelOne = cancelOperation;
    mountState.cancel = () => { for (const operation of mountState.operations) cancelOperation(operation); if (!saving || saving.mount !== mountState) processing.remove(); observer.disconnect(); document.removeEventListener('keydown', observarEntradaCamera, true); document.removeEventListener('beforeinput', observarEntradaCamera, true); document.removeEventListener('paste', observarEntradaCamera, true); };
    const beginOperation = camera => {
      const operation = { valid: true, controller: new AbortController() };
      mountState.operations.add(operation);
      if (camera) { cancelCameraOperation(); mountState.cameraOperation = operation; }
      return operation;
    };
    const deliver = async (code, operation) => {
      const isCurrent = () => operation.valid && isMounted();
      if (!isCurrent()) {
        if (hooks.rejeitar) hooks.rejeitar(operation.contexto);
        if (operation.valid && code) { beep(false); toast('Sessão encerrada. Entre novamente para registrar a leitura.', 'error', 6000); }
        return;
      }
      if (code && emAndamento.has(code) && !hooks.fila) { if (hooks.rejeitar) hooks.rejeitar(operation.contexto); toast('Leitura de ' + code + ' já está em processamento.', 'warn'); return; }
      if (code) { operation.code = code; emAndamento.set(code, operation); }
      const marca = window.U.feedbackStamp();
      let encerrou = false;
      let watchdog;
      const iniciarWatchdog = () => { watchdog = setTimeout(() => {
        // Nao interrompe se ja estiver gravando (evita registro pela metade/duplicado); so libera a consulta travada.
        if (saving || !operation.valid) return;
        encerrou = true;
        operation.valid = false;
        operation.controller.abort();
        beep(false);
        const parou = ultimaEtapa();
        trace('TIMEOUT', 'parou apos ' + parou);
        toast('A leitura de ' + (code || 'pacote') + ' demorou demais e foi cancelada. Verifique a conexão e bipe novamente.', 'error', 8000);
        cancelOperation(operation);
        mountState.syncSaving();
      }, PROCESS_TIMEOUT_MS); };
      const aguardarDecisao = async tarefa => {
        clearTimeout(watchdog);
        if (mountState.cameraOperation === operation) processing.hidden = true;
        try { return await tarefa(); }
        finally {
          if (isCurrent()) {
            if (mountState.cameraOperation === operation) processing.hidden = false;
            iniciarWatchdog();
          }
        }
      };
      iniciarWatchdog();
      try {
        trace('onScan:inicio');
        await onScan(code, isCurrent, operation.controller.signal, () => isCurrent() ? startSaving(operation) : null, aguardarDecisao, operation.contexto);
        trace('onScan:fim');
        if (!encerrou && isCurrent() && window.U.feedbackStamp() === marca) toast('Leitura concluída' + (code ? ': ' + code : '') + '.', 'ok', 1800);
      } catch (error) {
        console.error('Falha ao processar leitura:', error && (error.code || error.name));
        trace('onScan:ERRO', error && (error.code || error.name));
        if (!encerrou && isCurrent()) { if (hooks.rejeitar) hooks.rejeitar(operation.contexto); beep(false); toast('Não foi possível processar a leitura. Tente novamente.', 'error', 6000); }
      } finally {
        clearTimeout(watchdog);
        if (code && emAndamento.get(code) === operation) emAndamento.delete(code);
      }
    };
    const manualWrap = el('div', { class: 'scan-manual' });
    const input = el('input', { type: 'text', placeholder: 'Digite ou bipe o ID do pacote', autocomplete: 'off' });
    const addBtn = el('button', { class: 'btn btn-primary', text: 'OK' });
    const submitManual = (rawValue, cameraOperation) => {
      if (!cameraOperation && hooks.iniciar && (session && session.finalizarCaptura || mountState.cameraOperation)) return;
      const raw = rawValue === undefined ? input.value : rawValue;
      if (!cameraOperation) input.value = '';
      const contexto = cameraOperation ? cameraOperation.contexto : (hooks.iniciar ? hooks.iniciar('manual') : undefined);
      if (!cameraOperation && entradaDuranteCamera) {
        entradaDuranteCamera = false;
        if (hooks.rejeitar) hooks.rejeitar(contexto);
        beep(false);
        toast('Leitura interrompida durante o uso da câmera. Bipe novamente o código completo.', 'warn');
        return;
      }
      if (saving && !hooks.fila) { if (!cameraOperation && hooks.rejeitar) hooks.rejeitar(contexto); return; }
      const value = extrairIdRegistro(raw);
      if (!value) { if (!cameraOperation && hooks.rejeitar) hooks.rejeitar(contexto, 'invalido'); beep(false); toast('Informe um ID com pelo menos 11 dígitos numéricos.', 'warn'); return; }
      if (!cameraOperation) { cancelCameraOperation(); novoRegistro(value, 'manual'); }
      const operation = cameraOperation || beginOperation(false);
      if (!cameraOperation) operation.contexto = contexto;
      if (!operation.valid || !isMounted()) { if (!cameraOperation && hooks.rejeitar) hooks.rejeitar(contexto); return; }
      if (!cameraOperation) input.focus();
      return deliver(value, operation).finally(() => cancelOperation(operation));
    };
    addBtn.addEventListener('click', () => submitManual());
    input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); submitManual(); } });
    manualWrap.appendChild(input);
    manualWrap.appendChild(addBtn);

    const toggleBtn = el('button', { class: 'btn btn-ghost btn-block', style: 'margin-top:.6rem', text: '📷 Ligar câmera' });
    toggleBtn.type = 'button';
    const processing = el('div', { class: 'scan-processing', hidden: true });
    const processingText = el('span', { role: 'status', 'aria-live': 'polite' });
    const cancelProcessing = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: 'Cancelar processamento' });
    cancelProcessing.addEventListener('click', cancelCameraOperation);
    processing.appendChild(processingText);
    processing.appendChild(cancelProcessing);
    container.appendChild(manualWrap);
    container.appendChild(toggleBtn);
    document.body.appendChild(processing);
    mountState.syncSaving = () => {
      const cameraBloqueiaManual = !!(hooks.iniciar && (session && session.finalizarCaptura || mountState.cameraOperation));
      input.disabled = !!saving && !hooks.fila || cameraBloqueiaManual;
      addBtn.disabled = !!saving && !hooks.fila || cameraBloqueiaManual;
      toggleBtn.disabled = !!saving;
      cancelProcessing.disabled = !!saving;
      cancelProcessing.hidden = !!saving;
      const modalOverlay = container.closest('.modal-overlay');
      if (modalOverlay) modalOverlay.inert = !!saving;
      if (saving) { processingText.textContent = 'Salvando…'; processing.hidden = false; }
      else if (mountState.cameraOperation) { processingText.textContent = 'Consultando e processando leitura…'; processing.hidden = false; }
      else {
        processing.hidden = true;
        if (!mountState.valid) processing.remove();
      }
    };
    mountState.syncSaving();
    const observer = new MutationObserver(() => {
      if (!container.isConnected) {
        mountState.valid = false;
        mountState.cancel();
        if (session && session.mount === mountState && session.finalizarCaptura) { session.cancelled = true; finish(session); }
        observer.disconnect();
      }
    });
    observer.observe(document, { childList: true, subtree: true });
    mountState.focusManual = () => { if (!input.disabled && input.isConnected) input.focus(); };
    setTimeout(mountState.focusManual, 100);

    toggleBtn.addEventListener('click', async () => {
      if (session || saving) return;
      if (hooks.iniciar && input.value) { toast('Conclua ou limpe a leitura manual antes de ligar a câmera.', 'warn'); return; }
      if (!supported()) {
        const contexto = hooks.iniciar ? hooks.iniciar('camera') : undefined;
        if (hooks.finalizarCamera) hooks.finalizarCamera(contexto, false);
        toast('Câmera não suportada neste navegador. Use a entrada manual ou um leitor USB.', 'warn', 4500);
        return;
      }
      cancelCameraOperation();
      const overlay = el('div', { class: 'camera-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Leitor de câmera' });
      const reader = el('div', { id: 'reader-' + (++readerSequence), class: 'camera-reader' });
      const closeBtn = el('button', { class: 'camera-close', type: 'button', 'aria-label': 'Fechar câmera', text: '✕ Fechar' });
      const feedback = el('div', { class: 'camera-feedback', role: 'status', 'aria-live': 'polite', text: 'Aponte a câmera para o código do pacote' });
      overlay.appendChild(reader);
      overlay.appendChild(closeBtn);
      overlay.appendChild(feedback);
      document.getElementById('modal-root').appendChild(overlay);
      const active = { overlay, toggleBtn, instance: null, running: false, ending: false, stopPromise: null, mount: mountState, htmlOverflow: document.documentElement.style.overflow, bodyOverflow: document.body.style.overflow };
      if (hooks.iniciar) {
        active.contexto = hooks.iniciar('camera');
        active.finalizarCaptura = entregue => {
          if (active.capturaFinalizada) return;
          active.capturaFinalizada = true;
          if (hooks.finalizarCamera) hooks.finalizarCamera(active.contexto, entregue, active.motivoEncerramento);
          if (mounted && mounted.valid) { mounted.syncSaving(); mounted.focusManual(); }
        };
      }
      session = active;
      mountState.syncSaving();
      document.documentElement.style.overflow = 'hidden';
      document.body.style.overflow = 'hidden';
      closeBtn.focus();
      const cancel = () => { active.cancelled = true; finish(active); };
      closeBtn.addEventListener('click', cancel);
      overlay.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); cancel(); } });
      const handleDecoded = async decoded => {
        if (active.ending || active.decoded) return;
        active.decoded = true;
        const code = extrairIdRegistro(decoded);
        if (!code) active.motivoEncerramento = 'invalido';
        const operation = beginOperation(true);
        operation.contexto = active.contexto;
        novoRegistro(code, 'camera');
        trace('decodificado');
        // 1) LIDO: feedback imediato (som + vibracao + toast + faixa de processamento), antes de qualquer espera.
        processingText.textContent = code ? 'Lido: ' + code + ' — processando…' : 'Código inválido — encerrando câmera…';
        processing.hidden = false;
        feedback.textContent = code ? 'Leitura realizada' : 'Código inválido';
        beep(!!code);
        if (code) toast('Lido: ' + code, 'ok', 1500);
        try {
          const closed = await finish(active);
          trace('camera_fechada', closed ? 'ok' : 'FALHOU');
          if (!closed) {
            if (isMounted()) toast('Não foi possível encerrar a câmera. Feche a aba ou use a entrada manual.', 'error', 6000);
            return;
          }
          if (!active.cancelled && operation.valid && isMounted() && code) {
            if (active.finalizarCaptura) active.finalizarCaptura(true);
            processingText.textContent = 'Consultando e processando leitura…';
            await submitManual(code, operation);
          } else if (!code && !active.cancelled && operation.valid && isMounted()) {
            await submitManual(code, operation);
          }
        } catch (error) {
          console.error('Falha ao concluir leitura da câmera:', error && (error.code || error.name));
          beep(false);
          toast('Não foi possível concluir a leitura. Bipe novamente.', 'error', 6000);
        } finally {
          if (active.finalizarCaptura) active.finalizarCaptura(false);
          cancelOperation(operation);
        }
      };
      try {
        feedback.textContent = 'Iniciando câmera…';
        const F = window.Html5QrcodeSupportedFormats;
        const formats = F ? [F.CODE_128, F.CODE_39, F.CODE_93, F.EAN_13, F.EAN_8, F.ITF, F.UPC_A, F.UPC_E, F.CODABAR, F.QR_CODE, F.DATA_MATRIX].filter(v => v !== undefined) : undefined;
        active.instance = new Html5Qrcode(reader.id, {
          verbose: false,
          // Usa o leitor nativo do navegador (BarcodeDetector) quando existir: bem mais rapido/preciso em codigos 1D.
          useBarCodeDetectorIfSupported: true,
          ...(formats ? { formatsToSupport: formats } : {})
        });
        const rawStart = active.instance.start(
          // Resolucao maior + foco continuo: sem isso o padrao (640x480, foco fixo) falha com etiquetas pequenas.
          { facingMode: 'environment' },
          {
            fps: 20,
            qrbox: (width, height) => ({ width: Math.floor(width * 0.88), height: Math.floor(Math.min(width * 0.5, height * 0.8)) }),
            aspectRatio: 1.4,
            videoConstraints: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 }, advanced: [{ focusMode: 'continuous' }] }
          },
          handleDecoded,
          () => {}
        ).then(() => { active.running = true; });
        active.rawStart = rawStart;
        active.startPromise = withTimeout(rawStart, START_TIMEOUT_MS, 'A câmera demorou para iniciar. Feche e tente novamente.')
          .catch(error => { if (/demorou para iniciar/.test(error.message)) active.startTimedOut = true; throw error; });
        await active.startPromise;
        if (!active.ending) feedback.textContent = 'Aponte a câmera para o código do pacote';
      } catch (error) {
        if (!active.cancelled && isMounted()) {
          console.error('Falha inesperada.', error && (error.code || error.name));
          beep(false);
          toast('Não foi possível acessar a câmera: ' + (error.message || error), 'error', 6000);
        }
        await finish(active);
      }
    });

    return { input, focusManual: () => input.focus() };
  }

  function startSaving(currentOperation) {
    if (saving) return null;
    const token = { mount: mounted };
    saving = token;
    if (mounted) {
      for (const operation of mounted.operations) {
        if (operation !== currentOperation) mounted.cancelOne(operation);
      }
      mounted.syncSaving();
    }
    return () => {
      if (saving !== token) return;
      saving = null;
      if (token.mount) token.mount.syncSaving();
      if (mounted && mounted !== token.mount) mounted.syncSaving();
    };
  }

  async function stop() {
    if (mounted) { mounted.valid = false; mounted.cancel(); }
    const active = session;
    if (!active) return;
    active.cancelled = true;
    const alreadyClosing = active.ending;
    const closing = finish(active);
    return active.running && !alreadyClosing ? closing : undefined;
  }

  function releaseMedia(active) {
    for (const video of active.overlay.querySelectorAll('video')) {
      const stream = video.srcObject;
      if (stream && typeof stream.getTracks === 'function') {
        for (const track of stream.getTracks()) {
          try { track.stop(); } catch (error) { console.error('Falha ao liberar faixa da câmera:', error && (error.code || error.name)); }
        }
      }
      try { video.srcObject = null; } catch (error) { console.error('Falha ao desvincular câmera:', error && (error.code || error.name)); }
    }
  }

  function finish(active) {
    if (active.stopPromise) return active.stopPromise;
    active.ending = true;
    active.overlay.style.visibility = 'hidden';
    active.overlay.setAttribute('aria-hidden', 'true');
    if (!active.running) document.body.appendChild(active.overlay);
    document.documentElement.style.overflow = active.htmlOverflow;
    document.body.style.overflow = active.bodyOverflow;
    if (active.toggleBtn.isConnected) active.toggleBtn.focus();
    active.stopPromise = (async () => {
      let started = true;
      let stopped = true;
      try { if (active.startPromise) await withTimeout(active.startPromise, STOP_TIMEOUT_MS, 'A câmera não terminou de iniciar.'); }
      catch (error) {
        started = false;
        if (active.startTimedOut || error.message === 'A câmera não terminou de iniciar.') active.startTimedOut = true;
      }
      if (!started && active.startTimedOut && active.rawStart) {
        const cleanupLateStart = async () => {
          releaseMedia(active);
          if (active.instance && active.running) {
            try { await withTimeout(Promise.resolve().then(() => active.instance.stop()), STOP_TIMEOUT_MS, 'stop() não respondeu'); }
            catch (error) { console.error('Falha ao encerrar câmera iniciada tardiamente:', error && (error.code || error.name)); }
          }
          releaseMedia(active);
          if (active.instance) {
            try { await withTimeout(Promise.resolve().then(() => active.instance.clear()), STOP_TIMEOUT_MS, 'clear() não respondeu'); }
            catch (error) { console.error('Falha ao limpar leitor iniciado tardiamente:', error && (error.code || error.name)); }
          }
          releaseMedia(active);
          active.overlay.remove();
        };
        active.rawStart.then(cleanupLateStart, cleanupLateStart).catch(error => console.error('Falha ao liberar câmera:', error && (error.code || error.name)));
        if (session === active) session = null;
        return false;
      }
      if (active.instance && active.running) {
        try { await withTimeout(Promise.resolve().then(() => active.instance.stop()), STOP_TIMEOUT_MS, 'stop() não respondeu'); }
        catch (error) { stopped = false; console.error('Falha ao encerrar a câmera:', error && (error.code || error.name)); }
      }
      releaseMedia(active);
      if (active.instance) {
        try { await withTimeout(Promise.resolve().then(() => active.instance.clear()), STOP_TIMEOUT_MS, 'clear() não respondeu'); }
        catch (error) { console.error('Falha ao limpar o leitor:', error && (error.code || error.name)); }
      }
      releaseMedia(active);
      active.overlay.remove();
      if (session === active) session = null;
      return started && (stopped || !active.finalizarCaptura);
    })().finally(() => {
      if (!active.decoded && active.finalizarCaptura) active.finalizarCaptura(false);
    });
    return active.stopPromise;
  }

  window.Scanner = { mount, stop, supported, startSaving, trace, medir, isSaving: () => !!saving };
})();
