// Junta HTML e CSS num documento, sem reformatar o código do usuário.

const OWN_STYLESHEET = /^(\.\/)?style\.css$/i;

const escapeCss = (css) => css.replace(/<\/(style)/gi, '<\\/$1');
const escapeText = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');

// Apaga comentários e o miolo de script, style etc. sem mudar as posições,
// para que tags escritas ali dentro não sejam confundidas com tags reais.
function mask(html) {
  return html.replace(
    /<!--[\s\S]*?(?:-->|$)|(<(script|style|textarea|title|template)\b[^>]*>)([\s\S]*?)(?=<\/\2\s*>|$)/gi,
    (match, open, name, body) => (open ? open + ' '.repeat(body.length) : ' '.repeat(match.length)),
  );
}

function attribute(tag, name) {
  const found = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return found ? (found[1] ?? found[2] ?? found[3]) : '';
}

function applyEdits(source, edits) {
  return edits
    .sort((a, b) => b.from - a.from || b.order - a.order)
    .reduce((text, edit) => text.slice(0, edit.from) + edit.text + text.slice(edit.to), source);
}

export function composeDocument(html, css, { title = 'Documento', marker = false } = {}) {
  // Na pré-visualização a tag <style> existe mesmo vazia, para receber atualizações.
  const style = marker || css.trim()
    ? `<style${marker ? ' data-bancada' : ''}>\n${escapeCss(css)}\n</style>\n`
    : '';
  const masked = mask(html);
  const isDocument = /<!doctype\s|<html[\s>]|<head[\s>]|<body[\s>]/i.test(masked);

  if (!isDocument) {
    return '<!DOCTYPE html>\n<html lang="pt-BR">\n<head>\n<meta charset="utf-8">\n'
      + '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
      + `<title>${escapeText(title)}</title>\n${style}</head>\n<body>\n${html}\n</body>\n</html>\n`;
  }

  const edits = [];
  const insert = (at, text, order = 0) => edits.push({ from: at, to: at, text, order });
  const after = (match) => match.index + match[0].length;

  const headOpen = /<head(?:\s[^>]*)?>/i.exec(masked);
  const headClose = /<\/head\s*>/i.exec(masked);
  const htmlOpen = /<html(?:\s[^>]*)?>/i.exec(masked);
  const bodyOpen = /<body(?:\s[^>]*)?>/i.exec(masked);
  const doctype = /<!doctype[^>]*>/i.exec(masked);
  const charset = /<meta\s[^>]*charset/i.test(masked) ? '' : '<meta charset="utf-8">\n';

  // Um <link> para o próprio style.css é substituído no lugar, mantendo a ordem da cascata.
  const links = [...masked.matchAll(/<link\b[^>]*>/gi)].filter((match) => {
    const tag = html.slice(match.index, after(match));
    return /stylesheet/i.test(attribute(tag, 'rel')) && OWN_STYLESHEET.test(attribute(tag, 'href'));
  });
  links.forEach((match, i) => {
    edits.push({ from: match.index, to: after(match), text: i === 0 ? style.trimEnd() : '', order: 0 });
  });
  const pendingStyle = links.length ? '' : style;

  if (headOpen) {
    if (charset) insert(after(headOpen), `\n${charset.trimEnd()}`);
    if (pendingStyle) {
      const at = headClose?.index ?? (bodyOpen?.index ?? after(headOpen));
      insert(at, pendingStyle, 1);
    }
  } else {
    const content = charset + pendingStyle;
    if (content) {
      if (headClose) insert(headClose.index, content);
      else {
        const at = htmlOpen ? after(htmlOpen) : (bodyOpen?.index ?? (doctype ? after(doctype) : 0));
        insert(at, `\n<head>\n${content}</head>\n`);
      }
    }
  }

  const result = applyEdits(html, edits);
  return doctype ? result : `<!DOCTYPE html>\n${result}`;
}
