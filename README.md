# Bancada — editor de HTML e CSS

Editor web de HTML e CSS com pré-visualização ao vivo, salvamento automático, histórico de versões e exportação. É um site estático: não tem servidor, não usa Node, npm nem build. Funciona direto no GitHub Pages.

## Estrutura de pastas

```
html-css-editor/
├── index.html          Página única: layout, mapa de importação do CodeMirror
├── favicon.svg
├── README.md
├── css/
│   └── style.css       Tema escuro e claro, layout, painéis, celular
└── js/
    ├── app.js          Ponto de entrada: liga todos os módulos
    ├── editor.js       CodeMirror 6 (HTML e CSS)
    ├── preview.js      Pré-visualização em iframe isolado
    ├── compose.js      Junta HTML + CSS num documento só
    ├── autosave.js     Salvamento automático com estados e nova tentativa
    ├── storage.js      IndexedDB, com localStorage e memória como reserva
    ├── history.js      Regras de quando guardar uma versão
    ├── backup.js       Exportar e importar (JSON, HTML, CSS)
    ├── layout.js       Painéis redimensionáveis, modos desktop, tablet e celular
    ├── settings.js     Fonte, espaçamento, tema
    ├── dialogs.js      Projetos, histórico, configurações, confirmações
    ├── ui.js           Utilitários de interface (toasts, diálogos, menus)
    └── templates.js    Conteúdo inicial de um projeto novo
```

## Como colocar no GitHub e ativar o GitHub Pages

### Pelo navegador (sem instalar nada)

1. Entre em <https://github.com/new>, dê um nome ao repositório (por exemplo `bancada`), deixe **Public** e clique em **Create repository**.
2. Na página do repositório vazio, clique em **uploading an existing file**.
3. Arraste **o conteúdo** da pasta `html-css-editor` (o `index.html`, o `favicon.svg`, o `README.md` e as pastas `css` e `js`). Não arraste a pasta de fora: o `index.html` precisa ficar na raiz do repositório.
4. Clique em **Commit changes**.
5. Vá em **Settings → Pages**.
6. Em **Build and deployment → Source**, escolha **Deploy from a branch**.
7. Em **Branch**, escolha `main` e a pasta `/ (root)`, e clique em **Save**.
8. Espere cerca de um minuto. O endereço aparece no topo da mesma página: `https://SEU-USUARIO.github.io/bancada/`.

### Pelo terminal (git)

```bash
cd html-css-editor
git init
git add .
git commit -m "Primeira versão do editor"
git branch -M main
git remote add origin https://github.com/SEU-USUARIO/bancada.git
git push -u origin main
```

Depois siga os passos 5 a 8 acima.

## Como usar

- **Dois editores**: HTML à esquerda, CSS no meio, resultado à direita. No celular, três abas: HTML, CSS e Resultado.
- **Escrever**: o resultado atualiza sozinho poucos instantes depois de você parar de digitar. O botão de atualizar força a atualização.
- **HTML completo ou só um trecho**: os dois funcionam. O CSS é aplicado nos dois casos. Se o seu HTML tiver `<link rel="stylesheet" href="style.css">`, esse `link` passa a carregar o CSS do editor.
- **Salvamento**: acontece sozinho. O indicador no topo mostra "Salvando…", "Salvo", "Alterações pendentes" ou "Falha ao salvar". Se falhar, o app tenta de novo e avisa; nunca mostra "Salvo" sem ter salvo.
- **Projetos**: o botão com o nome do projeto abre a lista. Você pode criar, renomear, duplicar e apagar. Apagar sempre pede confirmação.
- **Histórico**: guarda versões em momentos úteis (antes de apagar muito texto, a cada alguns minutos, ao pressionar Ctrl+S), não a cada tecla. Você pode ver o conteúdo de uma versão e restaurá-la; a versão atual vai para o histórico antes de ser trocada. Há um limite de versões guardadas, e as automáticas mais antigas saem primeiro.
- **Exportar**: HTML, CSS, uma página única com o CSS embutido, ou um backup JSON de todos os projetos.
- **Importar**: aceita backup JSON, arquivo `.html` ou `.css`. O arquivo é validado antes de qualquer coisa ser gravada, e a importação sempre cria projetos novos, sem apagar nem substituir os que você já tem.
- **Pré-visualização**: alterne entre largura de desktop, tablet e celular. Use o botão de recolher para dar mais espaço aos editores.
- **Aparência**: em Configurações você muda o tema (escuro ou claro), o tamanho da fonte e o espaçamento entre linhas, e pode restaurar tudo ao padrão.

### Atalhos

| Atalho | Ação |
| --- | --- |
| Ctrl + S | Salvar agora e guardar uma versão |
| Ctrl + Z | Desfazer |
| Ctrl + Shift + Z | Refazer |
| Ctrl + F | Pesquisar no editor |
| Ctrl + + / Ctrl + - | Aumentar ou diminuir a fonte |
| Ctrl + 0 | Voltar a fonte ao padrão |
| Ctrl + / | Comentar a linha |

No Mac, use Cmd no lugar de Ctrl.

## Onde ficam os seus dados

Tudo fica **no seu navegador** (IndexedDB), neste endereço e neste aparelho. Nada é enviado para servidor nenhum. Por isso:

- Limpar os dados do site apaga os projetos. Exporte um **backup JSON** de vez em quando.
- Outro navegador ou outro computador começa vazio. Para levar os projetos, exporte o backup e importe lá.
- Se você abrir o mesmo projeto em duas abas, o editor detecta o conflito e pergunta o que fazer, em vez de sobrescrever em silêncio.

## O que é carregado da internet

O CodeMirror 6 vem do CDN jsDelivr, por um mapa de importação no `index.html`. As fontes vêm do Google Fonts, e o app funciona sem elas, com fontes do sistema. Por isso **a primeira abertura precisa de internet**. Não é preciso instalar nada.

## Solução de problemas

- **"Os editores não carregaram"**: o CDN não respondeu. Veja o texto técnico que aparece na tela (ou o Console do navegador, tecla F12) e clique em **Tentar de novo**. Seus projetos continuam intactos, e há um botão para baixar o backup deles mesmo assim.
- **Aviso ao abrir o `index.html` com duplo clique**: o app usa módulos JavaScript, que o navegador bloqueia em `file://`. Use o endereço do GitHub Pages ou um servidor local (`python3 -m http.server` dentro da pasta, depois abra `http://localhost:8000`).
- **Aviso de que o salvamento não está disponível**: o navegador está bloqueando armazenamento (modo privado restrito, por exemplo). O app avisa e não finge que salvou; exporte um backup antes de fechar.
- **Scripts não rodam no resultado**: é proposital. A pré-visualização é isolada e não executa JavaScript do seu HTML, para proteger o editor e os seus dados salvos.

## Detalhes técnicos

- Módulos ES nativos, sem bundler. Cada pacote do CodeMirror tem uma única URL no mapa de importação, então não existem instâncias duplicadas.
- As cores do realce de sintaxe são variáveis CSS; trocar o tema não recria os editores.
- A pré-visualização usa dois iframes alternados e só troca de um para o outro quando o novo está pronto, então não pisca. Mudanças só de CSS atualizam a folha de estilos sem recarregar a página, e a posição de rolagem é mantida.
- Antes de fechar a aba, o conteúdo ainda não salvo vai para um rascunho de emergência, que é recuperado na próxima abertura.
