// Exportação de arquivos e backup/restauração em JSON.

const FORMAT = 'bancada-backup';
const FORMAT_VERSION = 1;
export const MAX_IMPORT_BYTES = 30 * 1024 * 1024;

const normalize = (text) => text.replace(/\r\n?/g, '\n');

export function slug(name) {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'projeto';
}

export function download(filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export async function readText(file) {
  if (file.size > MAX_IMPORT_BYTES) throw new Error('O arquivo passa de 30 MB.');
  return normalize(await file.text());
}

/* `overrides` troca o conteúdo salvo pelo que está na tela (útil se a gravação falhou). */
export async function buildBackup(repo, { ids, overrides = {} } = {}) {
  const projects = (await repo.listProjects()).filter((p) => !ids || ids.includes(p.id));
  const entries = [];
  for (const project of projects) {
    const { name, html, css, createdAt, updatedAt } = { ...project, ...overrides[project.id] };
    const versions = (await repo.listVersions(project.id)).map((v) => ({
      html: v.html, css: v.css, reason: v.reason, manual: Boolean(v.manual), createdAt: v.createdAt,
    }));
    entries.push({ name, html, css, createdAt, updatedAt, versions });
  }
  return { format: FORMAT, version: FORMAT_VERSION, exportedAt: new Date().toISOString(), projects: entries };
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const time = (value) => (Number.isFinite(value) && value > 0 ? value : undefined);

// Valida o arquivo inteiro antes de gravar qualquer coisa.
export function parseBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Não é um JSON válido. O arquivo pode estar incompleto ou corrompido.');
  }
  if (!isObject(data) || data.format !== FORMAT) throw new Error('Este JSON não é um backup da Bancada.');
  if (data.version !== FORMAT_VERSION) throw new Error('Backup de uma versão diferente do editor. Atualize a página e tente de novo.');
  if (!Array.isArray(data.projects) || data.projects.length === 0) throw new Error('O backup não contém projetos.');

  return data.projects.map((project, index) => {
    const label = `Projeto ${index + 1}`;
    if (!isObject(project) || typeof project.html !== 'string' || typeof project.css !== 'string') {
      throw new Error(`${label}: falta o HTML ou o CSS.`);
    }
    if (project.versions !== undefined && !Array.isArray(project.versions)) {
      throw new Error(`${label}: o histórico está em formato inválido.`);
    }
    const versions = (project.versions ?? []).map((version) => {
      if (!isObject(version) || typeof version.html !== 'string' || typeof version.css !== 'string') {
        throw new Error(`${label}: há uma versão sem HTML ou CSS.`);
      }
      return {
        html: normalize(version.html),
        css: normalize(version.css),
        reason: typeof version.reason === 'string' ? version.reason.slice(0, 120) : 'Importada',
        manual: Boolean(version.manual),
        createdAt: time(version.createdAt) ?? Date.now(),
      };
    });
    const name = typeof project.name === 'string' ? project.name.trim().slice(0, 80) : '';
    return {
      name: name || label,
      html: normalize(project.html),
      css: normalize(project.css),
      createdAt: time(project.createdAt),
      updatedAt: time(project.updatedAt),
      versions,
    };
  });
}

// Restaurar sempre cria projetos novos: nada existente é substituído.
export async function restoreBackup(repo, projects) {
  const names = new Set((await repo.listProjects()).map((p) => p.name));
  let firstId = null;
  let count = 0;
  for (const { versions, ...project } of projects) {
    let name = project.name;
    for (let n = 1; names.has(name); n += 1) {
      name = `${project.name} (importado${n > 1 ? ` ${n}` : ''})`;
    }
    names.add(name);
    try {
      const created = await repo.createProject({ ...project, name });
      firstId ??= created.id;
      count += 1;
      for (const version of [...versions].sort((a, b) => a.createdAt - b.createdAt)) {
        await repo.addVersion(created.id, version, version.reason, version);
      }
    } catch (error) {
      console.error(error);
      throw new Error(`A importação parou depois de ${count} de ${projects.length} projetos: falta espaço ou o navegador bloqueou a gravação.`);
    }
  }
  return { count, firstId };
}
