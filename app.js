// ============================================================================
// CONFIGURAÇÃO DO SUPABASE
// ============================================================================
const SUPABASE_URL = 'https://zonddgihutotxjkcaoox.supabase.co';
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

const MP_ROLES = ['admin', 'pgr', 'pge', 'corregedoria'];

const CATEGORY_LABELS = {
  denuncia_fl: 'Denúncia Criminal (Modelo FL / PDF)',
  pgr: 'PGR (MPU / STF)',
  pge: 'PGE (Estado)',
  corregedoria: 'Corregedoria'
};

let currentUser = null;
let currentProfile = null;
let loadedUserId = null;
let allCases = [];
let allProfiles = [];
let allTemplates = [];
let allAuditLogs = [];
let activeCaseId = null;
let activeCaseData = null;
let activeCaseDocs = [];
let libraryDocs = [];      // todos os documentos vinculados visíveis ao usuário
let editingDoc = null;     // { type: 'saved'|'draft', id, doc? } — documento em edição no gerador
let viewerDocRef = null;   // documento aberto no visualizador
let activeCaseAttachments = [];
let activeImageItems = [];
let activeLightboxIndex = 0;

// Fila acumulativa e ilimitada de anexos da Nova Investigação
let pendingCaseFiles = [];
let pendingFileSeq = 0;
let isUploadingInDetail = false;
let detailUploadText = '';
let detailUploadPercent = 0;

let previewWidth = 390;
let previewHeight = 844;

// ============================================================================
// UTILITÁRIOS
// ============================================================================
function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function statusSlug(status) {
  return String(status || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '-');
}

function roleLabel(roleId) {
  return ALL_ROLES.find(r => r.id === roleId)?.label || roleId.toUpperCase();
}

function getProfileName(id) {
  return allProfiles.find(p => p.id === id)?.full_name || 'Usuário';
}

function hasRole(...roles) {
  if (!currentProfile || !Array.isArray(currentProfile.roles)) return false;
  return roles.some(r => currentProfile.roles.includes(r));
}

function isImageAttachment(fileName, fileType = '') {
  const mime = String(fileType || '').toLowerCase();
  if (mime.startsWith('image/png') || mime.startsWith('image/jpeg')) return true;
  return /\.(png|jpe?g)$/i.test(String(fileName || ''));
}

function isSupportedUpload(file) {
  const mime = String(file?.type || '').toLowerCase();
  if (mime === 'image/png' || mime === 'image/jpeg' || mime === 'application/pdf') return true;
  return /\.(png|jpe?g|pdf)$/i.test(String(file?.name || ''));
}

function formatFileSize(bytes) {
  const size = Number(bytes || 0);
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(2)} MB`;
}

function isPdfTemplate(tpl) {
  return Boolean(tpl && (tpl.slug === 'apresentacao_denuncia' || tpl.category === 'denuncia_fl'));
}

// Renderiza todo o corpo de texto dos documentos em blocos <p> justificados
// (com última linha alinhada à esquerda e cabeçalhos de seção preservados à esquerda).
function formatJustifiedBodyHtml(rawText, pdfMode = false) {
  const lines = String(rawText ?? '').replace(/\r\n/g, '\n').split('\n');
  return lines.map(line => {
    const trimmed = line.trim();
    if (!trimmed) {
      return '<div class="doc-spacer" aria-hidden="true"></div>';
    }
    if (pdfMode && /^SEÇÃO\s+[IVXLC]+/i.test(trimmed)) {
      return `<div class="pdf-section-heading">${esc(trimmed)}</div>`;
    }
    const leadMatch = line.match(/^(\s+)/);
    const leadSpaces = leadMatch ? '&nbsp;'.repeat(leadMatch[1].length) : '';
    return `<p class="doc-para">${leadSpaces}${esc(line.trimStart())}</p>`;
  }).join('');
}

function validateConclusionFields(reqEl, rapEl, rulEl) {
  [reqEl, rapEl, rulEl].forEach(el => el?.classList.remove('input-error'));
  const requestedSentence = (reqEl?.value || '').trim();
  const rapporteurName = (rapEl?.value || '').trim();
  const judgeRuling = (rulEl?.value || '').trim();

  const missing = [];
  let firstInvalid = null;

  if (!requestedSentence) {
    missing.push('Descrição da Sentença Requerida');
    reqEl?.classList.add('input-error');
    if (!firstInvalid) firstInvalid = reqEl;
  }
  if (!rapporteurName) {
    missing.push('Relator que deferiu');
    rapEl?.classList.add('input-error');
    if (!firstInvalid) firstInvalid = rapEl;
  }
  if (!judgeRuling) {
    missing.push('Despacho do Juiz / Pena Deferida');
    rulEl?.classList.add('input-error');
    if (!firstInvalid) firstInvalid = rulEl;
  }

  if (missing.length > 0) {
    firstInvalid?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    firstInvalid?.focus();
    alert(`Preencha obrigatoriamente antes de concluir o processo:\n- ${missing.join('\n- ')}`);
    return null;
  }

  return { requestedSentence, rapporteurName, judgeRuling };
}

function syncBodyScrollLock() {
  const anyOpen =
    !document.getElementById('notifOverlay').classList.contains('hidden') ||
    !document.getElementById('mobilePreviewOverlay').classList.contains('hidden') ||
    Array.from(document.querySelectorAll('.modal')).some(m => !m.classList.contains('hidden'));
  document.body.classList.toggle('no-scroll', anyOpen);
}

function applyRoleVisibility() {
  if (!currentProfile) return;
  const badge = document.getElementById('userBadge');
  badge.classList.remove('hidden');
  badge.textContent = `${currentProfile.full_name} (${currentProfile.roles.join(', ').toUpperCase()})`;
  badge.title = `${currentProfile.full_name} — ${currentProfile.roles.map(roleLabel).join(', ')}`;

  document.querySelectorAll('.auth-only').forEach(el => el.classList.remove('hidden'));
  document.querySelectorAll('.mp-only').forEach(el => el.classList.toggle('hidden', !hasRole(...MP_ROLES)));
  document.querySelectorAll('.admin-only').forEach(el => el.classList.toggle('hidden', !hasRole('admin')));
  document.getElementById('btnNewCase').classList.toggle(
    'hidden',
    !hasRole(...MP_ROLES, 'fbi_cid', 'fbi_hrt', 'fbi_med')
  );
  document.getElementById('navDocs').classList.toggle(
    'hidden',
    !hasRole(...MP_ROLES, 'promotor')
  );
}

// ============================================================================
// INICIALIZAÇÃO E AUTENTICAÇÃO
// ============================================================================
window.addEventListener('DOMContentLoaded', async () => {
  const params = new URLSearchParams(window.location.search);
  if (params.get('preview') === '1') {
    document.body.classList.add('is-preview');
  }

  initRoleSelects();
  applyCachedSiteSettings();
  startBrasiliaClock();
  setupWhitelistBadgeAuto();
  setupTabs();
  setupNewCaseDropzone();
  updatePaperScales();
  window.addEventListener('resize', () => {
    updatePaperScales();
    if (!document.getElementById('mobilePreviewOverlay').classList.contains('hidden')) {
      applyPreviewDimensions(previewWidth, previewHeight);
    }
  });
  document.addEventListener('keydown', handleKeyShortcuts);

  await loadSiteSettings();
  await loadPublicCases();

  const { data: { session } } = await sb.auth.getSession();
  if (session?.user) await onUserLoggedIn(session.user);

  sb.auth.onAuthStateChange(async (_event, session) => {
    if (session?.user) {
      if (loadedUserId !== session.user.id) {
        await onUserLoggedIn(session.user);
      }
    } else if (loadedUserId !== null) {
      onUserLoggedOut();
    }
  });

  setupRealtime();
});

function handleKeyShortcuts(e) {
  const lightboxOpen = !document.getElementById('imageLightboxModal').classList.contains('hidden');
  if (lightboxOpen) {
    if (e.key === 'ArrowLeft') return stepLightbox(-1);
    if (e.key === 'ArrowRight') return stepLightbox(1);
    if (e.key === 'Escape') return closeModal('imageLightboxModal');
  }

  if (e.key !== 'Escape') return;
  if (!document.getElementById('notifOverlay').classList.contains('hidden')) return closeNotifModal();
  if (!document.getElementById('mobilePreviewOverlay').classList.contains('hidden')) return closeMobilePreview();
  for (const id of ['docViewModal', 'sentenceModal', 'editCaseModal', 'caseDetailModal', 'newCaseModal', 'authModal']) {
    const el = document.getElementById(id);
    if (el && !el.classList.contains('hidden')) return closeModal(id);
  }
}

function initRoleSelects() {
  const regRole = document.getElementById('regRole');
  const wlChecks = document.getElementById('wlRolesChecks');
  regRole.innerHTML = ALL_ROLES.map(r => `<option value="${esc(r.id)}">${esc(r.label)}</option>`).join('');
  wlChecks.innerHTML = ALL_ROLES.map(r =>
    `<label><input type="checkbox" value="${esc(r.id)}"> ${esc(r.label)}</label>`
  ).join('');
}

async function onUserLoggedIn(user) {
  loadedUserId = user.id;
  currentUser = user;
  const { data: profile, error } = await sb.from('profiles').select('*').eq('id', user.id).single();
  if (error || !profile) {
    loadedUserId = null;
    return;
  }
  currentProfile = profile;

  document.getElementById('btnOpenAuth').classList.add('hidden');
  document.getElementById('btnLogout').classList.remove('hidden');
  applyRoleVisibility();

  const divSelect = document.getElementById('cDivision');
  if (divSelect) {
    if (hasRole('fbi_hrt') && !hasRole(...MP_ROLES)) divSelect.value = 'HRT';
    else if (hasRole('fbi_med') && !hasRole(...MP_ROLES)) divSelect.value = 'MED';
    else if (hasRole('fbi_cid') && !hasRole(...MP_ROLES)) divSelect.value = 'CID';
  }

  const tasks = [loadProfiles(), loadCases(), loadTemplates(), loadNotifications(), loadDocLibrary()];
  if (hasRole(...MP_ROLES)) tasks.push(loadAuditLogs());
  if (hasRole('admin')) tasks.push(loadAdminPanel());
  await Promise.all(tasks);
}

function onUserLoggedOut() {
  loadedUserId = null;
  currentUser = null;
  currentProfile = null;
  activeCaseId = null;
  activeCaseData = null;
  activeCaseAttachments = [];
  libraryDocs = [];
  setDocEditing(null);
  allAuditLogs = [];
  document.getElementById('btnOpenAuth').classList.remove('hidden');
  document.getElementById('btnLogout').classList.add('hidden');
  document.getElementById('userBadge').classList.add('hidden');
  document.querySelectorAll('.auth-only, .mp-only, .admin-only').forEach(el => el.classList.add('hidden'));
  closeNotifModal();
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

  const { data: wl, error: wlErr } = await sb.rpc('check_whitelist', {
    p_name: fullName, p_badge: badge, p_role: role
  });
  if (wlErr) return alert('Erro técnico no Supabase: ' + wlErr.message);
  if (!wl || wl.length === 0) {
    return alert('Cadastro negado: Nome, Matrícula ou Cargo não conferem com a Whitelist ou já foram utilizados.');
  }

  const { data: signUpData, error: authErr } = await sb.auth.signUp({ email, password });
  if (authErr) return alert('Erro no cadastro: ' + authErr.message);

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
      if (activeCaseId && !document.getElementById('caseDetailModal').classList.contains('hidden')) {
        openCaseDetail(activeCaseId, true);
      }
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'case_comments' }, () => {
      if (activeCaseId && !document.getElementById('caseDetailModal').classList.contains('hidden')) {
        openCaseDetail(activeCaseId, true);
      }
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'case_attachments' }, () => {
      if (activeCaseId && !document.getElementById('caseDetailModal').classList.contains('hidden')) {
        openCaseDetail(activeCaseId, true);
      }
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'case_documents' }, () => {
      if (currentUser) loadDocLibrary();
      if (activeCaseId && !document.getElementById('caseDetailModal').classList.contains('hidden')) {
        openCaseDetail(activeCaseId, true);
      }
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'case_defense' }, () => {
      if (currentUser) loadCases();
      if (activeCaseId && !document.getElementById('caseDetailModal').classList.contains('hidden')) {
        openCaseDetail(activeCaseId, true);
      }
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, () => {
      if (currentUser) loadNotifications();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'document_templates' }, () => {
      if (currentUser) loadTemplates();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, async payload => {
      if (!currentUser) return;
      await loadProfiles();
      if (payload.new && payload.new.id === currentUser.id) {
        currentProfile = payload.new;
        applyRoleVisibility();
        loadCases();
        loadTemplates();
        if (hasRole(...MP_ROLES)) loadAuditLogs();
        if (hasRole('admin')) loadAdminPanel();
      } else if (hasRole('admin')) {
        loadAdminPanel();
      }
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'site_settings' }, () => {
      loadSiteSettings();
    })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'audit_logs' }, () => {
      if (currentUser && hasRole(...MP_ROLES)) loadAuditLogs();
    })
    .subscribe();
}

// ============================================================================
// MOBILE PREVIEW ADAPTATIVO & ESCALA DO A4
// ============================================================================
function updatePaperScales() {
  const vw = window.innerWidth;
  const avail = Math.min(vw - 44, 794);
  const scale = Math.max(0.32, Math.min(1, avail / 794));
  document.documentElement.style.setProperty('--paper-scale', scale.toFixed(3));

  requestAnimationFrame(() => {
    [
      ['docPaper', 'docPaperScaleBox'],
      ['sentencePaper', 'sentenceScaleBox'],
      ['docViewPaper', 'docViewScaleBox']
    ].forEach(([paperId, boxId]) => {
      const paper = document.getElementById(paperId);
      const box = document.getElementById(boxId);
      if (!paper || !box || paper.offsetHeight === 0) return;
      box.style.height = `${Math.ceil(paper.offsetHeight * scale)}px`;
    });
  });
}

function openMobilePreview() {
  const overlay = document.getElementById('mobilePreviewOverlay');
  const iframe = document.getElementById('previewFrame');
  overlay.classList.remove('hidden');
  syncBodyScrollLock();

  const url = new URL(window.location.href);
  url.searchParams.set('preview', '1');
  if (iframe.src !== url.toString()) iframe.src = url.toString();
  applyPreviewDimensions(previewWidth, previewHeight);
}

function closeMobilePreview() {
  document.getElementById('mobilePreviewOverlay').classList.add('hidden');
  syncBodyScrollLock();
}

function onPreviewOverlayClick(e) {
  if (e.target.id === 'mobilePreviewOverlay') closeMobilePreview();
}

function setPreviewDevice(w, h, btnEl) {
  previewWidth = w;
  previewHeight = h;
  document.getElementById('previewWidthRange').value = w;
  document.getElementById('previewHeightRange').value = h;
  document.querySelectorAll('.preset-btn[data-preset]').forEach(b => b.classList.remove('active'));
  if (btnEl) btnEl.classList.add('active');
  applyPreviewDimensions(w, h);
}

function rotatePreview() {
  const w = previewHeight;
  const h = previewWidth;
  previewWidth = Math.min(1080, Math.max(320, w));
  previewHeight = Math.min(1080, Math.max(320, h));
  document.getElementById('previewWidthRange').value = Math.min(860, previewWidth);
  document.getElementById('previewHeightRange').value = Math.min(1080, previewHeight);
  document.querySelectorAll('.preset-btn[data-preset]').forEach(b => b.classList.remove('active'));
  applyPreviewDimensions(previewWidth, previewHeight);
}

function updateCustomPreviewSize() {
  const w = Number(document.getElementById('previewWidthRange').value);
  const h = Number(document.getElementById('previewHeightRange').value);
  previewWidth = w;
  previewHeight = h;
  document.querySelectorAll('.preset-btn[data-preset]').forEach(b => b.classList.remove('active'));
  applyPreviewDimensions(w, h);
}

function applyPreviewDimensions(w, h) {
  const stage = document.getElementById('previewStage');
  const wrap = document.getElementById('previewDeviceWrap');
  const iframe = document.getElementById('previewFrame');
  document.getElementById('previewDimBadge').textContent = `${w} × ${h} px`;

  iframe.style.width = `${w}px`;
  iframe.style.height = `${h}px`;

  requestAnimationFrame(() => {
    const outerW = w + 26;
    const outerH = h + 46;
    const availW = Math.max(240, stage.clientWidth - 20);
    const availH = Math.max(240, stage.clientHeight - 20);
    const fitScale = Math.min(1, availW / outerW, availH / outerH);
    wrap.style.transform = `scale(${fitScale.toFixed(3)})`;
  });
}

// ============================================================================
// FILA ACUMULATIVA DE ANEXOS NA NOVA INVESTIGAÇÃO (SEM LIMITE DE QUANTIDADE)
// ============================================================================
function setupNewCaseDropzone() {
  const dz = document.getElementById('cFilesDropzone');
  if (!dz) return;
  ['dragenter', 'dragover'].forEach(evt => {
    dz.addEventListener(evt, e => {
      e.preventDefault();
      e.stopPropagation();
      dz.classList.add('dragover');
    });
  });
  ['dragleave', 'drop'].forEach(evt => {
    dz.addEventListener(evt, e => {
      e.preventDefault();
      e.stopPropagation();
      dz.classList.remove('dragover');
    });
  });
  dz.addEventListener('drop', e => {
    if (e.dataTransfer?.files?.length) {
      appendPendingCaseFiles(e.dataTransfer.files);
    }
  });
}

function handleNewCaseFilesSelected(input) {
  if (input.files && input.files.length > 0) {
    appendPendingCaseFiles(input.files);
  }
  input.value = '';
}

function appendPendingCaseFiles(fileList) {
  const rejected = [];
  for (const file of Array.from(fileList)) {
    if (!isSupportedUpload(file)) {
      rejected.push(file.name);
      continue;
    }
    const isImage = isImageAttachment(file.name, file.type);
    const previewUrl = isImage ? URL.createObjectURL(file) : null;
    pendingFileSeq += 1;
    pendingCaseFiles.push({
      id: `pf_${pendingFileSeq}`,
      file,
      isImage,
      previewUrl
    });
  }

  if (rejected.length > 0) {
    alert(`Formato não suportado (use .png, .jpg, .jpeg ou .pdf):\n- ${rejected.join('\n- ')}`);
  }
  renderPendingCaseFiles();
}

function movePendingFile(id, direction) {
  const idx = pendingCaseFiles.findIndex(item => item.id === id);
  const target = idx + direction;
  if (idx < 0 || target < 0 || target >= pendingCaseFiles.length) return;
  const temp = pendingCaseFiles[idx];
  pendingCaseFiles[idx] = pendingCaseFiles[target];
  pendingCaseFiles[target] = temp;
  renderPendingCaseFiles();
}

function removePendingFile(id) {
  const idx = pendingCaseFiles.findIndex(item => item.id === id);
  if (idx < 0) return;
  const [removed] = pendingCaseFiles.splice(idx, 1);
  if (removed.previewUrl) URL.revokeObjectURL(removed.previewUrl);
  renderPendingCaseFiles();
}

function clearPendingCaseFiles() {
  pendingCaseFiles.forEach(item => {
    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
  });
  pendingCaseFiles = [];
  renderPendingCaseFiles();
}

function renderPendingCaseFiles() {
  const header = document.getElementById('pendingFilesHeader');
  const countEl = document.getElementById('pendingFilesCount');
  const list = document.getElementById('pendingFilesList');
  if (!header || !countEl || !list) return;

  if (pendingCaseFiles.length === 0) {
    header.classList.add('hidden');
    list.innerHTML = '';
    return;
  }

  header.classList.remove('hidden');
  const total = pendingCaseFiles.length;
  countEl.textContent = `Ordem de anexação (${total} ${total === 1 ? 'arquivo' : 'arquivos'})`;

  list.innerHTML = pendingCaseFiles.map((item, idx) => `
    <div class="pending-file-item">
      <span class="file-order-badge">#${idx + 1}</span>
      ${item.isImage
        ? `<img class="file-thumb" src="${esc(item.previewUrl)}" alt="${esc(item.file.name)}" />`
        : `<div class="file-pdf-icon">PDF</div>`
      }
      <div class="file-meta">
        <span class="file-name" title="${esc(item.file.name)}">${esc(item.file.name)}</span>
        <span class="file-sub">${esc(formatFileSize(item.file.size))}</span>
      </div>
      <div class="file-actions">
        <button type="button" class="btn-secondary btn-order" title="Mover para cima" ${idx === 0 ? 'disabled' : ''} onclick="movePendingFile('${esc(item.id)}', -1)">↑</button>
        <button type="button" class="btn-secondary btn-order" title="Mover para baixo" ${idx === total - 1 ? 'disabled' : ''} onclick="movePendingFile('${esc(item.id)}', 1)">↓</button>
        <button type="button" class="btn-danger btn-order" title="Remover da fila" onclick="removePendingFile('${esc(item.id)}')">&times;</button>
      </div>
    </div>
  `).join('');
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
  grid.innerHTML = data.map(c => {
    const req = c.requested_sentence || '';
    const reqSnippet = req ? (req.length > 120 ? `${req.slice(0, 120)}...` : req) : 'Não informada (registro anterior)';
    const ruling = c.judge_ruling || '';
    const rulSnippet = ruling.length > 120 ? `${ruling.slice(0, 120)}...` : ruling;
    return `
      <div class="card case-card">
        <div class="case-top">
          <span class="case-num">${esc(c.case_number)} · ${esc(c.division)}</span>
          <span class="status-badge status-concluida">Concluída</span>
        </div>
        <strong>${esc(c.title)}</strong>
        <p class="muted">Envolvidos: ${esc(c.involved_parties || 'Não informado')}</p>
        <p style="font-size:12.5px;margin:2px 0;"><strong>Relator que deferiu:</strong> ${esc(c.rapporteur_name || 'Não informado (registro anterior)')}</p>
        <p style="font-size:12.5px;margin:2px 0;"><strong>Sentença requerida:</strong> ${esc(reqSnippet)}</p>
        <p style="font-size:12.5px;margin:2px 0 6px;"><strong>Pena / Despacho:</strong> ${esc(rulSnippet)}</p>
        <button class="btn-primary" type="button" onclick="openPublicSentence('${esc(c.id)}')">Ver Sentença Final (PDF/JPG)</button>
      </div>
    `;
  }).join('');
}

async function openPublicSentence(caseId) {
  const { data: c } = await sb.from('cases').select('*').eq('id', caseId).single();
  if (!c) return;
  const dateLabel = new Date(c.concluded_at || c.updated_at).toLocaleDateString('pt-BR');
  const paper = document.getElementById('sentencePaper');
  paper.classList.remove('paper-pdf-layout');
  paper.style.setProperty('--doc-accent', '#1b2a4a');
  paper.innerHTML = `
    <div class="paper-header">
      ${paperLogoHtml()}
      <div class="paper-org">DEPARTAMENTO DE JUSTIÇA · ESTADO DA FLÓRIDA</div>
      <div class="paper-unit">DOCUMENTO FINAL CONSOLIDADO — TRANSPARÊNCIA PÚBLICA</div>
    </div>
    <div class="paper-meta">
      <div><strong>PROCESSO:</strong> ${esc(c.case_number)} (${esc(c.division)})</div>
      <div><strong>TÍTULO:</strong> ${esc(c.title)}</div>
      <div><strong>ENVOLVIDOS:</strong> ${esc(c.involved_parties || 'N/A')}</div>
      <div><strong>RELATOR QUE DEFERIU:</strong> ${esc(c.rapporteur_name || 'Não informado (registro anterior)')}</div>
      <div><strong>STATUS:</strong> CONCLUÍDO / JULGADO EM ${esc(dateLabel)}</div>
    </div>
    <div class="paper-title">SÍNTESE DO PROCESSO E DESPACHO FINAL DO JUÍZO</div>
    <div class="paper-body">
      <div class="doc-section-heading">I. RELATÓRIO RESUMIDO DOS FATOS</div>
      ${formatJustifiedBodyHtml(c.description || '')}
      <div class="doc-spacer"></div>
      <div class="doc-section-heading">II. SENTENÇA REQUERIDA</div>
      ${formatJustifiedBodyHtml(c.requested_sentence || 'Não informada (registro anterior).')}
      <div class="doc-spacer"></div>
      <div class="doc-section-heading">III. DESPACHO DO JUIZ / PENA DEFERIDA</div>
      ${formatJustifiedBodyHtml(c.judge_ruling || 'Sentença registrada nos autos.')}
    </div>
    <div class="paper-scope">
      <strong>REGISTRO PÚBLICO OFICIAL</strong>
      <p class="doc-para">Documento gerado automaticamente pelo Sistema Integrado de Justiça após conclusão definitiva do processo.</p>
    </div>
    <div class="paper-footer">
      <div class="paper-date">DATA: ${esc(dateLabel)}</div>
      <div class="paper-sig">
        <div class="sig-line"></div>
        <div class="sig-name">${esc(c.rapporteur_name || 'Relator(a) não informado(a)')}</div>
        <div class="sig-role">Relator(a) que deferiu a sentença</div>
      </div>
    </div>
  `;
  openModal('sentenceModal');
  updatePaperScales();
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

  const sel = document.getElementById('docCaseSelect');
  const prevCase = sel.value;
  sel.innerHTML = '<option value="">-- Selecione um processo --</option>' +
    allCases.map(c => `<option value="${esc(c.id)}">${esc(c.case_number)} — ${esc(c.title)}</option>`).join('');
  if (prevCase && allCases.some(c => c.id === prevCase)) sel.value = prevCase;
}

function renderCases() {
  const q = (document.getElementById('searchCase').value || '').toLowerCase();
  const st = document.getElementById('filterStatus').value;
  const filtered = allCases.filter(c =>
    (!st || c.status === st) &&
    (`${c.case_number} ${c.title} ${c.involved_parties || ''} ${c.rapporteur_name || ''}`.toLowerCase().includes(q))
  );

  const grid = document.getElementById('casesGrid');
  if (filtered.length === 0) {
    grid.innerHTML = '<p class="muted">Nenhuma investigação encontrada para o seu perfil.</p>';
    return;
  }
  grid.innerHTML = filtered.map(c => `
    <div class="card case-card">
      <div class="case-top">
        <span class="case-num">${esc(c.case_number)} · ${esc(c.division)}</span>
        <span class="status-badge status-${statusSlug(c.status)}">${esc(c.status)}</span>
      </div>
      <strong>${esc(c.title)}</strong>
      <p class="muted">Envolvidos: ${esc(c.involved_parties || 'N/A')}</p>
      ${c.status === 'Concluída' ? `<p class="muted"><strong>Relator:</strong> ${esc(c.rapporteur_name || 'Não informado')}</p>` : ''}
      <div class="actions-row" style="margin-top:auto;">
        <button class="btn-primary" type="button" onclick="openCaseDetail('${esc(c.id)}')">Abrir Autos</button>
        ${canEditCaseData(c) ? `<button class="btn-secondary" type="button" onclick="openEditCase('${esc(c.id)}')">✏️ Editar</button>` : ''}
        ${hasRole('admin') ? `<button class="btn-danger" type="button" onclick="deleteCase('${esc(c.id)}')">Excluir</button>` : ''}
      </div>
    </div>
  `).join('');
}

async function createCase(e) {
  e.preventDefault();
  const btn = document.getElementById('btnSubmitNewCase');
  const statusBox = document.getElementById('newCaseUploadStatus');
  const statusText = document.getElementById('newCaseUploadText');
  const statusFill = document.getElementById('newCaseUploadFill');

  btn.disabled = true;
  btn.textContent = 'Registrando...';

  try {
    const { data: { session } } = await sb.auth.getSession();
    if (!session?.user) {
      alert('Sua sessão expirou. Faça login novamente antes de criar a investigação.');
      return;
    }

    const payload = {
      case_number: document.getElementById('cNumber').value.trim(),
      division: document.getElementById('cDivision').value,
      title: document.getElementById('cTitle').value.trim(),
      involved_parties: document.getElementById('cInvolved').value.trim(),
      incident_date: document.getElementById('cDate').value || null,
      description: document.getElementById('cDesc').value.trim(),
      created_by: session.user.id
    };

    const { data: created, error } = await sb.from('cases').insert(payload).select().single();
    if (error) {
      alert('Erro ao criar investigação: ' + error.message);
      return;
    }

    const queue = [...pendingCaseFiles];
    const failedFiles = [];
    if (queue.length > 0) {
      statusBox.classList.remove('hidden');
      for (let i = 0; i < queue.length; i++) {
        const item = queue[i];
        statusText.textContent = `Enviando anexo ${i + 1} de ${queue.length}: ${item.file.name}`;
        statusFill.style.width = `${Math.round((i / queue.length) * 100)}%`;
        const res = await uploadAttachment(created.id, item.file, i + 1);
        if (!res.ok) failedFiles.push(`${item.file.name} (${res.error})`);
      }
      statusFill.style.width = '100%';
      statusText.textContent = 'Envio de anexos finalizado.';
    }

    const mpUsers = allProfiles.filter(p => p.roles.some(r => MP_ROLES.includes(r)));
    for (const u of mpUsers) {
      await sendNotification(u.id, created.id, 'Nova Investigação Enviada', `${currentProfile.full_name} enviou o caso ${created.case_number}.`);
    }

    clearPendingCaseFiles();
    document.getElementById('newCaseForm').reset();
    statusBox.classList.add('hidden');
    statusFill.style.width = '0%';
    closeModal('newCaseModal');

    if (failedFiles.length > 0) {
      alert(`Investigação ${created.case_number} criada, mas alguns anexos falharam:\n- ${failedFiles.join('\n- ')}`);
    }
    await loadCases();
  } finally {
    btn.disabled = false;
    btn.textContent = 'Registrar e Enviar ao MP';
  }
}

async function uploadAttachment(caseId, file, sortOrder) {
  const safeName = file.name.replace(/[^\w.-]/g, '_');
  const path = `${caseId}/${String(sortOrder).padStart(4, '0')}_${Date.now()}_${safeName}`;
  const { error: upErr } = await sb.storage.from('case-files').upload(path, file);
  if (upErr) return { ok: false, error: upErr.message };

  const { error: dbErr } = await sb.from('case_attachments').insert({
    case_id: caseId,
    uploaded_by: currentUser.id,
    file_name: file.name,
    file_path: path,
    file_type: file.type || 'application/octet-stream',
    sort_order: sortOrder
  });
  if (dbErr) {
    return {
      ok: false,
      error: dbErr.message.includes('sort_order')
        ? 'Execute o SQL atualizado no Supabase para criar a coluna sort_order.'
        : dbErr.message
    };
  }
  return { ok: true };
}

async function openCaseDetail(caseId, preserveDrafts = false) {
  const prevComment = preserveDrafts ? (document.getElementById('cdCommentText')?.value || '') : '';
  const prevReqSent = preserveDrafts ? document.getElementById('cdRequestedSentence')?.value : undefined;
  const prevRapporteur = preserveDrafts ? document.getElementById('cdRapporteurName')?.value : undefined;
  const prevRuling = preserveDrafts ? document.getElementById('cdJudgeRuling')?.value : undefined;

  activeCaseId = caseId;
  const { data: c } = await sb.from('cases').select('*').eq('id', caseId).single();
  if (!c) return;
  activeCaseData = c;

  const [{ data: atts }, { data: comments }, { data: defense }, { data: docs }] = await Promise.all([
    sb.from('case_attachments').select('*').eq('case_id', caseId).order('sort_order', { ascending: true }).order('created_at', { ascending: true }),
    sb.from('case_comments').select('*').eq('case_id', caseId).order('created_at'),
    sb.from('case_defense').select('*').eq('case_id', caseId),
    sb.from('case_documents').select('*').eq('case_id', caseId).order('created_at', { ascending: false })
  ]);
  activeCaseDocs = docs || [];
  activeCaseAttachments = atts || [];

  const signedMap = {};
  const attPaths = activeCaseAttachments.map(a => a.file_path);
  if (attPaths.length > 0) {
    const { data: signedList } = await sb.storage.from('case-files').createSignedUrls(attPaths, 3600);
    (signedList || []).forEach(item => {
      if (item.signedUrl) signedMap[item.path] = item.signedUrl;
    });
  }

  activeImageItems = activeCaseAttachments
    .map((a, idx) => ({ ...a, orderNum: idx + 1, signedUrl: signedMap[a.file_path] || '' }))
    .filter(a => a.signedUrl && isImageAttachment(a.file_name, a.file_type));

  const isMP = hasRole(...MP_ROLES);
  const isAdmin = hasRole('admin');
  const isProsecutor = c.prosecutor_id === currentUser.id;
  const isDefense = hasRole('advogado', 'defensoria') && !isMP && !isProsecutor;
  const canEditCase = canEditCaseData(c);
  const canReorder = isMP || (c.status !== 'Concluída' && (c.created_by === currentUser.id || isProsecutor));
  const missingConclusionFields = c.status === 'Concluída' && (!c.requested_sentence?.trim() || !c.rapporteur_name?.trim() || !c.judge_ruling?.trim());

  const prosecutors = allProfiles.filter(p => p.roles.includes('promotor'));
  const defenseUsers = allProfiles.filter(p => p.roles.some(r => ['advogado', 'defensoria'].includes(r)));

  document.getElementById('cdTitle').textContent = `${c.case_number} — ${c.title}`;
  document.getElementById('caseDetailBody').innerHTML = `
    <div class="case-top">
      <span class="status-badge status-${statusSlug(c.status)}">${esc(c.status)}</span>
      <span class="muted">Divisão: ${esc(c.division)} | Criado por: ${esc(getProfileName(c.created_by))} | Promotor: ${c.prosecutor_id ? esc(getProfileName(c.prosecutor_id)) : 'Não designado'}</span>
    </div>
    ${canEditCase ? `<div class="actions-row" style="margin-top:10px;"><button class="btn-secondary" type="button" onclick="openEditCase('${esc(c.id)}')">✏️ Editar Dados da Investigação</button></div>` : ''}
    <p style="white-space:pre-wrap;margin:12px 0;font-size:13.5px;text-align:justify;text-align-last:left;">${esc(c.description)}</p>

    ${c.status === 'Concluída' ? `
      <div class="detail-section conclusion-summary">
        <strong>Conclusão do Processo &amp; Decisão Deferida</strong>
        <p style="margin-top:8px;"><strong>Relator que deferiu:</strong> ${esc(c.rapporteur_name || 'Não informado (registro anterior)')}</p>
        <strong>Sentença Requerida:</strong>
        <p>${esc(c.requested_sentence || 'Não informada (registro anterior)')}</p>
        <strong>Despacho do Juiz / Pena Deferida:</strong>
        <p>${esc(c.judge_ruling || 'Não informado')}</p>
        ${missingConclusionFields ? `<div class="conclusion-warning">Este processo foi concluído antes dos novos campos obrigatórios. ${isMP ? 'Complete-os abaixo para regularizar o registro.' : 'Aguardando complementação pelo Ministério Público.'}</div>` : ''}
      </div>
    ` : ''}

    ${isMP ? `
      <div class="detail-section">
        <strong>Gestão do Ministério Público</strong>
        <div class="row-2" style="margin-top:8px;">
          <div class="field">
            <label>Alterar Status</label>
            <select id="cdStatus" onchange="onCaseStatusChange('${esc(c.id)}', '${esc(c.status)}', this)">
              ${['Aberta','Em Análise','Denunciada','Concluída'].map(s => `<option value="${s}" ${c.status===s?'selected':''}>${s}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>Designar Promotor Público</label>
            <select onchange="assignProsecutor('${esc(c.id)}', this.value)">
              <option value="">-- Selecione --</option>
              ${prosecutors.map(p => `<option value="${esc(p.id)}" ${c.prosecutor_id===p.id?'selected':''}>${esc(p.full_name)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="field" style="margin-top:8px;">
          <label>Vincular Defesa (Advogado / Defensoria Pública)</label>
          <div class="actions-row">
            <select id="cdAddDefense" style="flex:1;min-width:180px;">
              <option value="">-- Selecione um advogado/defensor --</option>
              ${defenseUsers.map(d => `<option value="${esc(d.id)}">${esc(d.full_name)} (${esc(d.roles.join(', '))})</option>`).join('')}
            </select>
            <button class="btn-secondary" type="button" onclick="addDefenseToCase('${esc(c.id)}')">Vincular Defesa</button>
          </div>
          <div class="defense-chips">
            ${(defense||[]).map(d => `
              <span class="chip">${esc(getProfileName(d.user_id))}
                <button type="button" title="Remover vínculo" onclick="removeDefenseFromCase('${esc(c.id)}', '${esc(d.id)}')">&times;</button>
              </span>
            `).join('') || '<span class="muted">Nenhuma defesa vinculada.</span>'}
          </div>
        </div>
      </div>
    ` : ''}

    <div class="detail-section">
      <strong>Anexos dos Autos em Ordem de Anexação (${activeCaseAttachments.length})</strong>
      <div class="mini-list">
        ${activeCaseAttachments.map((a, idx) => {
          const url = signedMap[a.file_path];
          const isImg = isImageAttachment(a.file_name, a.file_type);
          const total = activeCaseAttachments.length;
          return `
            <div class="att-row">
              <span class="file-order-badge">#${idx + 1}</span>
              ${isImg && url
                ? `<button type="button" class="file-thumb-btn" title="Ampliar imagem" onclick="openImageLightboxById('${esc(a.id)}')"><img class="file-thumb" src="${esc(url)}" alt="${esc(a.file_name)}" /></button>`
                : `<div class="file-pdf-icon">${isImg ? 'IMG' : 'PDF'}</div>`
              }
              <div class="file-meta">
                ${url
                  ? `<a class="file-name file-name-link" href="${esc(url)}" target="_blank" rel="noopener" title="${esc(a.file_name)}">${esc(a.file_name)}</a>`
                  : `<span class="file-name">${esc(a.file_name)} <span class="muted">(link indisponível)</span></span>`
                }
                <span class="file-sub">Enviado por ${esc(getProfileName(a.uploaded_by))} · ${esc(new Date(a.created_at).toLocaleString('pt-BR'))}</span>
              </div>
              <div class="file-actions">
                ${isImg && url ? `<button class="btn-secondary btn-sm" type="button" onclick="openImageLightboxById('${esc(a.id)}')">Ver</button>` : ''}
                ${canReorder ? `
                  <button class="btn-secondary btn-order" type="button" title="Subir na ordem" ${idx === 0 ? 'disabled' : ''} onclick="moveAttachment('${esc(c.id)}', '${esc(a.id)}', -1)">↑</button>
                  <button class="btn-secondary btn-order" type="button" title="Descer na ordem" ${idx === total - 1 ? 'disabled' : ''} onclick="moveAttachment('${esc(c.id)}', '${esc(a.id)}', 1)">↓</button>
                ` : ''}
                ${isAdmin ? `<button class="btn-danger btn-sm" type="button" onclick="deleteAttachment('${esc(c.id)}', '${esc(a.id)}', '${esc(a.file_path)}')">Excluir</button>` : ''}
              </div>
            </div>
          `;
        }).join('') || '<p class="muted">Sem anexos.</p>'}
      </div>
      ${c.status !== 'Concluída' || isMP ? `
        <div style="margin-top:10px;">
          <label class="file-dropzone file-dropzone-compact" for="cdNewFile">
            <span class="dropzone-title">+ Adicionar mais arquivos / imagens (PNG, JPG, PDF — sem limite)</span>
          </label>
          <input class="sr-only-input" type="file" id="cdNewFile" multiple accept="image/png,image/jpeg,application/pdf,.png,.jpg,.jpeg,.pdf" onchange="uploadMoreFiles('${esc(c.id)}', this)" />
          <div id="cdUploadStatus" class="upload-status ${isUploadingInDetail ? '' : 'hidden'}">
            <span>${esc(detailUploadText)}</span>
            <div class="upload-progress-track">
              <div class="upload-progress-fill" style="width:${detailUploadPercent}%;"></div>
            </div>
          </div>
        </div>
      ` : ''}
    </div>

    <div class="detail-section">
      <strong>Documentos Oficiais Vinculados (${activeCaseDocs.length})</strong>
      <div class="mini-list">
        ${activeCaseDocs.map(d => `
          <div class="mini-item">
            <span>📄 ${esc(d.doc_title)}</span>
            <div class="actions-row">
              <span class="muted">${esc(getProfileName(d.author_id))}</span>
              <button class="btn-secondary btn-sm" type="button" onclick="openSavedDoc('${esc(d.id)}')">Visualizar / PDF</button>
              ${canManageDoc(d, c) ? `
                <button class="btn-secondary btn-sm" type="button" onclick="editSavedDoc('${esc(d.id)}')">✏️ Editar</button>
                <button class="btn-danger btn-sm" type="button" onclick="deleteSavedDoc('${esc(d.id)}')">Excluir</button>
              ` : ''}
            </div>
          </div>
        `).join('') || '<p class="muted">Nenhum documento salvo.</p>'}
      </div>
    </div>

    <div class="detail-section">
      <strong>Comentários, Diligências e Manifestações</strong>
      <div>
        ${(comments||[]).map(cm => `
          <div class="comment-item">
            <strong>${esc(getProfileName(cm.author_id))}</strong> <span class="muted">[${esc(cm.comment_type.replace('_', ' ').toUpperCase())}]</span>
            <p>${esc(cm.content)}</p>
          </div>
        `).join('') || '<p class="muted">Nenhuma movimentação registrada.</p>'}
      </div>
      ${c.status !== 'Concluída' || isMP ? `
        <div class="form-stack" style="margin-top:10px;">
          <textarea id="cdCommentText" rows="2" placeholder="${isDefense ? 'Registrar manifestação / petição de defesa (Leis da Flórida)...' : 'Escrever comentário ou solicitação de diligência ao FBI...'}"></textarea>
          <div class="actions-row">
            ${isDefense
              ? `<button class="btn-primary" type="button" onclick="postComment('${esc(c.id)}', 'manifestacao_defesa')">Protocolar Manifestação da Defesa</button>`
              : `<button class="btn-secondary" type="button" onclick="postComment('${esc(c.id)}', 'comentario')">Enviar Comentário</button>
                 ${(isProsecutor || isMP) ? `<button class="btn-primary" type="button" onclick="postComment('${esc(c.id)}', 'diligencia')">Solicitar Diligência ao FBI</button>` : ''}`
            }
          </div>
        </div>
      ` : ''}
    </div>

    ${(isMP || isProsecutor) && c.status !== 'Concluída' ? `
      <div class="detail-section conclusion-box" id="conclusionSection">
        <strong>Concluir / Julgar Processo (Publicação Automática na Aba Pública)</strong>
        <p class="muted" style="margin-bottom:10px;">Os três campos abaixo são obrigatórios para marcar o processo como Concluída.</p>
        <div class="form-stack">
          <div class="field">
            <label for="cdRequestedSentence">Descrição da Sentença Requerida <span class="req-star">*</span></label>
            <textarea id="cdRequestedSentence" rows="3" required placeholder="Descreva a sentença / pena requerida pela acusação ou promotoria..."></textarea>
          </div>
          <div class="field">
            <label for="cdRapporteurName">Relator que deferiu <span class="req-star">*</span></label>
            <input type="text" id="cdRapporteurName" required placeholder="Nome completo do relator/juiz que deferiu a sentença" />
          </div>
          <div class="field">
            <label for="cdJudgeRuling">Despacho do Juiz / Pena Deferida <span class="req-star">*</span></label>
            <textarea id="cdJudgeRuling" rows="3" required placeholder="Insira o Despacho do Juiz e a Pena Deferida..."></textarea>
          </div>
          <div>
            <button class="btn-primary" type="button" onclick="concludeCase('${esc(c.id)}')">Finalizar Processo e Gerar Sentença Pública</button>
          </div>
        </div>
      </div>
    ` : ''}

    ${isMP && c.status === 'Concluída' ? `
      <div class="detail-section conclusion-box" id="conclusionSection">
        <strong>Atualizar / Complementar Dados da Conclusão (Exclusivo MP / Admin)</strong>
        <div class="form-stack" style="margin-top:8px;">
          <div class="field">
            <label for="cdRequestedSentence">Descrição da Sentença Requerida <span class="req-star">*</span></label>
            <textarea id="cdRequestedSentence" rows="3" required>${esc(c.requested_sentence || '')}</textarea>
          </div>
          <div class="field">
            <label for="cdRapporteurName">Relator que deferiu <span class="req-star">*</span></label>
            <input type="text" id="cdRapporteurName" required value="${esc(c.rapporteur_name || '')}" />
          </div>
          <div class="field">
            <label for="cdJudgeRuling">Despacho do Juiz / Pena Deferida <span class="req-star">*</span></label>
            <textarea id="cdJudgeRuling" rows="3" required>${esc(c.judge_ruling || '')}</textarea>
          </div>
          <div>
            <button class="btn-primary" type="button" onclick="saveConclusionUpdate('${esc(c.id)}')">Salvar e Atualizar Sentença Pública</button>
          </div>
        </div>
      </div>
    ` : ''}
  `;

  if (preserveDrafts) {
    const cmEl = document.getElementById('cdCommentText');
    const reqEl = document.getElementById('cdRequestedSentence');
    const rapEl = document.getElementById('cdRapporteurName');
    const rulEl = document.getElementById('cdJudgeRuling');
    if (cmEl && prevComment) cmEl.value = prevComment;
    if (reqEl && prevReqSent !== undefined) reqEl.value = prevReqSent;
    if (rapEl && prevRapporteur !== undefined) rapEl.value = prevRapporteur;
    if (rulEl && prevRuling !== undefined) rulEl.value = prevRuling;
  }

  openModal('caseDetailModal');
}

function openImageLightboxById(attId) {
  const idx = activeImageItems.findIndex(item => item.id === attId);
  if (idx < 0) return;
  activeLightboxIndex = idx;
  renderLightbox();
  openModal('imageLightboxModal');
}

function stepLightbox(delta) {
  if (activeImageItems.length === 0) return;
  activeLightboxIndex = (activeLightboxIndex + delta + activeImageItems.length) % activeImageItems.length;
  renderLightbox();
}

function renderLightbox() {
  const item = activeImageItems[activeLightboxIndex];
  if (!item) return;
  document.getElementById('lightboxTitle').textContent = `#${item.orderNum} — ${item.file_name}`;
  document.getElementById('lightboxImg').src = item.signedUrl;
  document.getElementById('lightboxImg').alt = item.file_name;
  document.getElementById('lightboxDownload').href = item.signedUrl;
  document.getElementById('lightboxCounter').textContent =
    `Imagem ${activeLightboxIndex + 1} de ${activeImageItems.length} (anexo #${item.orderNum})`;
  const multi = activeImageItems.length > 1;
  document.getElementById('btnLightboxPrev').disabled = !multi;
  document.getElementById('btnLightboxNext').disabled = !multi;
}

async function moveAttachment(caseId, attId, direction) {
  const ordered = [...activeCaseAttachments];
  const idx = ordered.findIndex(a => a.id === attId);
  const targetIdx = idx + direction;
  if (idx < 0 || targetIdx < 0 || targetIdx >= ordered.length) return;

  const temp = ordered[idx];
  ordered[idx] = ordered[targetIdx];
  ordered[targetIdx] = temp;

  for (let i = 0; i < ordered.length; i++) {
    const nextOrder = i + 1;
    if (ordered[i].sort_order !== nextOrder) {
      const { error } = await sb.from('case_attachments')
        .update({ sort_order: nextOrder })
        .eq('id', ordered[i].id);
      if (error) {
        alert('Erro ao reordenar anexo: ' + error.message);
        return;
      }
      ordered[i].sort_order = nextOrder;
    }
  }
  await openCaseDetail(caseId, true);
}

async function deleteAttachment(caseId, attId, filePath) {
  if (!confirm('Excluir este anexo definitivamente?')) return;
  await sb.storage.from('case-files').remove([filePath]);
  const { error } = await sb.from('case_attachments').delete().eq('id', attId);
  if (error) return alert('Erro ao excluir anexo: ' + error.message);
  openCaseDetail(caseId, true);
}

function openSavedDoc(docId) {
  const d = activeCaseDocs.find(x => x.id === docId) || libraryDocs.find(x => x.id === docId);
  if (!d) return;
  openDocViewer(d);
}

function caseForDoc(d) {
  if (!d) return null;
  if (activeCaseData && activeCaseData.id === d.case_id) return activeCaseData;
  return allCases.find(c => c.id === d.case_id) || null;
}

function openDocViewer(d) {
  const caseCtx = caseForDoc(d);
  const data = d.doc_data || {};
  const tpl = allTemplates.find(t => t.slug === d.template_slug);
  const isSentenceDoc = d.template_slug === 'sentenca_final';
  const pdfMode = !isSentenceDoc && (isPdfTemplate(tpl) || d.template_slug === 'apresentacao_denuncia');

  const paper = document.getElementById('docViewPaper');
  paper.classList.toggle('paper-pdf-layout', pdfMode);
  paper.style.setProperty('--doc-accent', tpl?.accent_color || '#1b2a4a');
  document.getElementById('docViewTitle').textContent = d.doc_title;

  if (isSentenceDoc) {
    const facts = data.description || caseCtx?.description || '';
    const reqSent = data.requested_sentence || caseCtx?.requested_sentence || 'Não informada (registro anterior).';
    const ruling = data.judge_ruling || data.body || caseCtx?.judge_ruling || '';
    const rapporteur = data.rapporteur_name || caseCtx?.rapporteur_name || data.sig_name || getProfileName(d.author_id);
    const dateLabel = data.date || new Date(d.created_at).toLocaleDateString('pt-BR');

    paper.innerHTML = `
      <div class="paper-header">
      ${paperLogoHtml()}
        <div class="paper-org">DEPARTAMENTO DE JUSTIÇA · ESTADO DA FLÓRIDA</div>
        <div class="paper-unit">DOCUMENTO FINAL CONSOLIDADO — SENTENÇA DEFINTIVA</div>
      </div>
      <div class="paper-meta">
        <div><strong>PROCESSO:</strong> ${esc(data.protocol || caseCtx?.case_number || 'N/A')}</div>
        <div><strong>ENVOLVIDOS:</strong> ${esc(data.investigated || caseCtx?.involved_parties || 'N/A')}</div>
        <div><strong>RELATOR QUE DEFERIU:</strong> ${esc(rapporteur)}</div>
        <div><strong>DATA:</strong> ${esc(dateLabel)}</div>
      </div>
      <div class="paper-title">${esc(d.doc_title)}</div>
      <div class="paper-body">
        ${facts ? `<div class="doc-section-heading">I. RELATÓRIO RESUMIDO DOS FATOS</div>${formatJustifiedBodyHtml(facts)}<div class="doc-spacer"></div>` : ''}
        <div class="doc-section-heading">${facts ? 'II' : 'I'}. SENTENÇA REQUERIDA</div>
        ${formatJustifiedBodyHtml(reqSent)}
        <div class="doc-spacer"></div>
        <div class="doc-section-heading">${facts ? 'III' : 'II'}. DESPACHO DO JUIZ / PENA DEFERIDA</div>
        ${formatJustifiedBodyHtml(ruling)}
      </div>
      <div class="paper-scope">
        <strong>REGISTRO OFICIAL DOS AUTOS</strong>
        <p class="doc-para">Documento consolidado vinculado ao processo e disponibilizado no Portal de Transparência.</p>
      </div>
      <div class="paper-footer">
        <div class="paper-date">DATA: ${esc(dateLabel)}</div>
        <div class="paper-sig">
          <div class="sig-line"></div>
          <div class="sig-name">${esc(rapporteur)}</div>
          <div class="sig-role">Relator(a) que deferiu a sentença</div>
        </div>
      </div>
    `;
  } else {
    const bodyContent = data.body || data.judge_ruling || '';
    paper.innerHTML = `
      <div class="paper-header">
      ${paperLogoHtml()}
        <div class="paper-org">${esc(data.org || tpl?.org_name || 'DEPARTAMENTO DE JUSTIÇA')}</div>
        <div class="paper-unit">${esc(data.unit || tpl?.unit_name || 'AUTOS OFICIAIS')}</div>
      </div>
      ${pdfMode ? `
        <div class="paper-title">${esc(d.doc_title)}</div>
        <div class="paper-basis">${esc(data.basis || 'ENQUADRAMENTO PENAL E REQUERIMENTO DE PENA')}</div>
        <div class="paper-meta">
          <div class="meta-investigated"><strong>INVESTIGADO:</strong> ${esc(data.investigated || caseCtx?.involved_parties || 'N/A')}</div>
          <div class="meta-protocol"><strong>PROCESSO:</strong> ${esc(data.protocol || caseCtx?.case_number || 'N/A')}</div>
          <div class="meta-target"><strong>LOCAL DO CRIME:</strong> ${esc(data.target || 'Não especificado')}</div>
        </div>
        <div class="paper-body">${formatJustifiedBodyHtml(bodyContent, true)}</div>
      ` : `
        <div class="paper-meta">
          <div><strong>PROCESSO / ATO:</strong> ${esc(data.protocol || caseCtx?.case_number || 'N/A')}</div>
          <div><strong>INVESTIGADO:</strong> ${esc(data.investigated || caseCtx?.involved_parties || 'N/A')}</div>
          <div><strong>LOCAL / FORO:</strong> ${esc(data.target || 'Juízo Competente')}</div>
        </div>
        <div class="paper-title">${esc(d.doc_title)}</div>
        <div class="paper-basis">${esc(data.basis || '')}</div>
        <div class="paper-body">${formatJustifiedBodyHtml(bodyContent, false)}</div>
      `}
      <div class="paper-footer">
        <div class="paper-date"><span>DATA:</span> ${esc(data.date || new Date(d.created_at).toLocaleDateString('pt-BR'))}</div>
        <div class="paper-sig">
          <div class="sig-line"></div>
          <div class="sig-name">${esc(data.sig_name || getProfileName(d.author_id))}</div>
          <div class="sig-role">${esc(data.sig_role || (pdfMode ? 'Promotor de Justiça' : ''))}</div>
        </div>
      </div>
    `;
  }
  viewerDocRef = d;
  document.getElementById('btnDocViewEdit').classList.toggle('hidden', !canManageDoc(d, caseCtx));
  openModal('docViewModal');
  updatePaperScales();
}

async function onCaseStatusChange(caseId, previousStatus, selectEl) {
  const nextStatus = selectEl.value;
  if (nextStatus === 'Concluída' && previousStatus !== 'Concluída') {
    selectEl.value = previousStatus;
    const reqEl = document.getElementById('cdRequestedSentence');
    if (reqEl) {
      reqEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      reqEl.focus();
    }
    alert('Para marcar o processo como Concluída, preencha obrigatoriamente a Sentença Requerida, o Relator que deferiu e o Despacho do Juiz / Pena Deferida na seção de conclusão abaixo.');
    return;
  }
  await updateCaseField(caseId, { status: nextStatus });
}

async function updateCaseField(caseId, fields) {
  const { error } = await sb.from('cases').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', caseId);
  if (error) {
    alert('Não foi possível atualizar o processo: ' + error.message);
    if (activeCaseId === caseId) await openCaseDetail(caseId, true);
  }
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

async function removeDefenseFromCase(caseId, defenseRowId) {
  if (!confirm('Remover este advogado/defensor do processo?')) return;
  const { error } = await sb.from('case_defense').delete().eq('id', defenseRowId);
  if (error) return alert('Erro ao remover vínculo: ' + error.message);
  openCaseDetail(caseId, true);
}

async function uploadMoreFiles(caseId, input) {
  const files = Array.from(input.files || []);
  input.value = '';
  if (files.length === 0) return;

  const valid = [];
  const rejected = [];
  for (const f of files) {
    if (isSupportedUpload(f)) valid.push(f);
    else rejected.push(f.name);
  }
  if (rejected.length > 0) {
    alert(`Formato não suportado (use .png, .jpg, .jpeg ou .pdf):\n- ${rejected.join('\n- ')}`);
  }
  if (valid.length === 0) return;

  const maxOrder = activeCaseAttachments.reduce((max, a) => Math.max(max, Number(a.sort_order || 0)), 0);
  const startOrder = Math.max(maxOrder, activeCaseAttachments.length) + 1;

  isUploadingInDetail = true;
  const failed = [];
  try {
    for (let i = 0; i < valid.length; i++) {
      detailUploadText = `Enviando anexo ${i + 1} de ${valid.length}: ${valid[i].name}`;
      detailUploadPercent = Math.round((i / valid.length) * 100);
      const box = document.getElementById('cdUploadStatus');
      if (box) {
        box.classList.remove('hidden');
        box.querySelector('span').textContent = detailUploadText;
        box.querySelector('.upload-progress-fill').style.width = `${detailUploadPercent}%`;
      }
      const res = await uploadAttachment(caseId, valid[i], startOrder + i);
      if (!res.ok) failed.push(`${valid[i].name} (${res.error})`);
    }
  } finally {
    isUploadingInDetail = false;
    detailUploadText = '';
    detailUploadPercent = 0;
  }

  if (failed.length > 0) {
    alert(`Alguns arquivos não puderam ser enviados:\n- ${failed.join('\n- ')}`);
  }
  await openCaseDetail(caseId, true);
}

async function postComment(caseId, type) {
  const content = document.getElementById('cdCommentText').value.trim();
  if (!content) return;
  const { error } = await sb.from('case_comments').insert({
    case_id: caseId,
    author_id: currentUser.id,
    comment_type: type,
    content
  });
  if (error) return alert('Erro ao enviar: ' + error.message);
  document.getElementById('cdCommentText').value = '';

  const c = activeCaseData;
  if (!c) return;
  const shortMsg = `${currentProfile.full_name}: ${content.slice(0, 80)}`;
  const recipients = new Set();

  if (type === 'diligencia') {
    recipients.add(c.created_by);
  } else if (type === 'manifestacao_defesa') {
    allProfiles.filter(p => p.roles.some(r => MP_ROLES.includes(r))).forEach(p => recipients.add(p.id));
    if (c.prosecutor_id) recipients.add(c.prosecutor_id);
  } else {
    recipients.add(c.created_by);
    if (c.prosecutor_id) recipients.add(c.prosecutor_id);
    if (currentUser.id === c.created_by) {
      allProfiles.filter(p => p.roles.some(r => MP_ROLES.includes(r))).forEach(p => recipients.add(p.id));
    }
  }

  const label = type === 'diligencia'
    ? 'Solicitação de Diligência'
    : type === 'manifestacao_defesa'
      ? 'Nova Manifestação da Defesa'
      : 'Novo Comentário no Processo';

  for (const uid of recipients) {
    await sendNotification(uid, caseId, label, shortMsg);
  }
}

async function concludeCase(caseId) {
  const validated = validateConclusionFields(
    document.getElementById('cdRequestedSentence'),
    document.getElementById('cdRapporteurName'),
    document.getElementById('cdJudgeRuling')
  );
  if (!validated) return;

  const { requestedSentence, rapporteurName, judgeRuling } = validated;
  const concludedAt = new Date().toISOString();

  const { error } = await sb.from('cases').update({
    status: 'Concluída',
    requested_sentence: requestedSentence,
    rapporteur_name: rapporteurName,
    judge_ruling: judgeRuling,
    concluded_at: concludedAt,
    updated_at: concludedAt
  }).eq('id', caseId);

  if (error) {
    return alert(
      error.message.includes('requested_sentence') || error.message.includes('rapporteur_name')
        ? 'Execute primeiro o script SQL atualizado no Supabase para criar os campos de Sentença Requerida e Relator.'
        : 'Erro ao concluir processo: ' + error.message
    );
  }

  const c = activeCaseData;
  const { error: docErr } = await sb.from('case_documents').insert({
    case_id: caseId,
    template_slug: 'sentenca_final',
    author_id: currentUser.id,
    doc_title: 'Sentença Final Consolidada',
    doc_data: {
      protocol: c?.case_number || '',
      investigated: c?.involved_parties || '',
      description: c?.description || '',
      requested_sentence: requestedSentence,
      rapporteur_name: rapporteurName,
      judge_ruling: judgeRuling,
      body: judgeRuling,
      sig_name: rapporteurName,
      sig_role: 'Relator(a) que deferiu a sentença',
      date: new Date(concludedAt).toLocaleDateString('pt-BR')
    },
    is_public_sentence: true
  });
  if (docErr) {
    alert('Processo concluído, mas falhou ao registrar o documento consolidado: ' + docErr.message);
  }

  const { data: defRows } = await sb.from('case_defense').select('user_id').eq('case_id', caseId);
  const recipients = new Set();
  if (c?.created_by) recipients.add(c.created_by);
  if (c?.prosecutor_id) recipients.add(c.prosecutor_id);
  (defRows || []).forEach(r => recipients.add(r.user_id));
  allProfiles.filter(p => p.roles.some(r => MP_ROLES.includes(r))).forEach(p => recipients.add(p.id));

  for (const uid of recipients) {
    await sendNotification(
      uid,
      caseId,
      'Processo Concluído / Julgado',
      `O caso ${c?.case_number || ''} foi concluído (Relator: ${rapporteurName}) e publicado no Portal de Transparência.`
    );
  }

  alert('Processo concluído e publicado automaticamente na Aba Pública!');
  closeModal('caseDetailModal');
  await Promise.all([loadPublicCases(), loadCases()]);
}

async function saveConclusionUpdate(caseId) {
  const validated = validateConclusionFields(
    document.getElementById('cdRequestedSentence'),
    document.getElementById('cdRapporteurName'),
    document.getElementById('cdJudgeRuling')
  );
  if (!validated) return;

  const { requestedSentence, rapporteurName, judgeRuling } = validated;
  const nowIso = new Date().toISOString();

  const { error } = await sb.from('cases').update({
    requested_sentence: requestedSentence,
    rapporteur_name: rapporteurName,
    judge_ruling: judgeRuling,
    updated_at: nowIso
  }).eq('id', caseId);

  if (error) return alert('Erro ao atualizar dados da conclusão: ' + error.message);

  const c = activeCaseData;
  const docPayload = {
    protocol: c?.case_number || '',
    investigated: c?.involved_parties || '',
    description: c?.description || '',
    requested_sentence: requestedSentence,
    rapporteur_name: rapporteurName,
    judge_ruling: judgeRuling,
    body: judgeRuling,
    sig_name: rapporteurName,
    sig_role: 'Relator(a) que deferiu a sentença',
    date: new Date(c?.concluded_at || nowIso).toLocaleDateString('pt-BR')
  };

  const existingDoc = activeCaseDocs.find(d => d.template_slug === 'sentenca_final');
  if (existingDoc) {
    const { error: uErr } = await sb.from('case_documents')
      .update({ doc_data: docPayload, is_public_sentence: true })
      .eq('id', existingDoc.id);
    if (uErr) return alert('Dados do caso salvos, mas falhou ao atualizar a sentença consolidada: ' + uErr.message);
  } else {
    const { error: iErr } = await sb.from('case_documents').insert({
      case_id: caseId,
      template_slug: 'sentenca_final',
      author_id: currentUser.id,
      doc_title: 'Sentença Final Consolidada',
      doc_data: docPayload,
      is_public_sentence: true
    });
    if (iErr) return alert('Dados do caso salvos, mas falhou ao gerar a sentença consolidada: ' + iErr.message);
  }

  alert('Dados da sentença e relator atualizados!');
  await Promise.all([loadPublicCases(), loadCases(), openCaseDetail(caseId, false)]);
}

async function deleteCase(caseId) {
  if (!confirm('Excluir definitivamente este processo?')) return;
  await sb.from('cases').delete().eq('id', caseId);
}

// ============================================================================
// GERADOR E EDITOR DE MODELOS DE DOCUMENTOS (PDF & JPG)
// ============================================================================
async function loadTemplates() {
  const { data } = await sb.from('document_templates').select('*').order('category').order('protocol_default');
  allTemplates = data || [];

  const sel = document.getElementById('docTemplateSelect');
  const prevSlug = sel.value;

  const groups = ['denuncia_fl', 'pgr', 'pge', 'corregedoria'];
  sel.innerHTML = groups.map(cat => {
    const items = allTemplates.filter(t => t.category === cat);
    if (items.length === 0) return '';
    return `<optgroup label="${esc(CATEGORY_LABELS[cat] || cat.toUpperCase())}">` +
      items.map(t => `<option value="${esc(t.slug)}">${esc(t.title)}</option>`).join('') +
      `</optgroup>`;
  }).join('');

  if (prevSlug && allTemplates.some(t => t.slug === prevSlug)) {
    sel.value = prevSlug;
  }
  if (allTemplates.length > 0 && !prevSlug) {
    loadSelectedTemplate();
  }

  if (hasRole(...MP_ROLES)) {
    document.getElementById('templatesAdminList').innerHTML = allTemplates.map(t => `
      <div class="card form-stack">
        <div class="case-top">
          <strong>${esc(t.title)} <span class="muted">(${esc(CATEGORY_LABELS[t.category] || t.category)} · ${esc(t.slug)})</span></strong>
          <label style="display:flex;align-items:center;gap:6px;white-space:nowrap;">
            <input type="checkbox" style="width:auto;" ${t.released_to_prosecutors ? 'checked' : ''} onchange="toggleTemplateRelease('${esc(t.id)}', this.checked)">
            Liberado para Promotores
          </label>
        </div>
        <textarea id="tpl_body_${esc(t.id)}" rows="6">${esc(t.body_template)}</textarea>
        <div><button class="btn-primary" type="button" onclick="saveTemplateBase('${esc(t.id)}')">Salvar Texto-Base</button></div>
      </div>
    `).join('');
  }
}

function defaultRoleTitleForTemplate(tpl) {
  if (tpl.category === 'pgr' && hasRole('pgr')) return 'Procuradora-Geral da República';
  if (tpl.category === 'pge' && hasRole('pge')) return 'Procuradora-Geral do Estado';
  if (tpl.category === 'corregedoria' && hasRole('corregedoria')) return 'Corregedora-Geral / Corregedoria';
  if (isPdfTemplate(tpl)) return 'Promotor de Justiça';
  return currentProfile?.roles.map(roleLabel).join(' / ') || '';
}

function applyTemplateChrome(tpl) {
  const paper = document.getElementById('docPaper');
  const pdfMode = isPdfTemplate(tpl);
  paper.classList.toggle('paper-pdf-layout', pdfMode);
  paper.style.setProperty('--doc-accent', tpl?.accent_color || '#1b2a4a');

  document.getElementById('pOrg').textContent = tpl?.org_name || '';
  document.getElementById('pUnit').textContent = tpl?.unit_name || '';

  const titleEl = document.getElementById('pTitle');
  const basisEl = document.getElementById('pBasis');
  const metaEl = paper.querySelector('.paper-meta');
  const bodyEl = document.getElementById('pBody');

  if (pdfMode) {
    paper.insertBefore(titleEl, metaEl);
    paper.insertBefore(basisEl, metaEl);
    document.getElementById('lblInvestigated').textContent = 'INVESTIGADO:';
    document.getElementById('lblProtocol').textContent = 'PROCESSO:';
    document.getElementById('lblTarget').textContent = 'LOCAL DO CRIME:';
  } else {
    paper.insertBefore(metaEl, bodyEl);
    paper.insertBefore(titleEl, bodyEl);
    paper.insertBefore(basisEl, bodyEl);
    document.getElementById('lblInvestigated').textContent = 'INVESTIGADO:';
    document.getElementById('lblProtocol').textContent = 'PROCESSO / ATO:';
    document.getElementById('lblTarget').textContent = 'LOCAL / FORO:';
  }
}

function loadSelectedTemplate() {
  const slug = document.getElementById('docTemplateSelect').value;
  const t = allTemplates.find(x => x.slug === slug);
  if (!t) return;

  applyTemplateChrome(t);

  document.getElementById('fProtocol').value = t.protocol_default || '';
  document.getElementById('fTarget').value = t.target_default || '';
  document.getElementById('fBasis').value = t.basis_default || '';
  document.getElementById('fTitle').value = t.title || '';
  document.getElementById('fBody').value = t.body_template || '';
  document.getElementById('fSigName').value = currentProfile?.full_name || '';
  document.getElementById('fSigRole').value = defaultRoleTitleForTemplate(t);
  document.getElementById('fDate').value = new Date().toLocaleDateString('pt-BR');
  renderDocPreview();
}

function onSelectDocCase() {
  const caseId = document.getElementById('docCaseSelect').value;
  const c = allCases.find(x => x.id === caseId);
  if (!c) return;
  document.getElementById('fProtocol').value = c.case_number;
  document.getElementById('fInvestigated').value = c.involved_parties || '';
  renderDocPreview();
}

function renderDocPreview() {
  const slug = document.getElementById('docTemplateSelect').value;
  const tpl = allTemplates.find(x => x.slug === slug);
  const pdfMode = isPdfTemplate(tpl);

  document.getElementById('pProtocol').textContent = document.getElementById('fProtocol').value;
  document.getElementById('pInvestigated').textContent = document.getElementById('fInvestigated').value;
  document.getElementById('pTarget').textContent = document.getElementById('fTarget').value;
  document.getElementById('pTitle').textContent = document.getElementById('fTitle').value;
  document.getElementById('pBasis').textContent = document.getElementById('fBasis').value;

  const bodyEl = document.getElementById('pBody');
  const rawBody = document.getElementById('fBody').value;
  bodyEl.innerHTML = formatJustifiedBodyHtml(rawBody, pdfMode);

  document.getElementById('pSigName').textContent = document.getElementById('fSigName').value;
  document.getElementById('pSigRole').textContent = document.getElementById('fSigRole').value;
  document.getElementById('pDate').textContent = document.getElementById('fDate').value;
  updatePaperScales();
}

// ----------------------------------------------------------------------------
// Rascunhos locais (vários por usuário/navegador) e edição de documentos
// ----------------------------------------------------------------------------
const DOC_DRAFTS_KEY = 'rpg_doc_drafts_v2';

function writeDocDrafts(list) {
  try { localStorage.setItem(DOC_DRAFTS_KEY, JSON.stringify(list)); return true; } catch (_) { return false; }
}

function readAllDocDrafts() {
  let list = [];
  try {
    list = JSON.parse(localStorage.getItem(DOC_DRAFTS_KEY) || '[]');
    if (!Array.isArray(list)) list = [];
  } catch (_) { list = []; }

  // Migra rascunhos do formato antigo (um por modelo).
  try {
    const legacyKeys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('rpg_doc_draft_')) legacyKeys.push(k);
    }
    if (legacyKeys.length) {
      legacyKeys.forEach(k => {
        let old = null;
        try { old = JSON.parse(localStorage.getItem(k)); } catch (_) { old = null; }
        if (old) list.push({ id: newDraftId(), owner: currentUser?.id || '', slug: k.replace('rpg_doc_draft_', ''), savedAt: new Date().toISOString(), fields: { ...old, caseId: '' } });
        localStorage.removeItem(k);
      });
      writeDocDrafts(list);
    }
  } catch (_) { /* armazenamento indisponível */ }
  return list;
}

function readDocDrafts() {
  const uid = currentUser?.id || '';
  return readAllDocDrafts().filter(d => !d.owner || d.owner === uid);
}

function newDraftId() {
  return 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function collectGeneratorFields() {
  return {
    protocol: document.getElementById('fProtocol').value,
    investigated: document.getElementById('fInvestigated').value,
    target: document.getElementById('fTarget').value,
    basis: document.getElementById('fBasis').value,
    title: document.getElementById('fTitle').value,
    body: document.getElementById('fBody').value,
    sigName: document.getElementById('fSigName').value,
    sigRole: document.getElementById('fSigRole').value,
    date: document.getElementById('fDate').value,
    caseId: document.getElementById('docCaseSelect').value
  };
}

function fillGeneratorFields(f) {
  document.getElementById('fProtocol').value = f.protocol || '';
  document.getElementById('fInvestigated').value = f.investigated || '';
  document.getElementById('fTarget').value = f.target || '';
  document.getElementById('fBasis').value = f.basis || '';
  document.getElementById('fTitle').value = f.title || '';
  document.getElementById('fBody').value = f.body || '';
  document.getElementById('fSigName').value = f.sigName || '';
  document.getElementById('fSigRole').value = f.sigRole || '';
  document.getElementById('fDate').value = f.date || '';
  renderDocPreview();
}

function ensureSelectOption(selectId, value, label) {
  const sel = document.getElementById(selectId);
  if (!Array.from(sel.options).some(o => o.value === value)) {
    const opt = document.createElement('option');
    opt.value = value;
    opt.textContent = label;
    sel.appendChild(opt);
  }
}

function setDocEditing(ref) {
  editingDoc = ref;
  const banner = document.getElementById('docEditBanner');
  const text = document.getElementById('docEditBannerText');
  const caseSel = document.getElementById('docCaseSelect');
  const saveBtn = document.getElementById('btnSaveDocToSystem');
  if (!banner) return;
  if (!ref) {
    banner.classList.add('hidden');
    caseSel.disabled = false;
    saveBtn.textContent = 'Salvar no Processo';
    return;
  }
  banner.classList.remove('hidden');
  if (ref.type === 'saved') {
    const c = caseForDoc(ref.doc);
    text.textContent = `✏️ Editando documento já vinculado ao processo ${c?.case_number || ''}. O processo não pode ser trocado.`;
    caseSel.disabled = true;
    saveBtn.textContent = 'Salvar Alterações';
  } else {
    text.textContent = '✏️ Editando rascunho salvo neste navegador (ainda sem processo).';
    caseSel.disabled = false;
    saveBtn.textContent = 'Salvar no Processo';
  }
}

function cancelDocEdit() {
  setDocEditing(null);
  loadSelectedTemplate();
  document.getElementById('docCaseSelect').value = '';
}

function saveDocDraft() {
  if (editingDoc?.type === 'saved') {
    return alert('Este documento já está vinculado a um processo. Use "Salvar Alterações" para gravar a edição.');
  }
  const slug = document.getElementById('docTemplateSelect').value || 'default';
  const fields = collectGeneratorFields();
  const list = readAllDocDrafts();
  const now = new Date().toISOString();
  let draft = editingDoc?.type === 'draft' ? list.find(x => x.id === editingDoc.id) : null;
  if (draft) {
    draft.slug = slug; draft.fields = fields; draft.savedAt = now;
  } else {
    draft = { id: newDraftId(), owner: currentUser?.id || '', slug, savedAt: now, fields };
    list.push(draft);
  }
  if (!writeDocDrafts(list)) return alert('Não foi possível salvar o rascunho (armazenamento do navegador indisponível).');
  setDocEditing({ type: 'draft', id: draft.id });
  renderDocLibrary();
  alert('Rascunho salvo neste navegador. Ele aparece na Biblioteca de Documentos, logo abaixo.');
}

function loadDraftIntoGenerator(draft) {
  const sel = document.getElementById('docTemplateSelect');
  if (allTemplates.some(t => t.slug === draft.slug)) sel.value = draft.slug;
  applyTemplateChrome(allTemplates.find(t => t.slug === sel.value));
  const caseSel = document.getElementById('docCaseSelect');
  caseSel.value = allCases.some(c => c.id === draft.fields?.caseId) ? draft.fields.caseId : '';
  fillGeneratorFields(draft.fields || {});
  setDocEditing({ type: 'draft', id: draft.id });
}

function loadDocDraft() {
  const slug = document.getElementById('docTemplateSelect').value || 'default';
  const drafts = readDocDrafts().filter(d => d.slug === slug).sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
  if (drafts.length === 0) return alert('Nenhum rascunho salvo para este modelo. Veja a Biblioteca de Documentos abaixo para os demais.');
  loadDraftIntoGenerator(drafts[0]);
}

function editDocDraft(id) {
  const draft = readDocDrafts().find(d => d.id === id);
  if (!draft) return;
  loadDraftIntoGenerator(draft);
  switchTab('docs');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function deleteDocDraft(id) {
  if (!confirm('Excluir este rascunho local? Esta ação não pode ser desfeita.')) return;
  writeDocDrafts(readAllDocDrafts().filter(d => d.id !== id));
  if (editingDoc?.type === 'draft' && editingDoc.id === id) setDocEditing(null);
  renderDocLibrary();
}

function openDraftViewer(id) {
  const draft = readDocDrafts().find(d => d.id === id);
  if (!draft) return;
  const f = draft.fields || {};
  const tpl = allTemplates.find(t => t.slug === draft.slug);
  openDocViewer({
    id: 'draft:' + draft.id,
    _draft: true,
    draftId: draft.id,
    case_id: f.caseId || null,
    template_slug: draft.slug,
    author_id: currentUser?.id,
    doc_title: f.title || tpl?.title || 'Rascunho',
    created_at: draft.savedAt,
    doc_data: {
      org: tpl?.org_name || 'DEPARTAMENTO DE JUSTIÇA', unit: tpl?.unit_name || '',
      protocol: f.protocol, investigated: f.investigated, target: f.target, basis: f.basis,
      body: f.body, sig_name: f.sigName, sig_role: f.sigRole, date: f.date
    }
  });
}

function canManageDoc(d, c) {
  if (!d || !currentUser) return false;
  if (d._draft) return true;
  if (d.template_slug === 'sentenca_final') return false; // a sentença consolidada é gerida pela conclusão do processo
  if (hasRole(...MP_ROLES)) return true;
  if (c && c.status === 'Concluída') return false;
  return d.author_id === currentUser.id || (!!c && c.prosecutor_id === currentUser.id);
}

function editFromViewer() {
  const d = viewerDocRef;
  if (!d) return;
  closeModal('docViewModal');
  if (d._draft) editDocDraft(d.draftId);
  else editSavedDoc(d.id);
}

function editSavedDoc(docId) {
  const d = activeCaseDocs.find(x => x.id === docId) || libraryDocs.find(x => x.id === docId);
  if (!d) return;
  const c = caseForDoc(d);
  if (!canManageDoc(d, c)) return alert('Você não tem permissão para editar este documento.');
  const data = d.doc_data || {};

  ensureSelectOption('docTemplateSelect', d.template_slug, `${d.doc_title} (modelo indisponível)`);
  document.getElementById('docTemplateSelect').value = d.template_slug;
  const tpl = allTemplates.find(t => t.slug === d.template_slug);
  applyTemplateChrome(tpl);
  if (!tpl) {
    document.getElementById('pOrg').textContent = data.org || '';
    document.getElementById('pUnit').textContent = data.unit || '';
  }

  ensureSelectOption('docCaseSelect', d.case_id, c ? `${c.case_number} — ${c.title}` : 'Processo vinculado');
  document.getElementById('docCaseSelect').value = d.case_id;

  fillGeneratorFields({
    protocol: data.protocol || c?.case_number || '',
    investigated: data.investigated || '',
    target: data.target || '',
    basis: data.basis || '',
    title: d.doc_title,
    body: data.body || data.judge_ruling || '',
    sigName: data.sig_name || '',
    sigRole: data.sig_role || '',
    date: data.date || ''
  });
  setDocEditing({ type: 'saved', id: d.id, doc: d });

  closeModal('docViewModal');
  closeModal('caseDetailModal');
  switchTab('docs');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function deleteSavedDoc(docId) {
  const d = activeCaseDocs.find(x => x.id === docId) || libraryDocs.find(x => x.id === docId);
  if (!d) return;
  const c = caseForDoc(d);
  if (!canManageDoc(d, c)) return alert('Você não tem permissão para excluir este documento.');
  if (!confirm(`Excluir definitivamente o documento "${d.doc_title}" do processo ${c?.case_number || ''}? Esta ação não pode ser desfeita.`)) return;

  const { data: removed, error } = await sb.from('case_documents').delete().eq('id', docId).select('id');
  if (error) return alert('Erro ao excluir documento: ' + error.message);
  if (!removed || removed.length === 0) return alert('Não foi possível excluir: sem permissão. Execute o SQL atualizado no Supabase.');

  if (editingDoc?.type === 'saved' && editingDoc.id === docId) setDocEditing(null);
  libraryDocs = libraryDocs.filter(x => x.id !== docId);
  activeCaseDocs = activeCaseDocs.filter(x => x.id !== docId);
  renderDocLibrary();
  if (activeCaseId === d.case_id && !document.getElementById('caseDetailModal').classList.contains('hidden')) {
    await openCaseDetail(activeCaseId, true);
  }
}

async function saveDocToSystem() {
  const editingSaved = editingDoc?.type === 'saved';
  const caseId = editingSaved ? editingDoc.doc.case_id : document.getElementById('docCaseSelect').value;
  if (!caseId) return alert('Selecione um processo para vincular o documento.');
  const slug = document.getElementById('docTemplateSelect').value;
  const tpl = allTemplates.find(x => x.slug === slug);
  const origData = editingSaved ? (editingDoc.doc.doc_data || {}) : {};
  const docData = {
    ...origData,
    org: tpl?.org_name || origData.org || 'DEPARTAMENTO DE JUSTIÇA',
    unit: tpl?.unit_name || origData.unit || '',
    protocol: document.getElementById('fProtocol').value,
    investigated: document.getElementById('fInvestigated').value,
    target: document.getElementById('fTarget').value,
    basis: document.getElementById('fBasis').value,
    body: document.getElementById('fBody').value,
    sig_name: document.getElementById('fSigName').value,
    sig_role: document.getElementById('fSigRole').value,
    date: document.getElementById('fDate').value
  };
  const title = document.getElementById('fTitle').value;

  if (editingSaved) {
    const { data: updated, error } = await sb.from('case_documents')
      .update({ doc_title: title, doc_data: docData, template_slug: tpl ? slug : editingDoc.doc.template_slug })
      .eq('id', editingDoc.id)
      .select()
      .single();
    if (error || !updated) return alert('Não foi possível salvar a edição: ' + (error?.message || 'sem permissão (execute o SQL atualizado no Supabase).'));
    setDocEditing(null);
    await loadDocLibrary();
    if (activeCaseId === caseId && !document.getElementById('caseDetailModal').classList.contains('hidden')) {
      await openCaseDetail(activeCaseId, true);
    }
    return alert('Documento atualizado com sucesso!');
  }

  const { error } = await sb.from('case_documents').insert({
    case_id: caseId,
    template_slug: slug,
    author_id: currentUser.id,
    doc_title: title,
    doc_data: docData
  });
  if (error) return alert('Erro ao salvar documento: ' + error.message);

  let extra = '';
  if (editingDoc?.type === 'draft') {
    writeDocDrafts(readAllDocDrafts().filter(d => d.id !== editingDoc.id));
    setDocEditing(null);
    extra = ' O rascunho local correspondente foi removido.';
  }
  await loadDocLibrary();
  alert('Documento salvo e vinculado ao processo com sucesso!' + extra);
}

// ----------------------------------------------------------------------------
// Biblioteca de documentos (vinculados a processos + rascunhos sem processo)
// ----------------------------------------------------------------------------
async function loadDocLibrary() {
  if (!currentUser) return;
  const { data } = await sb.from('case_documents').select('*').order('created_at', { ascending: false });
  libraryDocs = data || [];
  renderDocLibrary();
}

function renderDocLibrary() {
  const box = document.getElementById('docLibraryList');
  if (!box || !currentUser) return;
  const q = (document.getElementById('docLibSearch').value || '').toLowerCase();
  const filter = document.getElementById('docLibFilter').value;
  const fmt = iso => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const items = [];

  if (filter !== 'draft') {
    libraryDocs.forEach(d => {
      const c = caseForDoc(d);
      items.push({ kind: 'saved', d, c, id: d.id, title: d.doc_title, when: d.created_at, caseNum: c?.case_number || '', author: getProfileName(d.author_id) });
    });
  }
  if (filter !== 'saved') {
    readDocDrafts().forEach(dr => {
      const tpl = allTemplates.find(t => t.slug === dr.slug);
      items.push({ kind: 'draft', id: dr.id, title: dr.fields?.title || tpl?.title || 'Rascunho', when: dr.savedAt, caseNum: '', author: currentProfile?.full_name || '' });
    });
  }

  const shown = items
    .filter(it => !q || `${it.title} ${it.caseNum} ${it.author}`.toLowerCase().includes(q))
    .sort((a, b) => String(b.when).localeCompare(String(a.when)));

  box.innerHTML = shown.map(it => {
    if (it.kind === 'saved') {
      const manage = canManageDoc(it.d, it.c);
      const tag = it.d.template_slug === 'sentenca_final'
        ? '<span class="doc-tag doc-tag-final">Sentença final</span>'
        : `<span class="doc-tag doc-tag-saved">Processo ${esc(it.caseNum || '—')}</span>`;
      return `
        <div class="mini-item">
          <div class="doc-lib-main">
            <strong>📄 ${esc(it.title)}</strong> ${tag}
            <span class="muted">${esc(it.author)} · ${esc(fmt(it.when))}</span>
          </div>
          <div class="actions-row">
            <button class="btn-secondary btn-sm" type="button" onclick="openSavedDoc('${esc(it.id)}')">Visualizar</button>
            ${manage ? `<button class="btn-secondary btn-sm" type="button" onclick="editSavedDoc('${esc(it.id)}')">✏️ Editar</button>
            <button class="btn-danger btn-sm" type="button" onclick="deleteSavedDoc('${esc(it.id)}')">Excluir</button>` : ''}
          </div>
        </div>`;
    }
    return `
      <div class="mini-item">
        <div class="doc-lib-main">
          <strong>📝 ${esc(it.title)}</strong> <span class="doc-tag doc-tag-draft">Rascunho · sem processo</span>
          <span class="muted">Salvo em ${esc(fmt(it.when))} (somente neste navegador)</span>
        </div>
        <div class="actions-row">
          <button class="btn-secondary btn-sm" type="button" onclick="openDraftViewer('${esc(it.id)}')">Visualizar</button>
          <button class="btn-secondary btn-sm" type="button" onclick="editDocDraft('${esc(it.id)}')">✏️ Editar</button>
          <button class="btn-danger btn-sm" type="button" onclick="deleteDocDraft('${esc(it.id)}')">Excluir</button>
        </div>
      </div>`;
  }).join('') || '<p class="muted">Nenhum documento encontrado.</p>';
}

async function toggleTemplateRelease(id, released) {
  await sb.from('document_templates').update({ released_to_prosecutors: released }).eq('id', id);
}

async function saveTemplateBase(id) {
  const body = document.getElementById(`tpl_body_${id}`).value;
  await sb.from('document_templates').update({ body_template: body, updated_at: new Date().toISOString() }).eq('id', id);
  alert('Modelo atualizado!');
}

// Folha A4 (mm): a 1ª página usa o cabeçalho do próprio documento; nas seguintes
// reserva-se um espaço superior (cabeçalho corrente) e um rodapé (numeração).
const A4_MM = { w: 210, h: 297 };
const A4_LAYOUT_MM = { nextTop: 18, bottom: 14 };

function paperBackgroundHex(elementId) {
  return document.getElementById(elementId)?.classList.contains('paper-pdf-layout') ? '#ffffff' : '#fdfcfa';
}

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  const n = m ? parseInt(m[1], 16) : 0xffffff;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

async function capturePaperCanvas(elementId) {
  const src = document.getElementById(elementId);
  const clone = src.cloneNode(true);
  clone.style.setProperty('--doc-accent', src.style.getPropertyValue('--doc-accent') || '#1b2a4a');
  clone.style.transform = 'none';
  clone.style.position = 'fixed';
  clone.style.left = '-10000px';
  clone.style.top = '0';
  clone.style.width = '794px';
  clone.style.minHeight = '1123px';
  clone.style.margin = '0';
  clone.style.boxShadow = 'none';
  document.body.appendChild(clone);
  // Evita estourar o limite de altura de canvas dos navegadores em documentos muito longos.
  const scale = (src.offsetHeight * 2 > 30000) ? 1.4 : 2;
  try {
    return await html2canvas(clone, { scale, backgroundColor: paperBackgroundHex(elementId), useCORS: true, width: 794 });
  } finally {
    document.body.removeChild(clone);
  }
}

// Divide a captura em folhas A4. A quebra sempre ocorre numa linha em branco
// (entre linhas de texto), nunca no meio de uma linha.
function sliceCanvasIntoA4Pages(canvas, bgHex, headerLabel) {
  const W = canvas.width;
  const H = canvas.height;
  const pxPerMm = W / A4_MM.w;
  const pageH = Math.round(A4_MM.h * pxPerMm);
  const nextTop = Math.round(A4_LAYOUT_MM.nextTop * pxPerMm);
  const bottom = Math.round(A4_LAYOUT_MM.bottom * pxPerMm);

  const data = canvas.getContext('2d').getImageData(0, 0, W, H).data;
  const [br, bg, bb] = hexToRgb(bgHex);
  const inset = Math.round(W * 0.03); // ignora a borda lateral do papel
  const tolerance = 30;
  const isBlankRow = y => {
    if (y < 0 || y >= H) return true;
    const base = y * W * 4;
    for (let x = inset; x < W - inset; x++) {
      const i = base + x * 4;
      if (Math.abs(data[i] - br) + Math.abs(data[i + 1] - bg) + Math.abs(data[i + 2] - bb) > tolerance) return false;
    }
    return true;
  };

  const ranges = [];
  let y = 0;
  while (y < H) {
    const first = ranges.length === 0;
    const top = first ? 0 : nextTop;
    const avail = pageH - top - bottom;
    let end = Math.min(H, y + avail);
    if (end < H) {
      const minEnd = y + Math.floor(avail * 0.55);
      for (let r = end; r > minEnd; r--) {
        if (isBlankRow(r)) { end = r; break; }
      }
    }
    ranges.push({ y0: y, y1: end, top });
    y = end;
    while (y < H && isBlankRow(y)) y++; // descarta o vazio no início da próxima folha
  }

  const total = ranges.length;
  const fontPx = Math.round(pxPerMm * 3.1);
  return ranges.map((rg, idx) => {
    const pc = document.createElement('canvas');
    pc.width = W;
    pc.height = pageH;
    const ctx = pc.getContext('2d');
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, W, pageH);
    ctx.drawImage(canvas, 0, rg.y0, W, rg.y1 - rg.y0, 0, rg.top, W, rg.y1 - rg.y0);

    ctx.fillStyle = '#6b7280';
    ctx.font = `${fontPx}px Inter, Arial, sans-serif`;
    ctx.textBaseline = 'middle';
    const sideMargin = Math.round(14 * pxPerMm);
    if (idx > 0) {
      const hy = Math.round(nextTop * 0.5);
      ctx.textAlign = 'left';
      ctx.fillText(headerLabel, sideMargin, hy);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = Math.max(1, Math.round(pxPerMm * 0.2));
      ctx.beginPath();
      ctx.moveTo(sideMargin, nextTop - Math.round(3 * pxPerMm));
      ctx.lineTo(W - sideMargin, nextTop - Math.round(3 * pxPerMm));
      ctx.stroke();
    }
    if (total > 1) {
      ctx.textAlign = 'center';
      ctx.fillText(`Página ${idx + 1} de ${total}`, W / 2, pageH - Math.round(bottom * 0.45));
    }
    return pc;
  });
}

async function renderPaperPages(elementId) {
  const src = document.getElementById(elementId);
  const org = src.querySelector('.paper-org')?.textContent.trim() || '';
  const title = src.querySelector('.paper-title')?.textContent.trim() || '';
  let label = [org, title].filter(Boolean).join(' — ');
  if (label.length > 95) label = label.slice(0, 92) + '...';
  const canvas = await capturePaperCanvas(elementId);
  return sliceCanvasIntoA4Pages(canvas, paperBackgroundHex(elementId), label);
}

async function exportPaperJPG(elementId) {
  const pages = await renderPaperPages(elementId);
  const stamp = Date.now();
  pages.forEach((pc, i) => {
    setTimeout(() => {
      const link = document.createElement('a');
      link.download = pages.length === 1 ? `documento_${stamp}.jpg` : `documento_${stamp}_pagina_${i + 1}.jpg`;
      link.href = pc.toDataURL('image/jpeg', 0.95);
      link.click();
    }, i * 450);
  });
}

async function exportPaperPDF(elementId) {
  const { jsPDF } = window.jspdf;
  const pages = await renderPaperPages(elementId);
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  pages.forEach((pc, i) => {
    if (i > 0) pdf.addPage();
    pdf.addImage(pc.toDataURL('image/jpeg', 0.93), 'JPEG', 0, 0, A4_MM.w, A4_MM.h);
  });
  pdf.save(`documento_${Date.now()}.pdf`);
}

// ============================================================================
// AUDITORIA / LOGS (CORREGEDORIA / MP / DONA)
// ============================================================================
async function loadAuditLogs() {
  const { data } = await sb.from('audit_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(120);
  allAuditLogs = data || [];
  renderAuditLogs();
}

function renderAuditLogs() {
  const q = (document.getElementById('auditFilter')?.value || '').toLowerCase();
  const tbl = document.getElementById('auditTableFilter')?.value || '';
  const listEl = document.getElementById('auditList');
  if (!listEl) return;

  const filtered = allAuditLogs.filter(log =>
    (!tbl || log.table_name === tbl) &&
    (`${log.summary} ${log.actor_name || ''} ${log.table_name} ${log.action}`.toLowerCase().includes(q))
  );

  if (filtered.length === 0) {
    listEl.innerHTML = '<p class="muted">Nenhum registro de auditoria encontrado.</p>';
    return;
  }

  listEl.innerHTML = filtered.map(log => `
    <div class="mini-item" style="align-items:flex-start;">
      <div style="flex:1;min-width:200px;">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:3px;">
          <span class="audit-badge audit-${esc(log.action)}">${esc(log.action)}</span>
          <strong style="font-size:12px;">${esc(log.table_name)}</strong>
          <span class="muted">por ${esc(log.actor_name || 'Sistema')}</span>
        </div>
        <div>${esc(log.summary)}</div>
      </div>
      <span class="muted" style="white-space:nowrap;">${esc(new Date(log.created_at).toLocaleString('pt-BR'))}</span>
    </div>
  `).join('');
}

// ============================================================================
// ADMINISTRAÇÃO & WHITELIST (EXCLUSIVO DONA)
// ============================================================================
async function loadAdminPanel() {
  const { data: wl } = await sb.from('whitelist').select('*').order('created_at', { ascending: false });
  document.getElementById('whitelistTable').innerHTML = (wl || []).map(w => `
    <div class="mini-item">
      <div>
        <strong>${esc(w.full_name)}</strong> <code class="badge-code">${esc(w.badge_number)}</code><br/>
        <span class="muted">Cargos: ${esc(w.allowed_roles.join(', '))} · ${w.is_used ? '✅ Usado' : '⏳ Disponível'}</span>
      </div>
      <button class="btn-danger btn-sm" type="button" onclick="removeWhitelist('${esc(w.id)}')">Remover</button>
    </div>
  `).join('') || '<p class="muted">Nenhum registro na whitelist.</p>';

  document.getElementById('usersTable').innerHTML = allProfiles.map(u => `
    <div class="mini-item" style="flex-direction:column;align-items:stretch;">
      <div><strong>${esc(u.full_name)}</strong> (${esc(u.badge_number)})</div>
      <div class="actions-row">
        <input type="text" id="roles_${esc(u.id)}" value="${esc(u.roles.join(', '))}" style="flex:1;min-width:160px;" />
        <button class="btn-primary btn-sm" type="button" onclick="updateUserRoles('${esc(u.id)}')">Salvar Cargos</button>
      </div>
    </div>
  `).join('');
}

async function addWhitelist(e) {
  e.preventDefault();
  const roles = Array.from(document.querySelectorAll('#wlRolesChecks input:checked')).map(c => c.value);
  if (roles.length === 0) return alert('Selecione pelo menos um cargo.');

  const btn = document.getElementById('btnAddWhitelist');
  const notice = document.getElementById('wlBadgeNotice');
  btn.disabled = true;
  try {
    let badge = '';
    let lastError = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      badge = await generateBadgeNumber(roles);
      const { error } = await sb.from('whitelist').insert({
        full_name: document.getElementById('wlName').value.trim(),
        badge_number: badge,
        division: document.getElementById('wlDivision').value.trim(),
        allowed_roles: roles
      });
      lastError = error;
      if (!error) break;
      if (!/duplicate|unique/i.test(error.message)) break;
    }
    if (lastError) return alert('Erro: ' + lastError.message);

    document.getElementById('whitelistForm').reset();
    document.getElementById('wlBadge').value = '';
    notice.innerHTML = `Matrícula gerada: <strong>${esc(badge)}</strong> — informe este código ao usuário para o cadastro.`;
    notice.classList.remove('hidden');
    try { await navigator.clipboard.writeText(badge); notice.innerHTML += ' (copiada)'; } catch (_) { /* sem permissão de área de transferência */ }
    await loadAdminPanel();
  } finally {
    btn.disabled = false;
  }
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
// NOTIFICAÇÕES CENTRALIZADAS E UTILITÁRIOS DE UI
// ============================================================================
async function sendNotification(userId, caseId, title, message) {
  if (!userId || userId === currentUser?.id) return;
  await sb.from('notifications').insert({ user_id: userId, case_id: caseId, title, message });
}

async function loadNotifications() {
  const { data } = await sb.from('notifications')
    .select('*').eq('user_id', currentUser.id)
    .order('created_at', { ascending: false }).limit(30);

  const items = data || [];
  const unread = items.filter(n => !n.is_read).length;
  const countEl = document.getElementById('notifCount');
  countEl.textContent = unread;
  countEl.classList.toggle('hidden', unread === 0);

  document.getElementById('notifTotalLabel').textContent = unread > 0 ? `(${unread} não lida${unread > 1 ? 's' : ''})` : '(tudo em dia)';
  document.getElementById('notifList').innerHTML = items.map(n => `
    <div class="notif-item ${n.is_read ? '' : 'unread'}" onclick="openNotif('${esc(n.id)}', '${esc(n.case_id || '')}')">
      <strong>${esc(n.title)}</strong>
      <div>${esc(n.message)}</div>
      <span class="notif-time">${esc(new Date(n.created_at).toLocaleString('pt-BR'))}</span>
    </div>
  `).join('') || '<div class="notif-empty">Nenhuma notificação por enquanto.</div>';
}

function openNotifModal() {
  document.getElementById('notifOverlay').classList.remove('hidden');
  syncBodyScrollLock();
}

function closeNotifModal() {
  document.getElementById('notifOverlay').classList.add('hidden');
  syncBodyScrollLock();
}

function onNotifOverlayClick(e) {
  if (e.target.id === 'notifOverlay') closeNotifModal();
}

async function openNotif(id, caseId) {
  await sb.from('notifications').update({ is_read: true }).eq('id', id);
  closeNotifModal();
  if (caseId) openCaseDetail(caseId);
}

async function markAllRead() {
  await sb.from('notifications').update({ is_read: true }).eq('user_id', currentUser.id);
  loadNotifications();
}

function setupTabs() {
  document.querySelectorAll('#mainNav .tab-btn').forEach(btn => {
    btn.onclick = () => switchTab(btn.dataset.tab);
  });
}

function switchTab(tab) {
  document.querySelectorAll('#mainNav .tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.add('hidden'));
  document.getElementById(`tab-${tab}`).classList.remove('hidden');
  if (tab === 'docs') { updatePaperScales(); loadDocLibrary(); }
  if (tab === 'audit' && hasRole(...MP_ROLES)) loadAuditLogs();
  if (tab === 'design' && hasRole('admin')) fillDesignForm();
}

function toggleAuthMode(mode) {
  document.getElementById('loginForm').classList.toggle('hidden', mode !== 'login');
  document.getElementById('registerForm').classList.toggle('hidden', mode !== 'register');
  document.getElementById('btnShowLogin').classList.toggle('active', mode === 'login');
  document.getElementById('btnShowRegister').classList.toggle('active', mode === 'register');
}

function openModal(id) {
  document.getElementById(id).classList.remove('hidden');
  syncBodyScrollLock();
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
  syncBodyScrollLock();
}

function onModalBackdropClick(e, id) {
  if (e.target.id === id) closeModal(id);
}


// ============================================================================
// RELÓGIO EM TEMPO REAL — HORÁRIO DE BRASÍLIA
// ============================================================================
let clockTimer = null;

function startBrasiliaClock() {
  const timeEl = document.getElementById('clockTime');
  const dateEl = document.getElementById('clockDate');
  if (!timeEl) return;
  const tz = 'America/Sao_Paulo';
  const timeFmt = new Intl.DateTimeFormat('pt-BR', { timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  const dateFmt = new Intl.DateTimeFormat('pt-BR', { timeZone: tz, weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
  const tick = () => {
    const now = new Date();
    timeEl.textContent = timeFmt.format(now);
    if (dateEl) dateEl.textContent = dateFmt.format(now);
  };
  tick();
  if (clockTimer) clearInterval(clockTimer);
  clockTimer = setInterval(tick, 1000);
}

// ============================================================================
// EDIÇÃO DE INVESTIGAÇÕES
// ============================================================================
function canEditCaseData(c) {
  if (!c || !currentUser) return false;
  if (hasRole(...MP_ROLES)) return true;
  if (c.status === 'Concluída') return false;
  return c.prosecutor_id === currentUser.id || c.created_by === currentUser.id;
}

async function openEditCase(caseId) {
  const { data: c, error } = await sb.from('cases').select('*').eq('id', caseId).single();
  if (error || !c) return alert('Não foi possível carregar a investigação para edição.');
  if (!canEditCaseData(c)) return alert('Você não tem permissão para editar esta investigação.');

  document.getElementById('ecId').value = c.id;
  document.getElementById('ecHeading').textContent = `Editar Investigação — ${c.case_number}`;
  document.getElementById('ecNumber').value = c.case_number || '';
  document.getElementById('ecDivision').value = c.division || 'CID';
  document.getElementById('ecTitle').value = c.title || '';
  document.getElementById('ecInvolved').value = c.involved_parties || '';
  document.getElementById('ecDate').value = c.incident_date ? String(c.incident_date).slice(0, 10) : '';
  document.getElementById('ecDesc').value = c.description || '';
  openModal('editCaseModal');
}

async function saveCaseEdit(e) {
  e.preventDefault();
  const btn = document.getElementById('btnSaveCaseEdit');
  const caseId = document.getElementById('ecId').value;
  btn.disabled = true;
  btn.textContent = 'Salvando...';
  try {
    const payload = {
      case_number: document.getElementById('ecNumber').value.trim(),
      division: document.getElementById('ecDivision').value,
      title: document.getElementById('ecTitle').value.trim(),
      involved_parties: document.getElementById('ecInvolved').value.trim(),
      incident_date: document.getElementById('ecDate').value || null,
      description: document.getElementById('ecDesc').value.trim(),
      updated_at: new Date().toISOString()
    };
    const { data: updated, error } = await sb.from('cases').update(payload).eq('id', caseId).select().single();
    if (error || !updated) {
      return alert('Não foi possível salvar a edição: ' + (error?.message || 'sem permissão (execute o SQL atualizado no Supabase).'));
    }

    // Mantém a sentença consolidada (snapshot) em sincronia quando o processo já está concluído.
    if (updated.status === 'Concluída' && hasRole(...MP_ROLES)) {
      const { data: docs } = await sb.from('case_documents').select('id, doc_data').eq('case_id', caseId).eq('template_slug', 'sentenca_final');
      for (const d of (docs || [])) {
        await sb.from('case_documents').update({
          doc_data: { ...(d.doc_data || {}), protocol: updated.case_number, investigated: updated.involved_parties || '', description: updated.description || '' }
        }).eq('id', d.id);
      }
    }

    const recipients = new Set([updated.created_by]);
    if (updated.prosecutor_id) recipients.add(updated.prosecutor_id);
    for (const uid of recipients) {
      await sendNotification(uid, caseId, 'Investigação Editada', `${currentProfile.full_name} editou os dados do caso ${updated.case_number}.`);
    }

    closeModal('editCaseModal');
    await Promise.all([loadCases(), loadPublicCases()]);
    if (activeCaseId === caseId && !document.getElementById('caseDetailModal').classList.contains('hidden')) {
      await openCaseDetail(caseId, true);
    }
  } finally {
    btn.disabled = false;
    btn.textContent = 'Salvar Alterações';
  }
}

// ============================================================================
// MATRÍCULA AUTOMÁTICA (WHITELIST)
// ============================================================================
const ROLE_BADGE_PREFIX = {
  admin: 'ADM', pgr: 'PGR', pge: 'PGE', corregedoria: 'COR', promotor: 'PRM',
  fbi_cid: 'FBI-CID', fbi_hrt: 'FBI-HRT', fbi_med: 'FBI-MED', advogado: 'ADV', defensoria: 'DEF'
};

function brasiliaYear() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric' }).format(new Date());
}

async function generateBadgeNumber(roles) {
  const first = (roles || [])[0];
  const prefix = ROLE_BADGE_PREFIX[first] || 'MAT';
  const year = brasiliaYear();
  const base = `${prefix}-${year}-`;
  let max = 0;
  try {
    const [{ data: wl }, { data: pf }] = await Promise.all([
      sb.from('whitelist').select('badge_number'),
      sb.from('profiles').select('badge_number')
    ]);
    [...(wl || []), ...(pf || [])].forEach(r => {
      const b = String(r.badge_number || '');
      if (b.startsWith(base)) {
        const n = parseInt(b.slice(base.length), 10);
        if (Number.isFinite(n) && n > max) max = n;
      }
    });
  } catch (_) {
    max = Number(String(Date.now()).slice(-4));
  }
  return `${base}${String(max + 1).padStart(4, '0')}`;
}

function setupWhitelistBadgeAuto() {
  const box = document.getElementById('wlRolesChecks');
  if (!box) return;
  box.addEventListener('change', async () => {
    const roles = Array.from(box.querySelectorAll('input:checked')).map(c => c.value);
    const field = document.getElementById('wlBadge');
    field.value = roles.length ? await generateBadgeNumber(roles) : '';
  });
}

// ============================================================================
// DESIGN DO SITE (LOGO / BRASÃO / CORES) — EXCLUSIVO ADMIN SUPREMA
// ============================================================================
const SITE_SETTINGS_CACHE_KEY = 'rpg_site_settings_v1';
const DEFAULT_SITE_SETTINGS = {
  site_title: 'DEPARTAMENTO DE JUSTIÇA & MINISTÉRIO PÚBLICO',
  site_subtitle: 'Portal Integrado de Investigações, Autos e Transparência',
  logo_emoji: '⚖️',
  logo_url: null,
  logo_path: null,
  logo_height: 40,
  color_accent: '#1b2a4a',
  color_accent_light: '#2b3f6b',
  color_gold: '#c8a252',
  color_bg: '#eef1f5',
  show_logo_docs: true
};

let currentSiteSettings = { ...DEFAULT_SITE_SETTINGS };   // o que está sendo exibido (inclui prévia)
let savedSiteSettings = { ...DEFAULT_SITE_SETTINGS };     // último estado gravado no banco
let pendingLogoFile = null;
let pendingLogoPreviewUrl = null;
let pendingLogoRemove = false;

function safeColor(value, fallback) {
  return /^#[0-9a-fA-F]{6}$/.test(String(value || '')) ? value : fallback;
}

function paperLogoHtml() {
  const s = currentSiteSettings;
  if (!s.logo_url || !s.show_logo_docs) return '';
  return `<img class="paper-logo" src="${esc(s.logo_url)}" alt="" crossorigin="anonymous" />`;
}

function applySiteSettings(raw, persist = false) {
  const s = { ...DEFAULT_SITE_SETTINGS, ...Object.fromEntries(Object.entries(raw || {}).filter(([, v]) => v !== null && v !== undefined)) };
  if (raw && raw.logo_url === null) s.logo_url = null;
  s.color_accent = safeColor(s.color_accent, DEFAULT_SITE_SETTINGS.color_accent);
  s.color_accent_light = safeColor(s.color_accent_light, DEFAULT_SITE_SETTINGS.color_accent_light);
  s.color_gold = safeColor(s.color_gold, DEFAULT_SITE_SETTINGS.color_gold);
  s.color_bg = safeColor(s.color_bg, DEFAULT_SITE_SETTINGS.color_bg);
  s.logo_height = Math.min(96, Math.max(24, Number(s.logo_height) || 40));
  currentSiteSettings = s;

  const root = document.documentElement.style;
  root.setProperty('--accent', s.color_accent);
  root.setProperty('--accent-light', s.color_accent_light);
  root.setProperty('--gold', s.color_gold);
  root.setProperty('--bg', s.color_bg);

  document.getElementById('brandTitle').textContent = s.site_title;
  document.getElementById('brandSub').textContent = s.site_subtitle || '';
  document.title = s.site_title;

  const logo = document.getElementById('brandLogo');
  const crest = document.getElementById('brandCrest');
  if (s.logo_url) {
    logo.src = s.logo_url;
    logo.style.height = `${s.logo_height}px`;
    logo.classList.remove('hidden');
    crest.classList.add('hidden');
  } else {
    logo.classList.add('hidden');
    logo.removeAttribute('src');
    crest.textContent = s.logo_emoji || '';
    crest.classList.toggle('hidden', !s.logo_emoji);
  }

  const fav = document.getElementById('siteFavicon');
  if (fav) {
    fav.href = s.logo_url
      ? s.logo_url
      : 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y=".9em" font-size="90">${s.logo_emoji || '⚖️'}</text></svg>`);
  }

  const pLogo = document.getElementById('pLogo');
  if (pLogo) {
    if (s.logo_url && s.show_logo_docs) {
      pLogo.src = s.logo_url;
      pLogo.style.height = `${Math.min(s.logo_height, 64)}px`;
      pLogo.classList.remove('hidden');
    } else {
      pLogo.classList.add('hidden');
      pLogo.removeAttribute('src');
    }
  }

  if (persist) {
    savedSiteSettings = s;
    try { localStorage.setItem(SITE_SETTINGS_CACHE_KEY, JSON.stringify(s)); } catch (_) { /* armazenamento indisponível */ }
  }
}

function applyCachedSiteSettings() {
  try {
    const raw = localStorage.getItem(SITE_SETTINGS_CACHE_KEY);
    if (raw) applySiteSettings(JSON.parse(raw), true);
  } catch (_) { /* cache inválido: ignora */ }
}

async function loadSiteSettings() {
  try {
    const { data, error } = await sb.from('site_settings').select('*').eq('id', 1).maybeSingle();
    if (error || !data) return;
    applySiteSettings(data, true);
    if (!document.getElementById('tab-design').classList.contains('hidden')) fillDesignForm();
  } catch (_) { /* tabela ainda não criada: mantém o padrão */ }
}

function fillDesignForm() {
  const s = savedSiteSettings;
  pendingLogoFile = null;
  pendingLogoRemove = false;
  if (pendingLogoPreviewUrl) { URL.revokeObjectURL(pendingLogoPreviewUrl); pendingLogoPreviewUrl = null; }
  applySiteSettings(s, false);
  document.getElementById('dsLogoFile').value = '';
  document.getElementById('dsTitle').value = s.site_title || '';
  document.getElementById('dsSubtitle').value = s.site_subtitle || '';
  document.getElementById('dsEmoji').value = s.logo_emoji || '';
  document.getElementById('dsLogoHeight').value = s.logo_height;
  document.getElementById('dsLogoHeightLabel').textContent = s.logo_height;
  document.getElementById('dsAccent').value = s.color_accent;
  document.getElementById('dsAccentLight').value = s.color_accent_light;
  document.getElementById('dsGold').value = s.color_gold;
  document.getElementById('dsBg').value = s.color_bg;
  document.getElementById('dsShowLogoDocs').checked = !!s.show_logo_docs;
  document.getElementById('dsLogoStatus').textContent = s.logo_url ? 'Logo atual em uso.' : 'Nenhum logo enviado (usando o ícone).';
}

function readDesignForm() {
  let logoUrl = savedSiteSettings.logo_url;
  if (pendingLogoRemove) logoUrl = null;
  if (pendingLogoPreviewUrl) logoUrl = pendingLogoPreviewUrl;
  return {
    site_title: document.getElementById('dsTitle').value.trim() || DEFAULT_SITE_SETTINGS.site_title,
    site_subtitle: document.getElementById('dsSubtitle').value.trim(),
    logo_emoji: document.getElementById('dsEmoji').value.trim(),
    logo_url: logoUrl,
    logo_height: Number(document.getElementById('dsLogoHeight').value),
    color_accent: document.getElementById('dsAccent').value,
    color_accent_light: document.getElementById('dsAccentLight').value,
    color_gold: document.getElementById('dsGold').value,
    color_bg: document.getElementById('dsBg').value,
    show_logo_docs: document.getElementById('dsShowLogoDocs').checked
  };
}

function onDesignInput() {
  document.getElementById('dsLogoHeightLabel').textContent = document.getElementById('dsLogoHeight').value;
  applySiteSettings(readDesignForm(), false); // prévia ao vivo, sem gravar
}

function onDesignLogoSelected(input) {
  const file = input.files && input.files[0];
  if (!file) return;
  const okType = /^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type) || /\.(png|jpe?g|webp|svg)$/i.test(file.name);
  if (!okType) { input.value = ''; return alert('Formato não suportado. Use PNG, JPG, WEBP ou SVG.'); }
  if (file.size > 2 * 1024 * 1024) { input.value = ''; return alert('O arquivo excede 2 MB.'); }
  if (pendingLogoPreviewUrl) URL.revokeObjectURL(pendingLogoPreviewUrl);
  pendingLogoFile = file;
  pendingLogoRemove = false;
  pendingLogoPreviewUrl = URL.createObjectURL(file);
  document.getElementById('dsLogoStatus').textContent = `Novo logo selecionado: ${file.name} (clique em Salvar Design).`;
  onDesignInput();
}

function removeDesignLogo() {
  if (pendingLogoPreviewUrl) { URL.revokeObjectURL(pendingLogoPreviewUrl); pendingLogoPreviewUrl = null; }
  pendingLogoFile = null;
  pendingLogoRemove = true;
  document.getElementById('dsLogoFile').value = '';
  document.getElementById('dsLogoStatus').textContent = 'Logo será removido ao salvar.';
  onDesignInput();
}

async function saveSiteDesign() {
  if (!hasRole('admin')) return alert('Apenas a Admin Suprema pode alterar o design do site.');
  const btn = document.getElementById('btnSaveDesign');
  btn.disabled = true;
  btn.textContent = 'Salvando...';
  try {
    const form = readDesignForm();
    const oldPath = savedSiteSettings.logo_path || null;
    let logoUrl = pendingLogoRemove ? null : savedSiteSettings.logo_url;
    let logoPath = pendingLogoRemove ? null : oldPath;

    if (pendingLogoFile) {
      const ext = (pendingLogoFile.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '');
      const path = `logo_${Date.now()}.${ext}`;
      const { error: upErr } = await sb.storage.from('site-assets').upload(path, pendingLogoFile, { upsert: false, contentType: pendingLogoFile.type || undefined });
      if (upErr) return alert('Erro ao enviar o logo (o SQL atualizado foi executado?): ' + upErr.message);
      logoUrl = sb.storage.from('site-assets').getPublicUrl(path).data.publicUrl;
      logoPath = path;
    }

    const payload = {
      id: 1,
      site_title: form.site_title,
      site_subtitle: form.site_subtitle,
      logo_emoji: form.logo_emoji,
      logo_url: logoUrl,
      logo_path: logoPath,
      logo_height: form.logo_height,
      color_accent: form.color_accent,
      color_accent_light: form.color_accent_light,
      color_gold: form.color_gold,
      color_bg: form.color_bg,
      show_logo_docs: form.show_logo_docs,
      updated_at: new Date().toISOString(),
      updated_by: currentUser.id
    };
    const { error } = await sb.from('site_settings').upsert(payload);
    if (error) return alert('Erro ao salvar o design: ' + error.message);

    if (oldPath && oldPath !== logoPath) await sb.storage.from('site-assets').remove([oldPath]);

    pendingLogoFile = null;
    pendingLogoRemove = false;
    if (pendingLogoPreviewUrl) { URL.revokeObjectURL(pendingLogoPreviewUrl); pendingLogoPreviewUrl = null; }
    applySiteSettings({ ...payload }, true);
    fillDesignForm();
    alert('Design do site salvo e publicado para todos os usuários!');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Salvar Design';
  }
}

async function resetSiteDesign() {
  if (!confirm('Restaurar o design padrão (cores, textos e remover o logo)? Isso será salvo para todos.')) return;
  pendingLogoRemove = true;
  pendingLogoFile = null;
  if (pendingLogoPreviewUrl) { URL.revokeObjectURL(pendingLogoPreviewUrl); pendingLogoPreviewUrl = null; }
  applySiteSettings({ ...DEFAULT_SITE_SETTINGS, logo_url: null }, false);
  const oldPath = (await sb.from('site_settings').select('logo_path').eq('id', 1).maybeSingle()).data?.logo_path || null;
  const payload = { id: 1, ...DEFAULT_SITE_SETTINGS, logo_url: null, logo_path: null, updated_at: new Date().toISOString(), updated_by: currentUser.id };
  const { error } = await sb.from('site_settings').upsert(payload);
  if (error) return alert('Erro ao restaurar o padrão: ' + error.message);
  if (oldPath) await sb.storage.from('site-assets').remove([oldPath]);
  pendingLogoRemove = false;
  applySiteSettings(payload, true);
  fillDesignForm();
  alert('Design padrão restaurado.');
}
