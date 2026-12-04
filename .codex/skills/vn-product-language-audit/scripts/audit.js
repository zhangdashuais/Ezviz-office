const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');
const { chromium } = require('playwright');

const [manifestFile, outputFile] = process.argv.slice(2);
if (!manifestFile || !outputFile) throw new Error('Usage: node audit.js manifest.json result.json');
const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
const normalize = value => String(value ?? '').normalize('NFC').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();

function rows(file, kind) {
  if (!file) return [];
  const book = XLSX.readFile(file);
  const sheetName = book.SheetNames.find(name => new RegExp(kind, 'i').test(name)) || book.SheetNames[0];
  return XLSX.utils.sheet_to_json(book.Sheets[sheetName], { header: 1, defval: '' });
}

function compareDatasheet(file, detail) {
  if (!file) return null;
  const data = rows(file, 'datasheet');
  const split = data.findIndex(row => /^If you have proofread/i.test(normalize(row[0])));
  const entries = data.map((row, index) => ({ row, excelRow: index + 1 }));
  const main = entries.slice(1, split < 0 ? undefined : split).filter(({ row }) => normalize(row[0]) && normalize(row[2]));
  const reused = split < 0 ? [] : entries.slice(split + 1).filter(({ row }) => normalize(row[0]) && normalize(row[2]));
  const check = ({ row, excelRow }) => ({
    row: excelRow,
    key: normalize(row[0]),
    english: normalize(row[1]),
    vietnamese: normalize(row[2]),
    matched: detail.includes(normalize(row[2])),
    englishOnline: normalize(row[1]).length >= 12 && normalize(row[1]) !== normalize(row[2]) && detail.includes(normalize(row[1]))
  });
  const checked = main.map(check);
  const reuseChecked = reused.map(check);
  const summary = part => ({
    total: part.length,
    matched: part.filter(row => row.matched).length,
    unmatched: part.filter(row => !row.matched),
    englishSourceVisible: part.filter(row => row.englishOnline)
  });
  return { productFields: summary(checked), reusedFields: summary(reuseChecked) };
}

function compareSpec(file, specText) {
  if (!file) return null;
  const data = rows(file, 'spec');
  const values = data.slice(1).flatMap((row, index) => [2, 3].filter(column => normalize(row[column])).map(column => ({
    row: index + 2,
    column: column === 2 ? 'C' : 'D',
    english: normalize(row[column - 2]),
    vietnamese: normalize(row[column]),
    matched: specText.includes(normalize(row[column]))
  })));
  return { total: values.length, matched: values.filter(row => row.matched).length, unmatched: values.filter(row => !row.matched) };
}

async function audit(browser, item) {
  const page = await browser.newPage();
  try {
    const response = await page.goto(item.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(700);
    const snapshot = await page.evaluate(() => {
      const navRoot = document.querySelector('#J_ProductNavItems, #J_items');
      const nav = [...(navRoot?.children || [])].map(node => ({
        text: node.innerText.trim(), href: node.querySelector('a[href]')?.href || ''
      }));
      const detail = document.querySelector('#cont1, #J_productContent');
      const spec = document.querySelector('#cont2');
      const description = spec?.querySelector('.product-info__desc')?.innerText.trim() || '';
      const leafText = element => {
        if (!element) return [];
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        const values = [];
        while (walker.nextNode()) {
          const node = walker.currentNode;
          if (['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(node.parentElement?.tagName)) continue;
          const text = node.textContent.replace(/\s+/g, ' ').trim();
          if (text && /[A-Za-z]{3,}/.test(text) && !/[À-ỹĐđ]/u.test(text) && text.length >= 12) values.push(text);
        }
        return [...new Set(values)];
      };
      return {
        title: document.querySelector('h1')?.innerText.trim() || '',
        lang: document.documentElement.lang,
        nav,
        detail: detail?.innerText || '',
        spec: spec?.innerText || '',
        description,
        englishCandidates: { detail: leafText(detail), spec: leafText(spec) }
      };
    });
    const supportUrl = snapshot.nav.find(entry => entry.href && /support/i.test(entry.href))?.href || '';
    let support = { url: supportUrl, status: null, title: '' };
    if (supportUrl) {
      try {
        const result = await fetch(supportUrl, { signal: AbortSignal.timeout(20000) });
        const html = await result.text();
        support = { url: result.url, status: result.status, title: html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim() || '' };
      } catch (error) { support.error = error.message; }
    }
    const detailText = normalize(snapshot.detail);
    const specText = normalize(snapshot.spec);
    return {
      name: item.name, url: item.url, status: response?.status() || null,
      lang: snapshot.lang, title: snapshot.title, nav: snapshot.nav, support,
      description: normalize(snapshot.description),
      descriptionDatasheetMatch: item.datasheet ? rows(item.datasheet, 'datasheet').some(row => normalize(row[2]) === normalize(snapshot.description)) : null,
      datasheet: compareDatasheet(item.datasheet, detailText),
      spec: compareSpec(item.spec, specText),
      englishCandidates: snapshot.englishCandidates,
      sources: { datasheet: item.datasheet || '', spec: item.spec || '' }
    };
  } finally { await page.close(); }
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const results = [];
    for (const item of manifest) {
      try { results.push(await audit(browser, item)); }
      catch (error) { results.push({ name: item.name, url: item.url, error: error.message, sources: { datasheet: item.datasheet || '', spec: item.spec || '' } }); }
    }
    fs.mkdirSync(path.dirname(outputFile), { recursive: true });
    fs.writeFileSync(outputFile, JSON.stringify(results, null, 2));
    console.log(results.map(result => `${result.name}: HTTP ${result.status || 'error'}, product fields ${result.datasheet?.productFields.matched ?? '-'}/${result.datasheet?.productFields.total ?? '-'}, reused ${result.datasheet?.reusedFields.matched ?? '-'}/${result.datasheet?.reusedFields.total ?? '-'}, spec ${result.spec?.matched ?? '-'}/${result.spec?.total ?? '-'}`).join('\n'));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
