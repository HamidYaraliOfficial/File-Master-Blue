// Verifies that every translation key used in web/js exists in both languages (and flags unused-language drift).
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
const dir = new URL('../web/js/', import.meta.url).pathname;
const src = readdirSync(dir).filter((f) => f.endsWith('.js') && f !== 'i18n.js').map((f) => readFileSync(join(dir, f), 'utf8')).join('\n');
const { dict } = await import(new URL('../web/js/i18n.js', import.meta.url));
const used = new Set([...src.matchAll(/\bt\('([a-z0-9_]+)'/g)].map((m) => m[1]).filter((k) => !k.endsWith('_') || false));
// keys that are only used through variables or dynamic prefixes
const extra = ['lv_store', 'lv_fast', 'lv_normal', 'lv_max', 'copy_title', 'move_title', 'job_copy', 'job_move', 'copy_to', 'move_to', 'home', 'files', 'tools', 'settings', 'queue', 'search', 'tool_downloads'];
['image', 'video', 'audio', 'doc', 'archive', 'apk', 'code', 'other', 'all'].forEach((c) => extra.push('cat_' + c));
['any', 'small', 'mid', 'big', 'huge'].forEach((c) => extra.push('size_' + c));
['any', 'today', 'week', 'month', 'quarter'].forEach((c) => extra.push('date_' + c));
['newest', 'oldest', 'shortest'].forEach((c) => extra.push('keep_' + c));
['all', 'media', 'docs'].forEach((c) => extra.push('scope_' + c));
['strict', 'normal', 'loose'].forEach((c) => extra.push('sens_' + c));
['queued', 'running', 'done', 'failed', 'cancelled'].forEach((c) => extra.push('st_' + c));
['cat', 'folders', 'insights'].forEach((c) => extra.push('an_' + c));
['none', 'prefix', 'suffix'].forEach((c) => extra.push('rn_d_' + c));
['none', 'lower', 'upper', 'title'].forEach((c) => extra.push('rn_c_' + c));
['system', 'light', 'dark'].forEach((c) => extra.push('th_' + c));
['list', 'grid', 'compact', 'detailed'].forEach((c) => extra.push('v_' + c));
['name', 'size', 'date', 'type'].forEach((c) => extra.push('sort_' + c));
['internal', 'external'].forEach((c) => extra.push('vol_' + c));
['storage', 'find', 'files', 'verify', 'media', 'private'].forEach((c) => extra.push('g_' + c));
for (const m of src.matchAll(/title: '(tool_[a-z]+|cat_[a-z]+|queue|search)', desc: '(tool_[a-z_]+)'/g)) { extra.push(m[1], m[2]); }
extra.forEach((k) => used.add(k));
let bad = 0;
for (const lang of ['en', 'fa']) for (const k of used) if (dict[lang][k] == null) { console.log('MISSING', lang, k); bad++; }
for (const k of Object.keys(dict.en)) if (dict.fa[k] == null) { console.log('fa lacks', k); bad++; }
for (const k of Object.keys(dict.fa)) if (dict.en[k] == null) { console.log('en lacks', k); bad++; }
// placeholders must match between languages
for (const k of Object.keys(dict.en)) { const a = (dict.en[k].match(/\{\w+\}/g) || []).sort().join(), b = ((dict.fa[k] || '').match(/\{\w+\}/g) || []).sort().join(); if (a !== b) { console.log('placeholder mismatch', k, a, b); bad++; } }
console.log(bad ? `FAILED (${bad})` : `i18n OK: ${used.size} keys used, ${Object.keys(dict.en).length} defined in en, ${Object.keys(dict.fa).length} in fa`);
process.exit(bad ? 1 : 0);
