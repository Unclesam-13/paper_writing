// 文献库接口：Crossref 和 OpenAlex / Literature services
import { prefs, sleep, t } from './core.js';
import { cleanDoi, similar, splitAuthors } from './bib.js';

const CR = 'https://api.crossref.org/works';
const OA = 'https://api.openalex.org';
const strip = (s) => String(s || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();

async function getJson(url, signal, tries = 3) {
  for (let i = 0; ; i++) {
    let r; try { r = await fetch(url, { signal }); } catch (e) { if (e.name === 'AbortError' || i >= tries - 1) { if (e.name === 'AbortError') throw e; throw new Error(t('连不上文献数据库，请检查网络', 'Could not reach the literature database. Check the network.')); } await sleep(800 * (i + 1)); continue; }
    if (r.status === 404) return null;
    if ((r.status === 429 || r.status >= 500) && i < tries - 1) { await sleep(1500 * (i + 1)); continue; }
    if (!r.ok) { const x = new Error(t(`文献数据库返回错误 ${r.status}`, `Literature database error ${r.status}`)); x.status = r.status; throw x; }
    return r.json();
  }
}
export function fromCrossref(m) {
  const year = (m.issued || m.published || m['published-print'] || m['published-online'] || {})['date-parts']?.[0]?.[0];
  const up = (m['updated-by'] || []).map((u) => (u.type || '').toLowerCase());
  return {
    src: 'Crossref', doi: (m.DOI || '').toLowerCase(), title: strip((m.title || [])[0]) + (m.subtitle?.[0] && !(m.title || [])[0]?.includes(m.subtitle[0]) ? ': ' + strip(m.subtitle[0]) : ''),
    authors: (m.author || []).map((a) => ({ family: a.family || a.name || '', given: a.given || '' })), year: year ? String(year) : '', venue: strip((m['container-title'] || [])[0] || m.institution?.[0]?.name || m.publisher),
    volume: m.volume || '', number: m.issue || '', pages: m.page || '', type: m.type, abstract: strip(m.abstract), cited: m['is-referenced-by-count'],
    retracted: up.some((x) => x.includes('retraction') || x === 'withdrawal' || x === 'removal'), concern: up.some((x) => x.includes('concern')), preprint: m.type === 'posted-content',
    published: (m.relation?.['is-preprint-of'] || []).find((x) => x['id-type'] === 'doi')?.id || '',
  };
}
export async function byDoi(doi, signal) { const j = await getJson(`${CR}/${encodeURIComponent(doi)}`, signal); return j ? fromCrossref(j.message) : null; }
export async function search(q, rows = 5, signal) {
  const j = await getJson(`${CR}?query.bibliographic=${encodeURIComponent(q.slice(0, 300))}&rows=${rows}`, signal);
  return (j?.message.items || []).filter((m) => m.title?.length && !['component', 'peer-review', 'grant'].includes(m.type)).map(fromCrossref);
}

const oaUrl = (path, params) => { const u = new URLSearchParams(params); const k = prefs.get('oaKey', ''); if (k) u.set('api_key', k); return `${OA}${path}?${u}`; };
export function oaAbstract(inv) { if (!inv) return ''; const w = []; for (const [k, ps] of Object.entries(inv)) for (const p of ps) w[p] = k; return w.join(' '); }
const fromOa = (m) => ({ src: 'OpenAlex', doi: cleanDoi(m.doi), title: strip(m.title || m.display_name), year: String(m.publication_year || ''), type: m.type, preprint: m.type === 'preprint' || m.primary_location?.source?.type === 'repository', retracted: !!m.is_retracted, venue: m.primary_location?.source?.display_name || '', abstract: oaAbstract(m.abstract_inverted_index), authors: (m.authorships || []).map((a) => splitAuthors(a.author?.display_name)[0]).filter(Boolean), cited: m.cited_by_count });
const FIELDS = 'id,doi,title,publication_year,type,is_retracted,primary_location,authorships,abstract_inverted_index,cited_by_count';
/** 一次查一批 DOI，省额度 */
export async function oaByDois(dois, signal) {
  const out = new Map();
  for (let i = 0; i < dois.length; i += 40) { const j = await getJson(oaUrl('/works', { filter: 'doi:' + dois.slice(i, i + 40).join('|'), 'per-page': '50', select: FIELDS }), signal); for (const m of j?.results || []) { const x = fromOa(m); out.set(x.doi, x); } }
  return out;
}
export async function oaSearch(q, n = 5, signal) { const j = await getJson(oaUrl('/works', { search: q, 'per-page': String(n), select: FIELDS }), signal); return (j?.results || []).map(fromOa); }
/** 同主题论文最近都发在哪些期刊 */
export async function oaVenues(q, since, signal) {
  const g = await getJson(oaUrl('/works', { search: q, filter: `from_publication_date:${since}-01-01,primary_location.source.type:journal`, group_by: 'primary_location.source.id' }), signal);
  const top = (g?.group_by || []).filter((x) => /\/S\d+/.test(x.key)).slice(0, 25); if (!top.length) return [];
  const ids = top.map((x) => x.key.match(/S\d+/)[0]); const s = await getJson(oaUrl('/sources', { filter: 'openalex:' + ids.join('|'), 'per-page': '50', select: 'id,display_name,host_organization_name,summary_stats,is_oa,homepage_url,works_count' }), signal);
  const info = new Map((s?.results || []).map((x) => [x.id.match(/S\d+/)[0], x]));
  return top.map((x) => { const i = info.get(x.key.match(/S\d+/)[0]); return { name: i?.display_name || x.key_display_name, n: x.count, publisher: i?.host_organization_name || '', cited2y: i?.summary_stats?.['2yr_mean_citedness'], h: i?.summary_stats?.h_index, oa: i?.is_oa, url: i?.homepage_url || '' }; });
}

const sameYear = (a, b) => !a || !b || Math.abs(Number(a) - Number(b)) <= 1;
const digits = (s) => (String(s || '').match(/\d+/) || [''])[0];
/**
 * 核对一条参考文献。status:
 *  ok 对得上 / diff 有出入 / weak 只找到相近的 / none 没查到
 */
export async function checkRef(b, signal) {
  let hit = null; let how = '';
  if (b.doi) { hit = await byDoi(b.doi, signal); how = 'doi'; if (hit && similar(hit.title, b.title) < 0.6) return { status: 'wrongdoi', hit, score: similar(hit.title, b.title), diffs: [{ f: 'title', mine: b.title, real: hit.title }] }; }
  const isPre = (x) => /arxiv|biorxiv|preprint|corr\b|techrxiv/i.test(x || '');
  if (!hit) {
    how = 'title'; const name = (x) => (b.raw ? (b.raw.toLowerCase().includes(x.title.toLowerCase()) ? 1 : similar(x.title, b.title)) : similar(x.title, b.title));
    // 标题一样的可能有好几个版本，用期刊、卷、页码、年份挑最符合的
    const agree = (x) => (b.venue && x.venue && similar(b.venue, x.venue) > 0.6 ? 2 : 0) + (b.volume && b.volume === x.volume ? 1 : 0) + (b.pages && x.pages && digits(b.pages) === digits(x.pages) ? 1 : 0) + (b.year && b.year === x.year ? 0.5 : 0) - (x.preprint && !isPre(b.venue) ? 1 : 0);
    const rank = (xs) => xs.map((x) => ({ x, s: name(x) })).sort((m, n) => (Math.abs(m.s - n.s) > 0.06 ? n.s - m.s : agree(n.x) - agree(m.x) || n.s - m.s));
    const q = b.title ? `${b.title} ${b.authors[0]?.family || ''} ${isPre(b.venue) ? '' : b.venue} ${b.year}` : b.raw || b.key; let best = rank(await search(q, 10, signal)); const near = best.slice(0, 2).map((y) => y.x);
    // arXiv 等 Crossref 没收录的，再去 OpenAlex 找一次
    if (b.title && (!best.length || best[0].s < 0.88)) { try { const more = rank(await oaSearch(b.title.replace(/[,:|]/g, ' '), 5, signal)); if (more.length && more[0].s > (best[0]?.s || 0)) best = more; } catch (e) { if (e.name === 'AbortError') throw e; } }
    if (!best.length || best[0].s < 0.6) return { status: 'none', how, badDoi: !!b.doi, near };
    if (best[0].s < 0.88) return { status: 'weak', how, badDoi: !!b.doi, hit: best[0].x, score: best[0].s };
    hit = best[0].x;
  }
  const diffs = [];
  if (b.type !== 'bibitem') {
    if (b.year && hit.year && b.year !== hit.year) diffs.push({ f: 'year', mine: b.year, real: hit.year, minor: sameYear(b.year, hit.year) && (hit.preprint || isPre(b.venue)) });
    if (b.authors[0] && hit.authors[0] && similar(b.authors[0].family, hit.authors[0].family) < 0.6) diffs.push({ f: 'author', mine: b.authors[0].family, real: hit.authors[0].family });
    if (b.volume && hit.volume && b.volume !== hit.volume) diffs.push({ f: 'volume', mine: b.volume, real: hit.volume });
    if (b.pages && hit.pages && digits(b.pages) !== digits(hit.pages)) diffs.push({ f: 'pages', mine: b.pages, real: hit.pages });
    if (b.venue && hit.venue && !isPre(b.venue) && !hit.preprint && similar(b.venue, hit.venue) < 0.35) diffs.push({ f: 'venue', mine: b.venue, real: hit.venue, minor: true });
  }
  const mine = isPre(b.venue) || isPre(b.fields?.archiveprefix) || isPre(b.fields?.eprinttype) || /10\.48550/.test(b.doi);
  return { status: diffs.some((x) => !x.minor) ? 'diff' : 'ok', how, badDoi: how === 'title' && !!b.doi, hit, diffs, retracted: hit.retracted, concern: hit.concern, newer: mine && !hit.preprint ? hit : null, preprint: mine || hit.preprint, publishedDoi: hit.published };
}
