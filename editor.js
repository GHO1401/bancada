// Tudo o que depende do CodeMirror 6 fica neste módulo.
import { Compartment, EditorState } from '@codemirror/state';
import {
  crosshairCursor, Decoration, drawSelection, dropCursor, EditorView, highlightActiveLine,
  highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers, rectangularSelection,
  ViewPlugin,
} from '@codemirror/view';
import {
  defaultKeymap, history, historyKeymap, indentMore, indentWithTab, redo, undo,
} from '@codemirror/commands';
import {
  bracketMatching, foldGutter, foldKeymap, HighlightStyle, indentOnInput, indentUnit,
  syntaxHighlighting, syntaxTree,
} from '@codemirror/language';
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete';
import { highlightSelectionMatches, openSearchPanel, search, searchKeymap } from '@codemirror/search';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { tags as t } from '@lezer/highlight';

const PHRASES = {
  Find: 'Localizar',
  Replace: 'Substituir',
  next: 'próximo',
  previous: 'anterior',
  all: 'todos',
  'match case': 'diferenciar maiúsculas',
  regexp: 'expressão regular',
  'by word': 'palavra inteira',
  replace: 'substituir',
  'replace all': 'substituir tudo',
  close: 'fechar',
  'current match': 'ocorrência atual',
  'replaced $ matches': '$ ocorrências substituídas',
  'replaced match on line $': 'ocorrência substituída na linha $',
  'on line': 'na linha',
  'Go to line': 'Ir para a linha',
  go: 'ir',
  'Fold line': 'Recolher bloco',
  'Unfold line': 'Expandir bloco',
  'folded code': 'código recolhido',
  unfold: 'expandir',
  'Folded lines': 'Linhas recolhidas',
  'Unfolded lines': 'Linhas expandidas',
  to: 'até',
  Completions: 'Sugestões',
  'Selection deleted': 'Seleção apagada',
};

// As cores são variáveis CSS, então trocar o tema não exige reconstruir o editor.
const highlightStyle = HighlightStyle.define([
  { tag: t.tagName, color: 'var(--syn-tag)' },
  { tag: [t.angleBracket, t.punctuation, t.separator, t.bracket, t.operator], color: 'var(--syn-punct)' },
  { tag: [t.attributeName, t.propertyName], color: 'var(--syn-attr)' },
  { tag: [t.attributeValue, t.string], color: 'var(--syn-string)' },
  { tag: [t.number, t.unit, t.color, t.bool, t.null, t.character], color: 'var(--syn-number)' },
  { tag: [t.keyword, t.definitionKeyword, t.constant(t.className)], color: 'var(--syn-keyword)' },
  { tag: [t.className, t.labelName, t.typeName], color: 'var(--syn-class)' },
  { tag: t.comment, color: 'var(--syn-comment)', fontStyle: 'italic' },
  { tag: t.documentMeta, color: 'var(--syn-comment)' },
  { tag: [t.modifier, t.invalid], color: 'var(--syn-invalid)' },
]);

const theme = EditorView.theme({
  '&': { color: 'var(--text)', backgroundColor: 'var(--panel)', fontSize: 'var(--code-size)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-code)', lineHeight: 'var(--code-line)' },
  '.cm-content': { padding: '8px 0', caretColor: 'var(--blue)' },
  '.cm-cursor, .cm-dropCursor': { borderLeft: '2px solid var(--blue)' },
  '.cm-selectionBackground': { background: 'var(--selection)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': { background: 'var(--selection)' },
  '.cm-gutters': { backgroundColor: 'var(--panel)', color: 'var(--gutter)', border: 'none' },
  '.cm-activeLine': { backgroundColor: 'var(--active-line)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--active-line)', color: 'var(--text)' },
  '&.cm-focused .cm-matchingBracket, .cm-matchingTag': {
    backgroundColor: 'var(--match)', outline: '1px solid var(--match-border)',
  },
  '&.cm-focused .cm-nonmatchingBracket': { backgroundColor: 'transparent', color: 'var(--syn-invalid)' },
  '.cm-selectionMatch': { backgroundColor: 'var(--selection-match)' },
  '.cm-searchMatch': { backgroundColor: 'var(--match)', outline: '1px solid var(--match-border)' },
  '.cm-searchMatch-selected': { backgroundColor: 'var(--selection)' },
  '.cm-panels': { backgroundColor: 'var(--surface)', color: 'var(--text)' },
  '.cm-panels-top': { borderBottom: '1px solid var(--border)' },
  '.cm-search': { fontFamily: 'var(--font-ui)' },
  '.cm-textfield': { background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: '4px' },
  '.cm-button': {
    background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: '4px', color: 'var(--text)',
  },
  '.cm-tooltip': {
    backgroundColor: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: '6px',
  },
  '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: 'var(--blue)', color: 'var(--on-accent)' },
  '.cm-foldPlaceholder': { background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--muted)' },
});

// Destaca o nome da tag de abertura e o da de fechamento quando o cursor está numa delas.
const tagMark = Decoration.mark({ class: 'cm-matchingTag' });

function matchingTags(state) {
  const { main } = state.selection;
  if (!main.empty) return Decoration.none;
  const tree = syntaxTree(state);
  for (const side of [-1, 1]) {
    let node = tree.resolveInner(main.head, side);
    while (node && node.name !== 'OpenTag' && node.name !== 'CloseTag') node = node.parent;
    const element = node?.parent;
    const open = element?.getChild('OpenTag')?.getChild('TagName');
    const close = element?.getChild('CloseTag')?.getChild('TagName');
    if (open && close) return Decoration.set([tagMark.range(open.from, open.to), tagMark.range(close.from, close.to)]);
  }
  return Decoration.none;
}

const tagMatching = ViewPlugin.fromClass(class {
  constructor(view) {
    this.decorations = matchingTags(view.state);
  }

  update(update) {
    if (update.docChanged || update.selectionSet || syntaxTree(update.startState) !== syntaxTree(update.state)) {
      this.decorations = matchingTags(update.state);
    }
  }
}, { decorations: (plugin) => plugin.decorations });

export function createEditor({ parent, language, settings, onChange, onCursor, onFocus }) {
  let options = settings;
  const wrapping = new Compartment();
  const tabs = new Compartment();
  const darkness = new Compartment();

  const wrapExtension = () => (options.wrap ? EditorView.lineWrapping : []);
  const tabExtension = () => [EditorState.tabSize.of(options.tabSize), indentUnit.of(' '.repeat(options.tabSize))];
  const darkExtension = () => EditorView.darkTheme.of(options.theme === 'dark');

  function report(state) {
    const { ranges, main } = state.selection;
    const line = state.doc.lineAt(main.head);
    onCursor({
      line: line.number,
      column: main.head - line.from + 1,
      selected: ranges.reduce((sum, range) => sum + range.to - range.from, 0),
    });
  }

  const extensions = () => [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    history(),
    foldGutter(),
    drawSelection(),
    dropCursor(),
    EditorState.allowMultipleSelections.of(true),
    indentOnInput(),
    syntaxHighlighting(highlightStyle),
    bracketMatching(),
    closeBrackets(),
    autocompletion(),
    rectangularSelection(),
    crosshairCursor(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    search({ top: true }),
    language === 'html' ? [html(), tagMatching] : css(),
    keymap.of([
      // No Windows e no Android o CodeMirror só liga Ctrl+Y; o Ctrl+Shift+Z é acrescentado aqui.
      { key: 'Mod-Shift-z', run: redo, preventDefault: true },
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...searchKeymap,
      ...historyKeymap,
      ...foldKeymap,
      ...completionKeymap,
      indentWithTab,
    ]),
    EditorState.phrases.of(PHRASES),
    EditorView.contentAttributes.of({
      'aria-label': `Código ${language.toUpperCase()}. Para sair com o teclado, aperte Esc e depois Tab.`,
      spellcheck: 'false',
      autocapitalize: 'off',
      autocorrect: 'off',
    }),
    theme,
    wrapping.of(wrapExtension()),
    tabs.of(tabExtension()),
    darkness.of(darkExtension()),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) onChange();
      if (update.focusChanged && update.view.hasFocus) onFocus();
      if (update.docChanged || update.selectionSet) report(update.state);
    }),
  ];

  const createState = (doc) => EditorState.create({ doc, extensions: extensions() });

  parent.replaceChildren();
  const view = new EditorView({ state: createState(''), parent });

  return {
    getValue: () => view.state.doc.toString(),
    length: () => view.state.doc.length,

    // Abre outro documento: o histórico de desfazer começa do zero.
    load(doc) {
      view.setState(createState(doc));
      view.scrollDOM.scrollTo(0, 0);
      report(view.state);
    },

    // Troca o conteúdo mantendo a possibilidade de desfazer.
    replace(doc) {
      if (doc === view.state.doc.toString()) return;
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: doc },
        selection: { anchor: 0 },
        userEvent: 'input.replace',
      });
    },

    // Insere como se fosse digitado, para que o fechamento automático funcione.
    type(text) {
      const { from, to } = view.state.selection.main;
      const insert = () => view.state.update({
        changes: { from, to, insert: text },
        selection: { anchor: from + text.length },
        scrollIntoView: true,
        userEvent: 'input.type',
      });
      const handled = view.state.facet(EditorView.inputHandler)
        .some((handler) => handler(view, from, to, text, insert));
      if (!handled) view.dispatch(insert());
      view.focus();
    },

    indent() {
      if (view.state.selection.main.empty) this.type(view.state.facet(indentUnit));
      else indentMore(view);
      view.focus();
    },

    undo: () => { undo(view); view.focus(); },
    redo: () => { redo(view); view.focus(); },
    openSearch: () => openSearchPanel(view),
    focus: () => view.focus(),
    report: () => report(view.state),
    remeasure: () => view.requestMeasure(),

    applySettings(next) {
      options = next;
      view.dispatch({
        effects: [
          wrapping.reconfigure(wrapExtension()),
          tabs.reconfigure(tabExtension()),
          darkness.reconfigure(darkExtension()),
        ],
      });
      view.requestMeasure();
    },
  };
}
