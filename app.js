// Ponto de entrada: liga armazenamento, editores, pré-visualização e interface.
import { createRepository, drafts, isQuotaError } from './storage.js';
import { createHistory } from './history.js';
import { createAutosave } from './autosave.js';
import { createPreview } from './preview.js';
import { createLayout } from './layout.js';
import { composeDocument } from './compose.js';
import { buildBackup, download, parseBackup, readText, restoreBackup, slug } from './backup.js';
import { applyAppearance, clampFont, defaultSettings, loadSettings, saveSettings } from './settings.js';
import { createMenu, el, notice, removeNotice, toast } from './ui.js';
import {
  conflictDialog, deleteDialog, historyDialog, importCodeDialog, newProjectDialog,
  projectsDialog, settingsDialog,
} from './dialogs.js';
import { templates } from './templates.js';

const $ = (selector) => document.querySelector(selector);
const STATUS_LABELS = {
  saved: 'Salvo',
  pending: 'Alterações pendentes',
  saving: 'Salvando…',
  error: 'Falha ao salvar',
};
const SYMBOLS = ['Tab', '<', '>', '/', '=', '"', '{', '}', ':', ';', '-', '.', '#', '(', ')', '!'];

const settings = loadSettings();
const persist = () => saveSettings(settings);
applyAppearance(settings);

function showBootError(title, message, error, repo) {
  console.error(error);
  const box = $('#boot-error');
  box.hidden = false;
  box.querySelector('h1').textContent = title;
  $('#boot-message').textContent = message;
  $('#boot-detail').textContent = String(error?.message ?? error);
  $('#boot-retry').onclick = () => location.reload();
  const backup = $('#boot-backup');
  backup.hidden = !repo;
  backup.onclick = async () => {
    download('bancada-backup.json', JSON.stringify(await buildBackup(repo), null, 2), 'application/json');
  };
}

async function main() {
  let repo;
  try {
    repo = await createRepository();
  } catch (error) {
    showBootError('Não foi possível abrir seus projetos',
      'O armazenamento do navegador não respondeu. Nada foi apagado. Feche outras abas do editor e tente de novo.', error);
    return;
  }
  let createEditor;
  try {
    ({ createEditor } = await import('./editor.js'));
  } catch (error) {
    showBootError('Os editores não carregaram',
      'O CodeMirror vem de cdn.jsdelivr.net. Verifique a conexão ou um bloqueador de conteúdo. Seus projetos continuam salvos.', error, repo);
    return;
  }
  await start(repo, createEditor);
}

async function start(repo, createEditor) {
  let project = null;
  let activeName = 'html';
  let resolving = false;
  let lastQuotaCheck = 0;
  const cursors = { html: { line: 1, column: 1, selected: 0 }, css: { line: 1, column: 1, selected: 0 } };
  const editors = {};

  const getContent = () => ({ html: editors.html.getValue(), css: editors.css.getValue() });
  const history = createHistory(repo);
  const preview = createPreview({
    stage: $('#stage'), viewport: $('#viewport'), ruler: $('#ruler'), sizeLabel: $('#preview-size'), getContent,
  });
  const autosave = createAutosave({
    repo,
    history,
    getContent,
    onStatus: setStatus,
    onConflict: handleConflict,
    onError: handleSaveError,
    onSaved: checkQuota,
  });
  const layout = createLayout({
    settings,
    persist,
    onPreviewVisibility: (visible) => preview.setVisible(visible),
  });

  /* ---------- Indicadores ---------- */

  function setStatus(state) {
    const memory = repo.kind === 'memory';
    const node = $('#save-status');
    node.dataset.state = memory ? 'error' : state;
    node.querySelector('.save-label').textContent = memory ? 'Sem armazenamento' : STATUS_LABELS[state];
    if (state === 'saved') removeNotice('save');
  }

  function activeEditorName() {
    if (layout.mode() === 'mobile' && settings.mobileTab !== 'preview') return settings.mobileTab;
    if (!layout.isVisible(activeName)) return layout.isVisible('css') ? 'css' : 'html';
    return activeName;
  }

  function renderStatus() {
    const name = activeEditorName();
    const { line, column, selected } = cursors[name];
    const extra = selected ? ` (${selected} selecionados)` : '';
    for (const key of ['html', 'css']) $(`#pos-${key}`).textContent = `${cursors[key].line}:${cursors[key].column}`;
    $('#status-cursor').textContent = `${name.toUpperCase()}: linha ${line}, coluna ${column}${extra}`;
    if (editors.html && editors.css) {
      $('#status-size').textContent = `${(editors.html.length() + editors.css.length()).toLocaleString('pt-BR')} caracteres`;
    }
    $('#status-font').textContent = `${settings.fontSize} px`;
    $('#btn-wrap').setAttribute('aria-pressed', String(settings.wrap));
  }

  const renderProjectName = () => {
    $('#project-name').textContent = project.name;
    document.title = `${project.name} - Bancada`;
  };

  /* ---------- Editores ---------- */

  for (const name of ['html', 'css']) {
    editors[name] = createEditor({
      parent: $(`#editor-${name}`),
      language: name,
      settings,
      onChange: () => {
        autosave.markDirty();
        preview.schedule();
      },
      onCursor: (cursor) => {
        cursors[name] = cursor;
        renderStatus();
      },
      onFocus: () => {
        activeName = name;
        renderStatus();
      },
    });
  }
  // A fonte do código chega depois; o CodeMirror precisa medir os caracteres de novo.
  document.fonts?.addEventListener('loadingdone', () => {
    editors.html.remeasure();
    editors.css.remeasure();
  });

  /* ---------- Projetos ---------- */

  // Alterações que não chegaram ao banco antes de a aba fechar.
  async function recoverDrafts(record) {
    let current = record;
    for (const draft of drafts.list(record.id)) {
      try {
        const same = draft.html === current.html && draft.css === current.css;
        if (!same && draft.rev === current.rev) {
          await repo.addVersion(current.id, current, 'Antes de recuperar alterações');
          current = await repo.saveContent(current.id, draft, current.rev);
          toast('Recuperamos alterações que ainda não tinham sido gravadas.', { type: 'success', action: { label: 'Ver histórico', run: openHistory } });
        } else if (!same) {
          await repo.addVersion(current.id, draft, 'Rascunho recuperado');
          toast('Um rascunho não gravado foi guardado no histórico.', { action: { label: 'Ver histórico', run: openHistory } });
        }
        drafts.remove(draft.key);
      } catch (error) {
        console.error(error); // o rascunho fica guardado para a próxima tentativa
      }
    }
    return current;
  }

  function showProject(record) {
    project = record;
    autosave.detach();
    editors.html.load(record.html);
    editors.css.load(record.css);
    autosave.attach(record);
    preview.render(true);
    settings.lastProjectId = record.id;
    persist();
    renderProjectName();
    renderStatus();
    removeNotice('conflict');
    removeNotice('external');
  }

  async function openProject(id) {
    if (project?.id === id) return true;
    if (project) {
      await autosave.flush();
      if (autosave.hasUnsaved() && !autosave.emergency()) {
        toast('Há alterações que não puderam ser gravadas. Baixe um backup antes de trocar de projeto.', { type: 'error' });
        return false;
      }
    }
    let record = await repo.getProject(id);
    if (!record) {
      toast('Esse projeto não existe mais.', { type: 'error' });
      return false;
    }
    record = await recoverDrafts(record);
    if (project) await autosave.flush(); // o que foi digitado durante a leitura
    showProject(record);
    return true;
  }

  async function createAndOpen(data) {
    try {
      const record = await repo.createProject(data);
      return await openProject(record.id);
    } catch (error) {
      console.error(error);
      toast(isQuotaError(error) ? 'Sem espaço para um projeto novo. Baixe um backup e apague projetos antigos.' : 'Não foi possível criar o projeto.', { type: 'error' });
      return false;
    }
  }

  async function newProject() {
    const choice = await newProjectDialog();
    if (choice) await createAndOpen({ name: choice.name, ...templates[choice.template] });
  }

  async function duplicateProject(id) {
    const source = await repo.getProject(id);
    if (!source) return;
    const content = id === project.id ? getContent() : source;
    await repo.createProject({ name: `${source.name} (cópia)`, html: content.html, css: content.css });
    toast('Cópia criada.', { type: 'success' });
  }

  async function renameProject(id, name) {
    await repo.renameProject(id, name);
    if (id === project.id) {
      project = { ...project, name };
      renderProjectName();
    }
  }

  async function removeProject(target) {
    const choice = await deleteDialog(target);
    if (!choice) return false;
    if (choice === 'backup') await backupProjects([target.id]);
    const current = target.id === project.id;
    if (current) {
      await autosave.flush();
      autosave.detach();
    }
    await repo.deleteProject(target.id);
    drafts.clearProject(target.id);
    if (current) {
      const [next] = await repo.listProjects();
      showProject(next ?? await repo.createProject({ name: 'Novo projeto', ...templates.blank }));
    }
    toast(`“${target.name}” foi excluído.`);
    return true;
  }

  function openProjects() {
    projectsDialog({
      repo,
      currentId: () => project.id,
      onOpen: openProject,
      onRename: renameProject,
      onDuplicate: duplicateProject,
      onDelete: removeProject,
      onNew: newProject,
    });
  }

  /* ---------- Salvamento ---------- */

  async function saveNow() {
    const ok = await autosave.flush();
    if (!ok || repo.kind === 'memory') {
      toast('Não foi possível salvar no navegador. Baixe um backup para não perder o código.', { type: 'error', action: { label: 'Baixar backup', run: () => backupProjects([project.id]) } });
      return;
    }
    try {
      await history.manual(project.id, getContent());
      toast('Salvo e guardado no histórico.', { type: 'success', duration: 2200 });
    } catch (error) {
      console.error(error);
      toast('Código salvo, mas não houve espaço para criar a versão.', { type: 'error' });
    }
    navigator.storage?.persisted?.().then((already) => already || navigator.storage.persist?.()).catch(() => {});
  }

  function handleSaveError(error) {
    notice('save', isQuotaError(error)
      ? 'O armazenamento do navegador está cheio. Baixe um backup e apague projetos antigos.'
      : 'A última alteração não foi salva. Nova tentativa em alguns segundos.', {
      label: 'Baixar backup', run: () => backupProjects([project.id]),
    });
  }

  async function checkQuota() {
    if (Date.now() - lastQuotaCheck < 60_000) return;
    lastQuotaCheck = Date.now();
    const usage = await repo.usage().catch(() => null);
    if (usage && usage.ratio > 0.8) {
      notice('quota', `O armazenamento do navegador está ${Math.round(usage.ratio * 100)}% cheio. Faça um backup e apague projetos antigos.`, {
        label: 'Baixar backup', run: () => backupProjects(),
      });
    }
  }

  /* ---------- Conflito entre abas ---------- */

  function handleConflict(error) {
    const missing = error.name === 'MissingError';
    notice('conflict', `${error.message} O salvamento está pausado.`, { label: 'Resolver', run: () => resolveConflict(missing) });
    resolveConflict(missing);
  }

  async function resolveConflict(missing) {
    if (resolving) return;
    resolving = true;
    try {
      const choice = await conflictDialog(missing);
      if (!choice) {
        // O aviso fechado não pode deixar o usuário sem um caminho de volta.
        notice('conflict', 'O salvamento deste projeto está pausado.', { label: 'Resolver', run: () => resolveConflict(missing) });
        return;
      }
      const mine = getContent();
      const theirs = await repo.getProject(project.id);
      if (choice === 'copy' || !theirs) {
        const copy = await repo.createProject({ name: `${project.name} (minha cópia)`, ...mine });
        drafts.clear(project.id, autosave.tabId);
        showProject(copy);
      } else if (choice === 'theirs') {
        await repo.addVersion(project.id, mine, 'Sua versão, antes de carregar a da outra aba');
        drafts.clear(project.id, autosave.tabId);
        showProject(theirs);
      } else {
        await repo.addVersion(project.id, theirs, 'Versão da outra aba');
        autosave.rebase(theirs);
        await autosave.flush();
        removeNotice('conflict');
      }
    } catch (error) {
      console.error(error);
      toast('Não foi possível resolver agora. Baixe um backup antes de tentar de novo.', { type: 'error' });
    } finally {
      resolving = false;
    }
  }

  async function checkExternalChange() {
    if (!project || autosave.isBlocked() || autosave.hasUnsaved()) return;
    const stored = await repo.getProject(project.id);
    if (!stored || stored.rev === autosave.rev()) return;
    notice('external', 'Este projeto foi alterado em outra aba.', {
      label: 'Carregar alterações',
      run: async () => {
        await repo.addVersion(project.id, getContent(), 'Antes de carregar a outra aba');
        showProject(await repo.getProject(project.id));
      },
    });
  }

  /* ---------- Histórico ---------- */

  async function restoreVersion(version) {
    await autosave.flush();
    await repo.addVersion(project.id, getContent(), 'Antes de restaurar');
    editors.html.replace(version.html);
    editors.css.replace(version.css);
    preview.render();
    await autosave.flush();
    toast('Versão restaurada. A anterior está no histórico.', { type: 'success' });
  }

  function openHistory() {
    autosave.flush().then(() => historyDialog({
      repo,
      projectId: project.id,
      onRestore: restoreVersion,
      onCopy: (version) => createAndOpen({ name: `${project.name} (versão antiga)`, html: version.html, css: version.css }),
      onSaveNow: saveNow,
    }));
  }

  /* ---------- Exportar e importar ---------- */

  async function backupProjects(ids) {
    try {
      const data = await buildBackup(repo, { ids, overrides: { [project.id]: getContent() } });
      const name = ids?.length === 1
        ? `${slug(data.projects[0].name)}.bancada.json`
        : `bancada-backup-${new Date().toLocaleDateString('sv')}.json`;
      download(name, JSON.stringify(data, null, 2), 'application/json');
    } catch (error) {
      console.error(error);
      toast('Não foi possível gerar o backup.', { type: 'error' });
    }
  }

  const exportItems = () => [
    { icon: 'file', label: 'Arquivo HTML', hint: 'index.html', run: () => download('index.html', editors.html.getValue(), 'text/html') },
    { icon: 'file', label: 'Arquivo CSS', hint: 'style.css', run: () => download('style.css', editors.css.getValue(), 'text/css') },
    {
      icon: 'export',
      label: 'Página única',
      hint: 'HTML com o CSS incorporado',
      run: () => download(`${slug(project.name)}.html`, composeDocument(editors.html.getValue(), editors.css.getValue(), { title: project.name }), 'text/html'),
    },
    '-',
    { icon: 'package', label: 'Backup deste projeto', hint: 'JSON com o histórico', run: () => backupProjects([project.id]) },
    { icon: 'package', label: 'Backup de tudo', hint: 'Todos os projetos em um JSON', run: () => backupProjects() },
  ];

  async function importFiles(files) {
    const code = {};
    let firstImported = null;
    for (const file of files) {
      try {
        if (/\.json$/i.test(file.name)) {
          const parsed = parseBackup(await readText(file));
          const { count, firstId } = await restoreBackup(repo, parsed);
          firstImported ??= firstId;
          toast(`${count} ${count === 1 ? 'projeto importado' : 'projetos importados'} de ${file.name}.`, { type: 'success' });
        } else if (/\.(html?|css)$/i.test(file.name)) {
          const kind = /\.css$/i.test(file.name) ? 'css' : 'html';
          if (code[kind]) throw new Error(`Já há um arquivo ${kind.toUpperCase()} na seleção. Importe um de cada vez.`);
          code[kind] = { name: file.name, text: await readText(file) };
        } else {
          throw new Error('Tipo não aceito. Use .json, .html ou .css.');
        }
      } catch (error) {
        console.error(error);
        toast(`${file.name}: ${error.message}`, { type: 'error', duration: 9000 });
      }
    }

    if (!code.html && !code.css) {
      if (firstImported) await openProject(firstImported);
      return;
    }
    const choice = await importCodeDialog({ files: code, projectName: project.name });
    if (choice === 'new') {
      await createAndOpen({
        name: (code.html ?? code.css).name.replace(/\.[^.]+$/, ''),
        html: code.html?.text ?? '',
        css: code.css?.text ?? '',
      });
    } else if (choice === 'replace') {
      try {
        await repo.addVersion(project.id, getContent(), 'Antes de importar arquivos');
      } catch (error) {
        console.error(error);
        toast('Sem espaço para guardar a versão atual, então nada foi substituído.', { type: 'error' });
        return;
      }
      if (code.html) editors.html.replace(code.html.text);
      if (code.css) editors.css.replace(code.css.text);
      preview.render();
      await autosave.flush();
      toast('Código importado.', { type: 'success' });
    }
  }

  /* ---------- Aparência ---------- */

  function changeSettings(patch) {
    Object.assign(settings, patch);
    persist();
    applyAppearance(settings);
    editors.html.applySettings(settings);
    editors.css.applySettings(settings);
    layout.apply();
    renderStatus();
  }

  const changeFont = (delta) => changeSettings({
    fontSize: delta === 0 ? defaultSettings().fontSize : clampFont(settings.fontSize + delta),
  });

  function resetAppearance() {
    const { lastProjectId } = settings;
    changeSettings({ ...defaultSettings(), lastProjectId });
    setDevice(settings.device);
    layout.reset();
    toast('Aparência padrão restaurada.');
  }

  function setDevice(name) {
    settings.device = name;
    persist();
    preview.setDevice(name);
    for (const node of document.querySelectorAll('[data-device]')) {
      node.setAttribute('aria-pressed', String(node.dataset.device === name));
    }
  }

  const openSettings = () => settingsDialog({
    settings, repo, onChange: changeSettings, onReset: resetAppearance, onBackupAll: () => backupProjects(),
  });

  /* ---------- Controles ---------- */

  $('#btn-projects').addEventListener('click', openProjects);
  $('#btn-new').addEventListener('click', newProject);
  $('#btn-history').addEventListener('click', openHistory);
  $('#btn-settings').addEventListener('click', openSettings);
  const fileInput = $('#file-input');
  $('#btn-import').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const files = [...fileInput.files];
    fileInput.value = '';
    await importFiles(files);
  });
  createMenu($('#btn-export'), exportItems);
  createMenu($('#btn-more'), () => [
    { icon: 'plus', label: 'Novo projeto', run: newProject },
    { icon: 'import', label: 'Importar', run: () => fileInput.click() },
    { icon: 'history', label: 'Histórico de versões', run: openHistory },
    { icon: 'settings', label: 'Configurações', run: openSettings },
    '-',
    ...exportItems(),
  ]);

  for (const node of document.querySelectorAll('[data-cmd]')) {
    node.addEventListener('click', () => {
      const editor = editors[node.dataset.editor];
      activeName = node.dataset.editor;
      if (node.dataset.cmd === 'undo') editor.undo();
      else if (node.dataset.cmd === 'redo') editor.redo();
      else editor.openSearch();
      renderStatus();
    });
  }
  for (const node of document.querySelectorAll('[data-toggle]')) {
    node.addEventListener('click', () => { layout.toggle(node.dataset.toggle); renderStatus(); });
  }
  for (const node of document.querySelectorAll('[data-maximize]')) {
    node.addEventListener('click', () => { layout.maximize(node.dataset.maximize); renderStatus(); });
  }
  for (const node of document.querySelectorAll('[data-tab]')) {
    node.addEventListener('click', () => { layout.setTab(node.dataset.tab); renderStatus(); });
  }
  for (const node of document.querySelectorAll('[data-device]')) {
    node.addEventListener('click', () => setDevice(node.dataset.device));
  }
  $('#btn-hide-preview').addEventListener('click', () => {
    if (!settings.shown.html && !settings.shown.css) settings.shown = { ...settings.shown, html: true, css: true };
    layout.toggle('preview');
    if (layout.isVisible('preview')) layout.toggle('preview'); // estava expandida
    toast('Pré-visualização recolhida.', { action: { label: 'Mostrar', run: () => { if (!layout.isVisible('preview')) layout.toggle('preview'); } } });
  });
  $('#btn-refresh').addEventListener('click', () => preview.render(true));
  $('#btn-wrap').addEventListener('click', () => changeSettings({ wrap: !settings.wrap }));
  $('#btn-font-down').addEventListener('click', () => changeFont(-1));
  $('#btn-font-up').addEventListener('click', () => changeFont(1));

  // Teclas difíceis no teclado do celular. Não tiram o foco, então o teclado continua aberto.
  $('#symbol-bar').append(...SYMBOLS.map((symbol) => el('button', {
    type: 'button',
    text: symbol,
    onpointerdown: (event) => event.preventDefault(),
    onclick: () => {
      const editor = editors[activeEditorName()];
      if (symbol === 'Tab') editor.indent();
      else editor.type(symbol);
    },
  })));

  window.addEventListener('keydown', (event) => {
    // AltGr chega como Ctrl+Alt em teclados brasileiros; não é atalho.
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === 's') {
      event.preventDefault();
      saveNow();
      return;
    }
    if (document.querySelector('dialog[open]')) return;
    const inEditor = event.target instanceof Element && event.target.closest('.cm-editor');
    const inField = event.target instanceof Element && event.target.closest('input, textarea, select');
    if (key === '+' || key === '=' || event.code === 'NumpadAdd') {
      event.preventDefault();
      changeFont(1);
    } else if (key === '-' || key === '_' || event.code === 'NumpadSubtract') {
      event.preventDefault();
      changeFont(-1);
    } else if (key === '0') {
      event.preventDefault();
      changeFont(0);
    } else if (!inEditor && !inField) {
      // Dentro do editor, o CodeMirror cuida destes atalhos.
      const editor = editors[activeEditorName()];
      if (key === 'f') { event.preventDefault(); editor.openSearch(); }
      else if (key === 'z') { event.preventDefault(); if (event.shiftKey) editor.redo(); else editor.undo(); }
    }
  }, true);

  /* ---------- Proteção ao sair ---------- */

  const protect = () => {
    autosave.emergency();
    autosave.flush();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') protect();
    else checkExternalChange();
  });
  window.addEventListener('focus', checkExternalChange);
  window.addEventListener('pagehide', protect);
  window.addEventListener('beforeunload', (event) => {
    // Só interrompe a saída se não houver como garantir uma cópia do que está na tela.
    const copied = autosave.emergency();
    const atRisk = !copied || (repo.kind === 'memory' && getContent().html + getContent().css !== '');
    if (atRisk) {
      event.preventDefault();
      event.returnValue = '';
    }
  });

  /* ---------- Abertura ---------- */

  setDevice(settings.device);
  layout.apply();
  editors.html.applySettings(settings);
  editors.css.applySettings(settings);

  const projects = await repo.listProjects();
  const last = projects.find((p) => p.id === settings.lastProjectId) ?? projects[0];
  const initial = last ?? await repo.createProject({ name: 'Meu primeiro projeto', ...templates.welcome });
  await openProject(initial.id);

  if (repo.kind === 'memory') {
    notice('memory', 'O navegador bloqueou o armazenamento. O código será perdido ao fechar a aba.', {
      label: 'Baixar backup', run: () => backupProjects([project.id]),
    });
  }
  checkQuota();
}

main().catch((error) => {
  showBootError('O editor não abriu', 'Recarregue a página. Seus projetos não foram apagados.', error);
});
