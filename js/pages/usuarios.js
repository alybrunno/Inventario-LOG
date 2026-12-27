/* ============================================================
   pages/usuarios.js — Gestão de Usuários (somente supervisor)
   Lista todos os usuários; edita nome/perfil; ativa/desativa.
   ============================================================ */
(function () {
  const { el, $, toast, escapeHtml, confirmDialog } = window.U;

  async function render(container) {
    if (!Auth.isSupervisor()) {
      container.innerHTML = `<div class="card"><h3>Acesso restrito</h3><p class="muted">Apenas o supervisor pode gerenciar usuários.</p></div>`;
      return;
    }

    container.innerHTML = `
      <h2 class="page-title">Usuários</h2>
      <div class="card">
        <div class="table-wrap usuarios-table">
          <table>
            <thead><tr>
              <th>Nome</th><th>Email</th><th>Perfil</th><th>Status</th><th>Ações</th>
            </tr></thead>
            <tbody id="usr-body"><tr><td colspan="5" class="empty">Carregando...</td></tr></tbody>
          </table>
        </div>
      </div>
    `;

    await load(container);
  }

  async function load(container) {
    const body = $('#usr-body', container);
    body.innerHTML = '<tr><td colspan="5" class="empty">Carregando...</td></tr>';

    let rows;
    try {
      rows = await DB.listUsuarios();
    } catch (e) {
      console.error('[usuarios.load] falha ao listar usuarios:', e && e.code);
      body.innerHTML = `<tr><td colspan="5" class="empty">Erro ao carregar: ${escapeHtml(e.code || e.message || String(e))}</td></tr>`;
      return;
    }

    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="5" class="empty">Nenhum usuário cadastrado.</td></tr>';
      return;
    }

    body.innerHTML = '';
    const meuUid = Auth.current() ? Auth.current().uid : null;
    rows.forEach(u => {
      const tr = el('tr');
      const ativo = u.ativo !== false;
      tr.innerHTML = `
        <td>${escapeHtml(u.nome || '—')}</td>
        <td class="small muted">${escapeHtml(u.email || '—')}</td>
        <td><span class="badge ${u.perfil === 'supervisor' ? 'st-resolvido' : 'st-em-rota'}">${escapeHtml(u.perfil || 'Desconhecido')}</span></td>
        <td>${ativo ? '<span class="badge st-entregue">Ativo</span>' : '<span class="badge st-2tent">Inativo</span>'}</td>
        <td class="row-actions"></td>`;

      const cell = tr.lastElementChild;

      const btnEdit = el('button', { class: 'btn btn-ghost btn-sm', text: '✏️ Editar' });
      btnEdit.addEventListener('click', () => openEdit(container, u));
      cell.appendChild(btnEdit);

      const isSelf = meuUid && u.uid === meuUid;
      const btnToggle = el('button', {
        class: 'btn btn-sm ' + (ativo ? 'btn-danger' : 'btn-primary'),
        text: ativo ? 'Desativar' : 'Ativar'
      });
      if (isSelf) {
        btnToggle.disabled = true;
        btnToggle.title = 'Você não pode desativar a si mesmo.';
      } else {
        btnToggle.addEventListener('click', async () => {
          const acao = ativo ? 'desativar' : 'ativar';
          if (!await confirmDialog(`Deseja ${acao} o usuário "${u.nome || u.email}"?`, { title: 'Confirmar', danger: ativo })) return;
          if (!Auth.isSupervisor()) return;
          try {
            await DB.updateUsuario(u.uid, { ativo: !ativo });
            toast(`Usuário ${ativo ? 'desativado' : 'ativado'}.`, 'ok');
            await load(container);
          } catch (e) {
            console.error('[usuarios.toggle] falha:', e && e.code);
            toast('Erro: ' + (e.code || e.message || e), 'error');
          }
        });
      }
      cell.appendChild(btnToggle);

      body.appendChild(tr);
    });
  }

  function openEdit(container, u) {
    if (!Auth.isSupervisor()) return;
    const wrap = el('div');
    wrap.innerHTML = `
      <label>Nome
        <input type="text" id="usr-nome" value="${escapeHtml(u.nome || '')}" />
      </label>
      <label>Perfil
        <select id="usr-perfil">
          ${!['operador', 'supervisor', 'leitor'].includes(u.perfil) ? '<option value="" selected disabled>Selecione um perfil</option>' : ''}
          <option value="operador" ${u.perfil === 'operador' ? 'selected' : ''}>Operador</option>
          <option value="leitor" ${u.perfil === 'leitor' ? 'selected' : ''}>Leitor</option>
          <option value="supervisor" ${u.perfil === 'supervisor' ? 'selected' : ''}>Supervisor</option>
        </select>
      </label>
      <p class="login-error" id="usr-edit-error" hidden></p>
    `;

    U.modal({
      title: 'Editar usuário',
      body: wrap,
      actions: [
        { label: 'Cancelar', class: 'btn-ghost' },
        {
          label: 'Salvar', class: 'btn-primary', keepOpen: true,
          onClick: async (close) => {
            const nome = (wrap.querySelector('#usr-nome').value || '').trim();
            const perfil = wrap.querySelector('#usr-perfil').value;
            const errEl = wrap.querySelector('#usr-edit-error');
            errEl.hidden = true;
            if (!Auth.isSupervisor() || !['operador', 'supervisor', 'leitor'].includes(perfil)) {
              errEl.hidden = false;
              errEl.textContent = 'Não é permitido alterar este perfil.';
              return false;
            }
            if (nome.length < 2) {
              errEl.hidden = false;
              errEl.textContent = 'Digite um nome válido (mínimo 2 caracteres).';
              return false;
            }
            try {
              await DB.updateUsuario(u.uid, { nome, perfil, nome_auto: false });
              // Se editou o próprio usuário, reflete no cache/badge.
              if (Auth.current() && u.uid === Auth.current().uid) {
                Auth.patchCurrent({ nome, perfil, nome_auto: false });
                const badge = $('#user-badge');
                if (badge) badge.innerHTML = `${escapeHtml(nome)} <small>(${escapeHtml(perfil)})</small>`;
              }
              toast('Usuário atualizado.', 'ok');
              close();
              await load(container);
            } catch (e) {
              console.error('[usuarios.edit] falha ao salvar:', e && e.code);
              errEl.hidden = false;
              errEl.textContent = 'Erro ao salvar: ' + (e.code || e.message || e);
              return false;
            }
          }
        }
      ]
    });
  }

  Router.register('usuarios', { render });
})();
