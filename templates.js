// Pontos de partida para novos projetos.

export const templates = {
  blank: { html: '', css: '' },

  basic: {
    html: `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Minha página</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <main>
    <h1>Minha página</h1>
    <p>Comece a escrever aqui.</p>
  </main>
</body>
</html>
`,
    css: `* {
  box-sizing: border-box;
}

body {
  margin: 0;
  font-family: system-ui, sans-serif;
  line-height: 1.6;
}

main {
  max-width: 65ch;
  margin: 0 auto;
  padding: 32px 20px;
}
`,
  },

  welcome: {
    html: `<main class="cartao">
  <h1>Olá, Bancada</h1>
  <p>Edite o HTML e o CSS: o resultado muda enquanto você digita.</p>
  <a class="botao" href="#atalhos">Ver atalhos</a>
</main>

<section id="atalhos">
  <h2>Atalhos</h2>
  <ul>
    <li><kbd>Ctrl</kbd> + <kbd>S</kbd> salva uma versão</li>
    <li><kbd>Ctrl</kbd> + <kbd>F</kbd> pesquisa no código</li>
    <li><kbd>Ctrl</kbd> + <kbd>+</kbd> aumenta a fonte</li>
  </ul>
</section>
`,
    css: `body {
  margin: 0;
  padding: 32px 20px;
  background: #eef2f8;
  color: #1c2533;
  font-family: system-ui, sans-serif;
  line-height: 1.6;
}

.cartao,
section {
  max-width: 460px;
  margin: 0 auto 20px;
  padding: 28px;
  background: #ffffff;
  border: 1px solid #dbe2ec;
  border-radius: 12px;
}

h1 {
  margin: 0 0 8px;
}

.botao {
  display: inline-block;
  padding: 9px 16px;
  background: #2a62d9;
  border-radius: 8px;
  color: white;
  text-decoration: none;
}
`,
  },
};
