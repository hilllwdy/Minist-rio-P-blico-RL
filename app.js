:root {
  --bg: #eef1f5;
  --panel: #ffffff;
  --border: #d5dce4;
  --text: #1c2430;
  --muted: #5c6776;
  --accent: #1b2a4a;
  --accent-light: #2b3f6b;
  --gold: #c8a252;
  --danger: #991b1b;
  --success: #166534;
  --paper-scale: 1;
}

* { box-sizing: border-box; }

html, body {
  margin: 0;
  min-height: 100dvh;
  font-family: 'Inter', system-ui, sans-serif;
  background: var(--bg);
  color: var(--text);
  overflow-x: hidden;
  -webkit-text-size-adjust: 100%;
}

.hidden { display: none !important; }
body.no-scroll { overflow: hidden; }
body.is-preview .preview-trigger { display: none !important; }

/* TOPBAR */
.topbar {
  background: var(--accent);
  color: #fff;
  padding: max(12px, env(safe-area-inset-top)) 20px 10px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  position: sticky;
  top: 0;
  z-index: 50;
  box-shadow: 0 2px 10px rgba(0,0,0,0.16);
}

.topbar-main {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.brand { display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1; }
.brand-crest { font-size: 24px; flex-shrink: 0; }
.brand-text { min-width: 0; }
.brand h1 {
  margin: 0;
  font-family: 'Cinzel', serif;
  font-size: clamp(12.5px, 2vw, 15px);
  letter-spacing: 0.04em;
  line-height: 1.25;
}
.brand-sub { font-size: 11px; color: #cbd5e1; display: block; }

.nav-tabs {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
  padding-bottom: 2px;
  scrollbar-width: none;
}
.nav-tabs::-webkit-scrollbar { display: none; }

.tab-btn {
  background: rgba(255,255,255,0.1);
  color: #e2e8f0;
  border: 1px solid rgba(255,255,255,0.18);
  padding: 7px 12px;
  border-radius: 6px;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
}
.tab-btn.active, .tab-btn:hover { background: var(--gold); color: #141a24; border-color: var(--gold); }

.topbar-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
.user-badge {
  font-size: 11.5px;
  background: rgba(255,255,255,0.14);
  padding: 6px 10px;
  border-radius: 6px;
  max-width: 240px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* BUTTONS */
button, .link-button {
  font-family: inherit;
  cursor: pointer;
  border-radius: 6px;
  font-weight: 600;
  font-size: 12.5px;
  padding: 8px 13px;
  border: 1px solid transparent;
  transition: background 0.15s ease, opacity 0.15s ease;
  text-decoration: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
}
button:disabled { opacity: 0.6; cursor: not-allowed; }
.btn-primary { background: var(--gold); color: #141a24; }
.btn-primary:hover:not(:disabled) { background: #d6b264; }
.btn-secondary { background: #e2e8f0; color: var(--text); border-color: #cbd5e1; }
.btn-secondary:hover:not(:disabled) { background: #cbd5e1; }
.btn-light { background: rgba(255,255,255,0.15); color: #fff; border-color: rgba(255,255,255,0.25); }
.btn-light:hover:not(:disabled) { background: rgba(255,255,255,0.24); }
.btn-danger { background: var(--danger); color: #fff; }
.btn-sm { padding: 5px 9px; font-size: 11.5px; }
.btn-order { padding: 4px 8px; font-size: 12px; min-width: 28px; }
.link-btn { background: none; border: none; color: var(--accent); padding: 0; font-size: 12px; text-decoration: underline; }
.icon-btn {
  position: relative;
  background: rgba(255,255,255,0.15);
  color: #fff;
  border: 1px solid rgba(255,255,255,0.22);
  font-size: 16px;
  padding: 6px 10px;
  line-height: 1;
}

/* NOTIFICAÇÕES CENTRALIZADAS */
.badge-count {
  position: absolute;
  top: -6px;
  right: -6px;
  background: #dc2626;
  color: #fff;
  font-size: 10px;
  font-weight: 700;
  min-width: 18px;
  height: 18px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0 5px;
  border-radius: 99px;
  border: 2px solid var(--accent);
}

.notif-overlay {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.58);
  backdrop-filter: blur(2px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: max(16px, env(safe-area-inset-top)) 16px max(16px, env(safe-area-inset-bottom));
  z-index: 140;
}

.notif-dialog {
  width: min(100%, 440px);
  max-height: min(78dvh, 560px);
  background: #fff;
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 14px;
  box-shadow: 0 22px 50px rgba(15, 23, 42, 0.34);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  animation: modalPop 0.16s ease-out;
}

@keyframes modalPop {
  from { opacity: 0; transform: scale(0.95) translateY(6px); }
  to { opacity: 1; transform: scale(1) translateY(0); }
}

.notif-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  padding: 14px 16px;
  background: #f8fafc;
  border-bottom: 1px solid var(--border);
}
.notif-sub { margin-left: 6px; font-size: 11.5px; font-weight: 500; }

.notif-list { overflow-y: auto; flex: 1; -webkit-overflow-scrolling: touch; }
.notif-item {
  padding: 12px 16px;
  border-bottom: 1px solid #f1f5f9;
  font-size: 13px;
  cursor: pointer;
  transition: background 0.12s ease;
}
.notif-item:hover { background: #f8fafc; }
.notif-item.unread { background: #eff6ff; border-left: 3px solid var(--accent); }
.notif-item strong { display: block; color: var(--accent); margin-bottom: 2px; font-size: 12.5px; }
.notif-time { display: block; font-size: 11px; color: #64748b; margin-top: 4px; }
.notif-empty { padding: 28px 16px; text-align: center; color: var(--muted); font-size: 13px; }

/* MOBILE PREVIEW MODAL */
.preview-overlay {
  position: fixed;
  inset: 0;
  background: rgba(9, 14, 26, 0.86);
  backdrop-filter: blur(4px);
  z-index: 160;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
}

.preview-shell { width: 100%; height: 100%; display: flex; flex-direction: column; gap: 10px; }
.preview-toolbar {
  background: #1e293b;
  color: #f8fafc;
  border: 1px solid rgba(255,255,255,0.12);
  border-radius: 10px;
  padding: 8px 14px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.preview-title { display: flex; align-items: center; gap: 8px; font-size: 13px; }
.dim-badge {
  background: rgba(200, 162, 82, 0.22);
  color: #f3d284;
  padding: 2px 8px;
  border-radius: 99px;
  font-size: 11.5px;
  font-weight: 600;
}

.preview-presets { display: flex; flex-wrap: wrap; gap: 5px; }
.preset-btn {
  background: rgba(255,255,255,0.1);
  color: #e2e8f0;
  border: 1px solid rgba(255,255,255,0.16);
  padding: 5px 10px;
  font-size: 11.5px;
}
.preset-btn.active, .preset-btn:hover { background: var(--gold); color: #141a24; border-color: var(--gold); }

.preview-sliders { display: flex; align-items: center; gap: 10px; font-size: 11.5px; }
.preview-sliders label { color: #cbd5e1; display: flex; align-items: center; gap: 5px; }
.preview-sliders input[type="range"] { width: 90px; padding: 0; }
.preview-close { color: #fff; font-size: 24px; line-height: 1; }

.preview-stage { flex: 1; display: flex; align-items: center; justify-content: center; overflow: hidden; min-height: 0; }
.device-bezel {
  background: #0f172a;
  border-radius: 30px;
  padding: 16px 10px 14px;
  border: 3px solid #334155;
  box-shadow: 0 28px 70px rgba(0, 0, 0, 0.55);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  transform-origin: center center;
  flex-shrink: 0;
}
.device-notch { width: 72px; height: 5px; border-radius: 99px; background: #334155; flex-shrink: 0; }
#previewFrame { border: none; border-radius: 18px; background: var(--bg); display: block; }

/* LAYOUT */
.container {
  max-width: 1440px;
  margin: 20px auto;
  padding: 0 18px max(48px, env(safe-area-inset-bottom));
}
.panel-header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin-bottom: 16px;
}
.panel-header h2 { margin: 0; font-size: clamp(17px, 2.6vw, 20px); color: var(--accent); }
.muted { color: var(--muted); font-size: 13px; margin: 4px 0 0; }
.actions-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }

.filters-bar { display: flex; gap: 10px; margin-bottom: 16px; flex-wrap: wrap; }
.filters-bar input { flex: 1; min-width: 200px; }
.filters-bar select { width: auto; min-width: 180px; }

/* CARDS & BADGES */
.cards-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)); gap: 14px; }
.card {
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 16px;
  box-shadow: 0 2px 8px rgba(15,23,42,0.04);
}
.case-card { display: flex; flex-direction: column; gap: 8px; }
.case-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; flex-wrap: wrap; }
.case-num { font-weight: 700; font-size: 12px; color: var(--accent); letter-spacing: 0.04em; }

.status-badge {
  font-size: 10.5px;
  font-weight: 700;
  padding: 3px 9px;
  border-radius: 99px;
  text-transform: uppercase;
  white-space: nowrap;
}
.status-aberta { background: #dbeafe; color: #1e40af; }
.status-em-analise { background: #fef3c7; color: #92400e; }
.status-denunciada { background: #fee2e2; color: #991b1b; }
.status-concluida { background: #dcfce7; color: #166534; }

.audit-badge {
  font-size: 10px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 4px;
  text-transform: uppercase;
}
.audit-INSERT { background: #dcfce7; color: #166534; }
.audit-UPDATE { background: #dbeafe; color: #1e40af; }
.audit-DELETE { background: #fee2e2; color: #991b1b; }

/* FORMS */
.form-stack { display: flex; flex-direction: column; gap: 12px; }
.field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.row-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
label { font-size: 12px; font-weight: 600; color: #334155; }
.req-star { color: #b91c1c; font-weight: 700; }
input, select, textarea {
  width: 100%;
  font-family: inherit;
  font-size: 13px;
  padding: 9px 10px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: #fff;
  color: var(--text);
}
textarea { resize: vertical; }
.input-error {
  border-color: #dc2626 !important;
  background: #fef2f2 !important;
  outline: none;
}
hr.sep { border: none; border-top: 1px solid var(--border); margin: 16px 0; }

/* SEÇÃO DE CONCLUSÃO / SENTENÇA */
.conclusion-box {
  border-color: #166534 !important;
  background: #f0fdf4 !important;
}
.conclusion-summary {
  border-color: #166534 !important;
  background: #f0fdf4 !important;
}
.conclusion-summary p {
  margin: 4px 0 8px;
  font-size: 13px;
  text-align: justify;
  text-align-last: left;
  text-justify: inter-word;
  overflow-wrap: break-word;
}
.conclusion-warning {
  font-size: 12px;
  color: #991b1b;
  background: #fef2f2;
  border: 1px solid #fecaca;
  border-radius: 6px;
  padding: 7px 10px;
  margin-top: 6px;
}

/* FILA E ORDENAÇÃO DE ANEXOS (ILIMITADO) */
.sr-only-input {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.file-dropzone {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 3px;
  padding: 14px 12px;
  border: 2px dashed #94a3b8;
  border-radius: 8px;
  background: #f8fafc;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}
.file-dropzone:hover, .file-dropzone.dragover {
  border-color: var(--accent);
  background: #eff6ff;
}
.file-dropzone-compact {
  padding: 9px 12px;
  flex-direction: row;
  gap: 8px;
  border-width: 1.5px;
}
.dropzone-title { font-size: 12.5px; font-weight: 700; color: var(--accent); }
.dropzone-sub { font-size: 11px; color: var(--muted); }

.pending-files-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12px;
  font-weight: 600;
  color: var(--accent);
  margin-top: 6px;
}

.pending-file-item, .att-row {
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 8px 10px;
  background: #fff;
  display: flex;
  align-items: center;
  gap: 10px;
}

.file-order-badge {
  background: var(--accent);
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  min-width: 28px;
  height: 24px;
  padding: 0 6px;
  border-radius: 99px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.file-thumb-btn {
  border: none;
  padding: 0;
  background: none;
  border-radius: 6px;
  overflow: hidden;
  flex-shrink: 0;
  cursor: zoom-in;
}

.file-thumb {
  width: 44px;
  height: 44px;
  object-fit: cover;
  border-radius: 6px;
  border: 1px solid var(--border);
  display: block;
  flex-shrink: 0;
}

.file-pdf-icon {
  width: 44px;
  height: 44px;
  border-radius: 6px;
  background: #fee2e2;
  color: #991b1b;
  font-size: 11px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid #fecaca;
  flex-shrink: 0;
}

.file-meta { flex: 1; min-width: 0; }
.file-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  display: block;
}
.file-name-link { color: var(--accent); text-decoration: none; }
.file-name-link:hover { text-decoration: underline; }
.file-sub { font-size: 11px; color: var(--muted); display: block; margin-top: 2px; }

.file-actions { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }

.upload-status {
  margin-top: 6px;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 12px;
  color: #1e3a8a;
  font-weight: 600;
}
.upload-progress-track {
  width: 100%;
  height: 6px;
  background: #dbeafe;
  border-radius: 99px;
  margin-top: 6px;
  overflow: hidden;
}
.upload-progress-fill {
  height: 100%;
  width: 0%;
  background: var(--accent);
  border-radius: 99px;
  transition: width 0.2s ease;
}

/* LIGHTBOX */
.lightbox-box { max-width: 980px; }
.lightbox-body {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 240px;
}
.lightbox-img {
  max-width: calc(100% - 92px);
  max-height: 68dvh;
  object-fit: contain;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: #f8fafc;
}
.lightbox-nav {
  font-size: 24px;
  width: 38px;
  height: 48px;
  padding: 0;
  flex-shrink: 0;
}
.lightbox-counter { text-align: center; margin-top: 10px; font-weight: 600; }

/* DOCUMENT WORKSPACE & RESPONSIVE A4 PAPER */
.doc-workspace { display: grid; grid-template-columns: 410px 1fr; gap: 20px; align-items: start; }
.doc-controls {
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.paper-wrap { display: flex; justify-content: center; width: 100%; overflow: hidden; padding-bottom: 16px; }
.paper-scale-box { width: calc(794px * var(--paper-scale, 1)); position: relative; flex-shrink: 0; }

.a4-paper {
  width: 794px;
  min-height: 1123px;
  background: #fdfcfa;
  color: #181a1f;
  padding: 52px 62px;
  border: 1px solid #dfd8ca;
  box-shadow: 0 10px 30px rgba(0,0,0,0.14);
  display: flex;
  flex-direction: column;
  font-family: 'Source Serif 4', Georgia, serif;
  transform: scale(var(--paper-scale, 1));
  transform-origin: top left;
}
.paper-header { text-align: center; padding-bottom: 14px; border-bottom: 2.5px solid var(--doc-accent, #1b2a4a); margin-bottom: 18px; }
.paper-org { font-family: 'Cinzel', serif; font-size: 17px; font-weight: 700; color: var(--doc-accent, #1b2a4a); letter-spacing: 0.08em; }
.paper-unit { font-size: 11.5px; letter-spacing: 0.06em; color: #4b5563; margin-top: 4px; text-transform: uppercase; }
.paper-meta { border: 1px solid #d7d2c8; background: #f6f4ef; padding: 10px 14px; font-size: 12px; line-height: 1.6; margin-bottom: 18px; }
.paper-title { text-align: center; font-family: 'Cinzel', serif; font-size: 14.5px; font-weight: 700; color: var(--doc-accent, #1b2a4a); margin: 4px 0 8px; }
.paper-basis { text-align: center; font-style: italic; font-size: 12px; color: #4b5563; margin-bottom: 16px; }

/* CORPO DE TEXTO SEMPRE JUSTIFICADO EM TODOS OS DOCUMENTOS EMITIDOS */
.paper-body {
  font-size: 13.4px;
  line-height: 1.7;
  text-align: justify;
  text-align-last: left;
  text-justify: inter-word;
  overflow-wrap: break-word;
  white-space: normal;
  flex: 1;
}
.doc-para {
  margin: 0;
  text-align: justify;
  text-align-last: left;
  text-justify: inter-word;
  overflow-wrap: break-word;
}
.doc-spacer {
  height: 0.72em;
}
.doc-section-heading {
  font-family: 'Inter', sans-serif;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: #1b2a4a;
  border-bottom: 1.5px solid #cbd5e1;
  padding-bottom: 3px;
  margin-bottom: 6px;
  text-transform: uppercase;
  text-align: left;
}

.paper-scope {
  margin-top: 20px;
  border-left: 3.5px solid var(--doc-accent, #1b2a4a);
  background: #f5f3ed;
  padding: 10px 14px;
  font-size: 11.8px;
  text-align: justify;
  text-align-last: left;
  text-justify: inter-word;
}
.paper-scope strong {
  display: block;
  font-family: 'Cinzel', serif;
  font-size: 10.5px;
  color: var(--doc-accent, #1b2a4a);
  margin-bottom: 3px;
  text-align: left;
}
.paper-footer { margin-top: 30px; }
.paper-date { text-align: right; font-size: 12.5px; margin-bottom: 36px; }
.paper-sig { text-align: center; max-width: 380px; margin: 0 auto; }
.sig-line { border-top: 1px solid #1f2937; margin-bottom: 5px; }
.sig-name { font-weight: 700; font-size: 13.5px; }
.sig-role { font-size: 12px; color: #4b5563; }

/* LAYOUT FIEL DO PDF — APRESENTAÇÃO DE DENÚNCIA */
.a4-paper.paper-pdf-layout { background: #ffffff; border: 1px solid #cbd5e1; padding: 46px 56px; }
.a4-paper.paper-pdf-layout .paper-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  text-align: left;
  border-bottom: 3px solid #1b2a4a;
  padding-bottom: 12px;
  margin-bottom: 18px;
}
.a4-paper.paper-pdf-layout .paper-org { font-size: 19px; color: #111827; letter-spacing: 0.06em; }
.a4-paper.paper-pdf-layout .paper-unit {
  font-family: 'Inter', sans-serif;
  font-size: 10px;
  font-weight: 700;
  color: #991b1b;
  border: 1.5px solid #991b1b;
  padding: 5px 10px;
  text-align: center;
  max-width: 220px;
  margin-top: 0;
  letter-spacing: 0.05em;
}
.a4-paper.paper-pdf-layout .paper-title { font-size: 16px; color: #111827; margin: 0 0 4px; letter-spacing: 0.07em; }
.a4-paper.paper-pdf-layout .paper-basis {
  font-style: normal;
  font-family: 'Inter', sans-serif;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: #334155;
  margin-bottom: 18px;
}
.a4-paper.paper-pdf-layout .paper-meta {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px 16px;
  background: #f8fafc;
  border: 1.5px solid #1b2a4a;
  padding: 10px 14px;
  font-family: 'Inter', sans-serif;
  font-size: 11.5px;
  margin-bottom: 20px;
}
.a4-paper.paper-pdf-layout .paper-meta .meta-investigated { grid-column: 1; }
.a4-paper.paper-pdf-layout .paper-meta .meta-protocol { grid-column: 2; }
.a4-paper.paper-pdf-layout .paper-meta .meta-target {
  grid-column: 1 / -1;
  border-top: 1px solid #cbd5e1;
  padding-top: 6px;
}
.pdf-section-heading {
  display: block;
  font-family: 'Inter', sans-serif;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: #1b2a4a;
  border-bottom: 1.5px solid #cbd5e1;
  padding-bottom: 3px;
  margin-top: 10px;
  margin-bottom: 6px;
  text-transform: uppercase;
  text-align: left;
}
.a4-paper.paper-pdf-layout .paper-scope { display: none; }
.a4-paper.paper-pdf-layout .paper-footer {
  display: flex;
  flex-direction: row-reverse;
  justify-content: space-between;
  align-items: flex-end;
  border-top: 2px solid #1b2a4a;
  padding-top: 16px;
  margin-top: 32px;
}
.a4-paper.paper-pdf-layout .paper-date { margin: 0; text-align: right; font-family: 'Inter', sans-serif; font-size: 12.5px; font-weight: 600; }
.a4-paper.paper-pdf-layout .paper-date span:first-child { display: block; font-size: 10.5px; font-weight: 700; color: #475569; letter-spacing: 0.06em; }
.a4-paper.paper-pdf-layout .paper-sig { margin: 0; text-align: left; display: flex; flex-direction: column-reverse; gap: 2px; }
.a4-paper.paper-pdf-layout .sig-line { display: none; }
.a4-paper.paper-pdf-layout .sig-role { font-family: 'Inter', sans-serif; font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #475569; }
.a4-paper.paper-pdf-layout .sig-name { font-size: 15px; font-weight: 700; color: #111827; }

/* ADMIN & LISTS */
.admin-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
.checkbox-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; font-size: 12px; }
.checkbox-grid label { display: flex; align-items: center; gap: 6px; font-weight: 500; }
.checkbox-grid input[type="checkbox"] { width: auto; }
.mini-list { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; }
.mini-item {
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 10px;
  font-size: 12.5px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  background: #fff;
}
.mini-item a { color: var(--accent); font-weight: 600; word-break: break-word; }
.stack-list { display: flex; flex-direction: column; gap: 14px; }

.defense-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: #e2e8f0;
  color: var(--text);
  padding: 3px 8px;
  border-radius: 99px;
  font-size: 11.5px;
  font-weight: 600;
}
.chip button { background: none; border: none; padding: 0 2px; color: var(--danger); font-size: 13px; line-height: 1; }

/* MODALS */
.modal {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.65);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 100;
  padding: max(12px, env(safe-area-inset-top)) 12px max(12px, env(safe-area-inset-bottom));
}
.modal-box {
  background: #fff;
  width: 100%;
  max-width: 560px;
  max-height: 90dvh;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  border-radius: 12px;
  padding: 18px;
  box-shadow: 0 20px 40px rgba(0,0,0,0.3);
}
.modal-xl { max-width: 960px; }
.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  border-bottom: 1px solid var(--border);
  padding-bottom: 10px;
  margin-bottom: 14px;
}
.modal-header h3 { margin: 0; color: var(--accent); font-size: clamp(15px, 2.3vw, 18px); }
.close-btn { background: none; border: none; font-size: 24px; color: var(--muted); padding: 0 6px; line-height: 1; }
.auth-switch { display: flex; gap: 8px; margin-bottom: 14px; }
.auth-switch .tab-btn { flex: 1; color: var(--text); background: #f1f5f9; border-color: var(--border); }
.auth-switch .tab-btn.active { background: var(--accent); color: #fff; border-color: var(--accent); }

.detail-section { border: 1px solid var(--border); border-radius: 8px; padding: 12px; margin-top: 12px; background: #f8fafc; }
.comment-item { background: #fff; border: 1px solid var(--border); border-radius: 6px; padding: 9px 10px; margin-top: 8px; font-size: 12.5px; }
.comment-item p { margin: 4px 0 0; white-space: pre-wrap; }

/* RESPONSIVIDADE */
@media (max-width: 1080px) { .doc-workspace { grid-template-columns: 1fr; } }
@media (max-width: 900px) { .admin-grid { grid-template-columns: 1fr; } }

@media (max-width: 680px) {
  .topbar { padding: max(10px, env(safe-area-inset-top)) 12px 8px; gap: 8px; }
  .brand-sub { display: none; }
  .topbar-right { width: 100%; justify-content: space-between; }
  .user-badge { max-width: 155px; font-size: 11px; }
  .preview-trigger { display: none !important; }
  .container { margin: 14px auto; padding: 0 12px max(40px, env(safe-area-inset-bottom)); }
  .cards-grid, .row-2, .checkbox-grid { grid-template-columns: 1fr; }
  .filters-bar select { width: 100%; }
  .panel-header .actions-row { width: 100%; }
  .panel-header .actions-row button { flex: 1 1 calc(50% - 4px); }
  .modal-box { padding: 14px; border-radius: 10px; }
  .notif-dialog { width: 100%; max-height: 76dvh; }
  .hide-xs { display: none; }
  .pending-file-item, .att-row { flex-wrap: wrap; }
  .file-actions { width: 100%; justify-content: flex-end; }
  .lightbox-img { max-width: calc(100% - 76px); }
  .lightbox-nav { width: 32px; height: 42px; font-size: 20px; }
}

@media (max-width: 420px) {
  .btn-primary, .btn-secondary, .btn-light, .btn-danger { font-size: 12px; padding: 7px 10px; }
  .tab-btn { font-size: 12px; padding: 6px 10px; }
}

@media print {
  .topbar, .panel-header, .doc-controls, .modal-header, .notif-overlay, .preview-overlay { display: none !important; }
  body { background: #fff; }
  .paper-scale-box { width: auto !important; height: auto !important; }
  .a4-paper { transform: none !important; box-shadow: none; border: none; width: 100%; }
  .paper-body, .doc-para { text-align: justify !important; text-align-last: left !important; }
}
/* ============================================================================
   RELÓGIO DE BRASÍLIA, LOGO/BRASÃO, DESIGN DO SITE E MATRÍCULA AUTOMÁTICA
   ============================================================================ */
.brand-logo { display: block; width: auto; max-width: 160px; object-fit: contain; flex-shrink: 0; }

.clock-badge {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  font-size: 11.5px;
  background: rgba(255,255,255,0.14);
  padding: 6px 10px;
  border-radius: 6px;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.clock-label { font-size: 10px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: #cbd5e1; }
.clock-time { font-weight: 700; font-size: 13px; letter-spacing: 0.03em; }
.clock-date { color: #e2e8f0; text-transform: capitalize; }

.paper-logo { display: block; margin: 0 auto 8px; width: auto; max-width: 160px; object-fit: contain; }
.a4-paper.paper-pdf-layout .paper-logo { margin: 0; }

input[type="color"] { padding: 2px; height: 38px; cursor: pointer; }
input[type="range"] { padding: 0; }

.badge-code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11.5px;
  background: #e2e8f0;
  color: var(--accent);
  padding: 1px 6px;
  border-radius: 4px;
}
.badge-notice {
  font-size: 12.5px;
  background: #f0fdf4;
  border: 1px solid #bbf7d0;
  color: #166534;
  border-radius: 6px;
  padding: 8px 10px;
}
#wlBadge[readonly] { background: #f1f5f9; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-weight: 600; }

@media (max-width: 680px) {
  .clock-badge { padding: 5px 8px; }
  .brand-logo { max-width: 110px; }
}

/* ============================================================================
   BIBLIOTECA DE DOCUMENTOS · EDIÇÃO DE DOCUMENTOS
   ============================================================================ */
.doc-library { margin-top: 20px; }
.doc-library .panel-header { margin-bottom: 10px; }
.doc-lib-main { display: flex; flex-direction: column; gap: 3px; min-width: 0; flex: 1 1 260px; }
.doc-lib-main strong { word-break: break-word; }
.doc-tag {
  display: inline-block;
  align-self: flex-start;
  font-size: 10.5px;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 99px;
  white-space: nowrap;
}
.doc-tag-saved { background: #dbeafe; color: #1e40af; }
.doc-tag-draft { background: #fef3c7; color: #92400e; }
.doc-tag-final { background: #dcfce7; color: #166534; }

.edit-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 12px;
  font-weight: 600;
  background: #fffbeb;
  border: 1px solid #fcd34d;
  color: #92400e;
  border-radius: 8px;
  padding: 8px 10px;
}
