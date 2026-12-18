// Pré-visualização em um iframe sem scripts, com dois quadros para não piscar.
import { composeDocument } from './compose.js';

const WIDTHS = { desktop: 1280, tablet: 768, mobile: 390 };

export function createPreview({ stage, viewport, ruler, sizeLabel, getContent }) {
  let [front, back] = viewport.querySelectorAll('iframe');
  let shown = null;        // conteúdo que está (ou vai estar) no quadro visível
  let loading = false;
  let visible = true;
  let stale = false;
  let timer = 0;
  let device = 'fit';

  // Links externos não abrem (pop-ups estão bloqueados) e âncoras continuam funcionando.
  function guardLinks(doc) {
    for (const link of doc.querySelectorAll('a[href], area[href]')) {
      const href = link.getAttribute('href');
      if (href.startsWith('#')) link.setAttribute('href', `about:srcdoc${href}`);
      else link.setAttribute('target', '_blank');
    }
  }

  function load(content) {
    const scroll = {
      x: front.contentWindow?.scrollX ?? 0,
      y: front.contentWindow?.scrollY ?? 0,
    };
    shown = content;
    loading = true;
    back.onload = () => {
      back.onload = null;
      loading = false;
      if (back.contentDocument) {
        guardLinks(back.contentDocument);
        back.contentWindow.scrollTo({ left: scroll.x, top: scroll.y, behavior: 'instant' });
      }
      swap();
    };
    back.srcdoc = composeDocument(content.html, content.css, { marker: true });
  }

  function swap() {
    [front, back] = [back, front];
    front.classList.add('is-front');
    front.removeAttribute('aria-hidden');
    front.removeAttribute('tabindex');
    front.title = 'Resultado do HTML e CSS';
    back.classList.remove('is-front');
    back.setAttribute('aria-hidden', 'true');
    back.setAttribute('tabindex', '-1');
    back.title = 'Próximo resultado';
    back.srcdoc = '';
  }

  function render(force = false) {
    clearTimeout(timer);
    if (!visible) {
      stale = true;
      return;
    }
    stale = false;
    const content = getContent();
    if (!force && shown && content.html === shown.html) {
      if (content.css === shown.css) return;
      // Só o CSS mudou: troca o conteúdo do <style> sem recarregar o documento.
      const style = loading ? null : front.contentDocument?.querySelector('style[data-bancada]');
      if (style) {
        style.textContent = content.css;
        shown = content;
        return;
      }
    }
    load(content);
  }

  function drawRuler(width, scale, offset) {
    ruler.style.left = `${offset}px`;
    ruler.style.width = `${width * scale}px`;
    ruler.style.setProperty('--step', `${100 * scale}px`);
    ruler.style.setProperty('--minor', `${(scale < 0.4 ? 50 : 10) * scale}px`);
    const every = scale < 0.35 ? 400 : scale < 0.7 ? 200 : 100;
    const labels = [];
    for (let px = 0; px < width; px += every) {
      const label = document.createElement('span');
      label.style.left = `${px * scale}px`;
      label.textContent = px;
      labels.push(label);
    }
    ruler.replaceChildren(...labels);
  }

  function fit() {
    const available = stage.clientWidth;
    const height = stage.clientHeight;
    if (!available || !height) return;
    const width = WIDTHS[device] ?? available;
    const scale = Math.min(1, available / width);
    const offset = Math.max(0, Math.floor((available - width * scale) / 2));
    viewport.style.width = `${width}px`;
    viewport.style.height = `${height / scale}px`;
    viewport.style.transform = scale < 1 ? `scale(${scale})` : 'none';
    viewport.style.left = `${offset}px`;
    drawRuler(width, scale, offset);
    sizeLabel.textContent = scale < 1 ? `${width} px em ${Math.round(scale * 100)}%` : `${width} px`;
  }

  new ResizeObserver(fit).observe(stage);

  return {
    render,

    // Adia a atualização enquanto se digita; documentos grandes esperam um pouco mais.
    schedule() {
      clearTimeout(timer);
      const { html, css } = shown ?? { html: '', css: '' };
      const delay = html.length + css.length > 150_000 ? 900 : 250;
      timer = setTimeout(render, delay);
    },

    setVisible(value) {
      if (value === visible) return;
      visible = value;
      if (visible) {
        fit();
        if (stale) render();
      }
    },

    setDevice(name) {
      device = name;
      fit();
    },
  };
}
