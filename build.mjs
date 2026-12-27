// Build de publicação: minifica cada JS/CSS individualmente (sem bundle, sem renomear globais,
// sem sourcemap, sem comentários), mantém a ordem dos scripts e troca ?v= por hash do conteúdo.
// Saída: dist/ com index.html, manifest, css/, js/ e os assets realmente referenciados.
// Uso: npm run build
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';

const raiz = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(raiz, 'dist');
const ANO = new Date().getFullYear();
const CABECALHO = `/*! Inventário LOG - Copyright (c) ${ANO} Alysson Brunno (Analista de dados). Todos os direitos reservados. Software proprietário: uso, cópia, modificação e redistribuição proibidos sem autorização por escrito. */\n`;

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });

const html = fs.readFileSync(path.join(raiz, 'index.html'), 'utf8');
const referenciados = new Map(); // caminho relativo -> hash
const assets = new Set();

async function minificar(rel) {
  const origem = path.join(raiz, rel);
  const codigo = fs.readFileSync(origem, 'utf8');
  const ehCss = rel.endsWith('.css');
  const r = await transform(codigo, {
    loader: ehCss ? 'css' : 'js',
    minify: true,
    legalComments: 'none',
    sourcemap: false,
    charset: 'utf8'
  });
  const saida = CABECALHO + r.code;
  const destino = path.join(dist, rel);
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.writeFileSync(destino, saida);
  for (const m of saida.matchAll(/assets\/[A-Za-z0-9_.\-]+\.(?:png|jpe?g|svg|webp|gif|ico)/g)) assets.add(m[0]);
  return crypto.createHash('sha256').update(saida).digest('hex').slice(0, 10);
}

// Recursos locais do index.html, na ordem em que aparecem.
const padrao = /(src|href)="((?:css|js)\/[^"?]+\.(?:js|css))(?:\?v=[^"]*)?"/g;
const ordem = [...html.matchAll(padrao)].map(m => m[2]);
for (const rel of ordem) if (!referenciados.has(rel)) referenciados.set(rel, await minificar(rel));

for (const m of html.matchAll(/assets\/[A-Za-z0-9_.\-]+\.(?:png|jpe?g|svg|webp|gif|ico)/g)) assets.add(m[0]);

const manifestNome = 'manifest.webmanifest';
const manifest = JSON.parse(fs.readFileSync(path.join(raiz, manifestNome), 'utf8'));
for (const icon of manifest.icons || []) {
  if (!/^assets\/[A-Za-z0-9_.-]+\.(?:png|jpe?g|svg|webp|gif|ico)$/.test(icon.src)) throw new Error('Ícone inválido no manifest: ' + icon.src);
  assets.add(icon.src);
}
fs.copyFileSync(path.join(raiz, manifestNome), path.join(dist, manifestNome));

let saidaHtml = html
  .replace(padrao, (_, attr, rel) => `${attr}="${rel}?v=${referenciados.get(rel)}"`)
  .replace(/<!--(?!\[if)[\s\S]*?-->/g, '');
fs.writeFileSync(path.join(dist, 'index.html'), saidaHtml);

for (const rel of assets) {
  const origem = path.join(raiz, rel);
  if (!fs.existsSync(origem)) throw new Error('Asset referenciado não existe: ' + rel);
  fs.mkdirSync(path.dirname(path.join(dist, rel)), { recursive: true });
  fs.copyFileSync(origem, path.join(dist, rel));
}

// Conferência: todo js/css do app que não está no index.html seria perdido -> avisa.
const todos = [];
(function varrer(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); e.isDirectory() ? varrer(p) : /\.(js|css)$/.test(e.name) && todos.push(path.relative(raiz, p).replace(/\\/g, '/')); } })(path.join(raiz, 'js'));
todos.push('css/styles.css');
const orfaos = todos.filter(f => !referenciados.has(f));
if (orfaos.length) console.warn('AVISO: arquivos js/css fora do index.html (não publicados):', orfaos.join(', '));

const tamanho = d => fs.readdirSync(d, { withFileTypes: true }).reduce((s, e) => s + (e.isDirectory() ? tamanho(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size), 0);
console.log(`dist/ gerado: ${referenciados.size} arquivos js/css minificados, ${assets.size} assets, ${(tamanho(dist) / 1024).toFixed(1)} KiB`);
