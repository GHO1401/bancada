// Máquina de estados do salvamento: pendente, salvando, salvo ou falhou.
import { drafts, uid } from './storage.js';

const DEBOUNCE = 700;
const MAX_WAIT = 4000;
const RETRY = 5000;

export function createAutosave({ repo, history, getContent, onStatus, onConflict, onError, onSaved }) {
  const tabId = uid();
  let project = null;          // { id, rev }
  let saved = { html: '', css: '' };
  let dirty = false;
  let blocked = false;         // conflito entre abas à espera de decisão
  let saving = null;
  let timer = 0;
  let maxTimer = 0;

  function clearTimers() {
    clearTimeout(timer);
    clearTimeout(maxTimer);
    timer = 0;
    maxTimer = 0;
  }

  const writeDraft = () => drafts.write(project.id, tabId, {
    ...getContent(), rev: project.rev, ts: Date.now(),
  });

  async function save() {
    const target = project;
    const content = getContent();
    if (content.html === saved.html && content.css === saved.css) {
      dirty = false;
      drafts.clear(target.id, tabId);
      onStatus('saved');
      return true;
    }
    dirty = false;
    onStatus('saving');
    try {
      // Uma falha no histórico não pode impedir a gravação do código atual.
      await history.beforeSave(target.id, saved, content).catch(console.warn);
      const record = await repo.saveContent(target.id, content, target.rev);
      target.rev = record.rev;
      if (target === project) saved = content;
      drafts.clear(target.id, tabId);
      await history.afterSave(target.id, content).catch(console.warn);
      onStatus(dirty ? 'pending' : 'saved');
      onSaved?.();
      return true;
    } catch (error) {
      console.error(error);
      dirty = true;
      writeDraft();
      onStatus('error');
      if (error.name === 'ConflictError' || error.name === 'MissingError') {
        blocked = true;
        clearTimers();
        onConflict(error);
      } else {
        onError(error);
        clearTimeout(timer);
        timer = setTimeout(flush, RETRY);
      }
      return false;
    }
  }

  // Grava agora. Devolve true quando tudo o que está na tela está no armazenamento.
  async function flush() {
    clearTimers();
    while (saving) await saving;
    if (!project || blocked) return !dirty;
    if (!dirty) return true;
    saving = save().finally(() => { saving = null; });
    return saving;
  }

  return {
    tabId,
    flush,

    attach(record) {
      clearTimers();
      project = { id: record.id, rev: record.rev };
      saved = { html: record.html, css: record.css };
      dirty = false;
      blocked = false;
      onStatus('saved');
    },

    detach() {
      clearTimers();
      project = null;
      dirty = false;
    },

    // Passa a considerar `record` como base; o conteúdo da tela será gravado por cima.
    rebase(record) {
      project = { id: record.id, rev: record.rev };
      saved = { html: record.html, css: record.css };
      blocked = false;
      dirty = true;
    },

    markDirty() {
      if (!project) return;
      dirty = true;
      if (blocked) {
        writeDraft();
        onStatus('error');
        return;
      }
      onStatus('pending');
      clearTimeout(timer);
      timer = setTimeout(flush, DEBOUNCE);
      maxTimer ||= setTimeout(flush, MAX_WAIT);
    },

    // Cópia síncrona para quando a página pode desaparecer a qualquer momento.
    emergency() {
      if (!project || (!dirty && !saving)) return true;
      return writeDraft();
    },

    hasUnsaved: () => dirty || Boolean(saving),
    isBlocked: () => blocked,
    rev: () => project?.rev,
  };
}
