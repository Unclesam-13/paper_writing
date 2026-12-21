// 公式排版：用到时才下载固定版本的 KaTeX，校验指纹后再用；输出 MathML，浏览器自己就能显示，不用额外的字体和样式
// Math rendering: a pinned KaTeX, checked by its hash, loaded on first use. Output is MathML, which browsers render natively.
import { t } from './core.js';

const V = '0.16.22';
const SRI = 'sha384-6b8i3F4zYEC8gjNIOeYdNbziMg49SySKDyWuEmP2Q4mJr2UYlqD6TATOMLrOAQnH';
const HOSTS = [`https://cdn.jsdelivr.net/npm/katex@${V}/dist/katex.mjs`, `https://unpkg.com/katex@${V}/dist/katex.mjs`];
let kp;
export function katex() {
  kp ||= (async () => {
    for (const u of HOSTS) { try { const r = await fetch(u, { integrity: SRI, mode: 'cors' }); if (r.ok) return (await import(URL.createObjectURL(new Blob([await r.text()], { type: 'text/javascript' })))).default; } catch { /* 换下一个地址 */ } }
    throw new Error(t('公式排版组件没下载下来。第一次用需要联网。', 'Could not load the math renderer. The first use needs a network connection.'));
  })();
  kp.catch(() => { kp = null; });
  return kp;
}
/** LaTeX → MathML 字符串；排不出来时 ok=false，并给出原因 */
export async function mathml(tex) {
  const k = await katex();
  try { return { ok: true, html: k.renderToString(tex, { output: 'mathml', displayMode: true, throwOnError: true, strict: 'ignore', trust: false, maxExpand: 500 }) }; } catch (e) { return { ok: false, err: String(e.message || e).replace(/^KaTeX parse error:\s*/, '') }; }
}
/** LaTeX 里用到、但 PDF 原文里没有的字母和数字（AI 可能自己加的） */
export function extraSymbols(tex, src) {
  const strip = (s) => s.replace(/\\(?:mathrm|mathbf|mathit|mathcal|mathbb|boldsymbol|bm|operatorname|text|left|right|big|Big|bigg|Bigg|frac|dfrac|tfrac|sqrt|sum|prod|int|lim|log|ln|exp|sin|cos|tan|max|min|arg|det|cdot|times|leq|geq|neq|approx|in|to|infty|partial|nabla|ldots|cdots|quad|qquad|mid|top|dagger|circ|odot|otimes|ell|forall|exists|hat|bar|tilde|vec|dot|ddot|widehat|widetilde|overline|underline|begin|end|aligned|align|array|cases|matrix|pmatrix|bmatrix|label|tag|nonumber|notag|displaystyle|limits|nolimits|mathsf|mathtt|rm|bf|it|sf|tt|cal)\b/g, ' ');
  const greek = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', theta: 'θ', vartheta: 'ϑ', lambda: 'λ', mu: 'μ', nu: 'ν', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'φ', varphi: 'φ', omega: 'ω', psi: 'ψ', xi: 'ξ', eta: 'η', kappa: 'κ', zeta: 'ζ', chi: 'χ', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Sigma: 'Σ', Phi: 'Φ', Omega: 'Ω', Psi: 'Ψ', Pi: 'Π' };
  const s = strip(tex).replace(/\\([A-Za-z]+)/g, (m, w) => greek[w] || ' ');
  const have = new Set([...String(src)].filter((c) => /[\p{L}\p{N}]/u.test(c)));
  return [...new Set([...s].filter((c) => /[\p{L}\p{N}]/u.test(c) && !have.has(c)))];
}
