// ============================================================================
// CONFIGURAÇÃO DO SUPABASE
// ============================================================================
const SUPABASE_URL = 'https://zonddgihutotxjkcaoox.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_qvck_-0rRcZe_9RXiINEkQ_n6BtvlK-';
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const ALL_ROLES = [
  { id: 'admin', label: 'Dona / Admin Suprema' },
  { id: 'ministro', label: 'Ministro - Juiz Relator (STF)' },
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
  stf: 'STF — Despachos e Decisões Ministeriais',
  denuncia_fl: 'Denúncia Criminal (Modelo FL / PDF)',
  pgr: 'PGR (MPU / STF)',
  pge: 'PGE (Estado)',
  corregedoria: 'Corregedoria'
};

const VOTE_LABELS = {
  acompanha_relator: 'Acompanha o Relator',
  parcialmente_procedente: 'Parcialmente Procedente',
  divergente_absolvicao: 'Divergente — Absolvição',
  divergente_pena_maior: 'Divergente — Pena Maior'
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
let activeCaseVotes = [];
let libraryDocs = [];      // todos os documentos vinculados visíveis ao usuário
let editingDoc = null;     // { type: 'saved'|'draft', id, doc? } — documento em edição no gerador
let viewerDocRef = null;   // documento aberto no visualizador
let activeCaseAttachments = [];
let activeImageItems = [];
let activeLightboxIndex = 0;

// Estado dos novos módulos (STF, Rodízio, Votação, Fórum, Seguidores, Chat)
let rotationMinisters = [];
let rotationHistory = [];
let votingSettings = { min_quorum: 3, majority_type: 'simples', tie_breaker: 'relator' };
let ministerDiscussions = [];
let activeDiscussionId = null;
let pendingMdImageFile = null;

let forumPosts = [];
let forumLikes = [];
let forumReplies = [];
let userFollows = [];

let privateConversations = [];
let privateMembers = [];
let activeConversationId = null;
let activeConversationMessages = [];
let pendingChatImageFile = null;
let allProfilePhotos = [];
let pendingAvatarFile = null;
let pendingAvatarPreviewUrl = null;
let pendingAvatarRemove = false;

// Fila acumulativa e ilimitada de anexos da Nova Investigação
let pendingCaseFiles = [];
let pendingFileSeq = 0;
let isUploadingInDetail = false;
let detailUploadText = '';
let detailUploadPercent = 0;

let previewWidth = 390;
let previewHeight = 844;
let realtimeChannel = null;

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
  return ALL_ROLES.find(r => r.id === roleId)?.label || String(roleId || '').toUpperCase();
}

function getProfile(id) {
  return allProfiles.find(p => p.id === id) || null;
}

function getProfileName(id) {
  return allProfiles.find(p => p.id === id)?.full_name || 'Usuário';
}

function hasRole(...roles) {
  if (!currentProfile || !Array.isArray(currentProfile.roles)) return false;
  return roles.some(r => currentProfile.roles.includes(r));
}

// Advogado / Defensoria sem nenhum outro cargo: acesso somente leitura aos autos, sempre.
function isViewOnlyDefense() {
  return hasRole('advogado', 'defensoria')
    && !hasRole('admin', ...MP_ROLES, 'promotor', 'ministro', 'fbi_cid', 'fbi_hrt', 'fbi_med');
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
    document.body.classList.contains('side-nav-open') ||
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
  document.querySelectorAll('.minister-only').forEach(el => el.classList.toggle('hidden', !hasRole('ministro', 'admin')));

  document.getElementById('btnNewCase').classList.toggle(
    'hidden',
    !hasRole(...MP_ROLES, 'fbi_cid', 'fbi_hrt', 'fbi_med')
  );
  document.getElementById('navDocs').classList.toggle(
    'hidden',
    !hasRole(...MP_ROLES, 'promotor', 'ministro')
  );

  requestAnimationFrame(evaluateAdaptiveNav);
}

// ============================================================================
// NAVEGAÇÃO ADAPTATIVA (HORIZONTAL -> LATERAL QUANDO FALTA ESPAÇO)
// ============================================================================
let navResizeTimer = null;
function setupAdaptiveNav() {
  evaluateAdaptiveNav();
  window.addEventListener('resize', () => {
    clearTimeout(navResizeTimer);
    navResizeTimer = setTimeout(evaluateAdaptiveNav, 120);
  });
}

function evaluateAdaptiveNav() {
  const nav = document.getElementById('mainNav');
  if (!nav) return;
  if (document.body.classList.contains('side-nav-open')) return;

  if (window.innerWidth <= 820) {
    document.body.classList.add('side-nav-mode');
    return;
  }

  const wrapper = document.getElementById('navWrapper');
  if (wrapper) wrapper.style.transition = 'none';

  document.body.classList.remove('side-nav-mode', 'side-nav-open');
  const visibleButtons = Array.from(nav.querySelectorAll('.tab-btn:not(.hidden)'));
  const totalWidth = visibleButtons.reduce((sum, btn) => sum + btn.offsetWidth + 8, 0);
  const availWidth = nav.clientWidth || (window.innerWidth - 40);

  if (totalWidth > availWidth + 4) {
    document.body.classList.add('side-nav-mode');
  } else {
    document.getElementById('navBackdrop')?.classList.add('hidden');
  }

  requestAnimationFrame(() => {
    if (wrapper) wrapper.style.transition = '';
  });
}
  // Mede o espaço horizontal real necessário pelas abas visíveis
  const wasSide = document.body.classList.contains('side-nav-mode');
  if (wasSide) document.body.classList.remove('side-nav-mode', 'side-nav-open');

  const visibleButtons = Array.from(nav.querySelectorAll('.tab-btn:not(.hidden)'));
  const totalWidth = visibleButtons.reduce((sum, btn) => sum + btn.offsetWidth + 8, 0);
  const availWidth = nav.clientWidth || (window.innerWidth - 40);

  if (totalWidth > availWidth + 4) {
    document.body.classList.add('side-nav-mode');
  } else {
    document.body.classList.remove('side-nav-mode', 'side-nav-open');
    document.getElementById('navBackdrop')?.classList.add('hidden');
  }
}

function toggleSideNav() {
  const open = document.body.classList.toggle('side-nav-open');
  document.getElementById('navBackdrop')?.classList.toggle('hidden', !open);
  syncBodyScrollLock();
}

function closeSideNav() {
  document.body.classList.remove('side-nav-open');
  document.getElementById('navBackdrop')?.classList.add('hidden');
  syncBodyScrollLock();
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
  setupAdaptiveNav();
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
  if (document.body.classList.contains('side-nav-open')) return closeSideNav();
  if (!document.getElementById('notifOverlay').classList.contains('hidden')) return closeNotifModal();
  if (!document.getElementById('mobilePreviewOverlay').classList.contains('hidden')) return closeMobilePreview();
  for (const id of [
    'messageAuditModal', 'userProfileModal', 'ministerDiscussionModal', 'ministerModal',
    'docViewModal', 'sentenceModal', 'editCaseModal', 'caseDetailModal', 'newCaseModal', 'authModal'
  ]) {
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

  const tasks = [
    loadProfiles(),
    loadCases(),
    loadTemplates(),
    loadNotifications(),
    loadDocLibrary(),
    loadRotationPanel(),
    loadForumAll(),
    loadPrivateConversations(),
    loadProfilePhotos()
  ];
  if (hasRole('ministro', 'admin')) tasks.push(loadMinistersArea());
  if (hasRole(...MP_ROLES)) tasks.push(loadAuditLogs());
  if (hasRole('admin')) tasks.push(loadAdminPanel());
  await Promise.all(tasks);
  loadMyProfileForm();
  evaluateAdaptiveNav();
}

function onUserLoggedOut() {
  loadedUserId = null;
  currentUser = null;
  currentProfile = null;
  activeCaseId = null;
  activeCaseData = null;
  activeCaseAttachments = [];
  activeConversationId = null;
  libraryDocs = [];
  setDocEditing(null);
  allAuditLogs = [];
  document.getElementById('btnOpenAuth').classList.remove('hidden');
  document.getElementById('btnLogout').classList.add('hidden');
  document.getElementById('userBadge').classList.add('hidden');
  document.querySelectorAll('.auth-only, .mp-only, .admin-only, .minister-only').forEach(el => el.classList.add('hidden'));
  closeNotifModal();
  closeSideNav();
  switchTab('public');
  evaluateAdaptiveNav();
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
// REALTIME (ATUALIZAÇÃO INSTANTÂNEA COM RECONEXÃO AUTOMÁTICA)
// ============================================================================
function setupRealtime() {
  if (realtimeChannel) {
    try { sb.removeChannel(realtimeChannel); } catch (_) { /* ignore */ }
  }

  realtimeChannel = sb.channel('rpg-realtime')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'cases' }, () => {
      loadPublicCases();
      if (currentUser) {
        loadCases();
        if (hasRole('ministro', 'admin')) loadMinistersArea();
      }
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
    .on('postgres_changes', { event: '*', schema: 'public', table: 'ministers_rotation' }, () => {
      if (currentUser) loadRotationPanel();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'rapporteur_distributions' }, () => {
      if (currentUser) loadRotationPanel();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'case_votes' }, () => {
      if (currentUser && hasRole('ministro', 'admin')) loadMinistersArea();
      if (activeCaseId && !document.getElementById('caseDetailModal').classList.contains('hidden')) {
        openCaseDetail(activeCaseId, true);
      }
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'voting_settings' }, () => {
      if (currentUser) loadRotationPanel();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'minister_discussions' }, () => {
      if (currentUser && hasRole('ministro', 'admin')) loadMinisterDiscussions();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'minister_discussion_messages' }, () => {
      if (activeDiscussionId && !document.getElementById('ministerDiscussionModal').classList.contains('hidden')) {
        loadMinisterDiscussionMessages(activeDiscussionId);
      }
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'forum_posts' }, () => {
      if (currentUser) loadForumPosts();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'forum_likes' }, () => {
      if (currentUser) loadForumPosts();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'forum_replies' }, () => {
      if (currentUser) loadForumPosts();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'user_follows' }, () => {
      if (currentUser) loadFollows();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'profile_photos' }, () => {
      if (currentUser) loadProfilePhotos();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'private_conversations' }, () => {
      if (currentUser) loadPrivateConversations();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'private_conversation_members' }, () => {
      if (currentUser) loadPrivateConversations();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'private_messages' }, payload => {
      if (!currentUser) return;
      if (activeConversationId && payload.new?.conversation_id === activeConversationId) {
        loadConversationMessages(activeConversationId);
      } else {
        loadPrivateConversations();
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
        loadMyProfileForm();
        loadCases();
        loadTemplates();
        if (hasRole('ministro', 'admin')) loadMinistersArea();
        if (hasRole(...MP_ROLES)) loadAuditLogs();
        if (hasRole('admin')) loadAdminPanel();
      } else if (hasRole('admin')) {
        loadAdminPanel();
      }
      renderPeopleDirectory();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'site_settings' }, () => {
      loadSiteSettings();
    })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'audit_logs' }, () => {
      if (currentUser && hasRole(...MP_ROLES)) loadAuditLogs();
    })
    .subscribe(status => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        setTimeout(() => setupRealtime(), 4000);
      }
    });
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
// TRANSPARÊNCIA PÚBLICA (SEM LOGIN — BUSCA SEGURA APENAS EM CONCLUÍDOS)
// ============================================================================
async function loadPublicCases() {
  const q = (document.getElementById('publicSearchCase')?.value || '').trim().toLowerCase();
  const div = document.getElementById('publicFilterDivision')?.value || '';

  let query = sb.from('cases')
    .select('*')
    .eq('status', 'Concluída')
    .order('concluded_at', { ascending: false });

  if (div) query = query.eq('division', div);
  const { data } = await query;

  const filtered = (data || []).filter(c => {
    if (!q) return true;
    const hay = `${c.case_number} ${c.title} ${c.involved_parties || ''} ${c.defendant_name || ''} ${c.rapporteur_name || ''} ${c.description || ''} ${c.judge_ruling || ''}`.toLowerCase();
    return hay.includes(q);
  });

  const grid = document.getElementById('publicCasesGrid');
  if (filtered.length === 0) {
    grid.innerHTML = '<p class="muted">Nenhum processo concluído publicado encontrado.</p>';
    return;
  }
  grid.innerHTML = filtered.map(c => {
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
        <p class="muted">Envolvidos: ${esc(c.defendant_name || c.involved_parties || 'Não informado')}</p>
        <p style="font-size:12.5px;margin:2px 0;"><strong>Relator que deferiu:</strong> ${esc(c.rapporteur_name || 'Não informado (registro anterior)')}</p>
        <p style="font-size:12.5px;margin:2px 0;"><strong>Sentença requerida:</strong> ${esc(reqSnippet)}</p>
        <p style="font-size:12.5px;margin:2px 0 6px;"><strong>Pena / Despacho:</strong> ${esc(rulSnippet)}</p>
        <button class="btn-primary" type="button" onclick="openPublicSentence('${esc(c.id)}')">Ver Sentença Final (PDF/JPG)</button>
      </div>
    `;
  }).join('');
}

async function openPublicSentence(caseId) {
  const { data: c } = await sb.from('cases').select('*').eq('id', caseId).eq('status', 'Concluída').single();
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
      <div><strong>ENVOLVIDOS / DENUNCIADO:</strong> ${esc(c.defendant_name || c.involved_parties || 'N/A')}</div>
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
// INVESTIGAÇÕES & PROCESSOS + BUSCA AVANÇADA
// ============================================================================
async function loadProfiles() {
  const { data } = await sb.from('profiles').select('*').order('full_name');
  allProfiles = data || [];
  populateChatInviteSelect();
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
  const q = (document.getElementById('searchCase')?.value || '').trim().toLowerCase();
  const st = document.getElementById('filterStatus')?.value || '';
  const div = document.getElementById('filterDivision')?.value || '';

  const filtered = allCases.filter(c => {
    if (st && c.status !== st) return false;
    if (div && c.division !== div) return false;
    if (!q) return true;
    const prosName = c.prosecutor_id ? getProfileName(c.prosecutor_id) : '';
    const creatorName = c.created_by ? getProfileName(c.created_by) : '';
    const hay = [
      c.case_number, c.title, c.division, c.status, c.involved_parties,
      c.defendant_name, c.rapporteur_name, c.rapporteur_badge,
      prosName, creatorName, c.description, c.penalty_request_summary
    ].filter(Boolean).join(' ').toLowerCase();
    return hay.includes(q);
  });

  const grid = document.getElementById('casesGrid');
  if (filtered.length === 0) {
    grid.innerHTML = '<p class="muted">Nenhuma investigação encontrada para o seu perfil e filtros selecionados.</p>';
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
      ${c.defendant_name ? `<p class="muted"><strong>Denunciado:</strong> ${esc(c.defendant_name)}</p>` : ''}
      ${c.rapporteur_name ? `<p class="muted"><strong>Ministro Relator:</strong> ${esc(c.rapporteur_name)} ${c.rapporteur_badge ? `(${esc(c.rapporteur_badge)})` : ''}</p>` : ''}
      ${c.voting_status === 'aberta' ? '<span class="doc-tag doc-tag-saved">🗳️ Votação Aberta no STF</span>' : ''}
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
  if (dbErr) return { ok: false, error: dbErr.message };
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

  const [{ data: atts }, { data: comments }, { data: defense }, { data: docs }, { data: votes }] = await Promise.all([
    sb.from('case_attachments').select('*').eq('case_id', caseId).order('sort_order', { ascending: true }).order('created_at', { ascending: true }),
    sb.from('case_comments').select('*').eq('case_id', caseId).order('created_at'),
    sb.from('case_defense').select('*').eq('case_id', caseId),
    sb.from('case_documents').select('*').eq('case_id', caseId).order('created_at', { ascending: false }),
    sb.from('case_votes').select('*').eq('case_id', caseId).order('created_at', { ascending: true })
  ]);
  activeCaseDocs = docs || [];
  activeCaseAttachments = atts || [];
  activeCaseVotes = votes || [];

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
  const isMinister = hasRole('ministro');
  const isRapporteur = isMinister && c.rapporteur_user_id === currentUser.id;
  const isProsecutor = c.prosecutor_id === currentUser.id || hasRole('promotor');
  const isDefense = hasRole('advogado', 'defensoria') && !isMP && !isProsecutor && !isMinister;
  const viewOnly = isViewOnlyDefense();
  const canEditCase = canEditCaseData(c);
  const canReorder = !viewOnly && (isMP || (c.status !== 'Concluída' && (c.created_by === currentUser.id || c.prosecutor_id === currentUser.id)));
  const missingConclusionFields = c.status === 'Concluída' && (!c.requested_sentence?.trim() || !c.rapporteur_name?.trim() || !c.judge_ruling?.trim());

  const prosecutors = allProfiles.filter(p => p.roles.includes('promotor'));
  const defenseUsers = allProfiles.filter(p => p.roles.some(r => ['advogado', 'defensoria'].includes(r)));
  const myVote = activeCaseVotes.find(v => v.minister_user_id === currentUser.id);
  const tally = computeVoteTally(activeCaseVotes, c.rapporteur_user_id);

  document.getElementById('cdTitle').textContent = `${c.case_number} — ${c.title}`;
  document.getElementById('caseDetailBody').innerHTML = `
    <div class="case-top">
      <span class="status-badge status-${statusSlug(c.status)}">${esc(c.status)}</span>
      <span class="muted">Divisão: ${esc(c.division)} | Criado por: ${esc(getProfileName(c.created_by))} | Promotor: ${c.prosecutor_id ? esc(getProfileName(c.prosecutor_id)) : 'Não designado'}</span>
    </div>
    ${c.rapporteur_name ? `
      <div class="readonly-note" style="background:#fffbeb;border-color:#fcd34d;color:#92400e;">
        ⚖️ <strong>Ministro Relator (STF):</strong> ${esc(c.rapporteur_name)} ${c.rapporteur_badge ? `(${esc(c.rapporteur_badge)})` : ''}
        ${c.initial_dispatch_at ? ` · Despacho inicial em ${esc(new Date(c.initial_dispatch_at).toLocaleString('pt-BR'))}` : ' · Aguardando despacho inicial'}
      </div>
    ` : ''}
    ${viewOnly ? '<div class="readonly-note">🔒 Acesso somente leitura: você pode visualizar os autos, mas não pode editar, anexar ou comentar.</div>' : ''}
    ${canEditCase ? `<div class="actions-row" style="margin-top:10px;"><button class="btn-secondary" type="button" onclick="openEditCase('${esc(c.id)}')">✏️ Editar Dados da Investigação</button></div>` : ''}
    <p style="white-space:pre-wrap;margin:12px 0;font-size:13.5px;text-align:justify;text-align-last:left;">${esc(c.description)}</p>

    ${c.defendant_name || c.penalty_request_summary ? `
      <div class="detail-section">
        <strong>Denúncia Formal do Ministério Público</strong>
        <p style="margin:6px 0 4px;"><strong>Denunciado:</strong> ${esc(c.defendant_name || 'N/A')}</p>
        <p style="margin:4px 0;"><strong>Resumo do Requerimento de Pena:</strong> ${esc(c.penalty_request_summary || 'N/A')}</p>
        ${c.indictment_filed_at ? `<span class="muted">Protocolada em ${esc(new Date(c.indictment_filed_at).toLocaleString('pt-BR'))}</span>` : ''}
      </div>
    ` : ''}

    ${(isMP || isProsecutor) && c.status !== 'Concluída' ? `
      <div class="detail-section" style="border-color:#c8a252;background:#fffdf7;">
        <strong>Apresentação Formal de Denúncia &amp; Distribuição Automática de Ministro Relator</strong>
        <p class="muted" style="margin-bottom:8px;">
          ${c.rapporteur_minister_id
            ? 'Relator já distribuído para este processo. Alterações posteriores na denúncia não geram nova distribuição.'
            : 'Fluxo obrigatório: vincule o documento formal de denúncia (Gerador de Documentos), informe o denunciado e o resumo do requerimento de pena para acionar o rodízio automático do STF.'}
        </p>
        <div class="form-stack">
          <div class="row-2">
            <div class="field">
              <label for="cdDefendantName">Nome do Denunciado <span class="req-star">*</span></label>
              <input type="text" id="cdDefendantName" value="${esc(c.defendant_name || c.involved_parties || '')}" placeholder="Nome completo da pessoa denunciada" />
            </div>
            <div class="field">
              <label for="cdIndictmentDoc">Documento Formal de Denúncia (salvo nos autos) <span class="req-star">*</span></label>
              <select id="cdIndictmentDoc">
                <option value="">-- Selecione o documento de denúncia --</option>
                ${activeCaseDocs.map(d => `<option value="${esc(d.id)}" ${c.indictment_doc_id === d.id ? 'selected' : ''}>${esc(d.doc_title)}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="field">
            <label for="cdPenaltySummary">Resumo do Requerimento de Pena (Pretensão Punitiva) <span class="req-star">*</span></label>
            <textarea id="cdPenaltySummary" rows="2" placeholder="Descreva a pena requerida ao juízo...">${esc(c.penalty_request_summary || '')}</textarea>
          </div>
          <div class="actions-row">
            <button class="btn-secondary btn-sm" type="button" onclick="openGeneratorForCase('${esc(c.id)}', 'apresentacao_denuncia')">📄 Redigir Denúncia no Gerador</button>
            <button class="btn-primary btn-sm" type="button" onclick="submitFormalIndictment('${esc(c.id)}')">
              ${c.rapporteur_minister_id ? 'Atualizar Dados da Denúncia' : 'Protocolar Denúncia e Distribuir Ministro Relator'}
            </button>
          </div>
        </div>
      </div>
    ` : ''}

    ${(isMinister || isAdmin) && c.rapporteur_minister_id ? `
      <div class="detail-section voting-box">
        <strong>Atuação Ministerial &amp; Votação do STF</strong>
        <div class="actions-row" style="margin-top:8px;">
          ${(isRapporteur || isAdmin) ? `
            <button class="btn-primary btn-sm" type="button" onclick="openGeneratorForCase('${esc(c.id)}', 'stf_despacho_inicial')">📄 Elaborar Despacho Inicial</button>
            <button class="btn-secondary btn-sm" type="button" onclick="openGeneratorForCase('${esc(c.id)}', 'stf_pena_deferida')">⚖️ Registrar Pena Deferida</button>
          ` : ''}
          ${(isRapporteur || isAdmin) && c.initial_dispatch_at && c.voting_status === 'nao_iniciada' && c.status !== 'Concluída' ? `
            <button class="btn-primary btn-sm" type="button" onclick="openCaseVoting('${esc(c.id)}')">🗳️ Abrir Votação da Pena</button>
          ` : ''}
          ${(isRapporteur || isAdmin) && c.voting_status === 'aberta' ? `
            <button class="btn-danger btn-sm" type="button" onclick="closeCaseVoting('${esc(c.id)}')">Encerrar Votação e Consolidar Resultado</button>
          ` : ''}
        </div>

        <div class="vote-summary-bar">
          <span class="vote-pill">Status: ${esc(c.voting_status.replace('_', ' ').toUpperCase())}</span>
          <span class="vote-pill">Votos: ${activeCaseVotes.length} / Quórum: ${votingSettings.min_quorum}</span>
          ${c.voting_result ? `<span class="vote-pill" style="border-color:#166534;color:#166534;">Resultado: ${esc(c.voting_result)}</span>` : ''}
        </div>

        ${activeCaseVotes.length > 0 ? `
          <div class="mini-list" style="margin-bottom:10px;">
            ${activeCaseVotes.map(v => `
              <div class="mini-item">
                <div>
                  <strong>${esc(getProfileName(v.minister_user_id))}</strong> — ${esc(VOTE_LABELS[v.vote_choice] || v.vote_choice)}
                  ${v.vote_notes ? `<div class="muted">${esc(v.vote_notes)}</div>` : ''}
                </div>
                <span class="muted">${esc(new Date(v.created_at).toLocaleString('pt-BR'))}</span>
              </div>
            `).join('')}
          </div>
          <div class="muted" style="font-size:12px;">Prévia da apuração: ${esc(tally.summary)}</div>
        ` : '<p class="muted">Nenhum voto registrado ainda.</p>'}

        ${isMinister && c.voting_status === 'aberta' && !myVote ? `
          <div class="form-stack" style="margin-top:10px;border-top:1px solid #bfdbfe;padding-top:10px;">
            <div class="row-2">
              <div class="field">
                <label for="cdVoteChoice">Registrar Meu Voto (Ministro)</label>
                <select id="cdVoteChoice">
                  <option value="acompanha_relator">Acompanha o Relator</option>
                  <option value="parcialmente_procedente">Parcialmente Procedente</option>
                  <option value="divergente_absolvicao">Divergente — Absolvição</option>
                  <option value="divergente_pena_maior">Divergente — Pena Maior</option>
                </select>
              </div>
              <div class="field">
                <label for="cdVoteNotes">Fundamentação Resumida (opcional)</label>
                <input type="text" id="cdVoteNotes" placeholder="Observações do voto..." />
              </div>
            </div>
            <div>
              <button class="btn-primary btn-sm" type="button" onclick="castMinisterVote('${esc(c.id)}')">Confirmar Voto</button>
            </div>
          </div>
        ` : (isMinister && c.voting_status === 'nao_iniciada' && !isRapporteur ? '<p class="muted" style="margin-top:6px;">A atuação dos demais ministros será liberada após o relator registrar o despacho inicial e abrir a votação.</p>' : '')}
      </div>
    ` : ''}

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
      ${!viewOnly && (c.status !== 'Concluída' || isMP) ? `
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
            <span>📄 ${esc(d.doc_title)} ${d.version > 1 ? `<span class="badge-code">v${d.version}</span>` : ''}</span>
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
      ${!viewOnly && (c.status !== 'Concluída' || isMP) ? `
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

    ${(isMP || isProsecutor || isRapporteur) && c.status !== 'Concluída' ? `
      <div class="detail-section conclusion-box" id="conclusionSection">
        <strong>Concluir / Julgar Processo (Publicação Automática na Aba Pública)</strong>
        <p class="muted" style="margin-bottom:10px;">Os campos abaixo são preenchidos automaticamente a partir da denúncia e do despacho do Ministro Relator.</p>
        <div class="form-stack">
          <div class="field">
            <label for="cdRequestedSentence">Descrição da Sentença Requerida <span class="req-star">*</span></label>
            <textarea id="cdRequestedSentence" rows="3" required placeholder="Descreva a sentença / pena requerida pela acusação ou promotoria...">${esc(c.requested_sentence || c.penalty_request_summary || '')}</textarea>
          </div>
          <div class="field">
            <label for="cdRapporteurName">Relator que deferiu <span class="req-star">*</span></label>
            <input type="text" id="cdRapporteurName" required value="${esc(c.rapporteur_name || '')}" placeholder="Nome completo do relator/juiz que deferiu a sentença" />
          </div>
          <div class="field">
            <label for="cdJudgeRuling">Despacho do Juiz / Pena Deferida <span class="req-star">*</span></label>
            <textarea id="cdJudgeRuling" rows="3" required placeholder="Preenchido automaticamente pelo Gerador de Documentos do Ministro Relator...">${esc(c.judge_ruling || '')}</textarea>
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

// ============================================================================
// GATILHO DE DENÚNCIA FORMAL E DISTRIBUIÇÃO AUTOMÁTICA DE RELATOR
// ============================================================================
async function submitFormalIndictment(caseId) {
  const defendant = (document.getElementById('cdDefendantName')?.value || '').trim();
  const docId = document.getElementById('cdIndictmentDoc')?.value || '';
  const summary = (document.getElementById('cdPenaltySummary')?.value || '').trim();

  if (!defendant || !docId || !summary) {
    return alert('Preencha o Nome do Denunciado, selecione o Documento Formal de Denúncia salvo nos autos e informe o Resumo do Requerimento de Pena.');
  }

  const { data, error } = await sb.rpc('distribute_rapporteur_for_case', {
    p_case_id: caseId,
    p_indictment_doc_id: docId,
    p_defendant_name: defendant,
    p_penalty_summary: summary
  });

  if (error) return alert('Erro ao protocolar denúncia / distribuir relator: ' + error.message);

  if (data?.already_distributed) {
    alert(`Denúncia atualizada! O relator permanece: ${data.minister_name} (${data.minister_badge}).`);
  } else {
    alert(`Denúncia formal protocolada! Ministro Relator sorteado automaticamente pelo rodízio: ${data.minister_name} (${data.minister_badge}).`);
  }

  await Promise.all([loadCases(), loadRotationPanel(), openCaseDetail(caseId, false)]);
}

function openGeneratorForCase(caseId, preferredSlug) {
  closeModal('caseDetailModal');
  switchTab('docs');
  const tplSel = document.getElementById('docTemplateSelect');
  if (preferredSlug && Array.from(tplSel.options).some(o => o.value === preferredSlug)) {
    tplSel.value = preferredSlug;
    loadSelectedTemplate();
  }
  const caseSel = document.getElementById('docCaseSelect');
  if (caseId && Array.from(caseSel.options).some(o => o.value === caseId)) {
    caseSel.value = caseId;
    onSelectDocCase();
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ============================================================================
// SISTEMA DE VOTAÇÃO DOS MINISTROS
// ============================================================================
function computeVoteTally(votes, rapporteurUserId) {
  const counts = {};
  (votes || []).forEach(v => {
    counts[v.vote_choice] = (counts[v.vote_choice] || 0) + 1;
  });
  const total = (votes || []).length;
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  if (total === 0) return { reachedQuorum: false, winner: null, summary: 'Sem votos.' };

  const reachedQuorum = total >= Number(votingSettings.min_quorum || 1);
  let winner = entries[0][0];
  if (entries.length > 1 && entries[0][1] === entries[1][1]) {
    if (votingSettings.tie_breaker === 'in_dubio_pro_reo') {
      winner = 'divergente_absolvicao';
    } else {
      const rapVote = votes.find(v => v.minister_user_id === rapporteurUserId);
      winner = rapVote ? rapVote.vote_choice : entries[0][0];
    }
  }
  const summary = `${VOTE_LABELS[winner] || winner} (${entries[0][1]}/${total} votos${reachedQuorum ? ' · Quórum atingido' : ' · Abaixo do quórum'})`;
  return { reachedQuorum, winner, summary };
}

async function openCaseVoting(caseId) {
  const c = allCases.find(x => x.id === caseId) || activeCaseData;
  if (!c?.initial_dispatch_at) {
    return alert('Registre primeiro o Despacho Inicial do Relator pelo Gerador de Documentos antes de abrir a votação.');
  }
  const { error } = await sb.from('cases').update({
    voting_status: 'aberta',
    voting_opened_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  }).eq('id', caseId);
  if (error) return alert('Erro ao abrir votação: ' + error.message);

  const ministers = allProfiles.filter(p => p.roles.includes('ministro'));
  for (const m of ministers) {
    await sendNotification(m.id, caseId, 'Votação Aberta no STF', `A votação da pena foi aberta para o processo ${c.case_number}.`);
  }
  await Promise.all([loadCases(), openCaseDetail(caseId, true)]);
}

async function castMinisterVote(caseId) {
  const choice = document.getElementById('cdVoteChoice')?.value;
  const notes = (document.getElementById('cdVoteNotes')?.value || '').trim();
  const { error } = await sb.from('case_votes').insert({
    case_id: caseId,
    minister_user_id: currentUser.id,
    vote_choice: choice,
    vote_notes: notes || null
  });
  if (error) {
    return alert(error.message.includes('duplicate') ? 'Você já registrou seu voto nesta votação.' : 'Erro ao votar: ' + error.message);
  }
  alert('Voto registrado com sucesso!');
  await openCaseDetail(caseId, true);
}

async function closeCaseVoting(caseId) {
  const c = allCases.find(x => x.id === caseId) || activeCaseData;
  const tally = computeVoteTally(activeCaseVotes, c?.rapporteur_user_id);
  if (!tally.reachedQuorum && !confirm(`O quórum mínimo (${votingSettings.min_quorum}) ainda não foi atingido. Deseja encerrar mesmo assim?`)) {
    return;
  }
  const { error } = await sb.from('cases').update({
    voting_status: 'encerrada',
    voting_closed_at: new Date().toISOString(),
    voting_result: tally.summary,
    updated_at: new Date().toISOString()
  }).eq('id', caseId);
  if (error) return alert('Erro ao encerrar votação: ' + error.message);
  alert(`Votação encerrada! Resultado consolidado: ${tally.summary}`);
  await Promise.all([loadCases(), openCaseDetail(caseId, true)]);
}

// ============================================================================
// RODÍZIO DE MINISTROS (ABA E PAINEL ADMINISTRATIVO)
// ============================================================================
async function loadRotationPanel() {
  const [{ data: mins }, { data: hist }, { data: vs }] = await Promise.all([
    sb.from('ministers_rotation').select('*').order('rapporteur_count', { ascending: true }).order('queue_order', { ascending: true }),
    sb.from('rapporteur_distributions').select('*').order('distributed_at', { ascending: false }).limit(60),
    sb.from('voting_settings').select('*').eq('id', 1).maybeSingle()
  ]);

  rotationMinisters = mins || [];
  rotationHistory = hist || [];
  if (vs) {
    votingSettings = vs;
    const qEl = document.getElementById('vsMinQuorum');
    const mEl = document.getElementById('vsMajorityType');
    const tEl = document.getElementById('vsTieBreaker');
    if (qEl) qEl.value = vs.min_quorum;
    if (mEl) mEl.value = vs.majority_type;
    if (tEl) tEl.value = vs.tie_breaker;
  }

  renderRotationPanel();
}

function renderRotationPanel() {
  const activeQueue = rotationMinisters.filter(m => m.is_active);
  const nextMin = activeQueue[0] || null;

  const banner = document.getElementById('nextMinisterBanner');
  if (banner) {
    banner.innerHTML = nextMin
      ? `<div>
           <span class="muted" style="text-transform:uppercase;font-size:11px;font-weight:700;">Próximo Ministro na Fila de Distribuição</span>
           <div style="font-size:17px;font-weight:700;color:var(--accent);margin-top:2px;">⚖️ ${esc(nextMin.full_name)} <code class="badge-code">${esc(nextMin.badge_number)}</code></div>
         </div>
         <span class="doc-tag doc-tag-saved">Relatorias anteriores: ${nextMin.rapporteur_count}</span>`
      : '<span class="muted">Nenhum ministro ativo cadastrado no rodízio. O Admin Supremo pode adicionar ministros acima.</span>';
  }

  const queueEl = document.getElementById('rotationQueueList');
  const isAdmin = hasRole('admin');
  if (queueEl) {
    queueEl.innerHTML = rotationMinisters.map((m, idx) => `
      <div class="mini-item">
        <div>
          <strong>#${idx + 1} — ${esc(m.full_name)}</strong> <code class="badge-code">${esc(m.badge_number)}</code>
          ${!m.is_active ? '<span class="doc-tag doc-tag-draft">Inativo</span>' : (nextMin?.id === m.id ? '<span class="doc-tag doc-tag-final">Próximo</span>' : '')}
          <div class="muted">Relatorias: <strong>${m.rapporteur_count}</strong> · Ordem: ${m.queue_order} ${m.user_id ? `· Vinculado a ${esc(getProfileName(m.user_id))}` : '· Sem usuário cadastrado'}</div>
        </div>
        ${isAdmin ? `
          <div class="actions-row">
            <button class="btn-secondary btn-sm" type="button" title="Diminuir contagem" onclick="adjustMinisterCount('${esc(m.id)}', -1)">-1</button>
            <button class="btn-secondary btn-sm" type="button" title="Aumentar contagem" onclick="adjustMinisterCount('${esc(m.id)}', 1)">+1</button>
            <button class="btn-secondary btn-sm" type="button" onclick="openMinisterModal('${esc(m.id)}')">✏️ Editar</button>
            <button class="btn-danger btn-sm" type="button" onclick="deleteMinisterRotation('${esc(m.id)}')">Remover</button>
          </div>
        ` : ''}
      </div>
    `).join('') || '<p class="muted">Nenhum ministro cadastrado no rodízio.</p>';
  }

  const histEl = document.getElementById('rotationHistoryList');
  if (histEl) {
    histEl.innerHTML = rotationHistory.map(h => {
      const c = allCases.find(x => x.id === h.case_id);
      return `
        <div class="mini-item">
          <div>
            <strong>${esc(h.minister_name)}</strong> <code class="badge-code">${esc(h.minister_badge)}</code>
            <div class="muted">Processo: ${esc(c ? `${c.case_number} — ${c.title}` : h.case_id)}</div>
          </div>
          <span class="muted">${esc(new Date(h.distributed_at).toLocaleString('pt-BR'))}</span>
        </div>
      `;
    }).join('') || '<p class="muted">Nenhuma distribuição realizada até o momento.</p>';
  }
}

function openMinisterModal(id = null) {
  if (!hasRole('admin')) return;
  const userSel = document.getElementById('mrUserSelect');
  const ministerUsers = allProfiles.filter(p => p.roles.includes('ministro'));
  userSel.innerHTML = '<option value="">-- Sem usuário cadastrado --</option>' +
    ministerUsers.map(u => `<option value="${esc(u.id)}">${esc(u.full_name)} (${esc(u.badge_number)})</option>`).join('');

  if (id) {
    const m = rotationMinisters.find(x => x.id === id);
    if (!m) return;
    document.getElementById('ministerModalTitle').textContent = 'Editar Ministro no Rodízio';
    document.getElementById('mrId').value = m.id;
    document.getElementById('mrName').value = m.full_name;
    document.getElementById('mrBadge').value = m.badge_number;
    userSel.value = m.user_id || '';
    document.getElementById('mrCount').value = m.rapporteur_count;
    document.getElementById('mrOrder').value = m.queue_order;
    document.getElementById('mrActive').checked = !!m.is_active;
  } else {
    document.getElementById('ministerModalTitle').textContent = 'Adicionar Ministro ao Rodízio';
    document.getElementById('ministerForm').reset();
    document.getElementById('mrId').value = '';
    document.getElementById('mrBadge').value = `MIN-${brasiliaYear()}-${String(rotationMinisters.length + 1).padStart(4, '0')}`;
    document.getElementById('mrOrder').value = rotationMinisters.length + 1;
    document.getElementById('mrActive').checked = true;
  }
  openModal('ministerModal');
}

async function saveMinisterRotation(e) {
  e.preventDefault();
  if (!hasRole('admin')) return;
  const id = document.getElementById('mrId').value;
  const badge = document.getElementById('mrBadge').value.trim().toUpperCase();
  if (!/^MIN-\d{4}-\d{4}$/.test(badge)) {
    return alert('A matrícula ministerial deve seguir obrigatoriamente o padrão MIN-AAAA-NNNN (ex: MIN-2026-0001).');
  }
  const payload = {
    full_name: document.getElementById('mrName').value.trim(),
    badge_number: badge,
    user_id: document.getElementById('mrUserSelect').value || null,
    rapporteur_count: Math.max(0, Number(document.getElementById('mrCount').value || 0)),
    queue_order: Math.max(0, Number(document.getElementById('mrOrder').value || 0)),
    is_active: document.getElementById('mrActive').checked,
    updated_at: new Date().toISOString()
  };

  const res = id
    ? await sb.from('ministers_rotation').update(payload).eq('id', id)
    : await sb.from('ministers_rotation').insert(payload);

  if (res.error) return alert('Erro ao salvar ministro: ' + res.error.message);
  closeModal('ministerModal');
  await loadRotationPanel();
}

async function adjustMinisterCount(id, delta) {
  if (!hasRole('admin')) return;
  const m = rotationMinisters.find(x => x.id === id);
  if (!m) return;
  const nextCount = Math.max(0, Number(m.rapporteur_count || 0) + delta);
  const { error } = await sb.from('ministers_rotation').update({ rapporteur_count: nextCount, updated_at: new Date().toISOString() }).eq('id', id);
  if (error) return alert('Erro ao ajustar contagem: ' + error.message);
  await loadRotationPanel();
}

async function deleteMinisterRotation(id) {
  if (!hasRole('admin') || !confirm('Remover este ministro do rodízio?')) return;
  const { error } = await sb.from('ministers_rotation').delete().eq('id', id);
  if (error) return alert('Erro ao remover ministro (pode haver histórico vinculado; desative-o em Editar): ' + error.message);
  await loadRotationPanel();
}

async function saveVotingSettings() {
  if (!hasRole('admin')) return;
  const payload = {
    id: 1,
    min_quorum: Math.max(1, Number(document.getElementById('vsMinQuorum').value || 3)),
    majority_type: document.getElementById('vsMajorityType').value,
    tie_breaker: document.getElementById('vsTieBreaker').value,
    updated_at: new Date().toISOString()
  };
  const { error } = await sb.from('voting_settings').upsert(payload);
  if (error) return alert('Erro ao salvar regras: ' + error.message);
  votingSettings = payload;
  alert('Regras de votação do STF salvas!');
}

// ============================================================================
// ÁREA RESTRITA DOS MINISTROS & DISCUSSÕES PRIVADAS ENTRE MINISTROS
// ============================================================================
async function loadMinistersArea() {
  if (!currentUser || !hasRole('ministro', 'admin')) return;
  const myCases = allCases.filter(c => c.rapporteur_user_id === currentUser.id);
  const votingCases = allCases.filter(c => c.voting_status === 'aberta');

  const cardHtml = c => `
    <div class="card case-card">
      <div class="case-top">
        <span class="case-num">${esc(c.case_number)} · ${esc(c.division)}</span>
        <span class="status-badge status-${statusSlug(c.status)}">${esc(c.status)}</span>
      </div>
      <strong>${esc(c.title)}</strong>
      <p class="muted">Relator: ${esc(c.rapporteur_name || 'Não distribuído')}</p>
      <p class="muted">Votação: <strong>${esc(c.voting_status.replace('_', ' ').toUpperCase())}</strong></p>
      <div class="actions-row" style="margin-top:auto;">
        <button class="btn-primary btn-sm" type="button" onclick="openCaseDetail('${esc(c.id)}')">Abrir Autos</button>
        ${c.rapporteur_user_id === currentUser.id ? `<button class="btn-secondary btn-sm" type="button" onclick="openGeneratorForCase('${esc(c.id)}', 'stf_despacho_inicial')">Despachar</button>` : ''}
      </div>
    </div>
  `;

  const myGrid = document.getElementById('ministerMyCasesGrid');
  const allGrid = document.getElementById('ministerAllCasesGrid');
  const voteGrid = document.getElementById('ministerVotingGrid');
  if (myGrid) myGrid.innerHTML = myCases.map(cardHtml).join('') || '<p class="muted">Nenhum processo atribuído à sua relatoria no momento.</p>';
  if (allGrid) allGrid.innerHTML = allCases.map(cardHtml).join('') || '<p class="muted">Nenhum processo disponível.</p>';
  if (voteGrid) voteGrid.innerHTML = votingCases.map(cardHtml).join('') || '<p class="muted">Nenhuma votação aberta no momento.</p>';

  const mdSel = document.getElementById('mdCaseSelect');
  if (mdSel) {
    const eligible = hasRole('admin') ? allCases : myCases;
    mdSel.innerHTML = '<option value="">-- Selecione um processo --</option>' +
      eligible.map(c => `<option value="${esc(c.id)}">${esc(c.case_number)} — ${esc(c.title)}</option>`).join('');
  }
  await loadMinisterDiscussions();
}

function switchMinisterSubtab(sub) {
  document.querySelectorAll('#ministersSubtabs .subtab-btn').forEach(b => b.classList.toggle('active', b.dataset.subtab === sub));
  document.querySelectorAll('.minister-subpanel').forEach(p => p.classList.add('hidden'));
  document.getElementById(`ministerSub-${sub}`)?.classList.remove('hidden');
}

async function loadMinisterDiscussions() {
  if (!hasRole('ministro', 'admin')) return;
  const { data } = await sb.from('minister_discussions').select('*').order('created_at', { ascending: false });
  ministerDiscussions = data || [];
  const box = document.getElementById('ministerDiscussionsList');
  if (!box) return;
  box.innerHTML = ministerDiscussions.map(d => {
    const c = allCases.find(x => x.id === d.case_id);
    return `
      <div class="mini-item">
        <div>
          <strong>🔒 ${esc(d.title)}</strong>
          <div class="muted">Processo: ${esc(c ? c.case_number : d.case_id)} · Iniciada por ${esc(getProfileName(d.started_by))} · ${esc(new Date(d.created_at).toLocaleString('pt-BR'))}</div>
        </div>
        <button class="btn-primary btn-sm" type="button" onclick="openMinisterDiscussion('${esc(d.id)}')">Entrar na Discussão</button>
      </div>
    `;
  }).join('') || '<p class="muted">Nenhuma discussão privada entre ministros aberta.</p>';
}

async function createMinisterDiscussion() {
  const caseId = document.getElementById('mdCaseSelect').value;
  const title = document.getElementById('mdTitleInput').value.trim();
  if (!caseId || !title) return alert('Selecione o processo e informe o título da discussão.');
  const { error } = await sb.from('minister_discussions').insert({
    case_id: caseId,
    started_by: currentUser.id,
    title
  });
  if (error) return alert('Erro ao abrir discussão: ' + error.message);
  document.getElementById('mdTitleInput').value = '';
  await loadMinisterDiscussions();
}

async function openMinisterDiscussion(discId) {
  activeDiscussionId = discId;
  const d = ministerDiscussions.find(x => x.id === discId);
  document.getElementById('mdModalTitle').textContent = `🔒 ${d?.title || 'Discussão Privada — STF'}`;
  await loadMinisterDiscussionMessages(discId);
  openModal('ministerDiscussionModal');
}

async function loadMinisterDiscussionMessages(discId) {
  const { data } = await sb.from('minister_discussion_messages').select('*').eq('discussion_id', discId).order('created_at', { ascending: true });
  const msgs = data || [];
  const imgPaths = msgs.map(m => m.image_path).filter(Boolean);
  const signed = {};
  if (imgPaths.length) {
    const { data: urls } = await sb.storage.from('chat-media').createSignedUrls(imgPaths, 3600);
    (urls || []).forEach(u => { if (u.signedUrl) signed[u.path] = u.signedUrl; });
  }
  const list = document.getElementById('mdMessagesList');
  list.innerHTML = msgs.map(m => `
    <div class="chat-msg ${m.author_id === currentUser.id ? 'mine' : ''}">
      <strong>${esc(getProfileName(m.author_id))}</strong>
      ${m.content ? `<div style="white-space:pre-wrap;margin-top:3px;">${esc(m.content)}</div>` : ''}
      ${m.image_path && signed[m.image_path] ? `<img class="chat-msg-img" src="${esc(signed[m.image_path])}" alt="Anexo" onclick="window.open('${esc(signed[m.image_path])}', '_blank')" />` : ''}
      <div class="chat-msg-meta">${esc(new Date(m.created_at).toLocaleString('pt-BR'))}</div>
    </div>
  `).join('') || '<p class="muted">Nenhuma mensagem nesta deliberação.</p>';
  list.scrollTop = list.scrollHeight;
}

function onMdImageSelected(input) {
  const f = input.files?.[0];
  input.value = '';
  if (!f) return;
  if (!isImageAttachment(f.name, f.type)) return alert('Envie apenas imagens JPG ou PNG.');
  pendingMdImageFile = f;
  const bar = document.getElementById('mdPendingImgBar');
  bar.textContent = `Imagem pronta para envio: ${f.name}`;
  bar.classList.remove('hidden');
}

async function sendMinisterDiscussionMsg(e) {
  e.preventDefault();
  if (!activeDiscussionId) return;
  const input = document.getElementById('mdMessageInput');
  const content = input.value.trim();
  if (!content && !pendingMdImageFile) return;

  let imagePath = null;
  if (pendingMdImageFile) {
    const safe = pendingMdImageFile.name.replace(/[^\w.-]/g, '_');
    const path = `stf/${activeDiscussionId}/${Date.now()}_${safe}`;
    const { error: upErr } = await sb.storage.from('chat-media').upload(path, pendingMdImageFile);
    if (upErr) return alert('Erro ao enviar imagem: ' + upErr.message);
    imagePath = path;
  }

  const { error } = await sb.from('minister_discussion_messages').insert({
    discussion_id: activeDiscussionId,
    author_id: currentUser.id,
    content: content || null,
    image_path: imagePath
  });
  if (error) return alert('Erro ao enviar mensagem: ' + error.message);

  input.value = '';
  pendingMdImageFile = null;
  document.getElementById('mdPendingImgBar').classList.add('hidden');
  await loadMinisterDiscussionMessages(activeDiscussionId);
}

// ============================================================================
// PERFIS DE USUÁRIOS & PLAYER DE MÚSICA VALIDADO (SPOTIFY / YOUTUBE)
// ============================================================================
function buildSafeMusicEmbed(rawUrl) {
  const url = String(rawUrl || '').trim();
  if (!url) return '';

  // Spotify: track, album, playlist, episode
  const sp = url.match(/^https:\/\/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?(track|album|playlist|episode)\/([A-Za-z0-9]{10,40})/i);
  if (sp) {
    const src = `https://open.spotify.com/embed/${sp[1].toLowerCase()}/${sp[2]}?utm_source=generator`;
    return `<div class="music-embed-wrap"><iframe src="${esc(src)}" height="152" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy"></iframe></div>`;
  }

  // YouTube: watch?v=, youtu.be/, shorts/
  const yt = url.match(/^https:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i);
  if (yt) {
    const src = `https://www.youtube-nocookie.com/embed/${yt[1]}`;
    return `<div class="music-embed-wrap"><iframe src="${esc(src)}" height="200" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen loading="lazy"></iframe></div>`;
  }

  return '<p class="muted" style="font-size:12px;">Link de música não reconhecido (use um link válido do Spotify ou YouTube).</p>';
}

function getProfileInitials(name) {
  const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function avatarHtml(p, sizeClass = 'profile-avatar-sm') {
  if (p?.avatar_url) {
    return `<img class="${sizeClass}" src="${esc(p.avatar_url)}" alt="${esc(p.full_name || 'Foto')}" />`;
  }
  return `<span class="${sizeClass} profile-avatar-placeholder">${esc(getProfileInitials(p?.full_name))}</span>`;
}

function isProfileImageFile(file) {
  if (!file) return false;
  const okType = /^image\/(png|jpeg|webp)$/.test(file.type) || /\.(png|jpe?g|webp)$/i.test(file.name);
  if (!okType) {
    alert(`Formato não suportado em "${file.name}". Use PNG, JPG ou WEBP.`);
    return false;
  }
  if (file.size > 5 * 1024 * 1024) {
    alert(`A imagem "${file.name}" excede o limite de 5 MB.`);
    return false;
  }
  return true;
}

function updateAvatarPreviewUI(url, name) {
  const box = document.getElementById('profAvatarPreview');
  if (!box) return;
  if (url) {
    box.classList.remove('profile-avatar-placeholder');
    box.innerHTML = `<img src="${esc(url)}" alt="Foto de perfil" style="width:100%;height:100%;object-fit:cover;display:block;" />`;
  } else {
    box.classList.add('profile-avatar-placeholder');
    box.textContent = getProfileInitials(name);
  }
}

function onProfileAvatarSelected(input) {
  const file = input.files?.[0];
  input.value = '';
  if (!file || !isProfileImageFile(file)) return;
  if (pendingAvatarPreviewUrl) URL.revokeObjectURL(pendingAvatarPreviewUrl);
  pendingAvatarFile = file;
  pendingAvatarRemove = false;
  pendingAvatarPreviewUrl = URL.createObjectURL(file);
  updateAvatarPreviewUI(pendingAvatarPreviewUrl, currentProfile?.full_name);
  document.getElementById('profAvatarStatus').textContent = `Nova foto selecionada: ${file.name} (clique em Salvar Perfil).`;
}

function removeMyAvatar() {
  if (pendingAvatarPreviewUrl) { URL.revokeObjectURL(pendingAvatarPreviewUrl); pendingAvatarPreviewUrl = null; }
  pendingAvatarFile = null;
  pendingAvatarRemove = true;
  updateAvatarPreviewUI(null, currentProfile?.full_name);
  document.getElementById('profAvatarStatus').textContent = 'Foto de perfil será removida ao salvar.';
}

async function loadProfilePhotos() {
  if (!currentUser) return;
  const { data } = await sb.from('profile_photos').select('*').order('created_at', { ascending: false });
  allProfilePhotos = data || [];
  renderMyProfileGallery();
  if (currentProfile) renderProfileCard(currentProfile, 'myProfilePreviewBody');
}

function renderMyProfileGallery() {
  const grid = document.getElementById('myProfileGalleryGrid');
  if (!grid || !currentUser) return;
  const mine = allProfilePhotos.filter(ph => ph.user_id === currentUser.id);
  if (mine.length === 0) {
    grid.innerHTML = '<p class="muted" style="grid-column:1 / -1;">Você ainda não adicionou fotos à sua galeria.</p>';
    return;
  }
  grid.innerHTML = mine.map(ph => `
    <div class="profile-photo-card">
      <img class="profile-photo-img" src="${esc(ph.photo_url)}" alt="${esc(ph.caption || 'Foto do perfil')}" onclick="openProfilePhotoLightbox('${esc(currentUser.id)}', '${esc(ph.id)}')" />
      <div class="profile-photo-footer">
        <span class="profile-photo-caption" title="${esc(ph.caption || '')}">${esc(ph.caption || new Date(ph.created_at).toLocaleDateString('pt-BR'))}</span>
        <button class="btn-danger btn-sm" type="button" style="padding:3px 7px;" title="Excluir foto" onclick="deleteProfilePhoto('${esc(ph.id)}')">&times;</button>
      </div>
    </div>
  `).join('');
}

async function uploadProfileGalleryPhotos(input) {
  const files = Array.from(input.files || []);
  input.value = '';
  if (!files.length || !currentUser) return;

  const caption = (document.getElementById('profGalleryCaption')?.value || '').trim() || null;
  const statusEl = document.getElementById('profGalleryStatus');
  const valid = files.filter(isProfileImageFile);
  if (!valid.length) return;

  statusEl.classList.remove('hidden');
  const failed = [];
  try {
    for (let i = 0; i < valid.length; i++) {
      const f = valid[i];
      statusEl.textContent = `Enviando foto ${i + 1} de ${valid.length}: ${f.name}...`;
      const ext = (f.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
      const path = `${currentUser.id}/gallery_${Date.now()}_${i}.${ext}`;
      const { error: upErr } = await sb.storage.from('profile-media').upload(path, f, { contentType: f.type || undefined });
      if (upErr) {
        failed.push(`${f.name} (${upErr.message})`);
        continue;
      }
      const photoUrl = sb.storage.from('profile-media').getPublicUrl(path).data.publicUrl;
      const { error: dbErr } = await sb.from('profile_photos').insert({
        user_id: currentUser.id,
        photo_url: photoUrl,
        photo_path: path,
        caption
      });
      if (dbErr) failed.push(`${f.name} (${dbErr.message})`);
    }
  } finally {
    statusEl.classList.add('hidden');
    statusEl.textContent = '';
  }

  if (document.getElementById('profGalleryCaption')) document.getElementById('profGalleryCaption').value = '';
  if (failed.length) {
    alert(`Algumas fotos não puderam ser enviadas (verifique se executou o SQL de fotos do perfil no Supabase):\n- ${failed.join('\n- ')}`);
  }
  await loadProfilePhotos();
}

async function deleteProfilePhoto(photoId) {
  const ph = allProfilePhotos.find(x => x.id === photoId);
  if (!ph || !confirm('Excluir esta foto da galeria?')) return;
  if (ph.photo_path) await sb.storage.from('profile-media').remove([ph.photo_path]);
  const { error } = await sb.from('profile_photos').delete().eq('id', photoId);
  if (error) return alert('Erro ao excluir foto: ' + error.message);
  await loadProfilePhotos();
}

function openProfilePhotoLightbox(userId, photoId) {
  const photos = allProfilePhotos.filter(ph => ph.user_id === userId);
  const idx = photos.findIndex(ph => ph.id === photoId);
  if (idx < 0) return;
  activeImageItems = photos.map((ph, i) => ({
    id: ph.id,
    orderNum: i + 1,
    file_name: ph.caption || `Foto ${i + 1}`,
    signedUrl: ph.photo_url
  }));
  activeLightboxIndex = idx;
  renderLightbox();
  openModal('imageLightboxModal');
}

function loadMyProfileForm() {
  if (!currentProfile) return;
  pendingAvatarFile = null;
  pendingAvatarRemove = false;
  if (pendingAvatarPreviewUrl) { URL.revokeObjectURL(pendingAvatarPreviewUrl); pendingAvatarPreviewUrl = null; }

  document.getElementById('profName').value = currentProfile.full_name || '';
  document.getElementById('profAge').value = currentProfile.age ?? '';
  document.getElementById('profCountry').value = currentProfile.country || '';
  document.getElementById('profEducation').value = currentProfile.education || '';
  document.getElementById('profBio').value = currentProfile.bio || '';
  document.getElementById('profMusic').value = currentProfile.music_url || '';

  updateAvatarPreviewUI(currentProfile.avatar_url || null, currentProfile.full_name);
  const avStatus = document.getElementById('profAvatarStatus');
  if (avStatus) avStatus.textContent = currentProfile.avatar_url ? 'Foto de perfil ativa.' : 'Nenhuma foto de perfil definida.';
  renderProfileCard(currentProfile, 'myProfilePreviewBody');
  renderMyProfileGallery();
}

function renderProfileCard(p, targetId) {
  const el = document.getElementById(targetId);
  if (!el || !p) return;
  const followers = userFollows.filter(f => f.following_id === p.id).length;
  const following = userFollows.filter(f => f.follower_id === p.id).length;
  const photos = allProfilePhotos.filter(ph => ph.user_id === p.id);
  el.innerHTML = `
    <div class="profile-head-row">
      ${avatarHtml(p, 'profile-avatar-lg')}
      <div>
        <strong style="font-size:16px;color:var(--accent);">${esc(p.full_name)}</strong>
        <div class="muted">${esc((p.roles || []).map(roleLabel).join(' · '))} · <code class="badge-code">${esc(p.badge_number || '—')}</code></div>
      </div>
    </div>
    <div class="profile-meta-grid">
      <div><strong>Idade:</strong> ${p.age ? esc(p.age + ' anos') : 'Não informada'}</div>
      <div><strong>País:</strong> ${esc(p.country || 'Não informado')}</div>
      <div style="grid-column:1 / -1;"><strong>Formação Acadêmica:</strong> ${esc(p.education || 'Não informada')}</div>
      <div><strong>Seguidores:</strong> ${followers}</div>
      <div><strong>Seguindo:</strong> ${following}</div>
    </div>
    <div style="margin-top:8px;">
      <strong>Biografia</strong>
      <p style="white-space:pre-wrap;margin:4px 0;font-size:13px;">${esc(p.bio || 'Sem biografia cadastrada.')}</p>
    </div>
    ${p.music_url ? buildSafeMusicEmbed(p.music_url) : ''}
    ${photos.length > 0 ? `
      <div class="profile-preview-gallery">
        <strong>Fotos (${photos.length})</strong>
        <div class="profile-gallery-grid">
          ${photos.map(ph => `
            <div class="profile-photo-card">
              <img class="profile-photo-img" src="${esc(ph.photo_url)}" alt="${esc(ph.caption || 'Foto')}" onclick="openProfilePhotoLightbox('${esc(p.id)}', '${esc(ph.id)}')" />
              ${ph.caption ? `<div class="profile-photo-footer"><span class="profile-photo-caption" title="${esc(ph.caption)}">${esc(ph.caption)}</span></div>` : ''}
            </div>
          `).join('')}
        </div>
      </div>
    ` : ''}
  `;
}

async function saveMyProfile(e) {
  e.preventDefault();
  const btn = document.getElementById('btnSaveProfile');
  const musicUrl = document.getElementById('profMusic').value.trim();
  if (musicUrl && !buildSafeMusicEmbed(musicUrl).includes('<iframe')) {
    return alert('Insira um link válido do Spotify (open.spotify.com/...) ou do YouTube (youtube.com/watch?v=... ou youtu.be/...).');
  }

  btn.disabled = true;
  btn.textContent = 'Salvando...';
  try {
    const oldPath = currentProfile?.avatar_path || null;
    let avatarUrl = pendingAvatarRemove ? null : (currentProfile?.avatar_url || null);
    let avatarPath = pendingAvatarRemove ? null : oldPath;

    if (pendingAvatarFile) {
      const ext = (pendingAvatarFile.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
      const path = `${currentUser.id}/avatar_${Date.now()}.${ext}`;
      const { error: upErr } = await sb.storage.from('profile-media').upload(path, pendingAvatarFile, { contentType: pendingAvatarFile.type || undefined });
      if (upErr) return alert('Erro ao enviar foto de perfil (execute o SQL de fotos no Supabase): ' + upErr.message);
      avatarUrl = sb.storage.from('profile-media').getPublicUrl(path).data.publicUrl;
      avatarPath = path;
    }

    const ageVal = document.getElementById('profAge').value;
    const payload = {
      full_name: document.getElementById('profName').value.trim(),
      age: ageVal ? Number(ageVal) : null,
      country: document.getElementById('profCountry').value.trim() || null,
      education: document.getElementById('profEducation').value.trim() || null,
      bio: document.getElementById('profBio').value.trim() || null,
      music_url: musicUrl || null,
      avatar_url: avatarUrl,
      avatar_path: avatarPath
    };
    const { data, error } = await sb.from('profiles').update(payload).eq('id', currentUser.id).select().single();
    if (error) return alert('Erro ao salvar perfil: ' + error.message);

    if (oldPath && oldPath !== avatarPath) {
      await sb.storage.from('profile-media').remove([oldPath]);
    }

    pendingAvatarFile = null;
    pendingAvatarRemove = false;
    if (pendingAvatarPreviewUrl) { URL.revokeObjectURL(pendingAvatarPreviewUrl); pendingAvatarPreviewUrl = null; }

    currentProfile = data;
    await loadProfiles();
    loadMyProfileForm();
    applyRoleVisibility();
    alert('Perfil atualizado com sucesso!');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Salvar Perfil';
  }
}

function openUserProfileModal(userId) {
  const p = getProfile(userId);
  if (!p) return;
  document.getElementById('upModalTitle').textContent = `Perfil — ${p.full_name}`;
  renderProfileCard(p, 'upModalBody');
  openModal('userProfileModal');
}

// ============================================================================
// FÓRUM ONLINE & SEGUIDORES
// ============================================================================
function switchForumSubtab(sub) {
  document.querySelectorAll('#forumSubtabs .subtab-btn').forEach(b => b.classList.toggle('active', b.dataset.subtab === sub));
  document.querySelectorAll('.forum-subpanel').forEach(p => p.classList.add('hidden'));
  document.getElementById(`forumSub-${sub}`)?.classList.remove('hidden');
}

async function loadForumAll() {
  await Promise.all([loadForumPosts(), loadFollows()]);
}

async function loadForumPosts() {
  const [{ data: posts }, { data: likes }, { data: replies }] = await Promise.all([
    sb.from('forum_posts').select('*').order('created_at', { ascending: false }).limit(80),
    sb.from('forum_likes').select('*'),
    sb.from('forum_replies').select('*').order('created_at', { ascending: true })
  ]);
  forumPosts = posts || [];
  forumLikes = likes || [];
  forumReplies = replies || [];
  renderForumPosts();
}

function renderForumPosts() {
  const list = document.getElementById('forumPostsList');
  if (!list || !currentUser) return;
  list.innerHTML = forumPosts.map(post => {
    const likes = forumLikes.filter(l => l.post_id === post.id);
    const likedByMe = likes.some(l => l.user_id === currentUser.id);
    const replies = forumReplies.filter(r => r.post_id === post.id);
    const isMine = post.author_id === currentUser.id;
    return `
      <article class="card forum-post-card">
        <div class="forum-post-head">
          <div style="display:flex;align-items:center;gap:8px;">
            ${avatarHtml(getProfile(post.author_id), 'profile-avatar-sm')}
            <div>
            <button class="forum-author-btn" type="button" onclick="openUserProfileModal('${esc(post.author_id)}')">${esc(getProfileName(post.author_id))}</button>
            <div class="muted" style="margin:2px 0 0;font-size:11.5px;">
              ${esc(new Date(post.created_at).toLocaleString('pt-BR'))}
              ${post.edited_at ? ` · editado em ${esc(new Date(post.edited_at).toLocaleString('pt-BR'))}` : ''}
            </div>
            </div>
          </div>
          ${isMine || hasRole('admin') ? `
            <div class="actions-row">
              ${isMine ? `<button class="btn-secondary btn-sm" type="button" onclick="editForumPost('${esc(post.id)}')">Editar</button>` : ''}
              <button class="btn-danger btn-sm" type="button" onclick="deleteForumPost('${esc(post.id)}')">Excluir</button>
            </div>
          ` : ''}
        </div>
        <p class="forum-post-body">${esc(post.content)}</p>
        <div class="forum-post-actions">
          <button class="btn-secondary btn-sm" type="button" onclick="toggleForumLike('${esc(post.id)}')">
            ${likedByMe ? '❤️ Curtido' : '🤍 Curtir'} (${likes.length})
          </button>
          <span class="muted" style="font-size:12px;">💬 ${replies.length} resposta(s)</span>
        </div>
        <div class="forum-replies">
          ${replies.map(r => `
            <div class="forum-reply-item">
              <div style="display:flex;justify-content:space-between;gap:8px;">
                <button class="forum-author-btn" style="font-size:12px;" type="button" onclick="openUserProfileModal('${esc(r.author_id)}')">${esc(getProfileName(r.author_id))}</button>
                <span class="muted" style="font-size:11px;">${esc(new Date(r.created_at).toLocaleString('pt-BR'))}</span>
              </div>
              <div style="white-space:pre-wrap;margin-top:3px;">${esc(r.content)}</div>
            </div>
          `).join('')}
          <div class="actions-row" style="margin-top:4px;">
            <input type="text" id="replyInput_${esc(post.id)}" placeholder="Escrever uma resposta..." style="flex:1;" />
            <button class="btn-primary btn-sm" type="button" onclick="createForumReply('${esc(post.id)}')">Responder</button>
          </div>
        </div>
      </article>
    `;
  }).join('') || '<p class="muted">Nenhuma publicação no fórum ainda. Seja o primeiro a publicar!</p>';
}

async function createForumPost() {
  const el = document.getElementById('newPostContent');
  const content = el.value.trim();
  if (!content) return;
  const { error } = await sb.from('forum_posts').insert({ author_id: currentUser.id, content });
  if (error) return alert('Erro ao publicar: ' + error.message);
  el.value = '';
  await loadForumPosts();
}

async function editForumPost(postId) {
  const post = forumPosts.find(p => p.id === postId);
  if (!post) return;
  const next = prompt('Editar publicação:', post.content);
  if (next === null || !next.trim()) return;
  const { error } = await sb.from('forum_posts').update({ content: next.trim(), edited_at: new Date().toISOString() }).eq('id', postId);
  if (error) return alert('Erro ao editar: ' + error.message);
  await loadForumPosts();
}

async function deleteForumPost(postId) {
  if (!confirm('Excluir esta publicação?')) return;
  const { error } = await sb.from('forum_posts').delete().eq('id', postId);
  if (error) return alert('Erro ao excluir: ' + error.message);
  await loadForumPosts();
}

async function toggleForumLike(postId) {
  const exists = forumLikes.some(l => l.post_id === postId && l.user_id === currentUser.id);
  const res = exists
    ? await sb.from('forum_likes').delete().eq('post_id', postId).eq('user_id', currentUser.id)
    : await sb.from('forum_likes').insert({ post_id: postId, user_id: currentUser.id });
  if (res.error) return alert('Erro ao curtir: ' + res.error.message);
  await loadForumPosts();
}

async function createForumReply(postId) {
  const input = document.getElementById(`replyInput_${postId}`);
  const content = (input?.value || '').trim();
  if (!content) return;
  const { error } = await sb.from('forum_replies').insert({ post_id: postId, author_id: currentUser.id, content });
  if (error) return alert('Erro ao responder: ' + error.message);
  input.value = '';
  await loadForumPosts();
}

async function loadFollows() {
  const { data } = await sb.from('user_follows').select('*');
  userFollows = data || [];
  renderPeopleDirectory();
  if (currentProfile) renderProfileCard(currentProfile, 'myProfilePreviewBody');
}

function renderPeopleDirectory() {
  if (!currentUser) return;
  const myFollowers = userFollows.filter(f => f.following_id === currentUser.id);
  const myFollowing = userFollows.filter(f => f.follower_id === currentUser.id);

  const fc = document.getElementById('followersCount');
  const fgc = document.getElementById('followingCount');
  if (fc) fc.textContent = myFollowers.length;
  if (fgc) fgc.textContent = myFollowing.length;

  const flBox = document.getElementById('myFollowersList');
  if (flBox) {
    flBox.innerHTML = myFollowers.map(f => `
      <div class="mini-item">
        <button class="forum-author-btn" type="button" onclick="openUserProfileModal('${esc(f.follower_id)}')">${esc(getProfileName(f.follower_id))}</button>
        <button class="btn-danger btn-sm" type="button" onclick="removeFollower('${esc(f.follower_id)}')">Remover seguidor</button>
      </div>
    `).join('') || '<p class="muted">Nenhum seguidor ainda.</p>';
  }

  const fgBox = document.getElementById('myFollowingList');
  if (fgBox) {
    fgBox.innerHTML = myFollowing.map(f => `
      <div class="mini-item">
        <button class="forum-author-btn" type="button" onclick="openUserProfileModal('${esc(f.following_id)}')">${esc(getProfileName(f.following_id))}</button>
        <button class="btn-secondary btn-sm" type="button" onclick="unfollowUser('${esc(f.following_id)}')">Deixar de seguir</button>
      </div>
    `).join('') || '<p class="muted">Você ainda não segue ninguém.</p>';
  }

  const q = (document.getElementById('peopleSearch')?.value || '').toLowerCase();
  const dirBox = document.getElementById('peopleDirectoryList');
  if (dirBox) {
    const others = allProfiles.filter(u => u.id !== currentUser.id && `${u.full_name} ${(u.roles||[]).join(' ')}`.toLowerCase().includes(q));
    dirBox.innerHTML = others.map(u => {
      const isFollowing = myFollowing.some(f => f.following_id === u.id);
      return `
        <div class="mini-item">
          <div>
            <button class="forum-author-btn" type="button" onclick="openUserProfileModal('${esc(u.id)}')">${esc(u.full_name)}</button>
            <div class="muted">${esc((u.roles || []).map(roleLabel).join(', '))}</div>
          </div>
          <div class="actions-row">
            <button class="btn-secondary btn-sm" type="button" onclick="inviteToPrivateChat('${esc(u.id)}')">💬 Chat</button>
            ${isFollowing
              ? `<button class="btn-secondary btn-sm" type="button" onclick="unfollowUser('${esc(u.id)}')">Seguindo ✓</button>`
              : `<button class="btn-primary btn-sm" type="button" onclick="followUser('${esc(u.id)}')">Seguir</button>`
            }
          </div>
        </div>
      `;
    }).join('') || '<p class="muted">Nenhum usuário encontrado.</p>';
  }
}

async function followUser(targetId) {
  if (targetId === currentUser.id) return;
  const { error } = await sb.from('user_follows').insert({ follower_id: currentUser.id, following_id: targetId });
  if (error && !error.message.includes('duplicate')) return alert('Erro ao seguir: ' + error.message);
  await loadFollows();
}

async function unfollowUser(targetId) {
  const { error } = await sb.from('user_follows').delete().eq('follower_id', currentUser.id).eq('following_id', targetId);
  if (error) return alert('Erro: ' + error.message);
  await loadFollows();
}

async function removeFollower(followerId) {
  const { error } = await sb.from('user_follows').delete().eq('follower_id', followerId).eq('following_id', currentUser.id);
  if (error) return alert('Erro: ' + error.message);
  await loadFollows();
}

// ============================================================================
// CHAT PRIVADO (CONVITES, IMAGENS JPG/PNG, AUDITORIA DE EDIÇÕES E SAÍDA)
// ============================================================================
function populateChatInviteSelect() {
  const sel = document.getElementById('chatInviteSelect');
  if (!sel || !currentUser) return;
  sel.innerHTML = '<option value="">+ Convidar usuário para chat...</option>' +
    allProfiles.filter(u => u.id !== currentUser.id)
      .map(u => `<option value="${esc(u.id)}">${esc(u.full_name)}</option>`).join('');
}

async function loadPrivateConversations() {
  if (!currentUser) return;
  const [{ data: convs }, { data: mems }] = await Promise.all([
    sb.from('private_conversations').select('*').neq('status', 'closed').order('created_at', { ascending: false }),
    sb.from('private_conversation_members').select('*')
  ]);
  privateConversations = convs || [];
  privateMembers = mems || [];
  renderConversationList();
  if (activeConversationId) {
    if (!privateConversations.some(c => c.id === activeConversationId)) {
      activeConversationId = null;
      document.getElementById('chatActiveWrap')?.classList.add('hidden');
      document.getElementById('chatEmptyState')?.classList.remove('hidden');
    } else {
      await loadConversationMessages(activeConversationId);
    }
  }
}

function renderConversationList() {
  const list = document.getElementById('chatConvList');
  if (!list || !currentUser) return;
  let pendingCount = 0;

  list.innerHTML = privateConversations.map(c => {
    const members = privateMembers.filter(m => m.conversation_id === c.id);
    const me = members.find(m => m.user_id === currentUser.id);
    if (!me || me.left_at) return '';
    if (me.invite_status === 'pending') pendingCount += 1;
    const peer = members.find(m => m.user_id !== currentUser.id);
    const peerName = peer ? getProfileName(peer.user_id) : 'Conversa Privada';
    return `
      <div class="chat-conv-item ${activeConversationId === c.id ? 'active' : ''}" onclick="openConversation('${esc(c.id)}')">
        <div>
          <strong>${esc(peerName)}</strong>
          <div class="muted" style="font-size:11px;margin:0;">${me.invite_status === 'pending' ? '📩 Convite pendente' : 'Conversa privada'}</div>
        </div>
      </div>
    `;
  }).join('') || '<p class="muted">Nenhuma conversa ativa.</p>';

  const badge = document.getElementById('chatUnreadBadge');
  if (badge) {
    badge.textContent = pendingCount;
    badge.classList.toggle('hidden', pendingCount === 0);
  }
}

async function inviteToPrivateChat(targetUserId) {
  if (!targetUserId || targetUserId === currentUser.id) return;
  const { data: conv, error: cErr } = await sb.from('private_conversations')
    .insert({ created_by: currentUser.id, status: 'pending' })
    .select().single();
  if (cErr) return alert('Erro ao iniciar conversa: ' + cErr.message);

  const { error: mErr } = await sb.from('private_conversation_members').insert([
    { conversation_id: conv.id, user_id: currentUser.id, invite_status: 'accepted' },
    { conversation_id: conv.id, user_id: targetUserId, invite_status: 'pending' }
  ]);
  if (mErr) return alert('Erro ao convidar usuário: ' + mErr.message);

  await sendNotification(targetUserId, null, 'Convite para Chat Privado', `${currentProfile.full_name} convidou você para uma conversa privada no Fórum.`);
  switchTab('forum');
  switchForumSubtab('chat');
  await loadPrivateConversations();
  await openConversation(conv.id);
}

async function openConversation(convId) {
  activeConversationId = convId;
  document.getElementById('chatLayout')?.classList.add('in-chat');
  document.getElementById('chatEmptyState')?.classList.add('hidden');
  document.getElementById('chatActiveWrap')?.classList.remove('hidden');
  renderConversationList();

  const members = privateMembers.filter(m => m.conversation_id === convId);
  const me = members.find(m => m.user_id === currentUser.id);
  const peer = members.find(m => m.user_id !== currentUser.id);
  document.getElementById('chatPeerName').textContent = peer ? getProfileName(peer.user_id) : 'Conversa Privada';
  document.getElementById('chatPeerStatus').textContent = peer?.left_at ? 'Participante saiu da conversa' : 'Chat privado protegido por RLS';

  const isPending = me?.invite_status === 'pending';
  document.getElementById('chatInviteBanner').classList.toggle('hidden', !isPending);
  document.getElementById('chatComposerForm').classList.toggle('hidden', isPending);

  await loadConversationMessages(convId);
}

function backToChatList() {
  document.getElementById('chatLayout')?.classList.remove('in-chat');
}

async function respondChatInvite(decision) {
  if (!activeConversationId) return;
  const update = decision === 'accepted'
    ? { invite_status: 'accepted' }
    : { invite_status: 'declined', left_at: new Date().toISOString() };
  const { error } = await sb.from('private_conversation_members')
    .update(update)
    .eq('conversation_id', activeConversationId)
    .eq('user_id', currentUser.id);
  if (error) return alert('Erro ao responder convite: ' + error.message);

  if (decision === 'accepted') {
    await sb.from('private_conversations').update({ status: 'active' }).eq('id', activeConversationId);
  } else {
    activeConversationId = null;
    backToChatList();
  }
  await loadPrivateConversations();
}

async function leaveActiveConversation() {
  if (!activeConversationId || !confirm('Sair desta conversa privada? Se ambos saírem, ela será encerrada.')) return;
  const { error } = await sb.from('private_conversation_members')
    .update({ left_at: new Date().toISOString() })
    .eq('conversation_id', activeConversationId)
    .eq('user_id', currentUser.id);
  if (error) return alert('Erro ao sair da conversa: ' + error.message);
  activeConversationId = null;
  backToChatList();
  await loadPrivateConversations();
}

async function loadConversationMessages(convId) {
  const { data } = await sb.from('private_messages')
    .select('*')
    .eq('conversation_id', convId)
    .order('created_at', { ascending: true });
  activeConversationMessages = data || [];

  const imgPaths = activeConversationMessages.map(m => m.image_path).filter(Boolean);
  const signed = {};
  if (imgPaths.length) {
    const { data: urls } = await sb.storage.from('chat-media').createSignedUrls(imgPaths, 3600);
    (urls || []).forEach(u => { if (u.signedUrl) signed[u.path] = u.signedUrl; });
  }

  const box = document.getElementById('chatMessagesList');
  box.innerHTML = activeConversationMessages.map(m => {
    const isMine = m.sender_id === currentUser.id;
    return `
      <div class="chat-msg ${isMine ? 'mine' : ''}">
        <div style="font-size:11px;font-weight:700;color:var(--accent);">${esc(getProfileName(m.sender_id))}</div>
        ${m.is_deleted
          ? '<em class="muted">Mensagem excluída.</em>'
          : `${m.content ? `<div style="white-space:pre-wrap;margin-top:2px;">${esc(m.content)}</div>` : ''}
             ${m.image_path && signed[m.image_path] ? `<img class="chat-msg-img" src="${esc(signed[m.image_path])}" alt="Imagem enviada" onclick="window.open('${esc(signed[m.image_path])}', '_blank')" />` : ''}`
        }
        <div class="chat-msg-meta">
          <span>${esc(new Date(m.created_at).toLocaleString('pt-BR'))}</span>
          ${m.is_edited && !m.is_deleted ? `<button type="button" class="link-btn" style="font-size:10.5px;" onclick="openMessageAudit('${esc(m.id)}')">(editada)</button>` : ''}
          ${isMine && !m.is_deleted ? `
            <button type="button" class="link-btn" style="font-size:10.5px;" onclick="editPrivateMessage('${esc(m.id)}')">Editar</button>
            <button type="button" class="link-btn" style="font-size:10.5px;color:var(--danger);" onclick="deletePrivateMessage('${esc(m.id)}')">Excluir</button>
          ` : ''}
        </div>
      </div>
    `;
  }).join('') || '<p class="muted">Nenhuma mensagem ainda.</p>';
  box.scrollTop = box.scrollHeight;
}

function onChatImageSelected(input) {
  const f = input.files?.[0];
  input.value = '';
  if (!f) return;
  if (!isImageAttachment(f.name, f.type)) return alert('Formato não permitido. Envie apenas imagens JPG ou PNG.');
  pendingChatImageFile = f;
  const bar = document.getElementById('chatPendingImgBar');
  bar.textContent = `Imagem selecionada: ${f.name}`;
  bar.classList.remove('hidden');
}

async function sendPrivateMessage(e) {
  e.preventDefault();
  if (!activeConversationId) return;
  const input = document.getElementById('chatMessageInput');
  const content = input.value.trim();
  if (!content && !pendingChatImageFile) return;

  let imagePath = null;
  if (pendingChatImageFile) {
    const safe = pendingChatImageFile.name.replace(/[^\w.-]/g, '_');
    const path = `dm/${activeConversationId}/${Date.now()}_${safe}`;
    const { error: upErr } = await sb.storage.from('chat-media').upload(path, pendingChatImageFile);
    if (upErr) return alert('Erro ao enviar imagem: ' + upErr.message);
    imagePath = path;
  }

  const { error } = await sb.from('private_messages').insert({
    conversation_id: activeConversationId,
    sender_id: currentUser.id,
    content: content || null,
    image_path: imagePath
  });
  if (error) return alert('Erro ao enviar mensagem: ' + error.message);

  input.value = '';
  pendingChatImageFile = null;
  document.getElementById('chatPendingImgBar').classList.add('hidden');

  const peer = privateMembers.find(m => m.conversation_id === activeConversationId && m.user_id !== currentUser.id && !m.left_at);
  if (peer) {
    await sendNotification(peer.user_id, null, 'Nova Mensagem Privada', `${currentProfile.full_name} enviou uma mensagem privada.`);
  }
  await loadConversationMessages(activeConversationId);
}

async function editPrivateMessage(msgId) {
  const msg = activeConversationMessages.find(m => m.id === msgId);
  if (!msg) return;
  const next = prompt('Editar mensagem (o histórico original ficará registrado em auditoria):', msg.content || '');
  if (next === null || !next.trim()) return;
  const { error } = await sb.from('private_messages').update({ content: next.trim() }).eq('id', msgId);
  if (error) return alert('Erro ao editar mensagem: ' + error.message);
  await loadConversationMessages(activeConversationId);
}

async function deletePrivateMessage(msgId) {
  if (!confirm('Excluir esta mensagem?')) return;
  const { error } = await sb.from('private_messages').update({ is_deleted: true, content: null }).eq('id', msgId);
  if (error) return alert('Erro ao excluir mensagem: ' + error.message);
  await loadConversationMessages(activeConversationId);
}

async function openMessageAudit(msgId) {
  const { data } = await sb.from('private_message_edits')
    .select('*')
    .eq('message_id', msgId)
    .order('edited_at', { ascending: false });
  const body = document.getElementById('messageAuditBody');
  body.innerHTML = (data || []).map(ed => `
    <div class="mini-item" style="flex-direction:column;align-items:flex-start;">
      <div><strong>Conteúdo anterior:</strong> ${esc(ed.previous_content || '')}</div>
      <div class="muted">Enviada originalmente em ${esc(new Date(ed.original_sent_at).toLocaleString('pt-BR'))} · Editada em ${esc(new Date(ed.edited_at).toLocaleString('pt-BR'))}</div>
    </div>
  `).join('') || '<p class="muted">Sem registros de edição.</p>';
  openModal('messageAuditModal');
}

// ============================================================================
// LIGHTBOX, ANEXOS, STATUS, DEFESA, COMENTÁRIOS E CONCLUSÃO (PRESERVADOS)
// ============================================================================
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
  if (isViewOnlyDefense()) return alert('Seu acesso é somente leitura.');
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
        <div class="paper-unit">DOCUMENTO FINAL CONSOLIDADO — SENTENÇA DEFINITIVA</div>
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
  if (isViewOnlyDefense()) return alert('Seu acesso é somente leitura.');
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
  if (isViewOnlyDefense()) return alert('Seu acesso é somente leitura.');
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
    if (c.rapporteur_user_id) recipients.add(c.rapporteur_user_id);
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

  if (error) return alert('Erro ao concluir processo: ' + error.message);

  const c = activeCaseData;
  const { error: docErr } = await sb.from('case_documents').insert({
    case_id: caseId,
    template_slug: 'sentenca_final',
    author_id: currentUser.id,
    doc_title: 'Sentença Final Consolidada',
    doc_data: {
      protocol: c?.case_number || '',
      investigated: c?.defendant_name || c?.involved_parties || '',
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
  if (c?.rapporteur_user_id) recipients.add(c.rapporteur_user_id);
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
    investigated: c?.defendant_name || c?.involved_parties || '',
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
// GERADOR E EDITOR DE MODELOS DE DOCUMENTOS (FILTRADO POR CARGO + STF)
// ============================================================================
function getAllowedTemplatesForCurrentUser() {
  if (hasRole('admin')) return allTemplates;
  const isMin = hasRole('ministro');
  const isMP = hasRole('pgr', 'pge', 'corregedoria');
  const isProm = hasRole('promotor');

  return allTemplates.filter(t => {
    if (t.category === 'stf') return isMin;
    if (isMin && !isMP && !isProm) return false;
    if (isMP) return true;
    if (isProm) return !!t.released_to_prosecutors || t.category === 'denuncia_fl';
    return false;
  });
}

async function loadTemplates() {
  const { data } = await sb.from('document_templates').select('*').order('category').order('protocol_default');
  allTemplates = data || [];

  const visibleTemplates = getAllowedTemplatesForCurrentUser();
  const sel = document.getElementById('docTemplateSelect');
  const prevSlug = sel.value;

  const groups = ['stf', 'denuncia_fl', 'pgr', 'pge', 'corregedoria'];
  sel.innerHTML = groups.map(cat => {
    const items = visibleTemplates.filter(t => t.category === cat);
    if (items.length === 0) return '';
    return `<optgroup label="${esc(CATEGORY_LABELS[cat] || cat.toUpperCase())}">` +
      items.map(t => `<option value="${esc(t.slug)}">${esc(t.title)}</option>`).join('') +
      `</optgroup>`;
  }).join('');

  if (prevSlug && visibleTemplates.some(t => t.slug === prevSlug)) {
    sel.value = prevSlug;
  }
  if (visibleTemplates.length > 0 && !sel.value) {
    sel.value = visibleTemplates[0].slug;
  }
  if (visibleTemplates.length > 0 && !prevSlug) {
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
  if (tpl.category === 'stf' && hasRole('ministro')) return 'Ministro Relator — Supremo Tribunal Federal';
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
  document.getElementById('fInvestigated').value = c.defendant_name || c.involved_parties || '';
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
// Rascunhos locais e edição de documentos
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
  if (!writeDocDrafts(list)) return alert('Não foi possível salvar o rascunho.');
  setDocEditing({ type: 'draft', id: draft.id });
  renderDocLibrary();
  alert('Rascunho salvo neste navegador.');
}

function loadDraftIntoGenerator(draft) {
  const sel = document.getElementById('docTemplateSelect');
  if (Array.from(sel.options).some(o => o.value === draft.slug)) sel.value = draft.slug;
  applyTemplateChrome(allTemplates.find(t => t.slug === sel.value));
  const caseSel = document.getElementById('docCaseSelect');
  caseSel.value = allCases.some(c => c.id === draft.fields?.caseId) ? draft.fields.caseId : '';
  fillGeneratorFields(draft.fields || {});
  setDocEditing({ type: 'draft', id: draft.id });
}

function loadDocDraft() {
  const slug = document.getElementById('docTemplateSelect').value || 'default';
  const drafts = readDocDrafts().filter(d => d.slug === slug).sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
  if (drafts.length === 0) return alert('Nenhum rascunho salvo para este modelo.');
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
  if (!confirm('Excluir este rascunho local?')) return;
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
  if (d.template_slug === 'sentenca_final') return false;
  if (hasRole('admin')) return true;
  return !!c && c.created_by === currentUser.id && c.status !== 'Concluída';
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
  if (!confirm(`Excluir definitivamente o documento "${d.doc_title}"?`)) return;

  const { data: removed, error } = await sb.from('case_documents').delete().eq('id', docId).select('id');
  if (error) return alert('Erro ao excluir documento: ' + error.message);
  if (!removed || removed.length === 0) return alert('Sem permissão para excluir.');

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

  // Integração automática STF -> Despacho Inicial / Pena Deferida no processo
  if (!editingSaved && tpl?.category === 'stf') {
    const kindMap = {
      stf_despacho_inicial: 'despacho_inicial',
      stf_pena_deferida: 'pena_deferida',
      stf_decisao_interlocutoria: 'decisao_judicial',
      stf_encaminhamento: 'encaminhamento'
    };
    const { error: rpcErr } = await sb.rpc('save_minister_document', {
      p_case_id: caseId,
      p_template_slug: slug,
      p_doc_title: title,
      p_doc_data: docData,
      p_doc_kind: kindMap[slug] || 'despacho_inicial'
    });
    if (rpcErr) return alert('Erro ao registrar decisão ministerial: ' + rpcErr.message);

    if (editingDoc?.type === 'draft') {
      writeDocDrafts(readAllDocDrafts().filter(d => d.id !== editingDoc.id));
      setDocEditing(null);
    }
    await Promise.all([loadCases(), loadDocLibrary()]);
    return alert('Documento ministerial salvo! O processo e o campo Despacho do Juiz / Pena Deferida foram atualizados automaticamente.');
  }

  if (editingSaved) {
    const { data: updated, error } = await sb.from('case_documents')
      .update({ doc_title: title, doc_data: docData, template_slug: tpl ? slug : editingDoc.doc.template_slug })
      .eq('id', editingDoc.id)
      .select()
      .single();
    if (error || !updated) return alert('Não foi possível salvar a edição: ' + (error?.message || 'sem permissão.'));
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

// ============================================================================
// EXPORTAÇÃO A4 (PDF & JPG)
// ============================================================================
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
  const scale = (src.offsetHeight * 2 > 30000) ? 1.4 : 2;
  try {
    return await html2canvas(clone, { scale, backgroundColor: paperBackgroundHex(elementId), useCORS: true, width: 794 });
  } finally {
    document.body.removeChild(clone);
  }
}

function sliceCanvasIntoA4Pages(canvas, bgHex, headerLabel) {
  const W = canvas.width;
  const H = canvas.height;
  const pxPerMm = W / A4_MM.w;
  const pageH = Math.round(A4_MM.h * pxPerMm);
  const nextTop = Math.round(A4_LAYOUT_MM.nextTop * pxPerMm);
  const bottom = Math.round(A4_LAYOUT_MM.bottom * pxPerMm);

  const data = canvas.getContext('2d').getImageData(0, 0, W, H).data;
  const [br, bg, bb] = hexToRgb(bgHex);
  const inset = Math.round(W * 0.03);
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
    while (y < H && isBlankRow(y)) y++;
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
    try { await navigator.clipboard.writeText(badge); notice.innerHTML += ' (copiada)'; } catch (_) { /* ignore */ }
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
    btn.onclick = () => {
      switchTab(btn.dataset.tab);
      closeSideNav();
    };
  });
}

function switchTab(tab) {
  document.querySelectorAll('#mainNav .tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.add('hidden'));
  document.getElementById(`tab-${tab}`)?.classList.remove('hidden');
  if (tab === 'docs') { updatePaperScales(); loadDocLibrary(); }
  if (tab === 'rotation') loadRotationPanel();
  if (tab === 'ministers' && hasRole('ministro', 'admin')) loadMinistersArea();
  if (tab === 'forum') { loadForumAll(); loadPrivateConversations(); }
  if (tab === 'profile') { loadMyProfileForm(); loadProfilePhotos(); }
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
  if (hasRole('admin')) return true;
  return c.created_by === currentUser.id && c.status !== 'Concluída';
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
      return alert('Não foi possível salvar a edição: ' + (error?.message || 'sem permissão.'));
    }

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
  admin: 'ADM', ministro: 'MIN', pgr: 'PGR', pge: 'PGE', corregedoria: 'COR', promotor: 'PRM',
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

let currentSiteSettings = { ...DEFAULT_SITE_SETTINGS };
let savedSiteSettings = { ...DEFAULT_SITE_SETTINGS };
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
    try { localStorage.setItem(SITE_SETTINGS_CACHE_KEY, JSON.stringify(s)); } catch (_) { /* ignore */ }
  }
}

function applyCachedSiteSettings() {
  try {
    const raw = localStorage.getItem(SITE_SETTINGS_CACHE_KEY);
    if (raw) applySiteSettings(JSON.parse(raw), true);
  } catch (_) { /* ignore */ }
}

async function loadSiteSettings() {
  try {
    const { data, error } = await sb.from('site_settings').select('*').eq('id', 1).maybeSingle();
    if (error || !data) return;
    applySiteSettings(data, true);
    if (!document.getElementById('tab-design').classList.contains('hidden')) fillDesignForm();
  } catch (_) { /* ignore */ }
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
  applySiteSettings(readDesignForm(), false);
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
      if (upErr) return alert('Erro ao enviar o logo: ' + upErr.message);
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
