// Conteúdo dos diálogos: projetos, histórico, configurações, importação e conflito.
import { button, confirmDialog, el, formatBytes, formatDate, iconButton, openDialog, promptDialog, toast } from './ui.js';
import { FONT_MAX, FONT_MIN } from './settings.js';

function radio(name, value, title, hint, checked) {
  return el('label', { class: 'choice' },
    el('input', { type: 'radio', name, value, checked }),
    el('span', {}, title, el('small', { text: hint })));
}

export function newProjectDialog() {
  const input = el('input', { type: 'text', maxlength: '80', value: 'Novo projeto', autocomplete: 'off' });
  const form = el('form', {},
    el('label', { class: 'field' }, el('span', { text: 'Nome' }), input),
    el('fieldset', {},
      el('legend', { text: 'Começar com' }),
      radio('template', 'basic', 'Página básica', 'Documento HTML completo com um CSS inicial', true),
      radio('template', 'blank', 'Arquivos em branco', 'HTML e CSS vazios', false)));
  const value = () => ({ name: input.value.trim() || 'Novo projeto', template: new FormData(form).get('template') });
  const handle = openDialog({
    title: 'Novo projeto',
    content: form,
    actions: [{ label: 'Cancelar', value: null }, { label: 'Criar projeto', value, kind: 'primary' }],
  });
  form.addEventListener('submit', (event) => event.preventDefault());
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); handle.close(value()); }
  });
  input.select();
  return handle.result;
}

export function projectsDialog({ repo, currentId, onOpen, onRename, onDuplicate, onDelete, onNew }) {
  const list = el('ul', { class: 'list' });
  const handle = openDialog({
    title: 'Seus projetos',
    content: list,
    actions: [{ label: 'Novo projeto', value: 'new', kind: 'primary' }],
  });
  handle.result.then((value) => { if (value === 'new') onNew(); });

  async function refresh() {
    const projects = await repo.listProjects();
    list.replaceChildren(...projects.map((project) => el('li', { class: 'row' },
      el('button', {
        type: 'button',
        class: 'row-main',
        'aria-current': project.id === currentId() ? 'true' : null,
        onclick: () => { handle.close(); onOpen(project.id); },
      },
      el('strong', { text: project.name }),
      el('small', { text: `Alterado em ${formatDate(project.updatedAt)}, ${formatBytes(project.html.length + project.css.length)}` })),
      iconButton('pencil', `Renomear ${project.name}`, async () => {
        const name = await promptDialog({ title: 'Renomear projeto', label: 'Nome', value: project.name, confirmLabel: 'Renomear' });
        if (name) { await onRename(project.id, name); refresh(); }
      }),
      iconButton('copy', `Duplicar ${project.name}`, async () => { await onDuplicate(project.id); refresh(); }),
      iconButton('trash', `Excluir ${project.name}`, async () => { if (await onDelete(project)) refresh(); }))));
  }
  refresh();
}

export function historyDialog({ repo, projectId, onRestore, onCopy, onSaveNow }) {
  const list = el('ul', { class: 'list' });
  const detail = el('div', { class: 'history-detail' });
  const handle = openDialog({
    title: 'Histórico de versões',
    content: el('div', { class: 'history' }, list, detail),
    wide: true,
    actions: [{ label: 'Guardar versão atual', value: () => 'snapshot' }],
  });
  handle.result.then((value) => { if (value === 'snapshot') onSaveNow(); });

  function show(version) {
    const code = el('pre', { class: 'code-view', tabindex: '0' });
    const tabs = el('div', { class: 'segmented', role: 'group', 'aria-label': 'Arquivo da versão' });
    const choose = (key) => {
      code.textContent = version[key] || '(vazio)';
      for (const tab of tabs.children) tab.setAttribute('aria-pressed', String(tab.dataset.key === key));
    };
    for (const key of ['html', 'css']) {
      tabs.append(el('button', { type: 'button', 'data-key': key, text: key.toUpperCase(), onclick: () => choose(key) }));
    }
    detail.replaceChildren(
      el('div', { class: 'history-bar' },
        tabs,
        button('Abrir como cópia', () => { handle.close(); onCopy(version); }),
        button('Restaurar', () => { handle.close(); onRestore(version); }, 'btn btn--primary')),
      code,
    );
    choose('html');
  }

  repo.listVersions(projectId).then((versions) => {
    if (!versions.length) {
      detail.replaceChildren(el('p', {
        class: 'empty',
        text: 'Ainda não há versões. Elas são criadas enquanto você edita, ou na hora com Ctrl+S.',
      }));
      return;
    }
    const rows = versions.map((version) => el('li', { class: 'row' },
      el('button', {
        type: 'button',
        class: 'row-main',
        onclick: (event) => {
          for (const other of list.querySelectorAll('[aria-current]')) other.removeAttribute('aria-current');
          event.currentTarget.setAttribute('aria-current', 'true');
          show(version);
        },
      },
      el('strong', { text: formatDate(version.createdAt) }),
      el('small', { text: `${version.reason}, ${formatBytes(version.html.length + version.css.length)}` }))));
    list.replaceChildren(...rows);
    rows[0].firstElementChild.click();
  });
}

function select(label, value, options, onChange) {
  const node = el('select', { onchange: (event) => onChange(event.target.value) },
    options.map(([optionValue, text]) => el('option', { value: optionValue, text, selected: String(value) === String(optionValue) })));
  return el('label', { class: 'field' }, el('span', { text: label }), node);
}

export async function settingsDialog({ settings, repo, onChange, onReset, onBackupAll }) {
  const sizes = [];
  for (let size = FONT_MIN; size <= FONT_MAX; size += 1) sizes.push([size, `${size} px`]);

  const storageText = el('p', { text: 'Calculando o espaço usado…' });
  const persistButton = button('Pedir proteção contra limpeza automática', async () => {
    const granted = await navigator.storage.persist();
    toast(granted ? 'Armazenamento protegido.' : 'O navegador não concedeu a proteção agora. Mantenha backups.', { type: granted ? 'success' : 'info' });
    persistButton.disabled = granted;
  });

  let reset = false;
  const content = el('div', {},
    el('section', { class: 'settings-section' },
      el('h3', { text: 'Aparência e edição' }),
      el('div', { class: 'settings-grid' },
        select('Tema', settings.theme, [['dark', 'Escuro'], ['light', 'Claro']], (v) => onChange({ theme: v })),
        select('Disposição no desktop', settings.arrangement, [['columns', 'Três colunas'], ['stacked', 'Editores empilhados']], (v) => onChange({ arrangement: v })),
        select('Tamanho da fonte', settings.fontSize, sizes, (v) => onChange({ fontSize: Number(v) })),
        select('Espaçamento das linhas', settings.lineHeight, [[1.35, 'Compacto'], [1.6, 'Normal'], [1.9, 'Amplo']], (v) => onChange({ lineHeight: Number(v) })),
        select('Recuo', settings.tabSize, [[2, '2 espaços'], [4, '4 espaços']], (v) => onChange({ tabSize: Number(v) })),
        select('Linhas longas', settings.wrap ? 'wrap' : 'scroll', [['scroll', 'Rolar para o lado'], ['wrap', 'Quebrar linha']], (v) => onChange({ wrap: v === 'wrap' }))),
      el('div', { class: 'button-row' }, button('Restaurar aparência padrão', () => { reset = true; handle.close(); }))),
    el('section', { class: 'settings-section' },
      el('h3', { text: 'Armazenamento' }),
      storageText,
      el('div', { class: 'button-row' }, button('Baixar backup de tudo', onBackupAll), persistButton)),
    el('section', { class: 'settings-section' },
      el('h3', { text: 'Atalhos' }),
      el('dl', { class: 'shortcuts' }, [
        ['Ctrl S', 'Salvar agora e guardar uma versão'],
        ['Ctrl Z', 'Desfazer'],
        ['Ctrl Shift Z', 'Refazer'],
        ['Ctrl F', 'Pesquisar no editor'],
        ['Ctrl +  Ctrl -', 'Aumentar ou diminuir a fonte'],
        ['Ctrl 0', 'Voltar a fonte ao padrão'],
        ['Ctrl /', 'Comentar a linha'],
        ['Esc, Tab', 'Sair do editor com o teclado'],
      ].map(([keys, text]) => [el('dt', {}, el('kbd', { text: keys })), el('dd', { text })]))));

  const handle = openDialog({ title: 'Configurações', content });
  handle.result.then(() => { if (reset) onReset(); });

  persistButton.hidden = !navigator.storage?.persist || repo.kind === 'memory';
  const [usage, persisted] = await Promise.all([repo.usage(), navigator.storage?.persisted?.() ?? false]);
  persistButton.disabled = persisted;
  const where = { indexeddb: 'IndexedDB', localstorage: 'localStorage', memory: 'memória (nada fica salvo)' }[repo.kind];
  storageText.textContent = usage
    ? `Projetos em ${where}: ${formatBytes(usage.used)} usados de ${formatBytes(usage.quota)} disponíveis. ${persisted ? 'Protegido contra limpeza automática.' : 'Sem proteção contra limpeza automática.'}`
    : `Projetos em ${where}.`;
}

export function importCodeDialog({ files, projectName }) {
  const names = [files.html?.name, files.css?.name].filter(Boolean).join(' e ');
  const targets = [files.html && 'o HTML', files.css && 'o CSS'].filter(Boolean).join(' e ');
  return openDialog({
    title: `Importar ${names}`,
    content: [
      el('p', { text: 'Onde o código deve entrar?' }),
      el('p', { text: `Substituir troca ${targets} de “${projectName}”. A versão atual vai antes para o histórico.` }),
    ],
    actions: [
      { label: 'Cancelar', value: null },
      { label: 'Substituir no projeto atual', value: 'replace', kind: 'danger' },
      { label: 'Criar um projeto novo', value: 'new', kind: 'primary' },
    ],
  }).result;
}

export function conflictDialog(missing) {
  return openDialog({
    title: missing ? 'Projeto excluído em outra aba' : 'Projeto alterado em outra aba',
    content: el('p', {
      text: missing
        ? 'O código desta tela continua aqui. Salve-o como um projeto novo para não perdê-lo.'
        : 'As duas versões serão preservadas. Escolha qual fica no projeto; a outra vai para o histórico ou vira uma cópia.',
    }),
    actions: missing
      ? [{ label: 'Salvar como projeto novo', value: 'copy', kind: 'primary' }]
      : [
        { label: 'Usar a da outra aba', value: 'theirs' },
        { label: 'Salvar a minha como cópia', value: 'copy' },
        { label: 'Manter a minha', value: 'mine', kind: 'primary' },
      ],
  }).result;
}

export function deleteDialog(project) {
  return confirmDialog({
    title: `Excluir “${project.name}”?`,
    message: 'O código e o histórico deste projeto serão apagados do navegador. Não dá para desfazer.',
    confirmLabel: 'Excluir',
    danger: true,
    extra: [{ label: 'Baixar backup e excluir', value: 'backup' }],
  });
}
