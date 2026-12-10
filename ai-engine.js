// OMNISIGHT 360 — Universal AI, Spatial Memory, Math, Knowledge & Multimodal Vision Engine
import {
  getCfg,
  getItems,
  findItems,
  upsertItem,
  nameObject,
  saveItems,
  keyOf,
  when
} from './storage.js';

const strip = s =>
  s
    .trim()
    .replace(/[?.!]+$/, '')
    .replace(/^(a|an|the|my|any)\s+/i, '')
    .trim();

export const describeItem = i =>
  `**${i.name}**` +
  (i.count
    ? ` — seen ${i.count}× (first ${when(i.first)}, last ${when(i.last)})`
    : ` — saved on ${when(i.first)}`) +
  (i.sector ? ` [Sector: ${i.sector}]` : '') +
  (i.note ? `\nNote: ${i.note}` : '');

/* ---------- Safe Math Parser (no eval) ---------- */
function safeCalc(expr) {
  const pctOf = expr.match(/^\s*([\d.]+)\s*%\s*of\s*([\d.]+)\s*$/i);
  if (pctOf) return (parseFloat(pctOf[1]) / 100) * parseFloat(pctOf[2]);

  const cleaned = expr
    .toLowerCase()
    .replace(/\bpi\b/g, String(Math.PI))
    .replace(/\be\b/g, String(Math.E))
    .replace(/\bsqrt\b/g, '√')
    .replace(/\^/g, '**');

  if (!/^[0-9+\-*/().%\s√a-z*]+$/i.test(cleaned)) return null;

  const tokens = [];
  let i = 0;
  while (i < cleaned.length) {
    const ch = cleaned[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9.]/.test(ch)) {
      let num = '';
      while (i < cleaned.length && /[0-9.]/.test(cleaned[i])) num += cleaned[i++];
      if (isNaN(parseFloat(num))) return null;
      tokens.push({ t: 'num', v: parseFloat(num) });
      continue;
    }
    if (/[a-z√]/.test(ch)) {
      let fn = '';
      while (i < cleaned.length && /[a-z√]/.test(cleaned[i])) fn += cleaned[i++];
      tokens.push({ t: 'fn', v: fn });
      continue;
    }
    if (ch === '*' && cleaned[i + 1] === '*') {
      tokens.push({ t: 'op', v: '**' });
      i += 2;
      continue;
    }
    if ('+-*/()%'.includes(ch)) {
      tokens.push({ t: ch === '(' || ch === ')' ? ch : 'op', v: ch });
      i++;
      continue;
    }
    return null;
  }
  if (!tokens.length) return null;

  let pos = 0;
  const peek = () => tokens[pos];
  const take = () => tokens[pos++];

  function parseExpr() {
    let left = parseTerm();
    while (peek()?.t === 'op' && (peek().v === '+' || peek().v === '-')) {
      const op = take().v;
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }
  function parseTerm() {
    let left = parsePower();
    while (peek()?.t === 'op' && (peek().v === '*' || peek().v === '/' || peek().v === '%')) {
      const op = take().v;
      const right = parsePower();
      if (op === '*') left *= right;
      else if (op === '/') {
        if (right === 0) throw new Error('Division by zero');
        left /= right;
      } else left %= right;
    }
    return left;
  }
  function parsePower() {
    let base = parseUnary();
    if (peek()?.t === 'op' && peek().v === '**') {
      take();
      return Math.pow(base, parsePower());
    }
    return base;
  }
  function parseUnary() {
    if (peek()?.t === 'op' && peek().v === '-') { take(); return -parseUnary(); }
    if (peek()?.t === 'op' && peek().v === '+') { take(); return parseUnary(); }
    if (peek()?.t === 'fn') {
      const fn = take().v;
      const arg = parsePrimary();
      const map = {
        '√': Math.sqrt,
        sin: x => Math.sin((x * Math.PI) / 180),
        cos: x => Math.cos((x * Math.PI) / 180),
        tan: x => Math.tan((x * Math.PI) / 180),
        abs: Math.abs,
        log: Math.log10,
        ln: Math.log,
        round: Math.round,
        floor: Math.floor,
        ceil: Math.ceil
      };
      if (!map[fn]) throw new Error('Unknown function');
      return map[fn](arg);
    }
    return parsePrimary();
  }
  function parsePrimary() {
    const tk = peek();
    if (!tk) throw new Error('Unexpected end');
    if (tk.t === 'num') { take(); return tk.v; }
    if (tk.t === '(') {
      take();
      const val = parseExpr();
      if (take()?.t !== ')') throw new Error('Missing )');
      return val;
    }
    throw new Error('Unexpected token');
  }

  try {
    const res = parseExpr();
    if (pos !== tokens.length || !Number.isFinite(res)) return null;
    return Number(res.toFixed(8));
  } catch {
    return null;
  }
}

/* ---------- Unit Converter ---------- */
function tryConvert(text) {
  const m = text.match(
    /(?:convert\s+)?(-?\d+(?:\.\d+)?)\s*([a-zA-Z°]+)\s+(?:to|in|into)\s+([a-zA-Z°]+)/i
  );
  if (!m) return null;
  const val = parseFloat(m[1]);
  const from = m[2].toLowerCase().replace('°', '');
  const to = m[3].toLowerCase().replace('°', '');

  // Temperature
  const tempAlias = { c: 'c', celsius: 'c', f: 'f', fahrenheit: 'f', k: 'k', kelvin: 'k' };
  if (tempAlias[from] && tempAlias[to]) {
    const f = tempAlias[from], t = tempAlias[to];
    let c = f === 'c' ? val : f === 'f' ? ((val - 32) * 5) / 9 : val - 273.15;
    const out = t === 'c' ? c : t === 'f' ? (c * 9) / 5 + 32 : c + 273.15;
    return `${val}°${f.toUpperCase()} = **${Number(out.toFixed(2))}°${t.toUpperCase()}**`;
  }

  const groups = [
    { m: 1, meter: 1, meters: 1, km: 1000, cm: 0.01, mm: 0.001, mi: 1609.344, mile: 1609.344, miles: 1609.344, ft: 0.3048, feet: 0.3048, in: 0.0254, inch: 0.0254, inches: 0.0254, yd: 0.9144 },
    { g: 1, gram: 1, grams: 1, kg: 1000, mg: 0.001, lb: 453.59237, lbs: 453.59237, oz: 28.3495 },
    { l: 1, liter: 1, liters: 1, ml: 0.001, gal: 3.78541, gallon: 3.78541, gallons: 3.78541 },
    { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3, tb: 1024 ** 4 },
    { s: 1, sec: 1, seconds: 1, min: 60, minute: 60, minutes: 60, hr: 3600, hrs: 3600, hour: 3600, hours: 3600, day: 86400, days: 86400 }
  ];

  for (const g of groups) {
    if (g[from] && g[to]) {
      const res = (val * g[from]) / g[to];
      return `${val} ${from} = **${Number(res.toFixed(4))} ${to}**`;
    }
  }
  return null;
}

/* ---------- Memory Commands ---------- */
export function handleMemoryCommand(text, current = null) {
  const t = text.trim().replace(/[.!]+$/, '');
  const isQuestion =
    /\?\s*$/.test(text) ||
    /^(what|where|when|how|who|why|which|do|does|did|is|are|am|have|has|can|explain|define|tell|calculate|convert|solve)\b/i.test(t);

  let m;
  if (/^(forget|erase|delete|clear) (everything|all|(all )?(my )?memory)$/i.test(t)) {
    saveItems([]);
    return 'Memory Vault cleared. All stored spatial entries have been erased.';
  }
  if ((m = t.match(/^(?:please )?(?:forget|delete|remove) (.+)$/i))) {
    const hit = findItems(strip(m[1]));
    if (!hit.length) return `Nothing saved matching "${strip(m[1])}".`;
    const next = getItems().filter(i => !hit.includes(i));
    saveItems(next);
    return 'Removed from Memory Vault: ' + hit.map(i => i.name).join(', ');
  }
  if (isQuestion) return null;

  if ((m = t.match(/^(?:remember (?:that )?)?this is (?:my |a |an |the )?(.+)$/i))) {
    if (!current) {
      return 'No active target detected right now. Show an object in Live Vision or use Image Finder to tag an item.';
    }
    const it = nameObject(m[1], current);
    return `Saved **${it.name}** to Memory Vault (detected as ${current.label}).`;
  }

  const body = t.replace(/^(please )?(remember|note|save)( that)?\s+/i, '');
  const explicit = body !== t;
  if (
    (m =
      body.match(/^(?:my|the) (.+?) (?:is|are) (.+)$/i) ||
      (explicit && body.match(/^(.+?) (?:is|are) (.+)$/i)))
  ) {
    const old = findItems(m[1]).find(i => keyOf(i.name) === keyOf(m[1]));
    upsertItem({ name: old ? old.name : m[1], note: m[2], seen: false });
    return `Noted in Memory Vault: **${m[1]}** → ${m[2]}`;
  }
  if (explicit) {
    upsertItem({ name: strip(body), seen: false });
    return `Saved **${strip(body)}** to Memory Vault.`;
  }
  return null;
}

/* ---------- Spatial Memory Q&A ---------- */
function memoryAnswer(text, current = null) {
  const t = text.trim().replace(/[?.!]+$/, '');
  const items = getItems();

  if (/what (is|do you see)( this| now)?$|what am i holding/i.test(t)) {
    return current
      ? `Currently tracking **${current.label}** (${Math.round(current.score * 100)}% confidence${current.sector ? `, Sector: ${current.sector}` : ''}).`
      : 'No live camera object is currently locked on.';
  }
  if (/how many (objects|things|items)/i.test(t)) {
    return items.length
      ? `Memory Vault currently holds **${items.length}** item(s): ${items.map(i => i.name).join(', ')}.`
      : 'Memory Vault is empty right now.';
  }
  if (/\b(last|latest|recent)(ly)? (object|thing|item|one)|what did (you|i) (see|show) last/i.test(t)) {
    const seen = items.filter(i => i.count).sort((a, b) => b.last - a.last)[0];
    return seen ? 'Most recent capture:\n' + describeItem(seen) : 'No camera objects have been scanned yet.';
  }
  if (/\btoday\b/i.test(t) && /\b(see|seen|sav|object|memory|scan)/i.test(t)) {
    const d = new Date().setHours(0, 0, 0, 0);
    const l = items.filter(i => i.last >= d);
    return l.length ? 'Logged today: ' + l.map(i => i.name).join(', ') : 'Nothing logged today yet.';
  }
  if (
    /what (have|did) (you|i) (see|seen|show|shown|save|saved)|what do you (remember|know)$|^(list|show)( me)?( all| my)?( objects| items| memory)?$/i.test(
      t
    )
  ) {
    return items.length ? items.map(describeItem).join('\n\n') : 'Memory Vault is currently empty.';
  }

  const m =
    t.match(/^where(?:'s| is| are| did i (?:put|keep|leave))\s+(.+)$/i) ||
    t.match(/how many times (?:have|did) you (?:seen?)\s+(.+)$/i) ||
    t.match(/^when (?:did|was) (?:you |i )?(?:last )?(?:see |show )?(.+?)(?: last)?(?: seen| shown)?$/i) ||
    t.match(/^(?:have you (?:ever )?seen|did you see|did i show you|do you (?:remember|know about)|do i have|what about|tell me about)\s+(.+)$/i);

  if (m) {
    const q = strip(m[1]);
    const hit = findItems(q);
    if (hit.length) return hit.map(describeItem).join('\n\n');
    if (/^(where|when|how many times|have you|did you|did i)/i.test(t)) {
      return `I don't have "${q}" in your Memory Vault yet.`;
    }
  }
  return null;
}

/* ---------- Live Public Knowledge Fallback (Wikipedia REST, Zero-Key) ---------- */
async function lookupPublicKnowledge(query) {
  const topic = query
    .replace(/^(what is|what are|who is|who was|tell me about|explain|define|how does|why does|describe)\s+/i, '')
    .replace(/^(a|an|the)\s+/i, '')
    .replace(/[?!.]+$/, '')
    .trim();

  if (!topic || topic.length < 2) return null;

  try {
    const searchUrl = `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(topic)}&limit=1&namespace=0&format=json&origin=*`;
    const sRes = await fetch(searchUrl, { signal: AbortSignal.timeout(4500) });
    if (!sRes.ok) return null;
    const sData = await sRes.json();
    const title = sData?.[1]?.[0];
    if (!title) return null;

    const sumUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`;
    const r = await fetch(sumUrl, { signal: AbortSignal.timeout(4500) });
    if (!r.ok) return null;
    const j = await r.json();
    if (!j.extract) return null;

    return `**${j.title}**\n\n${j.extract}\n\n_Source: Live Knowledge Base (Wikipedia). Add a Gemini API key in Settings for deeper reasoning, coding, and multimodal image Q&A._`;
  } catch {
    return null;
  }
}

/* ---------- Built-in Local Intelligence (Math, Time, Units, Core Knowledge) ---------- */
async function universalLocalAnswer(text, current = null) {
  const t = text.trim();

  if (/^(hi|hello|hey|namaste|greetings|good (morning|afternoon|evening))\b/i.test(t)) {
    return `Hello! I'm **OMNISIGHT AI** — your omni-directional vision & universal knowledge assistant.\n\nAsk me **anything**: general knowledge, math & unit conversions, coding concepts, spatial memory ("Where are my keys?"), or analyze images in **Image Finder**.`;
  }

  if (/\b(time|date|today|day is it|current year)\b/i.test(t) && t.length < 50) {
    const now = new Date();
    return `Current local time: **${now.toLocaleTimeString()}** on **${now.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}**.`;
  }

  // Check unit conversion
  const conv = tryConvert(t);
  if (conv) return conv;

  // Check math expression
  const mathCandidate = t.replace(/^(what is|calculate|compute|solve|eval)\s+/i, '').replace(/\?+$/, '').trim();
  if (/^[\d\s+\-*/().%^a-z√]+$/i.test(mathCandidate) && /[0-9]/.test(mathCandidate) && /[+\-*/^%√()]|of/.test(mathCandidate)) {
    const val = safeCalc(mathCandidate);
    if (val !== null) return `\`${mathCandidate}\` = **${val}**`;
  }

  // Check spatial memory
  const mem = memoryAnswer(t, current);
  if (mem) return mem;

  // Direct item name match in memory
  const directHit = findItems(strip(t));
  if (directHit.length && t.split(' ').length <= 4) {
    return directHit.map(describeItem).join('\n\n');
  }

  // Try live zero-key knowledge lookup
  const wiki = await lookupPublicKnowledge(t);
  if (wiki) return wiki;

  return `I checked your Memory Vault and local solvers for **"${t}"**, and couldn't reach an online knowledge answer right now.\n\n• If you want full GPT/Gemini-level reasoning, code generation, and deep image Q&A, open **⚙ Settings** and add a **Gemini API Key**.\n• Offline, I can always calculate math (`sqrt(144)*3`), convert units (`12 km to miles`), and manage your spatial Memory Vault.`;
}

/* ---------- Gemini Multimodal AI ---------- */
function parseDataUrl(dataUrl) {
  const m = /^data:([^;]+);base64,(.+)$/.exec(dataUrl || '');
  return m ? { mimeType: m[1], data: m[2] } : null;
}

export async function askOmniAI(text, { history = [], current = null, imageDataUrl = null } = {}) {
  // 1. Always execute deterministic memory commands first
  const cmdResult = handleMemoryCommand(text, current);
  if (cmdResult) return { reply: cmdResult, engine: 'memory' };

  const cfg = getCfg();
  if (!cfg.key) {
    const localReply = await universalLocalAnswer(text, current);
    return { reply: localReply, engine: imageDataUrl ? 'local-note' : 'local' };
  }

  const items = getItems().map(({ name, label, note, count, sector, first, last }) => ({
    name,
    detectorLabel: label,
    note,
    timesSeen: count,
    sector,
    first: when(first),
    last: when(last)
  }));

  const sys = `You are OMNISIGHT AI, an advanced omni-directional spatial intelligence and universal assistant.
Unlike a restricted memory-only bot, you answer ALL user questions thoroughly — science, coding, math, history, engineering, writing, troubleshooting, creative ideas, multimodal image analysis, AND questions about the user's spatial Memory Vault.
Use clear markdown formatting (headings, bullet lists, code blocks when helpful).
If the user asks about objects they scanned or saved, ground those answers accurately in the Memory Vault JSON below without inventing unseen entries.
Current local time: ${new Date().toLocaleString()}
Active live camera target: ${current ? `${current.label} (${Math.round(current.score * 100)}%)` : 'none'}
Memory Vault (${items.length} items): ${JSON.stringify(items)}`;

  const userParts = [{ text }];
  const img = parseDataUrl(imageDataUrl);
  if (img) {
    userParts.push({ inlineData: { mimeType: img.mimeType, data: img.data } });
  }

  const model = encodeURIComponent(cfg.model || 'gemini-2.5-flash');
  const r = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cfg.key
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: sys }] },
        contents: [...history.slice(-12), { role: 'user', parts: userParts }]
      }),
      signal: AbortSignal.timeout(45000)
    }
  );

  const j = await r.json();
  if (!r.ok) throw new Error(j.error?.message || `HTTP ${r.status}`);
  const out = j.candidates?.[0]?.content?.parts
    ?.filter(p => !p.thought)
    .map(p => p.text || '')
    .join('')
    .trim();
  if (!out) throw new Error('Empty response from Gemini');

  return { reply: out, engine: 'gemini' };
}

/* ---------- Gemini Universal Open-Vocabulary Image Finder ---------- */
export async function geminiDetectObjects(imageDataUrl, query = '') {
  const cfg = getCfg();
  if (!cfg.key) throw new Error('NO_KEY');

  const img = parseDataUrl(imageDataUrl);
  if (!img) throw new Error('Invalid image data');

  const focusClause = query.trim()
    ? `Pay special attention to matching this user search query: "${query.trim()}". Still list other prominent objects too, marking matching ones with "matchesQuery": true.`
    : `Detect ALL distinct visible objects, items, accessories, furniture, text/signs, electronics, food, plants, vehicles, clothing, and background elements in the scene (up to 25 items, far beyond standard 80-class detectors).`;

  const prompt = `Perform an omni-directional 360-degree visual inventory of this image.
${focusClause}
Return ONLY valid JSON with this exact schema (no markdown fences):
{
  "sceneSummary": "Concise 1-2 sentence overview of the image",
  "objects": [
    {
      "name": "Specific object name (e.g., 'Ceramic coffee mug', 'Mechanical keyboard')",
      "category": "Broad category (e.g., 'Electronics', 'Kitchenware', 'Apparel', 'Nature', 'Document')",
      "color": "Primary visible color",
      "confidence": 0.95,
      "box": [ymin, xmin, ymax, xmax],
      "description": "Brief detail (material, state, or text visible)",
      "matchesQuery": true
    }
  ]
}
Coordinates in "box" MUST be integers from 0 to 1000 normalized to [ymin, xmin, ymax, xmax].`;

  const model = encodeURIComponent(cfg.model || 'gemini-2.5-flash');
  const r = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cfg.key
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              { inlineData: { mimeType: img.mimeType, data: img.data } }
            ]
          }
        ],
        generationConfig: {
          responseMimeType: 'application/json'
        }
      }),
      signal: AbortSignal.timeout(45000)
    }
  );

  const j = await r.json();
  if (!r.ok) throw new Error(j.error?.message || `HTTP ${r.status}`);
  const raw = j.candidates?.[0]?.content?.parts
    ?.filter(p => !p.thought)
    .map(p => p.text || '')
    .join('')
    .trim();

  const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  return JSON.parse(cleaned);
}
