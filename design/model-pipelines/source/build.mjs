// Joins the four screens in ../index.html: one file that opens with a double click, without internet.
//   node design/model-pipelines/source/build.mjs
// It takes React and the font from portal/node_modules, so run `npm ci` in portal first.
import { readFileSync, writeFileSync } from 'node:fs';

const here = new URL('./', import.meta.url);
const parts = new URL('../../../portal/node_modules/', here);
const read = (path, from = here) => readFileSync(new URL(path, from), 'utf8');
const inScript = (text) => text.replaceAll('</script', '<\\/script');

const SCREENS = {
  map: 'The whole system',
  'data-and-features': 'Data and features',
  training: 'Training',
  production: 'Production',
};

const screens = Object.entries(SCREENS).map(([name, title]) => {
  const body = read(`screens/${name}.html`).trim().replace(/>\n</g, '><');
  for (const [, to] of body.matchAll(/href="#([^"{]*)"/g))
    if (!(to in SCREENS)) throw new Error(`${name} has a link to "${to}", which is not a screen`);
  const logic = read(`screens/${name}.js`).replace(/^\/\/.*\n/, '').trim();
  return `${JSON.stringify(name)}: { title: ${JSON.stringify(title)}, body: ${JSON.stringify(body)}, Logic: ${logic} }`;
});

const font = readFileSync(
  new URL('@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2', parts),
).toString('base64');

// The screens go inside the engine, after it defines DCLogic and before it draws
const [draws, shows] = read('runtime.js').split('\n// Only the open screen');
const engine = `${draws}\nconst SCREENS = {\n${screens.join(',\n')}\n};\n// Only the open screen${shows}`;

const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>The whole system - Nexus</title>
<meta name="claude:search" content="Interactive designs of how machine learning models are made in Nexus, a machine learning platform. A map of four pipelines (data, features, training, production) that can be followed step by step, a screen to choose sources and features, a code editor with folders that trains trees or a neural network, and a production screen with monitoring. All data is invented.">
<!-- Made by source/build.mjs. Change the files in source/, not this one. -->
<style>
:root{color-scheme:light}
@font-face{font-family:Figtree;font-weight:300 900;src:url(data:font/woff2;base64,${font}) format('woff2')}
${read('screens.css').trim()}
</style>
</head>
<body>
<noscript>This page needs JavaScript.</noscript>
<script>${inScript(read('react/umd/react.production.min.js', parts))}</script>
<script>${inScript(read('react-dom/umd/react-dom.production.min.js', parts))}</script>
<script>
${inScript(engine)}
</script>
</body>
</html>
`;
writeFileSync(new URL('../index.html', here), page);
console.log('design/model-pipelines/index.html');
