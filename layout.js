// Painéis visíveis, redimensionamento e modos desktop, tablet e celular.

const DEFAULT_SIZES = {
  columns: { main: 62, split: 50 },
  stacked: { main: 48, split: 50 },
  tablet: { main: 56, split: 50 },
  mobile: { main: 50, split: 50 },
};

const clamp = (value) => Math.min(85, Math.max(15, value));

export function createLayout({ settings, persist, onPreviewVisibility }) {
  const $ = (selector) => document.querySelector(selector);
  const workspace = $('#workspace');
  const editorsBox = $('#editors');
  const panels = { html: $('#panel-html'), css: $('#panel-css'), preview: $('#panel-preview') };
  const splitters = { split: $('#splitter-editors'), main: $('#splitter-main') };
  const mobile = window.matchMedia('(max-width: 699px), (max-height: 520px) and (pointer: coarse)');
  const narrow = window.matchMedia('(max-width: 1099px)');
  let maximized = null;

  const mode = () => (mobile.matches ? 'mobile' : narrow.matches ? 'tablet' : settings.arrangement);
  const sizes = () => ({ ...DEFAULT_SIZES[mode()], ...settings.sizes[mode()] });

  const isVisible = (name) => {
    if (mode() === 'mobile') return settings.mobileTab === name;
    return maximized ? maximized === name : settings.shown[name];
  };

  function applySizes() {
    const { main, split } = sizes();
    workspace.style.setProperty('--main', main);
    workspace.style.setProperty('--split', split);
    splitters.main.setAttribute('aria-valuenow', Math.round(main));
    splitters.split.setAttribute('aria-valuenow', Math.round(split));
  }

  function apply() {
    const current = mode();
    workspace.dataset.mode = current;
    document.body.dataset.mode = current;
    document.body.dataset.tab = settings.mobileTab;

    for (const [name, panel] of Object.entries(panels)) panel.hidden = !isVisible(name);
    const anyEditor = isVisible('html') || isVisible('css');
    editorsBox.hidden = !anyEditor;
    splitters.split.hidden = current === 'mobile' || !(isVisible('html') && isVisible('css'));
    splitters.main.hidden = current === 'mobile' || !(anyEditor && isVisible('preview'));
    splitters.split.setAttribute('aria-orientation', current === 'stacked' ? 'horizontal' : 'vertical');
    splitters.main.setAttribute('aria-orientation', current === 'tablet' ? 'horizontal' : 'vertical');
    applySizes();

    for (const button of document.querySelectorAll('[data-toggle]')) {
      button.setAttribute('aria-pressed', String(isVisible(button.dataset.toggle)));
    }
    for (const button of document.querySelectorAll('[data-maximize]')) {
      const active = maximized === button.dataset.maximize;
      button.setAttribute('aria-pressed', String(active));
      button.title = active ? 'Restaurar painéis' : 'Expandir painel';
      button.querySelector('use').setAttribute('href', active ? '#i-minimize' : '#i-maximize');
    }
    for (const button of document.querySelectorAll('[data-tab]')) {
      if (button.dataset.tab === settings.mobileTab) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    onPreviewVisibility(isVisible('preview'));
  }

  function setSize(key, value) {
    settings.sizes[mode()] = { ...sizes(), [key]: clamp(value) };
    applySizes();
  }

  function bindSplitter(element, key) {
    element.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      element.setPointerCapture(event.pointerId);
      element.classList.add('is-active');
      document.body.classList.add('is-resizing');
      const container = element.parentElement;
      const horizontal = element.getAttribute('aria-orientation') === 'horizontal';

      const move = ({ clientX, clientY }) => {
        const box = container.getBoundingClientRect();
        const ratio = horizontal ? (clientY - box.top) / box.height : (clientX - box.left) / box.width;
        setSize(key, ratio * 100);
      };
      const stop = () => {
        element.removeEventListener('pointermove', move);
        element.removeEventListener('pointerup', stop);
        element.removeEventListener('pointercancel', stop);
        element.classList.remove('is-active');
        document.body.classList.remove('is-resizing');
        persist();
      };
      element.addEventListener('pointermove', move);
      element.addEventListener('pointerup', stop);
      element.addEventListener('pointercancel', stop);
    });

    element.addEventListener('keydown', (event) => {
      const step = { ArrowLeft: -2, ArrowUp: -2, ArrowRight: 2, ArrowDown: 2 }[event.key];
      if (!step) return;
      event.preventDefault();
      setSize(key, sizes()[key] + step);
      persist();
    });

    element.addEventListener('dblclick', () => {
      setSize(key, DEFAULT_SIZES[mode()][key]);
      persist();
    });
  }

  bindSplitter(splitters.split, 'split');
  bindSplitter(splitters.main, 'main');
  mobile.addEventListener('change', apply);
  narrow.addEventListener('change', apply);

  return {
    apply,
    mode,
    isVisible,

    toggle(name) {
      const next = maximized
        ? { ...settings.shown, [name]: true }
        : { ...settings.shown, [name]: !settings.shown[name] };
      maximized = null;
      if (!Object.values(next).some(Boolean)) return;
      settings.shown = next;
      persist();
      apply();
    },

    maximize(name) {
      maximized = maximized === name ? null : name;
      apply();
    },

    setTab(name) {
      settings.mobileTab = name;
      persist();
      apply();
    },

    reset() {
      maximized = null;
      apply();
    },
  };
}
