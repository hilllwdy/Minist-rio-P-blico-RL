// ============================================================================
// CONFIGURAÇÃO DO SUPABASE (SUBSTITUA PELAS SUAS CHAVES)
// ============================================================================
const SUPABASE_URL = 'https://zonddgihutotxjkcaoox.supabase.co/rest/v1/';
const SUPABASE_ANON_KEY = 'sb_publishable_qvck_-0rRcZe_9RXiINEkQ_n6BtvlK-';
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const ALL_ROLES = [
  { id: 'admin', label: 'Dona / Admin Suprema' },
  { id: 'pgr', label: 'PGR' },
  { id: 'pge', label: 'PGE' },
  { id: 'corregedoria', label: 'Corregedoria' },
  { id: 'promotor', label: 'Promotor Público' },
  { id: 'fbi_cid', label: 'FBI - Diretor CID' },
  { id: 'fbi_hrt', label: 'FBI - Diretor HRT' },
  { id: 'fbi_med', label: 'FBI - Diretor MED' },
  { id: 'advogado', label: 'Advogado Privado' },
  { id: 'defensoria', label: 'Defensoria Pública' }
];

let currentUser = null;
let currentProfile = null;
let allCases = [];
let allProfiles = [];
let allTemplates = [];
let activeCaseId = null;

// ============================================================================
// INICIALIZAÇÃO E AUTENTICAÇÃO
// ============================================================================
window.addEventListener('DOMContentLoaded', async () => {
  initRoleSelects();
  setupTabs();
  await loadPublicCases();

  const { data: { session } } = await sb.auth.getSession();
  if (session) await onUserLoggedIn(session.user);

  sb.auth.onAuthStateChange(async (_event, session) => {
    if (session) await onUserLoggedIn(session.user);
    else onUserLoggedOut();
  });

  setupRealtime();
});

function initRoleSelects() {
  const regRole = document.getElementById('regRole');
  const wlChecks = document.getElementById('wlRolesChecks');
  ALL_ROLES.forEach(r => {
    regRole.innerHTML += `<option value="${r.id}">${r.label}</option>`;
    wlChecks.innerHTML += `<label><input type="checkbox" value="${r.id}"> ${r.label}</label>`;
  });
}

function hasRole(...roles) {
  if (!currentProfile) return false;
  return roles.some(r => currentProfile.roles.includes(r));
}

async function onUserLoggedIn(user) {
  currentUser = user;
  const { data: profile } = await sb.from('profiles').select('*').eq('id', user.id).single();
  if (!profile) return;
  currentProfile = profile;

  document.getElementById('btnOpenAuth').classList.add('hidden');
  document.getElementById('btnLogout').classList.remove('hidden');
  const badge = document.getElementById('userBadge');
  badge.classList.remove('hidden');
  badge.textContent = `${profile.full_name} (${profile.roles.join(', ').toUpperCase()})`;

  document.querySelectorAll('.auth-only').forEach(el => el.classList.remove('hidden'));
  if (hasRole('admin', 'pgr', 'pge', 'corregedoria')) {
    document.querySelectorAll('.mp-only').forEach(el => el.classList.remove('hidden'));
  }
  if (hasRole('admin')) {
    document.querySelectorAll('.admin-only').forEach(el => el.classList.remove('hidden'));
  }
  if (hasRole('admin', 'pgr', 'pge', 'corregedoria', 'fbi_cid', 'fbi_hrt', 'fbi_med')) {
    document.getElementById('btnNewCase').classList.remove('hidden');
  }
  if (!hasRole('admin', 'pgr', 'pge', 'corregedoria', 'promotor')) {
    document.getElementById('navDocs').classList.add('hidden');
  }

  await Promise.all([loadProfiles(), loadCases(), loadTemplates(), loadNotifications()]);
  if (hasRole('admin')) await loadAdminPanel();
}

function onUserLoggedOut() {
  currentUser = null;
  currentProfile = null;
  document.getElementById('btnOpenAuth').classList.remove('hidden');
  document.getElementById('btnLogout').classList.add('hidden');
  document.getElementById('userBadge').classList.add('hidden');
  document.querySelectorAll('.auth-only, .mp-only, .admin-only').forEach(el => el.classList.add('hidden'));
  switchTab('public');
}

async function handleLogin(e) {
  e.preventDefault();
  const email = document.getElementById('loginEmail').value.trim();
  const password = document.getElementById('loginPassword').value;
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) return alert('Erro ao entrar: ' + error.message);
  closeModal('authModal');
}

async function handleRegister(e) {
  e.preventDefault();
  const fullName = document.getElementById('regName').value.trim();
  const badge = document.getElementById('regBadge').value.trim();
  const role = document.getElementById('regRole').value;
  const email = document.getElementById('regEmail').value.trim();
  const password = document.getElementById('regPassword').value;

  // 1. Validar Whitelist via RPC seguro
  const { data: wl, error: wlErr } = await sb.rpc('check_whitelist', {
    p_name: fullName, p_badge: badge, p_role: role
  });
  if (wlErr || !wl || wl.length === 0) {
    return alert('Cadastro negado: Nome, Matrícula ou Cargo não conferem com a Whitelist ou já foram utilizados.');
  }

  // 2. Criar conta no Auth
  const { data: signUpData, error: authErr } = await sb.auth.signUp({ email, password });
  if (authErr) return alert('Erro no cadastro: ' + authErr.message);

  // 3. Vincular Profile e marcar Whitelist como usada
  const { error: compErr } = await sb.rpc('complete_registration', { p_whitelist_id: wl[0].id });
  if (compErr) return alert('Erro ao finalizar perfil: ' + compErr.message);

  alert('Conta criada e validada com sucesso!');
  closeModal('authModal');
  if (signUpData.user) await onUserLoggedIn(signUpData.user);
}

async function logout() {
  await sb.auth.signOut();
}

// ============================================================================
// REALTIME (ATUALIZAÇÃO INSTANTÂNEA)
// ============================================================================
function setupRealtime() {
  sb.channel('rpg-realtime')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'cases' }, () => {
      loadPublicCases();
      if (currentUser) loadCases();
      if (activeCaseId) openCaseDetail(activeCaseId);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'case_comments' }, () => {
      if (activeCaseId) openCaseDetail(activeCaseId);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'case_attachments' }, () => {
      if (activeCaseId) openCaseDetail(activeCaseId);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'case_defense' }, () => {
      if (currentUser) loadCases();
      if (activeCaseId) openCaseDetail(activeCaseId);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, () => {
      if (currentUser) loadNotifications();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'document_templates' }, () => {
      if (currentUser) loadTemplates();
    })
    .subscribe();
}

// ============================================================================
// TRANSPARÊNCIA PÚBLICA (SEM LOGIN)
// ============================================================================
async function loadPublicCases() {
  const { data } = await sb.from('cases')
    .select('*')
    .eq('status', 'Concluída')
    .order('concluded_at', { ascending: false });

  const grid = document.getElementById('publicCasesGrid');
  if (!data || data.length === 0) {
    grid.innerHTML = '<p class="muted">Nenhum processo concluído publicado até o momento.</p>';
    return;
  }
  grid.innerHTML = data.map(c => `
    <div class="card case-card">
      <div class="case-top">
        <span class="case-num">${c.case_number} · ${c.division}</span>
        <span class="status-badge status-Concluída">Concluída</span>
      </div>
      <strong>${c.title}</strong>
      <p class="muted">Envolvidos: ${c.involved_parties || 'Não informado'}</p>
      <p style="font-size:12.5px;margin:4px 0;"><strong>Pena / Despacho:</strong> ${(c.judge_ruling || '').slice(0, 140)}...</p>
      <button class="btn-primary" onclick="openPublicSentence('${c.id}')">Ver Sentença Final (PDF/JPG)</button>
    </div>
  `).join('');
}

async function openPublicSentence(caseId) {
  const { data: c } = await sb.from('cases').select('*').eq('id', caseId).single();
  if (!c) return;
  const paper = document.getElementById('sentencePaper');
  paper.innerHTML = `
    <div class="paper-header">
      <div class="paper-org">DEPARTAMENTO DE JUSTIÇA · ESTADO DA FLÓRIDA</div>
      <div class="paper-unit">DOCUMENTO FINAL CONSOLIDADO — TRANSPARÊNCIA PÚBLICA</div>
    </div>
    <div class="paper-meta">
      <div><strong>PROCESSO:</strong> ${c.case_number} (${c.division})</div>
      <div><strong>TÍTULO:</strong> ${c.title}</div>
      <div><strong>ENVOLVIDOS:</strong> ${c.involved_parties || 'N/A'}</div>
      <div><strong>STATUS:</strong> CONCLUÍDO / JULGADO EM ${new Date(c.concluded_at || c.updated_at).toLocaleDateString('pt-BR')}</div>
    </div>
    <div class="paper-title">SÍNTESE DO PROCESSO E DESPACHO FINAL DO JUÍZO</div>
    <div class="paper-body"><strong>I. RELATÓRIO RESUMIDO DOS FATOS</strong>
${c.description}

<strong>II. DESPACHO DO JUIZ / PENA DEFERIDA</strong>
${c.judge_ruling || 'Sentença registrada nos autos.'}</div>
    <div class="paper-scope">
      <strong>REGISTRO PÚBLICO OFICIAL</strong>
      Documento gerado automaticamente pelo Sistema Integrado de Justiça após conclusão definitiva do processo.
    </div>
  `;
  openModal('sentenceModal');
}

// ============================================================================
// INVESTIGAÇÕES & PROCESSOS
// ============================================================================
async function loadProfiles() {
  const { data } = await sb.from('profiles').select('*').order('full_name');
  allProfiles = data || [];
}

async function loadCases() {
  const { data } = await sb.from('cases').select('*').order('created_at', { ascending: false });
  allCases = data || [];
  renderCases();

  // Atualiza select de casos no Gerador de Documentos
  const sel = document.getElementById('docCaseSelect');
  sel.innerHTML = '<option value="">-- Selecione um processo --</option>' +
    allCases.map(c => `<option value="${c.id}">${c.case_number} — ${c.title}</option>`).join('');
}

function renderCases() {
  const q = (document.getElementById('searchCase').value || '').toLowerCase();
  const st = document.getElementById('filterStatus').value;
  const filtered = allCases.filter(c =>
    (!st || c.status === st) &&
    (`${c.case_number} ${c.title} ${c.involved_parties || ''}`.toLowerCase().includes(q))
  );

  const grid = document.getElementById('casesGrid');
  if (filtered.length === 0) {
    grid.innerHTML = '<p class="muted">Nenhuma investigação encontrada para o seu perfil.</p>';
    return;
  }
  grid.innerHTML = filtered.map(c => `
    <div class="card case-card">
      <div class="case-top">
        <span class="case-num">${c.case_number} · ${c.division}</span>
        <span class="status-badge status-${c.status}">${c.status}</span>
      </div>
      <strong>${c.title}</strong>
      <p class="muted">Envolvidos: ${c.involved_parties || 'N/A'}</p>
      <div class="actions-row" style="margin-top:auto;">
        <button class="btn-primary" onclick="openCaseDetail('${c.id}')">Abrir Autos</button>
        ${hasRole('admin') ? `<button class="btn-danger" onclick="deleteCase('${c.id}')">Excluir</button>` : ''}
      </div>
    </div>
  `).join('');
}

async function createCase(e) {
  e.preventDefault();
  const payload = {
    case_number: document.getElementById('cNumber').value.trim(),
    division: document.getElementById('cDivision').value,
    title: document.getElementById('cTitle').value.trim(),
    involved_parties: document.getElementById('cInvolved').value.trim(),
    incident_date: document.getElementById('cDate').value || null,
    description: document.getElementById('cDesc').value.trim(),
    created_by: currentUser.id
  };

  const { data: created, error } = await sb.from('cases').insert(payload).select().single();
  if (error) return alert('Erro ao criar investigação: ' + error.message);

  // Upload de múltiplos anexos
  const files = document.getElementById('cFiles').files;
  for (const file of files) {
    await uploadAttachment(created.id, file);
  }

  // Notifica todos do MP
  const mpUsers = allProfiles.filter(p => p.roles.some(r => ['admin', 'pgr', 'pge', 'corregedoria'].includes(r)));
  for (const u of mpUsers) {
    await sendNotification(u.id, created.id, 'Nova Investigação Enviada', `${currentProfile.full_name} enviou o caso ${created.case_number}.`);
  }

  document.getElementById('newCaseForm').reset();
  closeModal('newCaseModal');
}

async function uploadAttachment(caseId, file) {
  const path = `${caseId}/${Date.now()}_${file.name.replace(/[^\w.-]/g, '_')}`;
  const { error: upErr } = await sb.storage.from('case-files').upload(path, file);
  if (upErr) return alert('Erro no upload: ' + upErr.message);

  await sb.from('case_attachments').insert({
    case_id: caseId,
    uploaded_by: currentUser.id,
    file_name: file.name,
    file_path: path,
    file_type: file.type || 'application/octet-stream'
  });
}

async function openCaseDetail(caseId) {
  activeCaseId = caseId;
  const { data: c } = await sb.from('cases').select('*').eq('id', caseId).single();
  if (!c) return;

  const [{ data: atts }, { data: comments }, { data: defense }, { data: docs }] = await Promise.all([
    sb.from('case_attachments').select('*').eq('case_id', caseId).order('created_at'),
    sb.from('case_comments').select('*').eq('case_id', caseId).order('created_at'),
    sb.from('case_defense').select('*').eq('case_id', caseId),
    sb.from('case_documents').select('*').eq('case_id', caseId).order('created_at', { ascending: false })
  ]);

  const isMP = hasRole('admin', 'pgr', 'pge', 'corregedoria');
  const isProsecutor = c.prosecutor_id === currentUser.id;
  const isDefense = hasRole('advogado', 'defensoria') && !isMP && !isProsecutor;

  const prosecutors = allProfiles.filter(p => p.roles.includes('promotor'));
  const defenseUsers = allProfiles.filter(p => p.roles.some(r => ['advogado', 'defensoria'].includes(r)));
  const getName = id => (allProfiles.find(p => p.id === id)?.full_name || 'Usuário');

  document.getElementById('cdTitle').textContent = `${c.case_number} — ${c.title}`;
  document.getElementById('caseDetailBody').innerHTML = `
    <div class="case-top">
      <span class="status-badge status-${c.status}">${c.status}</span>
      <span class="muted">Divisão: ${c.division} | Criado por: ${getName(c.created_by)} | Promotor: ${c.prosecutor_id ? getName(c.prosecutor_id) : 'Não designado'}</span>
    </div>
    <p style="white-space:pre-wrap;margin:12px 0;">${c.description}</p>

    ${isMP ? `
      <div class="detail-section">
        <strong>Gestão do Ministério Público</strong>
        <div class="row-2" style="margin-top:8px;">
          <div class="field">
            <label>Alterar Status</label>
            <select id="cdStatus" onchange="updateCaseField('${c.id}', { status: this.value })">
              ${['Aberta','Em Análise','Denunciada','Concluída'].map(s => `<option value="${s}" ${c.status===s?'selected':''}>${s}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>Designar Promotor Público</label>
            <select onchange="assignProsecutor('${c.id}', this.value)">
              <option value="">-- Selecione --</option>
              ${prosecutors.map(p => `<option value="${p.id}" ${c.prosecutor_id===p.id?'selected':''}>${p.full_name}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="field" style="margin-top:8px;">
          <label>Vincular Defesa (Advogado / Defensoria Pública)</label>
          <div class="actions-row">
            <select id="cdAddDefense">
              <option value="">-- Selecione um advogado/defensor --</option>
              ${defenseUsers.map(d => `<option value="${d.id}">${d.full_name} (${d.roles.join(', ')})</option>`).join('')}
            </select>
            <button class="btn-secondary" onclick="addDefenseToCase('${c.id}')">Vincular Defesa</button>
          </div>
          <div class="muted" style="margin-top:4px;">Defesa vinculada: ${(defense||[]).map(d => getName(d.user_id)).join(', ') || 'Nenhuma'}</div>
        </div>
      </div>
    ` : ''}

    <div class="detail-section">
      <strong>Anexos dos Autos (${(atts||[]).length})</strong>
      <div class="mini-list">
        ${(atts||[]).map(a => {
          const url = sb.storage.from('case-files').getPublicUrl(a.file_path).data.publicUrl;
          return `<div class="mini-item"><a href="${url}" target="_blank">📎 ${a.file_name}</a><span class="muted">${getName(a.uploaded_by)}</span></div>`;
        }).join('') || '<p class="muted">Sem anexos.</p>'}
      </div>
      <div style="margin-top:8px;">
        <input type="file" id="cdNewFile" multiple accept=".png,.jpg,.jpeg,.pdf" onchange="uploadMoreFiles('${c.id}', this)" />
      </div>
    </div>

    <div class="detail-section">
      <strong>Documentos Oficiais Vinculados (${(docs||[]).length})</strong>
      <div class="mini-list">
        ${(docs||[]).map(d => `<div class="mini-item"><span>📄 ${d.doc_title}</span><span class="muted">${getName(d.author_id)}</span></div>`).join('') || '<p class="muted">Nenhum documento salvo.</p>'}
      </div>
    </div>

    <div class="detail-section">
      <strong>Comentários, Diligências e Manifestações</strong>
      <div>
        ${(comments||[]).map(cm => `
          <div class="comment-item">
            <strong>${getName(cm.author_id)}</strong> <span class="muted">[${cm.comment_type.toUpperCase()}]</span>
            <p style="margin:4px 0 0;">${cm.content}</p>
          </div>
        `).join('') || '<p class="muted">Nenhuma movimentação registrada.</p>'}
      </div>
      <div class="form-stack" style="margin-top:10px;">
        <textarea id="cdCommentText" rows="2" placeholder="${isDefense ? 'Registrar manifestação / petição de defesa (Leis da Flórida)...' : 'Escrever comentário ou solicitação de diligência ao FBI...'}"></textarea>
        <div class="actions-row">
          ${isDefense
            ? `<button class="btn-primary" onclick="postComment('${c.id}', 'manifestacao_defesa', '${c.created_by}')">Protocolar Manifestação da Defesa</button>`
            : `<button class="btn-secondary" onclick="postComment('${c.id}', 'comentario', '${c.created_by}')">Enviar Comentário</button>
               ${(isProsecutor || isMP) ? `<button class="btn-primary" onclick="postComment('${c.id}', 'diligencia', '${c.created_by}')">Solicitar Diligência ao FBI</button>` : ''}`
          }
        </div>
      </div>
    </div>

    ${(isMP || isProsecutor) && c.status !== 'Concluída' ? `
      <div class="detail-section" style="border-color:#166534;">
        <strong>Concluir / Julgar Processo (Publicação Automática na Aba Pública)</strong>
        <textarea id="cdJudgeRuling" rows="3" style="width:100%;margin-top:8px;" placeholder="Insira o Despacho do Juiz e a Pena Deferida..."></textarea>
        <button class="btn-primary" style="margin-top:8px;" onclick="concludeCase('${c.id}')">Finalizar Processo e Gerar Sentença Pública</button>
      </div>
    ` : ''}
  `;
  openModal('caseDetailModal');
}

async function updateCaseField(caseId, fields) {
  await sb.from('cases').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', caseId);
}

async function assignProsecutor(caseId, prosecutorId) {
  if (!prosecutorId) return;
  await updateCaseField(caseId, { prosecutor_id: prosecutorId, status: 'Em Análise' });
  await sendNotification(prosecutorId, caseId, 'Designação de Caso', 'Você foi designado(a) como Promotor(a) responsável por um processo.');
}

async function addDefenseToCase(caseId) {
  const userId = document.getElementById('cdAddDefense').value;
  if (!userId) return;
  const { error } = await sb.from('case_defense').insert({ case_id: caseId, user_id: userId, added_by: currentUser.id });
  if (error) return alert('Erro ao vincular defesa: ' + error.message);
  await sendNotification(userId, caseId, 'Inclusão em Processo (Defesa)', 'O Ministério Público vinculou você como defesa em um processo.');
}

async function uploadMoreFiles(caseId, input) {
  for (const f of input.files) await uploadAttachment(caseId, f);
  input.value = '';
}

async function postComment(caseId, type, fbiAuthorId) {
  const content = document.getElementById('cdCommentText').value.trim();
  if (!content) return;
  await sb.from('case_comments').insert({ case_id: caseId, author_id: currentUser.id, comment_type: type, content });
  document.getElementById('cdCommentText').value = '';

  if (type === 'diligencia' || type === 'comentario') {
    await sendNotification(fbiAuthorId, caseId, type === 'diligencia' ? 'Solicitação de Diligência' : 'Novo Comentário do MP', `${currentProfile.full_name}: ${content.slice(0, 80)}`);
  }
}

async function concludeCase(caseId) {
  const ruling = document.getElementById('cdJudgeRuling').value.trim();
  if (!ruling) return alert('Insira o Despacho do Juiz / Pena Deferida antes de concluir.');

  await sb.from('cases').update({
    status: 'Concluída',
    judge_ruling: ruling,
    concluded_at: new Date().toISOString()
  }).eq('id', caseId);

  await sb.from('case_documents').insert({
    case_id: caseId,
    template_slug: 'sentenca_final',
    author_id: currentUser.id,
    doc_title: 'Sentença Final Consolidada',
    doc_data: { judge_ruling: ruling },
    is_public_sentence: true
  });

  alert('Processo concluído e publicado automaticamente na Aba Pública!');
  closeModal('caseDetailModal');
}

async function deleteCase(caseId) {
  if (!confirm('Excluir definitivamente este processo?')) return;
  await sb.from('cases').delete().eq('id', caseId);
}

// ============================================================================
// GERADOR E EDITOR DE MODELOS DE DOCUMENTOS (PDF & JPG)
// ============================================================================
async function loadTemplates() {
  const { data } = await sb.from('document_templates').select('*').order('category');
  allTemplates = data || [];

  const sel = document.getElementById('docTemplateSelect');
  sel.innerHTML = allTemplates.map(t => `<option value="${t.slug}">${t.title}</option>`).join('');
  if (allTemplates.length > 0) loadSelectedTemplate();

  // Renderiza Editor de Modelos (MP / Admin)
  if (hasRole('admin', 'pgr', 'pge', 'corregedoria')) {
    document.getElementById('templatesAdminList').innerHTML = allTemplates.map(t => `
      <div class="card form-stack">
        <div class="case-top">
          <strong>${t.title} (${t.slug})</strong>
          <label><input type="checkbox" ${t.released_to_prosecutors ? 'checked' : ''} onchange="toggleTemplateRelease('${t.id}', this.checked)"> Liberado para Promotores</label>
        </div>
        <textarea id="tpl_body_${t.id}" rows="6">${t.body_template}</textarea>
        <div><button class="btn-primary" onclick="saveTemplateBase('${t.id}')">Salvar Texto-Base</button></div>
      </div>
    `).join('');
  }
}

function loadSelectedTemplate() {
  const slug = document.getElementById('docTemplateSelect').value;
  const t = allTemplates.find(x => x.slug === slug);
  if (!t) return;

  document.getElementById('docPaper').style.setProperty('--doc-accent', t.accent_color || '#1b2a4a');
  document.getElementById('pOrg').textContent = t.org_name;
  document.getElementById('pUnit').textContent = t.unit_name || '';

  document.getElementById('fProtocol').value = t.protocol_default || '';
  document.getElementById('fTarget').value = t.target_default || '';
  document.getElementById('fBasis').value = t.basis_default || '';
  document.getElementById('fTitle').value = t.title || '';
  document.getElementById('fBody').value = t.body_template || '';
  document.getElementById('fScope').value = t.scope_default || '';
  document.getElementById('fSigName').value = currentProfile?.full_name || '';
  document.getElementById('fSigRole').value = currentProfile?.roles.join(' / ').toUpperCase() || '';
  document.getElementById('fDate').value = new Date().toLocaleDateString('pt-BR');
  renderDocPreview();
}

function renderDocPreview() {
  document.getElementById('pProtocol').textContent = document.getElementById('fProtocol').value;
  document.getElementById('pInvestigated').textContent = document.getElementById('fInvestigated').value;
  document.getElementById('pTarget').textContent = document.getElementById('fTarget').value;
  document.getElementById('pTitle').textContent = document.getElementById('fTitle').value;
  document.getElementById('pBasis').textContent = document.getElementById('fBasis').value;
  document.getElementById('pBody').textContent = document.getElementById('fBody').value;
  document.getElementById('pScope').textContent = document.getElementById('fScope').value;
  document.getElementById('pSigName').textContent = document.getElementById('fSigName').value;
  document.getElementById('pSigRole').textContent = document.getElementById('fSigRole').value;
  document.getElementById('pDate').textContent = document.getElementById('fDate').value;
}

function saveDocDraft() {
  localStorage.setItem('rpg_doc_draft', JSON.stringify({
    title: document.getElementById('fTitle').value,
    body: document.getElementById('fBody').value
  }));
  alert('Rascunho salvo localmente no navegador.');
}

async function saveDocToSystem() {
  const caseId = document.getElementById('docCaseSelect').value;
  if (!caseId) return alert('Selecione um processo para vincular o documento.');
  const { error } = await sb.from('case_documents').insert({
    case_id: caseId,
    template_slug: document.getElementById('docTemplateSelect').value,
    author_id: currentUser.id,
    doc_title: document.getElementById('fTitle').value,
    doc_data: {
      protocol: document.getElementById('fProtocol').value,
      investigated: document.getElementById('fInvestigated').value,
      body: document.getElementById('fBody').value
    }
  });
  if (error) return alert('Erro ao salvar documento: ' + error.message);
  alert('Documento salvo e vinculado ao processo com sucesso!');
}

async function toggleTemplateRelease(id, released) {
  await sb.from('document_templates').update({ released_to_prosecutors: released }).eq('id', id);
}

async function saveTemplateBase(id) {
  const body = document.getElementById(`tpl_body_${id}`).value;
  await sb.from('document_templates').update({ body_template: body, updated_at: new Date().toISOString() }).eq('id', id);
  alert('Modelo atualizado!');
}

async function exportPaperJPG(elementId) {
  const el = document.getElementById(elementId);
  const canvas = await html2canvas(el, { scale: 2, backgroundColor: '#fdfcfa', useCORS: true });
  const link = document.createElement('a');
  link.download = `documento_${Date.now()}.jpg`;
  link.href = canvas.toDataURL('image/jpeg', 0.95);
  link.click();
}

async function exportPaperPDF(elementId) {
  const { jsPDF } = window.jspdf;
  const el = document.getElementById(elementId);
  const canvas = await html2canvas(el, { scale: 2, backgroundColor: '#fdfcfa', useCORS: true });
  const imgData = canvas.toDataURL('image/jpeg', 0.95);
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = 210, pageH = 297;
  const imgH = (canvas.height * pageW) / canvas.width;
  let left = imgH, pos = 0;
  pdf.addImage(imgData, 'JPEG', 0, pos, pageW, imgH);
  left -= pageH;
  while (left > 5) {
    pos = left - imgH;
    pdf.addPage();
    pdf.addImage(imgData, 'JPEG', 0, pos, pageW, imgH);
    left -= pageH;
  }
  pdf.save(`documento_${Date.now()}.pdf`);
}

// ============================================================================
// ADMINISTRAÇÃO & WHITELIST (EXCLUSIVO DONA)
// ============================================================================
async function loadAdminPanel() {
  const { data: wl } = await sb.from('whitelist').select('*').order('created_at', { ascending: false });
  document.getElementById('whitelistTable').innerHTML = (wl || []).map(w => `
    <div class="mini-item">
      <div>
        <strong>${w.full_name}</strong> (${w.badge_number})<br/>
        <span class="muted">Cargos: ${w.allowed_roles.join(', ')} · ${w.is_used ? '✅ Usado' : '⏳ Disponível'}</span>
      </div>
      <button class="btn-danger" onclick="removeWhitelist('${w.id}')">Remover</button>
    </div>
  `).join('');

  document.getElementById('usersTable').innerHTML = allProfiles.map(u => `
    <div class="mini-item" style="flex-direction:column;align-items:stretch;">
      <div><strong>${u.full_name}</strong> (${u.badge_number})</div>
      <div class="actions-row">
        <input type="text" id="roles_${u.id}" value="${u.roles.join(', ')}" style="flex:1;" />
        <button class="btn-primary" onclick="updateUserRoles('${u.id}')">Salvar Cargos</button>
      </div>
    </div>
  `).join('');
}

async function addWhitelist(e) {
  e.preventDefault();
  const roles = Array.from(document.querySelectorAll('#wlRolesChecks input:checked')).map(c => c.value);
  if (roles.length === 0) return alert('Selecione pelo menos um cargo.');
  const { error } = await sb.from('whitelist').insert({
    full_name: document.getElementById('wlName').value.trim(),
    badge_number: document.getElementById('wlBadge').value.trim(),
    division: document.getElementById('wlDivision').value.trim(),
    allowed_roles: roles
  });
  if (error) return alert('Erro: ' + error.message);
  document.getElementById('whitelistForm').reset();
  loadAdminPanel();
}

async function removeWhitelist(id) {
  await sb.from('whitelist').delete().eq('id', id);
  loadAdminPanel();
}

async function updateUserRoles(userId) {
  const raw = document.getElementById(`roles_${userId}`).value;
  const roles = raw.split(',').map(r => r.trim()).filter(Boolean);
  await sb.from('profiles').update({ roles }).eq('id', userId);
  alert('Cargos atualizados!');
  await loadProfiles();
  loadAdminPanel();
}

// ============================================================================
// NOTIFICAÇÕES E UTILITÁRIOS DE UI
// ============================================================================
async function sendNotification(userId, caseId, title, message) {
  if (!userId || userId === currentUser.id) return;
  await sb.from('notifications').insert({ user_id: userId, case_id: caseId, title, message });
}

async function loadNotifications() {
  const { data } = await sb.from('notifications')
    .select('*').eq('user_id', currentUser.id)
    .order('created_at', { ascending: false }).limit(25);

  const unread = (data || []).filter(n => !n.is_read).length;
  const countEl = document.getElementById('notifCount');
  countEl.textContent = unread;
  countEl.classList.toggle('hidden', unread === 0);

  document.getElementById('notifList').innerHTML = (data || []).map(n => `
    <div class="notif-item ${n.is_read ? '' : 'unread'}" onclick="openNotif('${n.id}', '${n.case_id || ''}')">
      <div>${n.title}</div>
      <div class="muted">${n.message}</div>
    </div>
  `).join('') || '<p class="muted" style="padding:12px;">Sem notificações.</p>';
}

async function openNotif(id, caseId) {
  await sb.from('notifications').update({ is_read: true }).eq('id', id);
  document.getElementById('notifDropdown').classList.add('hidden');
  if (caseId) openCaseDetail(caseId);
}

async function markAllRead() {
  await sb.from('notifications').update({ is_read: true }).eq('user_id', currentUser.id);
  loadNotifications();
}

document.getElementById('btnNotif').onclick = () => {
  document.getElementById('notifDropdown').classList.toggle('hidden');
};

function setupTabs() {
  document.querySelectorAll('#mainNav .tab-btn').forEach(btn => {
    btn.onclick = () => switchTab(btn.dataset.tab);
  });
}

function switchTab(tab) {
  document.querySelectorAll('#mainNav .tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.add('hidden'));
  document.getElementById(`tab-${tab}`).classList.remove('hidden');
}

function toggleAuthMode(mode) {
  document.getElementById('loginForm').classList.toggle('hidden', mode !== 'login');
  document.getElementById('registerForm').classList.toggle('hidden', mode !== 'register');
  document.getElementById('btnShowLogin').classList.toggle('active', mode === 'login');
  document.getElementById('btnShowRegister').classList.toggle('active', mode === 'register');
}

function openModal(id) { document.getElementById(id).classList.remove('hidden'); }
function closeModal(id) { document.getElementById(id).classList.add('hidden'); }
