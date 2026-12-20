// BibTeX 读写 / BibTeX parsing and writing

const ACC = { '"': { a: 'ä', o: 'ö', u: 'ü', A: 'Ä', O: 'Ö', U: 'Ü', e: 'ë', i: 'ï' }, "'": { a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú', y: 'ý', c: 'ć', n: 'ń', s: 'ś', z: 'ź', E: 'É', A: 'Á', O: 'Ó' }, '`': { a: 'à', e: 'è', i: 'ì', o: 'ò', u: 'ù' }, '^': { a: 'â', e: 'ê', i: 'î', o: 'ô', u: 'û' }, '~': { a: 'ã', n: 'ñ', o: 'õ' }, c: { c: 'ç', s: 'ş', C: 'Ç' }, v: { c: 'č', s: 'š', z: 'ž', C: 'Č', S: 'Š', Z: 'Ž', r: 'ř', e: 'ě' } };
export function cleanField(s) {
  return String(s || '')
    .replace(/\{?\\(["'`^~])\s*\{?\\?([a-zA-Z])\}?\}?/g, (m, a, c) => ACC[a]?.[c] || c)
    .replace(/\{?\\([cv])\s*\{([a-zA-Z])\}\}?/g, (m, a, c) => ACC[a]?.[c] || c)
    .replace(/\\(?:text[a-z]{2}|emph|mathrm)\s*/g, '').replace(/\\&/g, '&').replace(/\\([%_#$])/g, '$1')
    .replace(/\\[a-zA-Z]+\s*/g, '').replace(/[{}]/g, '').replace(/~/g, ' ').replace(/--+/g, '–').replace(/\s+/g, ' ').trim();
}

export function parseBib(text, file = '') {
  const out = []; const re = /@([A-Za-z]+)\s*([{(])/g; let m;
  while ((m = re.exec(text))) {
    const type = m[1].toLowerCase(); let i = re.lastIndex; let depth = 1;
    while (i < text.length && depth) { const c = text[i]; if (c === '\\') i++; else if (c === '{' || c === '(' && m[2] === '(') depth++; else if (c === '}' || c === ')' && m[2] === '(') depth--; i++; }
    const body = text.slice(re.lastIndex, i - 1); const from = m.index; const to = i; re.lastIndex = i;
    if (['comment', 'preamble', 'string'].includes(type)) continue;
    const k = body.match(/^\s*([^,\s]+)\s*,/); if (!k) continue;
    const f = {}; let p = k[0].length;
    while (p < body.length) {
      const nm = body.slice(p).match(/^[\s,]*([A-Za-z][\w-]*)\s*=\s*/); if (!nm) break;
      p += nm[0].length; let val = '';
      for (;;) {
        const c = body[p];
        if (c === '{') { let d = 0; const s = p; for (; p < body.length; p++) { if (body[p] === '\\') { p++; continue; } if (body[p] === '{') d++; else if (body[p] === '}' && --d === 0) { p++; break; } } val += body.slice(s + 1, p - 1); }
        else if (c === '"') { const s = ++p; let d = 0; for (; p < body.length; p++) { if (body[p] === '\\') { p++; continue; } if (body[p] === '{') d++; else if (body[p] === '}') d--; else if (body[p] === '"' && !d) break; } val += body.slice(s, p); p++; }
        else { const w = body.slice(p).match(/^[^,#\s]*/)[0]; val += w; p += w.length; if (!w) break; }
        const cat = body.slice(p).match(/^\s*#\s*/); if (!cat) break; p += cat[0].length;
      }
      f[nm[1].toLowerCase()] = val.trim();
    }
    out.push(entry(k[1], type, f, file, from, to));
  }
  return out;
}
export function entry(key, type, f, file = '', from = 0, to = 0) {
  const doi = cleanDoi(f.doi || (/doi\.org\/(.+)/i.exec(f.url || '') || [])[1] || '');
  return {
    key, type, fields: f, file, from, to, doi,
    title: cleanField(f.title), year: (cleanField(f.year || f.date).match(/\d{4}/) || [''])[0],
    authors: splitAuthors(f.author), venue: cleanField(f.journal || f.journaltitle || f.booktitle || f.publisher || f.howpublished || ''),
    volume: cleanField(f.volume), number: cleanField(f.number || f.issue), pages: cleanField(f.pages),
  };
}
export function cleanDoi(s) { const m = String(s || '').trim().match(/10\.\d{4,9}\/[^\s{}"<>]+/); return m ? m[0].replace(/[.,;]+$/, '').toLowerCase() : ''; }
export function splitAuthors(s) {
  return cleanField(String(s || '').replace(/\s+and\s+/gi, ' ‖ ')).split('‖').map((a) => a.trim()).filter(Boolean).map((a) => {
    if (a.includes(',')) { const [family, given] = a.split(','); return { family: family.trim(), given: (given || '').trim() }; }
    const w = a.split(/\s+/); return { family: w.pop(), given: w.join(' ') };
  });
}
export const authorLine = (as, n = 3) => (as || []).slice(0, n).map((a) => a.family).join(', ') + ((as || []).length > n ? ' et al.' : '');

const esc = (s) => String(s || '').replace(/([&%#_])/g, '\\$1');
export function makeKey(x, taken) {
  const fam = (x.authors?.[0]?.family || 'ref').normalize('NFD').replace(/[^A-Za-z]/g, '') || 'ref';
  const word = (x.title || '').split(/\s+/).map((w) => w.replace(/[^A-Za-z]/g, '')).find((w) => w.length > 3) || '';
  const base = fam.toLowerCase() + (x.year || '') + word.toLowerCase(); let k = base; let i = 98;
  while (taken.has(k)) k = base + String.fromCharCode(i++);
  return k;
}
export function toBibtex(x, key) {
  const type = { 'journal-article': 'article', 'proceedings-article': 'inproceedings', 'posted-content': 'misc', book: 'book', 'book-chapter': 'incollection' }[x.type] || 'article';
  const f = [['author', (x.authors || []).map((a) => `${a.family}${a.given ? ', ' + a.given : ''}`).join(' and ')], ['title', `{${esc(x.title)}}`],
    [type === 'article' ? 'journal' : type === 'misc' ? 'howpublished' : 'booktitle', esc(x.venue)], ['volume', x.volume], ['number', x.number], ['pages', String(x.pages || '').replace(/[-–]+/g, '--')], ['year', x.year], ['doi', x.doi]];
  return `@${type}{${key},\n${f.filter(([, v]) => v && v !== '{}').map(([k, v]) => `  ${k} = {${v}}`).join(',\n')}\n}`;
}

// ---------- 相似度 ----------
const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\u3400-\u9fff]+/g, ' ').trim();
/** 二元字符组 Dice 系数，0–1 */
export function similar(a, b) {
  a = norm(a); b = norm(b); if (!a || !b) return 0; if (a === b) return 1;
  const g = (s) => { const r = new Map(); for (let i = 0; i < s.length - 1; i++) { const k = s.slice(i, i + 2); r.set(k, (r.get(k) || 0) + 1); } return r; };
  const A = g(a); const B = g(b); let hit = 0; for (const [k, n] of A) hit += Math.min(n, B.get(k) || 0);
  return (2 * hit) / Math.max(1, a.length + b.length - 2);
}
export const normText = norm;
