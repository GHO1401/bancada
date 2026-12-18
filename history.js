// Decide quando vale a pena guardar uma versão. Nunca uma por tecla.

const INTERVAL = 5 * 60 * 1000;

// Quantos caracteres do texto anterior desapareceram, ignorando o começo e o fim em comum.
function removedLength(before, after) {
  const limit = Math.min(before.length, after.length);
  let start = 0;
  while (start < limit && before[start] === after[start]) start += 1;
  let end = 0;
  while (end < limit - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end += 1;
  return before.length - start - end;
}

const isBigRemoval = (before, after) => {
  const removed = removedLength(before, after);
  return removed > 300 && removed > before.length * 0.25;
};

export function createHistory(repo) {
  const lastSnapshot = new Map();
  const mark = (id) => lastSnapshot.set(id, Date.now());

  return {
    async beforeSave(id, previous, next) {
      if (!lastSnapshot.has(id)) {
        await repo.addVersion(id, previous, 'Antes das edições desta sessão');
        mark(id);
      } else if (isBigRemoval(previous.html, next.html) || isBigRemoval(previous.css, next.css)) {
        await repo.addVersion(id, previous, 'Antes de apagar um trecho grande');
        mark(id);
      }
    },

    async afterSave(id, content) {
      if (Date.now() - (lastSnapshot.get(id) ?? Date.now()) >= INTERVAL) {
        await repo.addVersion(id, content, 'Automática');
        mark(id);
      }
    },

    async manual(id, content) {
      const version = await repo.addVersion(id, content, 'Salva por você', { manual: true });
      mark(id);
      return version;
    },
  };
}
