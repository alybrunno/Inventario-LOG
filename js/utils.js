/* ============================================================
   utils.js — helpers compartilhados
   ============================================================ */
(function () {
  // ---- Status enum ----
  const STATUS = {
    EM_ROTA: 'Em Rota',
    COM_DRIVER: 'Pacote Com Driver',
    NO_PISO: 'Pacote No Piso',
    MOTORISTA_2TENT: 'Pacote Com Motorista 2ª Tentativa',
    MOTORISTA_3TENT: 'Pacote Com Motorista 3ª Tentativa',
    AGUARDANDO_RETIRADA: 'Ambulância aguardando retirada',
    PARA_3TENT: 'Para 3ª tentativa',
    PARA_DEVOLUCAO: 'Para devolução',
    AMBULANCIA_2: 'Ambulância - Com driver 2ª Tentativa',
    AMBULANCIA_3: 'Ambulância - Com driver 3ª Tentativa',
    AMBULANCIA_MAIS: 'Ambulância - Com driver — Mais de 3 tentativas',
    AGUARDANDO_DEV: 'Pacote Aguardando Devolução',
    DEV_2TENT: 'Aguardando Devolução 2ª Tentativa',
    DEVOLVIDO: 'Pacote Devolvido',
    ENTREGUE: 'Pacote Entregue',
    RESOLVIDO: 'Pacote Resolvido'
  };

  const STATUS_ORDER = [
    STATUS.EM_ROTA, STATUS.COM_DRIVER, STATUS.NO_PISO, STATUS.MOTORISTA_2TENT, STATUS.MOTORISTA_3TENT,
    STATUS.AGUARDANDO_RETIRADA, STATUS.PARA_3TENT, STATUS.AMBULANCIA_2, STATUS.AMBULANCIA_3, STATUS.AMBULANCIA_MAIS, STATUS.PARA_DEVOLUCAO,
    STATUS.AGUARDANDO_DEV, STATUS.DEV_2TENT, STATUS.DEVOLVIDO,
    STATUS.ENTREGUE, STATUS.RESOLVIDO
  ];

  // Status considerados "resolvidos" (não contam atraso)
  const FINALIZADOS = [STATUS.DEVOLVIDO, STATUS.ENTREGUE, STATUS.RESOLVIDO];
  const TRANSPORTADORAS = Object.freeze(['LOG SERVIÇOS', 'MELI EXTRA']);

  const STATUS_CLASS = {
    [STATUS.EM_ROTA]: 'st-em-rota',
    [STATUS.COM_DRIVER]: 'st-com-driver',
    [STATUS.NO_PISO]: 'st-no-piso',
    [STATUS.MOTORISTA_2TENT]: 'st-motorista-2tent',
    [STATUS.MOTORISTA_3TENT]: 'st-motorista-3tent',
    [STATUS.AGUARDANDO_RETIRADA]: 'st-aguardando',
    [STATUS.PARA_3TENT]: 'st-motorista-3tent',
    [STATUS.PARA_DEVOLUCAO]: 'st-devolvido',
    [STATUS.AMBULANCIA_2]: 'st-motorista-2tent',
    [STATUS.AMBULANCIA_3]: 'st-motorista-3tent',
    [STATUS.AMBULANCIA_MAIS]: 'st-aguardando',
    [STATUS.AGUARDANDO_DEV]: 'st-aguardando',
    [STATUS.DEV_2TENT]: 'st-2tent',
    [STATUS.DEVOLVIDO]: 'st-devolvido',
    [STATUS.ENTREGUE]: 'st-entregue',
    [STATUS.RESOLVIDO]: 'st-resolvido'
  };

  function tentativasRealizadas(pacote) {
    const numero = Number(pacote.tentativa_numero);
    if (pacote.tentativa_numero != null && pacote.tentativa_numero !== '' && (!Number.isInteger(numero) || numero < 1)) throw new Error('Número de tentativas inválido no cadastro.');
    const terceira = pacote.terceira_tentativa_em || pacote.terceira_tentativa_operador || pacote.precisa_devolucao === true || [STATUS.MOTORISTA_3TENT, STATUS.AMBULANCIA_3, STATUS.AMBULANCIA_MAIS, STATUS.PARA_DEVOLUCAO].includes(pacote.status);
    const segunda = pacote.segunda_tentativa_em || pacote.segunda_tentativa_operador || [STATUS.MOTORISTA_2TENT, STATUS.AMBULANCIA_2, STATUS.PARA_3TENT].includes(pacote.status);
    return Math.max(Number.isInteger(numero) && numero >= 1 ? numero : 1, terceira ? 3 : segunda ? 2 : 1);
  }

  function normalizarStatus(status) {
    return status === 'Aguardando retirada' ? STATUS.AGUARDANDO_RETIRADA : status;
  }

  function statusBadge(status) {
    status = normalizarStatus(status);
    const cls = STATUS_CLASS[status] || 'st-resolvido';
    return `<span class="badge ${cls}">${escapeHtml(status || '—')}</span>`;
  }

  // ---- DOM helpers ----
  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') node.className = v;
      else if (k === 'html') node.innerHTML = v;
      else if (k === 'text') node.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
      else if (v !== null && v !== undefined) node.setAttribute(k, v);
    }
    (Array.isArray(children) ? children : [children]).forEach(c => {
      if (c == null) return;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return node;
  }
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  const MOTIVOS = Object.freeze([
    'O pacote foi perdido',
    'Não pertence à minha região de entrega',
    'Fica em uma área inacessível',
    'O pacote estava avariado',
    'O cliente mudou de endereço',
    'Tentativa de roubo',
    'Não havia ninguém no endereço',
    'Não encontrei o endereço',
    'Endereço não visitado',
    'Recusaram a entrega'
  ]);

  function motivoOptions(valor) {
    const atual = valor == null ? '' : String(valor);
    const valorHtml = escapeHtml(atual).replace(/\r/g, '&#13;').replace(/\n/g, '&#10;').replace(/\t/g, '&#9;');
    const legado = atual && !MOTIVOS.includes(atual)
      ? `<option value="${valorHtml}" selected>${escapeHtml(atual)} (valor anterior)</option>` : '';
    return `<option value=""${atual === '' ? ' selected' : ''}>Selecione o motivo</option>${legado}${MOTIVOS.map(motivo => `<option value="${escapeHtml(motivo)}"${motivo === atual ? ' selected' : ''}>${escapeHtml(motivo)}</option>`).join('')}`;
  }

  // ---- Toast ----
  let toastCount = 0;
  function toast(msg, type = '', ms = 3200) {
    toastCount++;
    const c = document.getElementById('toast-container');
    const t = el('div', { class: 'toast ' + type, text: msg });
    c.appendChild(t);
    setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 250); }, ms);
  }

  // ---- Modal ----
  function modal({ title, body, actions, wide, listLayout = false, onClose, canClose }) {
    const root = document.getElementById('modal-root');
    const overlay = el('div', { class: 'modal-overlay' });
    const box = el('div', { class: 'modal' + (wide ? ' modal-wide' : '') + (listLayout ? ' modal-list' : '') });
    let closed = false;
    let observer;
    const finishClose = () => {
      if (closed) return;
      closed = true;
      if (observer) observer.disconnect();
      if (onClose) onClose();
    };
    const close = () => { overlay.remove(); finishClose(); };
    const header = listLayout ? el('div', { class: 'modal-list-header' }) : box;
    if (title) header.appendChild(el('h3', { text: title }));
    if (listLayout) {
      const closeButton = el('button', { class: 'btn btn-ghost btn-sm modal-list-close', type: 'button', 'aria-label': 'Fechar lista', text: '✕ Fechar' });
      closeButton.addEventListener('click', () => { if (!canClose || canClose()) close(); });
      header.appendChild(closeButton);
      box.appendChild(header);
    }
    const bodyNode = el('div', listLayout ? { class: 'modal-list-body' } : {});
    if (typeof body === 'string') bodyNode.innerHTML = body;
    else if (body) bodyNode.appendChild(body);

    const actionsNode = el('div', { class: 'modal-actions' });
    (actions || [{ label: 'Fechar', class: 'btn-ghost' }]).forEach(a => {
      const b = el('button', { class: 'btn ' + (a.class || 'btn-ghost'), text: a.label });
      b.addEventListener('click', () => { if (canClose && !canClose()) return; if (!a.onClick || a.onClick(close) !== false) { if (a.keepOpen !== true) close(); } });
      actionsNode.appendChild(b);
    });
    if (listLayout) header.appendChild(actionsNode);
    box.appendChild(bodyNode);
    if (!listLayout) box.appendChild(actionsNode);
    overlay.appendChild(box);
    overlay.addEventListener('click', e => { if (e.target === overlay && (!canClose || canClose())) close(); });
    root.appendChild(overlay);
    if (onClose) {
      observer = new MutationObserver(() => { if (!overlay.isConnected) finishClose(); });
      observer.observe(document, { childList: true, subtree: true });
    }
    return { close, box, bodyNode, overlay };
  }

  function confirmDialog(message, { title = 'Confirmar', danger = false, signal } = {}) {
    return new Promise(resolve => {
      if (signal && signal.aborted) { resolve(false); return; }
      let dialog;
      const onAbort = () => dialog.close();
      const onKey = event => {
        if (event.key === 'Escape' && document.querySelector('#modal-root .modal-overlay:last-child') === dialog.overlay) {
          event.preventDefault();
          event.stopPropagation();
          dialog.close();
        }
      };
      dialog = modal({
        title,
        body: `<p>${escapeHtml(message)}</p>`,
        onClose: () => { document.removeEventListener('keydown', onKey); if (signal) signal.removeEventListener('abort', onAbort); resolve(false); },
        actions: [
          { label: 'Cancelar', class: 'btn-ghost', onClick: () => resolve(false) },
          { label: 'Confirmar', class: danger ? 'btn-danger' : 'btn-primary', onClick: () => resolve(true) }
        ]
      });
      document.addEventListener('keydown', onKey);
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  // ---- City extraction from address ----
  // Estratégias: padrões comuns de endereço BR.
  function extractCity(endereco) {
    if (!endereco) return '';
    let s = String(endereco).trim();
    // Remove CEP
    s = s.replace(/\b\d{5}-?\d{3}\b/g, ' ');
    // Padrão "Cidade - UF" ou "Cidade/UF"
    let m = s.match(/([A-Za-zÀ-ÿ'.\s]+?)\s*[-\/]\s*([A-Z]{2})(?:\b|,|$)/);
    if (m) return cleanCity(m[1]);
    // Dividido por vírgula: tenta penúltimo/último segmento textual
    const parts = s.split(',').map(p => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      // último que não seja UF sozinho
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i].replace(/\b[A-Z]{2}\b/, '').trim();
        if (p && !/^\d+$/.test(p) && p.length > 2) return cleanCity(p);
      }
    }
    return cleanCity(parts[parts.length - 1] || s);
  }
  function cleanCity(c) {
    return String(c).replace(/\s+/g, ' ').replace(/[,.\-]+$/, '').trim();
  }

  // ---- Date helpers ----
  function todayISO() {
    const d = new Date();
    return d.toISOString().slice(0, 10);
  }
  function parseDateFlexible(v) {
    if (!v) return null;
    if (v instanceof Date) return v;
    if (typeof v === 'object' && typeof v.toDate === 'function') return v.toDate(); // Firestore Timestamp
    const s = String(v).trim();
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); // ISO
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
    m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/); // dd/mm/yyyy
    if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
    const d = new Date(s);
    return isNaN(d) ? null : d;
  }
  function daysBetween(from, to = new Date()) {
    const a = parseDateFlexible(from);
    if (!a) return null;
    const ms = to.setHours(0,0,0,0) - new Date(a).setHours(0,0,0,0);
    return Math.floor(ms / 86400000);
  }
  function fmtDate(v) {
    const d = parseDateFlexible(v);
    if (!d) return '—';
    return d.toLocaleDateString('pt-BR');
  }
  function fmtDateTime(v) {
    const d = parseDateFlexible(v);
    if (!d) return '—';
    return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function pacoteCampos(p) {
    const texto = v => v === null || v === undefined || String(v).trim() === '' ? 'Não informado' : String(v);
    const booleano = v => v === true ? 'Sim' : v === false ? 'Não' : 'Não informado';
    const data = v => { const valor = v ? fmtDate(v) : '—'; return valor === '—' ? 'Não informado' : valor; };
    const instante = v => {
      if (!v) return 'Não informado';
      const d = typeof v.toDate === 'function' ? v.toDate() : v instanceof Date ? v : new Date(v);
      return isNaN(d.getTime()) ? 'Não informado' : d.toLocaleString('pt-BR');
    };
    const fisico = p._registroFisico;
    return [
      ['ID pacote', texto(p.id || p.id_pacote)], ['Status atual', texto(normalizarStatus(p.status))], ['Rota', texto(p.rota)],
      ['Motorista', texto(p.motorista)], ['Transportadora', texto(p.transportadora)], ['Cidade', texto(p.cidade)],
      ['Status CSV', texto(p.status_csv)], ['Motivo sistemático', texto(p.motivo_sistematico)],
      ['Motivo real', texto(p.motivo_real)], ['Tentativa de reversão', booleano(p.tentativa_reversao)],
      ['Bipado fisicamente', booleano(p.bipado_fisicamente)], ['Operador da importação', texto(p.operador_importacao_nome)],
      ['UID importação', texto(p.operador_importacao)], ['Data da rota', data(p.data_rota)], ['Importado em', instante(p.importado_em)],
      ['Operador do último registro físico (histórico)', texto(fisico && fisico.nome)], ['UID do registro físico', texto(fisico && fisico.uid)],
      ['Devolução', texto(p.devolucao_id)], ['Número da tentativa', texto(p.tentativa_numero)], ['Precisa de devolução', booleano(p.precisa_devolucao)], ['Sinalizado para devolução em', instante(p.precisa_devolucao_em)],
      ['Pacote faltante', booleano(p.pacote_faltante)], ['Faltante em', instante(p.pacote_faltante_em)], ['Ambulância da falta', texto(p.pacote_faltante_ambulancia_id)], ['Reserva ativa', p.reserva_ativa ? texto(p.reserva_ativa.tipo) + ' — ' + texto(p.reserva_ativa.id) : 'Não informado'],
      ['Última tentativa em', instante(p.ultima_tentativa_em)], ['Operador da última tentativa', texto(p.ultima_tentativa_operador_nome)], ['UID da última tentativa', texto(p.ultima_tentativa_operador)],
      ['Saída para 2ª tentativa em', instante(p.segunda_tentativa_em)], ['Operador da 2ª tentativa', texto(p.segunda_tentativa_operador_nome)],
      ['UID da 2ª tentativa', texto(p.segunda_tentativa_operador)], ['Saída para 3ª tentativa em', instante(p.terceira_tentativa_em)], ['Operador da 3ª tentativa', texto(p.terceira_tentativa_operador_nome)], ['UID da 3ª tentativa', texto(p.terceira_tentativa_operador)], ['Criado em', instante(p.criado_em)], ['Atualizado em', instante(p.atualizado_em)]
    ];
  }

  function pacoteLink(id) {
    const valor = normalizeId(id);
    return valor ? `<a class="pacote-link" href="#pacote?id=${escapeHtml(encodeURIComponent(valor))}">${escapeHtml(valor)}</a>` : 'Não informado';
  }

  function pacoteDetalhes(p) {
    return `<div>${pacoteLink(p.id || p.id_pacote)} ${p.status === STATUS.PARA_DEVOLUCAO || p.precisa_devolucao === true && p.status === STATUS.NO_PISO ? '<span class="badge badge-devolucao">Enviar para devolução</span>' : ''} ${p.pacote_faltante === true ? '<span class="badge badge-devolucao">Pacote faltante</span>' : ''}</div><details><summary>Dados completos: ${escapeHtml(p.id || p.id_pacote || 'Não informado')}</summary><div style="white-space:normal;overflow-wrap:anywhere">${pacoteCampos(p).map(([nome, valor]) => `<div><b>${escapeHtml(nome)}:</b> ${escapeHtml(valor)}</div>`).join('')}</div></details>`;
  }

  async function enriquecerPacotes(pacotes, { notificar = true } = {}) {
    try {
      const operadores = await DB.operadoresRegistroFisico(pacotes.map(p => p.id || p.id_pacote));
      return pacotes.map(p => ({ ...p, _registroFisico: operadores[p.id || p.id_pacote] }));
    } catch (e) {
      console.error('Falha ao consultar operadores do registro físico:', e && (e.code || e.name));
      if (notificar) toast('Não foi possível consultar os operadores de registro físico.', 'warn');
      return pacotes.map(p => ({ ...p, _registroFisico: { nome: 'Consulta indisponível', uid: 'Consulta indisponível' } }));
    }
  }

  // ---- CSV parser ----
  function parseCSV(text, sep) {
    const clean = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    if (!sep) {
      let virgulas = 0, pontosVirgula = 0, inQ = false, inicio = 0;
      for (let i = 0; i < clean.length; i++) {
        const ch = clean[i];
        if (ch === '"') {
          if (inQ && clean[i + 1] === '"') i++;
          else inQ = !inQ;
        } else if (!inQ && ch === '\n') {
          if (clean.slice(inicio, i).trim()) break;
          inicio = i + 1;
        } else if (!inQ && ch === ',') virgulas++;
        else if (!inQ && ch === ';') pontosVirgula++;
      }
      sep = virgulas > pontosVirgula ? ',' : ';';
    }
    const records = []; let cells = [], cur = '', inQ = false, inicio = 0;
    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (ch === '"') {
        if (inQ && clean[i + 1] === '"') { cur += '"'; i++; }
        else inQ = !inQ;
      } else if (!inQ && ch === sep) { cells.push(cur); cur = ''; }
      else if (!inQ && ch === '\n') {
        if (clean.slice(inicio, i).trim()) { cells.push(cur); records.push(cells); }
        cells = []; cur = ''; inicio = i + 1;
      } else cur += ch;
    }
    if (clean.slice(inicio).trim()) { cells.push(cur); records.push(cells); }
    if (!records.length) return { header: [], rows: [] };
    const header = records[0].map(h => h.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase());
    const rows = records.slice(1).map(record => {
      const obj = {};
      header.forEach((h, i) => { obj[h] = (record[i] || '').trim(); });
      return obj;
    });
    return { header, rows };
  }

  // ---- Sound feedback ----
  let audioCtx = null;
  let beepCount = 0;
  // Cria/retoma o AudioContext (iOS/Chrome só liberam áudio após um gesto do usuário).
  function primeAudio() {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    } catch (e) { /* silencioso */ }
  }
  ['pointerdown', 'touchend', 'keydown'].forEach(tipo => document.addEventListener(tipo, primeAudio, { passive: true }));
  function beep(ok = true) {
    beepCount++;
    try { if (navigator.vibrate) navigator.vibrate(ok ? 40 : [90, 60, 90]); } catch (e) { /* silencioso */ }
    try {
      primeAudio();
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.connect(g); g.connect(audioCtx.destination);
      o.frequency.value = ok ? 880 : 240;
      g.gain.value = 0.12;
      o.start();
      setTimeout(() => o.stop(), ok ? 120 : 260);
    } catch (e) { /* silencioso */ }
  }

  // ---- Misc ----
  function uid(prefix = '') { return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function normalizeId(id) { return String(id || '').trim(); }
  function extrairIdRegistro(valor) {
    const texto = String(valor ?? '');
    const campoId = texto.match(/(?:^|[^a-z0-9_])['"]?id['"]?[\s'"=:^Çç,{}\[\]-]*(\d{11,})/i);
    return campoId ? campoId[1] : (texto.match(/\d{11,}/) || [])[0] || '';
  }
  function debounce(fn, ms = 300) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

  // Célula de CSV segura: neutraliza injeção de fórmula (= + - @ TAB CR no início) com apóstrofo
  // e aplica as aspas padrão (separador ';', aspas, quebras de linha).
  function csvCell(valor) {
    let s = String(valor == null ? '' : valor);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  window.U = {
    STATUS, STATUS_ORDER, FINALIZADOS, TRANSPORTADORAS, STATUS_CLASS, normalizarStatus, statusBadge, tentativasRealizadas,
    el, $, $$, escapeHtml, MOTIVOS, motivoOptions, toast, modal, confirmDialog,
    extractCity, todayISO, parseDateFlexible, daysBetween, fmtDate, fmtDateTime,
    parseCSV, pacoteCampos, pacoteLink, pacoteDetalhes, enriquecerPacotes, beep, primeAudio, feedbackStamp: () => toastCount + beepCount, uid, normalizeId, extrairIdRegistro, debounce, csvCell
  };
})();
