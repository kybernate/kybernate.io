/* =====================================================================
   Kybernate Dashboard – interaktive Demo mit Beispieldaten (Oberfläche auf Englisch)
   Inventar · Topologie · Reservierung · Modellplatzierung · Profile und Registry
   ===================================================================== */
(() => {
  'use strict';
  const root = document.getElementById('dash');
  if (!root) return;
  const $ = id => document.getElementById(id);
  const num = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const FABRIC = {
    nvswitch: { label: 'NVSwitch', cls: 'fab-nvswitch' },
    pairs: { label: 'NVLink pairs', cls: 'fab-pairs' },
    p2p: { label: 'P2P over PCIe', cls: 'fab-p2p' },
    pcie: { label: 'PCIe', cls: 'fab-pcie' },
  };

  // Generisches Beispiel-Cluster: fünf Nodes mit unterschiedlicher GPU-Anbindung.
  // gpu-node-02 und gpu-node-05 sind gleich gebaut und teilen ihr Profil.
  const nodes = [
    { id: 'gpu-node-01', gpu: 'H100 SXM', vram: 80, n: 8, fabric: 'nvswitch', profile: '9e41c07d2a5b',
      desc: 'NVLink over NVSwitch · all eight GPUs directly connected' },
    { id: 'gpu-node-02', gpu: 'RTX A6000', vram: 48, n: 8, fabric: 'pairs', profile: 'c37e19a4b2d0',
      desc: 'NVLink bridges in pairs (0–1, 2–3, 4–5, 6–7) · PCIe between the pairs' },
    { id: 'gpu-node-03', gpu: 'L40S', vram: 48, n: 4, fabric: 'p2p', profile: '5d2081fe6c13',
      desc: 'No NVLink · P2P over a shared PCIe switch' },
    { id: 'gpu-node-04', gpu: 'L4', vram: 24, n: 4, fabric: 'pcie', profile: 'a0b7e35f9184',
      desc: 'PCIe through the CPU · no P2P' },
    { id: 'gpu-node-05', gpu: 'RTX A6000', vram: 48, n: 8, fabric: 'pairs', profile: 'c37e19a4b2d0',
      desc: 'NVLink bridges in pairs (0–1, 2–3, 4–5, 6–7) · PCIe between the pairs' },
  ];
  const byId = Object.fromEntries(nodes.map(n => [n.id, n]));
  const short = id => id.replace('gpu-', '');

  // GPU-Zustand: pool = 'kyb' | 'k8s', k8s = normaler Pod auf der Karte
  const init = {
    'gpu-node-01': [['kyb'], ['kyb'], ['kyb'], ['kyb'], ['kyb'], ['kyb'], ['k8s', 'train-ddp', 70], ['k8s', 'train-ddp', 70]],
    'gpu-node-02': [['kyb'], ['kyb'], ['kyb'], ['kyb'], ['kyb'], ['kyb'], ['kyb'], ['kyb']],
    'gpu-node-03': [['kyb'], ['kyb'], ['kyb'], ['k8s', 'render-worker', 30]],
    'gpu-node-04': [['kyb'], ['kyb'], ['k8s', 'jupyter-gpu', 9.2], ['k8s']],
    'gpu-node-05': [['kyb'], ['kyb'], ['kyb'], ['kyb'], ['kyb'], ['kyb'], ['k8s', 'batch-embed', 22], ['k8s']],
  };
  for (const n of nodes) n.gpus = init[n.id].map(([pool, pod, mem]) => ({ pool, k8s: pod ? { name: pod, vram: mem } : null }));

  // Modelle sind an keinen Node gebunden. snap hält pro Node, woher sein
  // Snapshot kommt: selbst gebaut oder aus der Registry von einem Node mit
  // gleichem Profil geholt.
  let iid = 0;
  const inst = (node, gpus, state = 'ready') => ({ id: ++iid, node, gpus, state, t0: 0, dur: 0 });
  const models = [
    { id: 'qwen3-32b', tp: 2, need: 21.4, ram: 0, queue: 5,
      snap: { 'gpu-node-02': 'build', 'gpu-node-03': 'build', 'gpu-node-05': 'registry' },
      inst: [inst('gpu-node-02', [0, 1]), inst('gpu-node-02', [2, 3]), inst('gpu-node-05', [0, 1])] },
    { id: 'llama-3.3-70b', tp: 4, need: 38.5, ram: 0, queue: 1, snap: { 'gpu-node-01': 'build' }, inst: [inst('gpu-node-01', [0, 1, 2, 3])] },
    { id: 'mistral-small-24b', tp: 2, need: 15.2, ram: 1, queue: 0, snap: { 'gpu-node-05': 'build', 'gpu-node-02': 'registry' }, inst: [] },
    { id: 'gemma-3-27b', tp: 2, need: 16.8, ram: 0, queue: 0, snap: { 'gpu-node-03': 'build' }, inst: [] },
    { id: 'qwen2.5-coder-7b', tp: 1, need: 17.2, ram: 0, queue: 0, snap: { 'gpu-node-04': 'build' }, inst: [inst('gpu-node-04', [1])] },
    { id: 'bge-m3', tp: 1, need: 2.6, ram: 0, queue: 0, snap: { 'gpu-node-04': 'build', 'gpu-node-03': 'build' }, inst: [inst('gpu-node-04', [0])] },
  ];
  const modelById = id => models.find(m => m.id === id);

  let selNode = 'gpu-node-02';
  let view = 'topo';
  let hlModel = null;
  let msg = '';

  const DUR = { ram: 1300, disk: 3200, fetch: 4800, build: 8000, drain: 900, spill: 1600 };
  // Erwartete Zeit bis zur bereiten Replik je Quelle, in Sekunden (Beispielwerte)
  const SECS = { RAM: 4, disk: 12, registry: 45, build: 300 };
  // Temperatur: hot = VRAM, warm = RAM, cold = lokale Disk des Nodes
  const TEMP = { ready: '#d64f2d', ram: '#f0913f', disk: '#6f7bb8', busy: '#f0913f' };
  const TEMPNAME = { ready: 'hot · VRAM', ram: 'warm · RAM', disk: 'cold · Disk', busy: 'in transition' };

  /* ---------- Abfragen ---------- */
  const allInst = () => models.flatMap(m => m.inst.map(i => ({ m, i })));
  function instOn(nodeId, g) {
    for (const m of models) for (const i of m.inst) if (i.node === nodeId && i.gpus.includes(g)) return { m, i };
    return null;
  }
  function used(node, g) {
    let v = .3;
    const gpu = node.gpus[g];
    if (gpu.k8s) v += gpu.k8s.vram || 0;
    const o = instOn(node.id, g);
    if (o) {
      const p = progress(o.i);
      if (o.i.state === 'ready') v += o.m.need;
      else if (o.i.state === 'restoring') v += o.m.need * p;
      else if (o.i.state === 'draining') v += o.m.need * (1 - p * .3);
    }
    return Math.min(v, node.vram);
  }
  function progress(i) { return i.dur ? Math.min(1, (performance.now() - i.t0) / i.dur) : 1; }
  const fits = (m, node) => node.vram >= m.need + .5 && node.n >= m.tp;
  function freeKyb(node, extra = []) {
    return node.gpus.map((g, i) => i).filter(i => node.gpus[i].pool === 'kyb' && !node.gpus[i].k8s && (!instOn(node.id, i) || extra.includes(i)));
  }
  function setOn(node, tp, extra = []) {
    const free = freeKyb(node, extra);
    const has = set => set.every(i => free.includes(i));
    if (node.fabric === 'pairs' && tp >= 2) {
      const blocks = [];
      for (let s = 0; s + tp <= node.n; s += tp) blocks.push([...Array(tp)].map((_, k) => s + k));
      return blocks.find(has) || null;
    }
    return free.length >= tp ? free.slice(0, tp) : null;
  }
  // Woher eine Replik auf einem Node käme: Bereitschaft im RAM, Snapshot des
  // Nodes, Snapshot eines Nodes mit gleichem Profil aus der Registry, Build.
  function sourceOn(m, node) {
    if (m.snap[node.id]) return m.ram > 0 ? 'RAM' : 'disk';
    return nodes.some(o => o.profile === node.profile && m.snap[o.id]) ? 'registry' : 'build';
  }
  // Bester Node: freies Set, die schnellste Quelle, bei Gleichstand der Node mit den meisten freien GPUs
  function placement(m) {
    const cands = nodes.filter(n => fits(m, n)).map(n => ({ node: n, set: setOn(n, m.tp), free: freeKyb(n).length, secs: SECS[sourceOn(m, n)] })).filter(c => c.set);
    cands.sort((a, b) => a.secs - b.secs || b.free - a.free);
    return cands[0] || null;
  }
  // Platz schaffen: ein Replikat eines anderen Modells mit mehreren Replikaten, dessen Set reicht
  function victimFor(m) {
    const opts = [];
    for (const { m: o, i } of allInst()) {
      if (o === m || i.state !== 'ready' || o.inst.filter(x => x.state === 'ready').length < 2) continue;
      const node = byId[i.node];
      if (!fits(m, node)) continue;
      const set = setOn(node, m.tp, i.gpus);
      if (set && set.every(g => i.gpus.includes(g) || freeKyb(node).includes(g))) opts.push({ o, i, node, set, score: o.inst.length * 10 - o.queue });
    }
    opts.sort((a, b) => b.score - a.score);
    return opts[0] || null;
  }
  function modelState(m) {
    if (m.inst.some(i => i.state === 'restoring')) return ['Restoring', 'busy'];
    if (m.inst.some(i => i.state === 'draining')) return ['Draining', 'busy'];
    if (m.spill) return ['RAM → Disk', 'busy'];
    if (m.pending) return ['waiting for room', 'busy'];
    if (m.inst.length) return [m.inst.length > 1 ? `Ready · ${m.inst.length}×` : 'Ready', 'ready'];
    return m.ram ? ['SuspendedRAM', 'ram'] : ['SuspendedDisk', 'disk'];
  }

  /* ---------- Aktionen ---------- */
  function startOn(m, node, set) {
    const from = sourceOn(m, node);
    if (from === 'RAM') m.ram -= 1;
    const i = inst(node.id, set, 'restoring');
    i.t0 = performance.now();
    i.dur = { RAM: DUR.ram, disk: DUR.disk, registry: DUR.fetch, build: DUR.build }[from];
    i.from = { RAM: 'RAM', disk: 'disk', registry: 'the registry (same profile as ' + nodes.filter(o => o.profile === node.profile && m.snap[o.id]).map(o => short(o.id)).join(', ') + ')', build: 'a new build' }[from];
    if (!m.snap[node.id]) m.snap[node.id] = from === 'registry' ? 'registry' : 'build';
    m.inst.push(i);
    return i;
  }
  function resume(m, { preempt = false } = {}) {
    const p = placement(m);
    if (p) {
      const i = startOn(m, p.node, p.set);
      msg = `${m.id}: lease on ${p.node.id}, GPU ${p.set.join(', ')} · restore from ${i.from} (time-lapse).`;
      return true;
    }
    if (preempt) {
      const v = victimFor(m);
      if (v) {
        v.i.state = 'draining'; v.i.t0 = performance.now(); v.i.dur = DUR.drain; v.i.drop = true; v.i.toRam = true;
        m.pending = { node: v.node.id, gpus: v.set, after: v.i.id };
        msg = `No free pair · ${v.o.id} hands over ${v.node.id}, GPU ${v.i.gpus.join(', ')} (state → RAM). Then ${m.id} starts there.`;
        return true;
      }
    }
    msg = `No free ${m.tp > 1 ? m.tp + '-GPU' : 'GPU'} set for ${m.id} in the Kybernate pool. Reserve more GPUs or put a model to sleep.`;
    return false;
  }
  function rollout(m) {
    let n = 0;
    while (placement(m) && n < 16) { const p = placement(m); startOn(m, p.node, p.set); n++; }
    const where = [...new Set(m.inst.map(i => short(i.node)))].join(', ');
    msg = n ? `${m.id}: ${n} more replicas started · now running on ${where}.` : `${m.id}: no further free set in the pool.`;
  }
  function hibernate(m) {
    const waiting = m.queue;
    for (const i of m.inst) { i.state = 'draining'; i.t0 = performance.now(); i.dur = DUR.drain; i.toRam = true; }
    m.queue = 0;
    msg = `${m.id}: admission closed, ${waiting ? waiting + ' waiting requests are still served, ' : ''}draining. Then VRAM → RAM.`;
  }
  function spill(m) {
    m.spill = { t0: performance.now(), dur: DUR.spill };
    msg = `${m.id}: CRIU writes the processes with their GPU state from RAM to the local disk.`;
  }
  function removeReplica(m) {
    const i = [...m.inst].reverse().find(x => x.state === 'ready');
    if (!i || m.inst.length < 2) return;
    i.state = 'draining'; i.t0 = performance.now(); i.dur = DUR.drain; i.toRam = true;
    msg = `${m.id}: replica on ${i.node}, GPU ${i.gpus.join(', ')} goes to sleep and releases its lease.`;
  }
  function sendRequest(m) {
    m.queue += 1;
    const [st] = modelState(m);
    if (!m.inst.length && !m.pending) {
      resume(m, { preempt: true });
      if (!/Reserve more GPUs/.test(msg)) msg = 'Request queued · wake-up · ' + msg;
    } else if (st === 'Restoring' || m.pending) {
      msg = `${m.id}: request waits for the running restore (single flight).`;
    } else {
      const nodesOf = [...new Set(m.inst.map(i => short(i.node)))];
      msg = `${m.id}: request routed to ${m.inst.length > 1 ? 'one of ' + m.inst.length + ' replicas (' + nodesOf.join(', ') + ')' : 'the backend on ' + nodesOf[0]}.`;
    }
  }

  function step() {
    const now = performance.now();
    let changed = false;
    for (const m of models) {
      for (const i of [...m.inst]) {
        if (i.state === 'restoring' && now - i.t0 >= i.dur) { i.state = 'ready'; i.dur = 0; changed = true; }
        if (i.state === 'draining' && now - i.t0 >= i.dur) {
          m.inst.splice(m.inst.indexOf(i), 1); changed = true;
          if (i.toRam) m.ram += 1;
          for (const w of models) if (w.pending && w.pending.after === i.id) {
            const node = byId[w.pending.node];
            const set = setOn(node, w.tp) || w.pending.gpus;
            w.pending = null;
            const ni = startOn(w, node, set);
            msg = `${w.id}: starts on ${node.id}, GPU ${set.join(', ')} · restore from ${ni.from}.`;
          }
        }
      }
      if (m.spill && now - m.spill.t0 >= m.spill.dur) { m.spill = null; m.ram = Math.max(0, m.ram - 1); changed = true; }
      if (m.inst.some(i => i.state === 'ready') && m.queue > 0 && Math.random() < .25) { m.queue -= 1; changed = true; }
    }
    if (Math.random() < .12) {
      const q = modelById('qwen3-32b');
      if (q.inst.length) { q.queue = Math.min(12, q.queue + (Math.random() < .6 ? 1 : 0)); changed = true; }
    }
    return changed;
  }

  /* ---------- Rendering ---------- */
  function renderKpis() {
    let total = 0, kyb = 0, vram = 0;
    for (const n of nodes) for (const g of n.gpus) { total++; if (g.pool === 'kyb') { kyb++; vram += n.vram; } }
    const ready = models.filter(m => m.inst.length).length;
    const warm = models.filter(m => !m.inst.length && m.ram).length;
    const cold = models.length - ready - warm;
    const reps = models.reduce((a, m) => a + m.inst.length, 0);
    const q = models.reduce((a, m) => a + m.queue, 0);
    $('dash-kpis').innerHTML = [
      [`${kyb} / ${total}`, 'GPUs in Kybernate pool'],
      [`${num.format(vram)} GiB`, 'VRAM in pool'],
      [`${ready} · ${reps}`, 'hot · instances'],
      [`${warm} · ${cold}`, 'models warm · cold'],
      [`${q}`, 'requests queued', q > 6 ? 'hot' : ''],
    ].map(([b, s, c]) => `<div class="kpi ${c || ''}"><b>${b}</b><small>${s}</small></div>`).join('');
  }

  function renderNodes() {
    $('dash-nodes').innerHTML = '<p class="cap">Nodes</p>' + nodes.map(n => {
      const bars = n.gpus.map((g, i) => `<i class="${g.pool === 'kyb' ? 'k' : g.k8s ? 'b' : ''}" title="GPU ${i}"></i>`).join('');
      return `<button type="button" class="node-btn" data-node="${n.id}" aria-pressed="${n.id === selNode}">
        <b>${n.id}</b><small>${n.n}× ${n.gpu} · ${n.vram} GiB</small>
        <span class="fab ${FABRIC[n.fabric].cls}">${FABRIC[n.fabric].label}</span>
        <span class="mini-bar" aria-hidden="true">${bars}</span>
      </button>`;
    }).join('');
  }

  function topoSvg(node) {
    const W = 760, H = 250, n = node.n;
    const pairs = node.fabric === 'pairs';
    const gapIn = pairs ? 10 : 14, gapPair = pairs ? 30 : gapIn;
    const cw = Math.min(110, (W - 40 - (n - 1) * gapIn - (pairs ? (n / 2 - 1) * (gapPair - gapIn) : 0)) / n);
    const totalW = n * cw + (n - 1) * gapIn + (pairs ? (n / 2 - 1) * (gapPair - gapIn) : 0);
    const x0 = (W - totalW) / 2;
    const X = i => x0 + i * (cw + gapIn) + (pairs ? Math.floor(i / 2) * (gapPair - gapIn) : 0);
    const gy = 52, gh = 92;
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Topology of ${node.id}">`;
    // Verbindungen unten
    const busY = 212;
    if (node.fabric === 'nvswitch') {
      s += `<rect x="${x0}" y="${busY - 14}" width="${totalW}" height="28" rx="8" fill="#2e365f"/><text x="${W / 2}" y="${busY + 5}" text-anchor="middle" fill="#fff" font-size="12" font-weight="700">NVSwitch · NVLink all-to-all</text>`;
      for (let i = 0; i < n; i++) s += `<line x1="${X(i) + cw / 2}" y1="${gy + gh}" x2="${X(i) + cw / 2}" y2="${busY - 14}" stroke="#2e365f" stroke-width="5" stroke-linecap="round"/>`;
    } else if (node.fabric === 'p2p') {
      s += `<rect x="${W / 2 - 120}" y="${busY - 14}" width="240" height="28" rx="8" fill="#eff0f4" stroke="#9aa0b6"/><text x="${W / 2}" y="${busY + 5}" text-anchor="middle" fill="#55597a" font-size="12" font-weight="700">PCIe switch · P2P possible</text>`;
      for (let i = 0; i < n; i++) s += `<path d="M${X(i) + cw / 2} ${gy + gh} C ${X(i) + cw / 2} ${busY - 30}, ${W / 2} ${busY - 40}, ${W / 2} ${busY - 14}" fill="none" stroke="#9aa0b6" stroke-width="3" stroke-dasharray="6 5"/>`;
    } else {
      const label = node.fabric === 'pairs' ? 'PCIe · CPU root complex (between the pairs)' : 'CPU · PCIe host bridge · no P2P';
      s += `<line x1="${x0}" y1="${busY}" x2="${x0 + totalW}" y2="${busY}" stroke="#b8bccb" stroke-width="3" stroke-linecap="round"/><text x="${W / 2}" y="${busY + 22}" text-anchor="middle" fill="#5b6290" font-size="12">${label}</text>`;
      for (let i = 0; i < n; i++) s += `<line x1="${X(i) + cw / 2}" y1="${gy + gh}" x2="${X(i) + cw / 2}" y2="${busY}" stroke="#b8bccb" stroke-width="2"/>`;
    }
    if (pairs) for (let p = 0; p < n / 2; p++) {
      const a = X(2 * p) + cw / 2, b = X(2 * p + 1) + cw / 2;
      s += `<path d="M${a} ${gy} C ${a} ${gy - 34}, ${b} ${gy - 34}, ${b} ${gy}" fill="none" stroke="#2e365f" stroke-width="5" stroke-linecap="round"/>`;
      s += `<text x="${(a + b) / 2}" y="${gy - 30}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#2e365f">NVLink</text>`;
    }
    // Instanz-Rahmen
    for (const m of models) for (const [k, i] of m.inst.entries()) {
      if (i.node !== node.id) continue;
      const xs = i.gpus.map(X), xa = Math.min(...xs) - 5, xb = Math.max(...xs) + cw + 5;
      const contiguous = Math.max(...i.gpus) - Math.min(...i.gpus) === i.gpus.length - 1;
      if (!contiguous) continue;
      const op = i.state === 'ready' ? 1 : .7;
      const col = i.state === 'ready' ? '#d64f2d' : '#f0913f';
      const hl = hlModel === m.id ? 3.5 : 2;
      s += `<rect x="${xa}" y="${gy - 6}" width="${xb - xa}" height="${gh + 32}" rx="12" fill="none" stroke="${col}" stroke-width="${hl}" opacity="${op}" ${i.state !== 'ready' ? 'stroke-dasharray="6 4"' : ''}/>`;
      const lab = `${m.id}${m.inst.length > 1 ? ' · r' + (k + 1) : ''}${i.state === 'restoring' ? ' · Restoring' : i.state === 'draining' ? ' · Draining' : ''}`;
      s += `<rect x="${xa}" y="${gy + gh + 4}" width="${xb - xa}" height="22" rx="6" fill="${col}" opacity="${op}"/>`;
      s += `<text x="${(xa + xb) / 2}" y="${gy + gh + 19}" text-anchor="middle" font-size="${xb - xa < 110 ? 9.5 : 11}" font-weight="700" fill="#fff">${esc(lab.length * 6.2 > xb - xa ? m.id.split('-')[0] : lab)}</text>`;
    }
    // GPU-Karten
    for (let i = 0; i < n; i++) {
      const g = node.gpus[i], x = X(i), kyb = g.pool === 'kyb';
      const u = used(node, i), frac = u / node.vram;
      const o = instOn(node.id, i);
      const bar = o ? (o.i.state === 'ready' ? '#d64f2d' : '#f0913f') : '#9aa0b6';
      s += `<g>
        <rect x="${x}" y="${gy}" width="${cw}" height="${gh}" rx="9" fill="${kyb ? '#f4f5fb' : '#f7f7f9'}" stroke="${kyb ? '#2e365f' : '#b8bccb'}" stroke-width="${kyb ? 2.2 : 1.6}" ${kyb ? '' : 'stroke-dasharray="5 4"'}/>
        <text x="${x + cw / 2}" y="${gy + 20}" text-anchor="middle" font-size="12.5" font-weight="800">GPU ${i}</text>
        <text x="${x + cw / 2}" y="${gy + 37}" text-anchor="middle" font-size="9.5" fill="#5b6290" font-family="ui-monospace, Menlo, monospace">${kyb ? 'KYBERNATE' : 'K8S'}</text>
        <rect x="${x + 9}" y="${gy + 50}" width="${cw - 18}" height="8" rx="4" fill="#e4e6f0"/>
        <rect x="${x + 9}" y="${gy + 50}" width="${Math.max(2, (cw - 18) * frac)}" height="8" rx="4" fill="${bar}"/>
        <text x="${x + cw / 2}" y="${gy + 76}" text-anchor="middle" font-size="10.5" fill="#1d2347" font-family="ui-monospace, Menlo, monospace">${num.format(u)}/${node.vram}G</text>
      </g>`;
      if (g.k8s) s += `<text x="${x + cw / 2}" y="${gy + gh + 19}" text-anchor="middle" font-size="9.5" fill="#7a7f99" font-weight="700">${esc(cw < 90 ? 'K8s pod' : g.k8s.name)}</text>`;
    }
    s += '</svg>';
    const legend = {
      nvswitch: '<span><i class="sw"></i>NVSwitch</span><span><i></i>NVLink</span>',
      pairs: '<span><i></i>NVLink bridge</span><span><i class="pcie"></i>PCIe</span>',
      p2p: '<span><i class="p2p"></i>P2P over PCIe switch</span>',
      pcie: '<span><i class="pcie"></i>PCIe through CPU</span>',
    }[node.fabric];
    return s + `<div class="topo-legend">${legend}<span>Frame = model instance with an exclusive lease</span></div>`;
  }

  function matrix(node) {
    const code = (a, b) => {
      if (a === b) return ['X', 'x'];
      if (node.fabric === 'nvswitch') return ['NV12', 'nv'];
      if (node.fabric === 'pairs') {
        if (Math.floor(a / 2) === Math.floor(b / 2)) return ['NV4', 'nv'];
        return (a < 4) === (b < 4) ? ['PXB', 'pxb'] : ['SYS', 'sys'];
      }
      if (node.fabric === 'p2p') return ['PIX', 'pix'];
      return ['PHB', 'phb'];
    };
    const idx = node.gpus.map((_, i) => i);
    let h = '<table aria-label="GPU connection matrix"><thead><tr><th></th>' + idx.map(i => `<th scope="col">GPU${i}</th>`).join('') + '</tr></thead><tbody>';
    for (const a of idx) h += `<tr><th scope="row">GPU${a}</th>` + idx.map(b => { const [c, k] = code(a, b); return `<td class="${k}">${c}</td>`; }).join('') + '</tr>';
    h += '</tbody></table>';
    h += '<p class="mx-note">In the style of <code>nvidia-smi topo -m</code> · NV# = NVLink with # links · PIX = one PCIe switch, P2P possible · PXB = several PCIe switches · PHB = through the CPU host bridge · SYS = across the CPU interconnect</p>';
    return h;
  }

  function renderMain() {
    const node = byId[selNode];
    $('dash-node-name').textContent = node.id;
    const free = freeKyb(node).length, kyb = node.gpus.filter(g => g.pool === 'kyb').length;
    const same = nodes.filter(o => o !== node && o.profile === node.profile).map(o => o.id);
    $('dash-node-desc').textContent = `${node.n}× ${node.gpu} · ${node.n * node.vram} GiB · ${node.desc} · ${kyb} reserved, ${free} free in the pool · profile ${node.profile}${same.length ? ', shared with ' + same.join(', ') : ''}`;
    for (const b of root.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', b.dataset.view === view);
    $('dash-topo').hidden = view !== 'topo';
    $('dash-matrix').hidden = view !== 'matrix';
    if (view === 'topo') $('dash-topo').innerHTML = topoSvg(node);
    else $('dash-matrix').innerHTML = matrix(node);

    $('dash-gpus').innerHTML = node.gpus.map((g, i) => {
      const o = instOn(node.id, i);
      const kyb = g.pool === 'kyb';
      const u = used(node, i);
      let pod = '<span>free</span>';
      if (o) {
        const rank = o.i.gpus.indexOf(i);
        const st = o.i.state === 'ready' ? '' : ` · <span class="st-restoring">${o.i.state === 'restoring' ? 'Restoring' : 'Draining'} <span data-pct="${o.i.id}">${Math.round(progress(o.i) * 100)}</span> %</span>`;
        pod = `<b>${esc(o.m.id)}</b> · Rank ${rank}${o.m.tp > 1 ? ' · TP' + o.m.tp : ''}${o.m.inst.length > 1 ? ' · r' + (o.m.inst.indexOf(o.i) + 1) : ''}${st}`;
      } else if (g.k8s) pod = `<b>${esc(g.k8s.name)}</b> · regular K8s pod`;
      else if (kyb) pod = '<span>free · ready for a lease</span>';
      let dis = '', why = kyb ? 'Return to regular pods' : 'Reserve for Kybernate';
      if (!kyb && g.k8s) { dis = 'disabled'; why = `Held by ${g.k8s.name} · joins the pool once the pod has ended`; }
      if (kyb && o) { dis = 'disabled'; why = `Lease active: ${o.m.id}`; }
      const hl = o && hlModel === o.m.id ? ' hl' : '';
      const temp = o ? (o.i.state === 'ready' ? ' hot' : ' warm') : '';
      return `<div class="gcard ${kyb ? 'kyb' : ''}${temp}${hl}">
        <div class="gcard-h"><b>GPU ${i}</b><span class="pool-badge">${kyb ? 'Kybernate' : 'K8s pool'}</span></div>
        <div><span class="vram">${num.format(u)} / ${node.vram} GiB VRAM</span><div class="vram-bar"><span style="width:${(u / node.vram * 100).toFixed(1)}%"></span></div></div>
        <div class="gcard-pod">${pod}</div>
        <label class="switch" title="${esc(why)}"><input type="checkbox" data-gpu="${i}" ${kyb ? 'checked' : ''} ${dis} aria-describedby="why-${i}"><span id="why-${i}">${kyb ? 'Kybernate pool' : 'Reserve for Kybernate'}</span></label>
      </div>`;
    }).join('');
    $('dash-msg').textContent = msg;
  }

  function renderModels() {
    $('dash-models').innerHTML = models.map(m => {
      const [label, cls] = modelState(m);
      const ready = m.inst.length > 0 && m.inst.every(i => i.state === 'ready');
      const busy = cls === 'busy';
      const canScale = ready && !!placement(m);
      const where = m.inst.length ? m.inst.map(i => `${short(i.node)}:${i.gpus.join(',')}`).join(' · ') : (m.ram ? 'state in RAM' : 'snapshot on disk');
      const snaps = Object.entries(m.snap).map(([n, how]) => short(n) + (how === 'registry' ? ' (registry)' : '')).join(' · ');
      const next = placement(m);
      const nextSrc = next && { RAM: 'from standby', disk: 'from its snapshot', registry: 'after a fetch from the registry', build: 'after a build' }[sourceOn(m, next.node)];
      const sleepers = m.inst.length && m.ram ? ` · ${m.ram}× in RAM` : '';
      const q = Math.min(m.queue, 12);
      const prog = m.inst.filter(i => i.state !== 'ready').map(i => `<div class="progress"><span data-prog="${i.id}" style="width:${progress(i) * 100}%"></span></div>`).join('')
        + (m.spill ? `<div class="progress"><span data-spill="${m.id}" style="width:0%"></span></div>` : '');
      let actions = '';
      if (ready) {
        actions += `<button type="button" data-act="hibernate" data-m="${m.id}">Hibernate</button>`;
        actions += `<button type="button" data-act="scale" data-m="${m.id}" ${canScale ? '' : 'disabled title="No free compatible GPU set"'}>+ replica</button>`;
        if (canScale) actions += `<button type="button" data-act="rollout" data-m="${m.id}" title="Resume on every free matching set of every node">Roll out</button>`;
        if (m.inst.length > 1) actions += `<button type="button" data-act="shrink" data-m="${m.id}">− replica</button>`;
      } else if (!busy && !m.inst.length) {
        actions += `<button type="button" data-act="resume" data-m="${m.id}">Resume</button>`;
        if (m.ram) actions += `<button type="button" data-act="spill" data-m="${m.id}">→ Disk</button>`;
      }
      actions += `<button type="button" data-act="req" data-m="${m.id}">Send request</button>`;
      return `<div class="mcard ${hlModel === m.id ? 'hl' : ''}" data-model="${m.id}" tabindex="0" aria-label="${esc(m.id)}, ${label}">
        <div class="mcard-h"><b><i style="background:${TEMP[cls]}" title="${TEMPNAME[cls]}"></i>${esc(m.id)}</b><span class="state ${cls}">${label}</span></div>
        <div class="mcard-meta">TP${m.tp} · ${num.format(m.need)} GiB/GPU${sleepers}</div>
        <div class="mcard-meta">${where}</div>
        <div class="mcard-meta">Snapshots ${snaps}</div>
        <div class="mcard-meta">${next ? `Next start ${short(next.node.id)} · ${nextSrc} · ~${next.secs} s` : 'Next start: no free GPU set'}</div>
        <div class="mcard-q">Queue ${'<i></i>'.repeat(q)}${q ? '' : ' empty'}</div>
        ${prog}
        <div class="mcard-actions">${actions}</div>
      </div>`;
    }).join('');
  }

  function render() { renderKpis(); renderNodes(); renderMain(); renderModels(); }

  /* ---------- Events ---------- */
  root.addEventListener('click', e => {
    const nodeBtn = e.target.closest('[data-node]');
    if (nodeBtn) { selNode = nodeBtn.dataset.node; msg = ''; render(); return; }
    const vb = e.target.closest('[data-view]');
    if (vb) { view = vb.dataset.view; renderMain(); return; }
    const act = e.target.closest('[data-act]');
    if (act) {
      const m = models.find(x => x.id === act.dataset.m);
      const a = act.dataset.act;
      if (a === 'resume') resume(m, { preempt: true });
      if (a === 'scale') { if (resume(m)) msg = msg.replace(': lease', ': new replica · lease'); }
      if (a === 'rollout') rollout(m);
      if (a === 'shrink') removeReplica(m);
      if (a === 'hibernate') hibernate(m);
      if (a === 'spill') spill(m);
      if (a === 'req') sendRequest(m);
      hlModel = m.id;
      const focus = m.pending ? m.pending.node : a !== 'rollout' && m.inst.length ? m.inst[m.inst.length - 1].node : null;
      if (focus) selNode = focus;
      render();
      return;
    }
    const card = e.target.closest('[data-model]');
    if (card) {
      const m = models.find(x => x.id === card.dataset.model);
      hlModel = hlModel === m.id ? null : m.id;
      if (hlModel && m.inst.length && !m.inst.some(i => i.node === selNode)) selNode = m.inst[0].node;
      render();
    }
  });
  root.addEventListener('keydown', e => {
    const card = e.target.closest('.mcard');
    if (card && e.target === card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); card.click(); }
  });
  root.addEventListener('change', e => {
    const input = e.target.closest('[data-gpu]');
    if (!input) return;
    const node = byId[selNode], i = +input.dataset.gpu, g = node.gpus[i];
    if (input.checked && !g.k8s) { g.pool = 'kyb'; msg = `GPU ${i} on ${node.id} is now in the Kybernate pool · no longer offered to regular pods.`; }
    else if (!input.checked && !instOn(node.id, i)) { g.pool = 'k8s'; msg = `GPU ${i} on ${node.id} is available to regular pods again.`; }
    render();
    const again = root.querySelector(`[data-gpu="${i}"]`);
    if (again) again.focus();
  });

  /* ---------- Ticker ---------- */
  let acc = 0, lastT = performance.now();
  function tick(now) {
    const busy = models.some(m => m.spill || m.inst.some(i => i.state !== 'ready'));
    for (const el of root.querySelectorAll('[data-prog]')) {
      const i = models.flatMap(m => m.inst).find(x => x.id === +el.dataset.prog);
      if (i) el.style.width = (progress(i) * 100).toFixed(1) + '%';
    }
    for (const el of root.querySelectorAll('[data-pct]')) {
      const i = models.flatMap(m => m.inst).find(x => x.id === +el.dataset.pct);
      if (i) el.textContent = Math.round(progress(i) * 100);
    }
    for (const el of root.querySelectorAll('[data-spill]')) {
      const m = models.find(x => x.id === el.dataset.spill);
      if (m && m.spill) el.style.width = Math.min(100, (now - m.spill.t0) / m.spill.dur * 100).toFixed(1) + '%';
    }
    acc += now - lastT; lastT = now;
    if (acc > (busy ? 350 : 1400)) {
      acc = 0;
      const active = document.activeElement;
      const keep = active && root.contains(active) && active.matches('input,button') ? (active.dataset.gpu != null ? `[data-gpu="${active.dataset.gpu}"]` : active.dataset.act ? `[data-act="${active.dataset.act}"][data-m="${active.dataset.m}"]` : active.dataset.node ? `[data-node="${active.dataset.node}"]` : null) : null;
      if (step() || busy) {
        render();
        if (keep) { const el = root.querySelector(keep); if (el) el.focus({ preventScroll: true }); }
      }
    }
    requestAnimationFrame(tick);
  }
  render();
  requestAnimationFrame(tick);
})();
