/* =====================================================================
   Kybernate – Scroll-Szenen
   1. Logo-Stack: zerlegt sich beim Scrollen in die drei Schichten und
      zeigt, wo Modell A gerade schläft und wer die GPU nutzt.
   2. Startup-Timeline: Kaltstart und Resume laufen auf einer Uhr.
   3. SVG-Szenen (Stack im Cluster, Lebenszyklus, Scale-out, Plattformen):
      Eine rAF-Schleife misst die Scroll-Position jeder Szene und übergibt
      einen Fortschrittswert s. Szenen mit .step-Karten erhalten s ∈ [0, n]
      (Index der Karte + Anteil), andere s ∈ [0, 1].
   4. Navigation, Einblenden beim ersten Sichtbarwerden.
   ===================================================================== */
(() => {
  'use strict';

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const smooth = t => t * t * (3 - 2 * t);
  const NS = 'http://www.w3.org/2000/svg';
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const seg = (s, a, b) => clamp((s - a) / (b - a));
  const within = (s, a, b) => s >= a && s < b;

  function S(tag, attrs, parent, text) {
    const el = document.createElementNS(NS, tag);
    if (attrs) for (const k in attrs) if (attrs[k] !== undefined && attrs[k] !== null) el.setAttribute(k, attrs[k]);
    if (text != null) el.textContent = text;
    if (parent) parent.appendChild(el);
    return el;
  }
  const R = (p, x, y, w, h, cls, rx = 12, d) =>
    S('rect', { x, y, width: w, height: h, rx, class: cls, pathLength: /draw/.test(cls) ? 1 : undefined, style: d != null ? `--d:${d}s` : undefined }, p);
  const T = (p, x, y, text, cls, anchor) => S('text', { x, y, class: cls, 'text-anchor': anchor }, p, text);

  // Globale SVG-Filter
  const defsHost = S('svg', { width: 0, height: 0, style: 'position:absolute', 'aria-hidden': 'true' });
  const defs = S('defs', {}, defsHost);
  const glow = S('filter', { id: 'glow', x: '-30%', y: '-30%', width: '160%', height: '160%' }, defs);
  S('feGaussianBlur', { stdDeviation: 5, result: 'b' }, glow);
  const merge = S('feMerge', {}, glow);
  S('feMergeNode', { in: 'b' }, merge);
  S('feMergeNode', { in: 'SourceGraphic' }, merge);
  document.body.appendChild(defsHost);

  const MOON = 'M3.5 -5.2 A6.2 6.2 0 1 0 5.8 2.4 A4.6 4.6 0 1 1 3.5 -5.2 Z';

  /* ---------------------------------------------------------------
     Flow: Partikel fliegen einen Pfad entlang (Requests, API-Calls)
     --------------------------------------------------------------- */
  class Flow {
    constructor(layer, d, o = {}) {
      this.g = S('g', { class: 'flow ' + (o.cls || '') }, layer);
      this.path = S('path', { d, class: 'flow-path' }, this.g);
      this.len = 0;
      this.speed = o.speed || 240;
      this.every = o.every || .42;
      this.r = o.r || 4.2;
      this.color = o.color || 'var(--req)';
      this.label = o.label;
      this.shape = o.shape || 'dot';
      this.parts = [];
      this.acc = Math.random();
      this.intensity = 0;
    }
    set(i) { this.intensity = i; return this; }
    spawn() {
      const el = S('g', { class: 'pkt' }, this.g);
      if (this.label) {
        const w = this.label.length * 5.9 + 12;
        S('rect', { x: -w / 2, y: -8, width: w, height: 16, rx: 8, class: 'pkt-pill' }, el);
        S('text', { x: 0, y: 3.4, 'text-anchor': 'middle', class: 'pkt-label' }, el, this.label);
      } else if (this.shape === 'diamond') {
        S('rect', { x: -this.r, y: -this.r, width: this.r * 2, height: this.r * 2, rx: 1.5, fill: this.color, transform: 'rotate(45)' }, el);
      } else {
        S('circle', { r: this.r * 2.4, fill: this.color, opacity: .28 }, el);
        S('circle', { r: this.r, fill: this.color, stroke: 'rgba(255,255,255,.7)', 'stroke-width': 1 }, el);
      }
      this.parts.push({ u: 0, el, v: this.speed * (.85 + Math.random() * .3) });
    }
    update(dt) {
      if (!this.len) this.len = this.path.getTotalLength() || 1;
      const on = this.intensity > .01;
      this.g.classList.toggle('on', on);
      if (on && !RM) {
        this.acc += dt * this.intensity / this.every;
        let guard = 0;
        while (this.acc >= 1 && guard++ < 4) { this.acc -= 1; this.spawn(); }
        if (this.acc > 1) this.acc = 1;
      }
      for (let i = this.parts.length - 1; i >= 0; i--) {
        const p = this.parts[i];
        p.u += dt * p.v / this.len;
        if (p.u >= 1) { p.el.remove(); this.parts.splice(i, 1); continue; }
        const pt = this.path.getPointAtLength(p.u * this.len);
        p.el.setAttribute('transform', `translate(${pt.x.toFixed(1)} ${pt.y.toFixed(1)})`);
        p.el.style.opacity = Math.min(1, p.u * 10, (1 - p.u) * 10);
      }
    }
  }

  /* ---------------------------------------------------------------
     Pod: verschiebbarer Container-Kasten
     --------------------------------------------------------------- */
  class Pod {
    constructor(layer, t1, t2, cls) {
      this.g = S('g', { class: 'pod ' + (cls || '') }, layer);
      this.rect = S('rect', { rx: 8 }, this.g);
      this.t1 = S('text', { class: 'pod-t1', 'text-anchor': 'middle' }, this.g, t1);
      this.t2 = t2 != null ? S('text', { class: 'pod-t2', 'text-anchor': 'middle' }, this.g, t2) : null;
      this.moon = S('g', { class: 'pod-moon' }, this.g);
      S('circle', { r: 9, class: 'pod-moon-bg' }, this.moon);
      S('path', { d: MOON, transform: 'scale(.95)' }, this.moon);
      this.g.style.opacity = 0;
      this.sub = t2;
    }
    place(r, o = 1) {
      if (!r) { this.g.style.opacity = 0; return; }
      const [x, y, w, h] = r;
      const a = this.rect;
      a.setAttribute('x', x.toFixed(1)); a.setAttribute('y', y.toFixed(1));
      a.setAttribute('width', w.toFixed(1)); a.setAttribute('height', h.toFixed(1));
      const two = this.t2 && h >= 34;
      this.t1.setAttribute('x', (x + w / 2).toFixed(1));
      this.t1.setAttribute('y', (y + h / 2 + (two ? -1.5 : 4)).toFixed(1));
      if (this.t2) {
        this.t2.setAttribute('x', (x + w / 2).toFixed(1));
        this.t2.setAttribute('y', (y + h / 2 + 11.5).toFixed(1));
        this.t2.style.display = two ? '' : 'none';
      }
      this.moon.setAttribute('transform', `translate(${(x + w - 3).toFixed(1)} ${(y + 3).toFixed(1)})`);
      this.g.style.opacity = o;
    }
    text(t) { if (this.t2 && t !== this.sub) { this.t2.textContent = t; this.sub = t; } }
    cls(name, on) { this.g.classList.toggle(name, on); }
  }

  /* Wegpunkte: [{s, r:[x,y,w,h]}]. Vor dem ersten Punkt unsichtbar. */
  function track(keys, s, lift = 46) {
    if (s < keys[0].s) return null;
    for (let i = 0; i < keys.length - 1; i++) {
      const a = keys[i], b = keys[i + 1];
      if (s < b.s) {
        const t = ease(seg(s, a.s, b.s));
        const moving = a.r !== b.r && (a.r[0] !== b.r[0] || a.r[1] !== b.r[1]);
        const arc = moving ? Math.sin(Math.PI * t) * lift : 0;
        return [lerp(a.r[0], b.r[0], t), lerp(a.r[1], b.r[1], t) - arc, lerp(a.r[2], b.r[2], t), lerp(a.r[3], b.r[3], t)];
      }
    }
    return keys[keys.length - 1].r;
  }

  /* Callout-Blase */
  function callout(layer) {
    const g = S('g', { class: 'callout-g' }, layer);
    const bg = S('rect', { rx: 9, class: 'callout-bg' }, g);
    const tx = S('text', { class: 'callout', 'text-anchor': 'middle' }, g, '');
    let last = '';
    g.style.opacity = 0;
    return {
      show(x, y, text, o) {
        if (text !== last) {
          tx.textContent = text; last = text;
          const w = text.length * 7.3 + 24;
          bg.setAttribute('width', w); bg.setAttribute('height', 26);
          bg.dataset.w = w;
        }
        const w = +bg.dataset.w || 0;
        bg.setAttribute('x', x - w / 2); bg.setAttribute('y', y - 17);
        tx.setAttribute('x', x); tx.setAttribute('y', y);
        g.style.opacity = o;
      },
      hide() { g.style.opacity = 0; },
    };
  }

  /* Kamera für schmale Screens: zoomt den viewBox auf die aktive Region.
     shots: [[cx, cy, w], …] je Schritt; Übergang im ersten Drittel eines Schritts. */
  function camera(svg, full, shots) {
    let cur = null;
    return s => {
      const box = svg.getBoundingClientRect();
      if (box.width >= 700 || !box.height) {
        if (cur) { svg.setAttribute('viewBox', full.join(' ')); cur = null; }
        return;
      }
      const i = Math.min(shots.length - 1, Math.floor(s));
      const prev = shots[Math.max(0, i - 1)], next = shots[i];
      const k = i === 0 ? 1 : ease(seg(s - i, 0, .35));
      const cx = lerp(prev[0], next[0], k), cy = lerp(prev[1], next[1], k), w = lerp(prev[2], next[2], k);
      const h = w * box.height / box.width;
      const vb = [cx - w / 2, cy - h / 2, w, h].map(v => v.toFixed(1)).join(' ');
      if (vb !== cur) { svg.setAttribute('viewBox', vb); cur = vb; }
    };
  }

  function gpu(layer, x, y, w, h, label) {
    const g = S('g', { class: 'gpu' }, layer);
    S('rect', { x, y, width: w, height: h, rx: 7, class: 'body' }, g);
    T(g, x + w / 2, y + 15, label, 'tiny', 'middle');
    const cy = y + h * .62, r = Math.min(w * .2, 12);
    for (const cx of w > 70 ? [x + w * .3, x + w * .7] : [x + w / 2]) {
      S('circle', { cx, cy, r, class: 'fan', 'stroke-dasharray': '3 3' }, g);
    }
    const pool = T(g, x + w / 2, y + 28, 'K8S', 'pool', 'middle');
    return {
      g,
      set(kyb, busy, k8sBusy) {
        g.classList.toggle('kyb', kyb);
        g.classList.toggle('busy', busy);
        g.classList.toggle('k8s-busy', !!k8sBusy);
        const t = kyb ? 'KYB' : 'K8S';
        if (pool.textContent !== t) pool.textContent = t;
      },
    };
  }

  function chatIcon(p, x, y) {
    R(p, x, y, 44, 40, 'frame inner', 7);
    S('rect', { x: x + 8, y: y + 11, width: 26, height: 4, rx: 2, fill: 'var(--navy-300)', opacity: .6 }, p);
    S('rect', { x: x + 8, y: y + 20, width: 18, height: 4, rx: 2, fill: 'var(--orange-400)', opacity: .8 }, p);
    S('rect', { x: x + 8, y: y + 29, width: 22, height: 4, rx: 2, fill: 'var(--navy-300)', opacity: .4 }, p);
  }

  /* =====================================================================
     DISTRIBUTION – 3-Node-Cluster mit K3s
     Die Distribution baut sich auf, danach docken die Kybernate-Komponenten
     an deren Runtime, Host und Cluster-Dienste an.
     ===================================================================== */
  const DISTROS = [
    {
      api: 'API server on every server · port 6443 · fixed registration address',
      role: 'Server · control plane + worker',
      pkg: 'k3s server (one binary)',
      cp: [['k3s server', ['apiserver · scheduler · controller-manager', 'kubelet · kube-proxy — one process']]],
      ds: 'etcd (embedded)', link: 'etcd',
      rt: ['containerd (embedded)', '…/k3s/agent/etc/containerd/config.toml.tmpl'],
      cni: 'Flannel · VXLAN',
      host: 'NVIDIA driver · Toolkit · runtime detected',
      band: 'Bundled and enabled by default',
      svc: [['CoreDNS', 'bundled', 'std'], ['Traefik', 'Ingress · bundled', 'std'], ['ServiceLB', 'LoadBalancer · bundled', 'std'],
        ['local-path-provisioner', 'Storage · bundled', 'std'], ['metrics-server', 'bundled', 'std'], ['Helm controller', 'bundled', 'std']],
    },
  ];

  function distroScene(svg, section) {
    const base = S('g', {}, svg), distL = S('g', {}, svg), flowL = S('g', {}, svg), podL = S('g', {}, svg);
    const NX = i => 40 + i * 360, NW = 320, BX = i => NX(i) + 14, BW = 292;

    // --- Gemeinsamer Rahmen
    R(base, 40, 20, 1040, 46, 'frame draw', 12, 0);
    for (let i = 0; i < 3; i++) {
      R(base, NX(i), 90, NW, 430, 'frame draw', 16, .1 + i * .08);
      T(base, NX(i) + 16, 116, 'node-' + (i + 1), 'lbl');
      R(base, BX(i), 360, 140, 30, 'slot', 8);
      R(base, BX(i) + 152, 360, 140, 30, 'slot', 8);
      R(base, BX(i), 398, BW, 30, 'slot', 8);
      R(base, BX(i), 440, BW, 72, 'frame inner', 10);
      T(base, BX(i) + 12, 457, 'Host', 'cap');
      R(base, BX(i) + 10, 482, 220, 24, 'slot', 6);
    }
    for (let i = 0; i < 2; i++) S('line', { x1: NX(i) + NW - 14, y1: 246, x2: NX(i + 1) + 14, y2: 246, class: 'ds-link' }, base);
    R(base, 40, 540, 1040, 166, 'frame draw', 16, .4);
    T(base, 58, 566, 'Cluster services', 'lbl');
    T(base, 770, 588, 'Kybernate', 'cap').style.fill = 'var(--orange-400)';
    R(base, 770, 600, 140, 38, 'slot', 8);
    R(base, 920, 600, 140, 38, 'slot', 8);
    R(base, 770, 646, 290, 38, 'slot', 8);

    // --- Distributionen als überblendbare Gruppen
    const rtRects = [];
    const groups = DISTROS.map((d, di) => {
      const g = S('g', { class: 'dist' }, distL);
      let k = 0;
      const blk = () => S('g', { class: 'blk', style: `--d:${(k++ * .03).toFixed(2)}s` }, g);
      T(blk(), 560, 49, d.api, 'lbl', 'middle');
      rtRects[di] = [];
      for (let i = 0; i < 3; i++) {
        const x = BX(i);
        T(blk(), NX(i) + NW - 16, 116, d.role, 'tiny', 'end');
        const p = blk(); R(p, x, 128, BW, 26, 'dblk pkg', 7); T(p, x + 10, 145, d.pkg, 'mono');
        if (d.cp.length === 1) {
          const c = blk(); R(c, x, 162, BW, 62, 'dblk cp', 8);
          T(c, x + 12, 183, d.cp[0][0], 'lbl-s');
          d.cp[0][1].forEach((ln, j) => T(c, x + 12, 200 + j * 15, ln, 'tiny'));
        } else {
          d.cp.forEach(([name], j) => {
            const c = blk();
            const top = j < 3, w = top ? 92 : 142, cx = top ? x + j * 100 : x + (j - 3) * 150, cy = top ? 162 : 196;
            R(c, cx, cy, w, 28, 'dblk cp', 7);
            T(c, cx + w / 2, cy + 18, name, 'tiny', 'middle').style.fill = 'var(--ink)';
          });
        }
        const s = blk(); R(s, x, 232, BW, 28, 'dblk ds', 7); T(s, x + 12, 250, d.ds, 'mono');
        const r = blk(); rtRects[di].push(R(r, x, 268, BW, 48, 'dblk rt', 8));
        T(r, x + 12, 288, d.rt[0], 'lbl-s'); T(r, x + 12, 305, d.rt[1], 'path');
        const n = blk(); R(n, x, 324, BW, 26, 'dblk cni', 7); T(n, x + 12, 341, d.cni, 'mono');
        T(blk(), x + 12, 474, d.host, 'sub');
      }
      T(blk(), 58, 584, d.band, 'sub');
      d.svc.forEach(([name, tag, kind], j) => {
        const c = blk(), cx = 58 + (j % 3) * 230, cy = 600 + Math.floor(j / 3) * 46;
        R(c, cx, cy, 220, 38, 'svc ' + kind, 8);
        T(c, cx + 12, cy + 16, name, 'svc-n');
        T(c, cx + 12, cy + 30, tag, 'svc-t');
      });
      return g;
    });

    // --- Kybernate-Komponenten
    const START = [500, -60, 140, 30];
    const pods = [];
    const add = (t1, t2, cls, r, at) => pods.push({ pod: new Pod(podL, t1, t2, cls), r, at });
    for (let i = 0; i < 3; i++) {
      add('node-agent', null, 'sys', [BX(i), 360, 140, 30], .34 + i * .04);
      add('device plugin', null, 'sys', [BX(i) + 152, 360, 140, 30], .38 + i * .04);
      add('kybernate shim', null, 'sys', [BX(i), 398, BW, 30], .42 + i * .04);
      add('CRIU · cuda-checkpoint', null, 'sys', [BX(i) + 10, 482, 220, 24], .46 + i * .04);
    }
    add('Gateway', 'Deployment', 'kyb', [770, 600, 290, 38], .36);
    add('Dashboard', 'Deployment', 'kyb', [770, 646, 290, 38], .48);
    const arrows = [0, 1, 2].map(i => {
      const g = S('g', { class: 'shim-arrow' }, podL);
      const x = BX(i) + 146;
      S('path', { d: `M${x} 398 L${x} 322`, class: 'arrow-line' }, g);
      S('path', { d: `M${x - 5} 328 L${x} 318 L${x + 5} 328`, class: 'arrow-line' }, g);
      T(g, x + 8, 357, 'runtime handler', 'tiny').style.fill = 'var(--orange-400)';
      g.style.opacity = 0;
      return g;
    });

    // --- Flüsse: API-Zugriffe und Datastore-Replikation
    const apiDirect = [0, 1, 2].map(i => new Flow(flowL, `M${NX(i) + 160} 66 L${NX(i) + 160} 162`, { color: 'var(--navy-200)', speed: 120, every: .7, r: 3 }));
    const apiLB = [0, 1, 2].map(i => new Flow(flowL, `M560 66 C560 110, ${NX(i) + 160} 100, ${NX(i) + 160} 162`, { color: 'var(--navy-200)', speed: 150, every: .7, r: 3 }));
    const rep = [];
    for (let i = 0; i < 2; i++) {
      rep.push(new Flow(flowL, `M${NX(i) + NW - 14} 240 L${NX(i + 1) + 14} 240`, { color: 'var(--api)', speed: 60, every: 1.1, r: 2.6 }));
      rep.push(new Flow(flowL, `M${NX(i + 1) + 14} 252 L${NX(i) + NW - 14} 252`, { color: 'var(--api)', speed: 60, every: 1.1, r: 2.6 }));
    }
    const flows = [...apiDirect, ...apiLB, ...rep];

    const tabs = [...section.querySelectorAll('[data-distro]')];
    tabs.forEach(b => b.addEventListener('click', () => {
      const st = section.querySelectorAll('.step')[+b.dataset.distro];
      if (st) st.scrollIntoView({ behavior: RM ? 'auto' : 'smooth', block: 'center' });
    }));
    let shown = -1, vb = '';

    return {
      update(s, dt) {
        const step = Math.min(DISTROS.length - 1, Math.floor(s));
        const l = s >= DISTROS.length ? 1 : s - step;
        if (step !== shown) {
          shown = step;
          groups.forEach((g, i) => g.classList.toggle('on', i === step));
          tabs.forEach((b, i) => b.setAttribute('aria-pressed', i === step));
        }
        for (const p of pods) p.pod.place(track([{ s: p.at, r: START }, { s: p.at + .26, r: p.r }], l, 30), seg(l, p.at, p.at + .04));
        arrows.forEach((a, i) => { a.style.opacity = seg(l, .66 + i * .04, .74 + i * .04); });
        rtRects.forEach((rs, di) => rs.forEach((r, i) => r.classList.toggle('lit', di === step && l >= .7 + i * .04)));
        apiDirect.forEach(f => f.set(step < 2 ? .7 : 0));
        apiLB.forEach(f => f.set(step === 2 ? .7 : 0));
        rep.forEach(f => f.set(.8));
        for (const f of flows) f.update(dt);

        // Kamera für schmale Screens: senkrechte Fahrt durch node-1
        const box = svg.getBoundingClientRect();
        let next = '0 0 1100 720';
        if (box.width < 700 && box.height) {
          const w = 360, h = w * box.height / box.width;
          const y = lerp(0, Math.max(0, 720 - h), ease(seg(l, .15, .85)));
          next = `30 ${y.toFixed(1)} ${w} ${h.toFixed(1)}`;
        }
        if (next !== vb) { svg.setAttribute('viewBox', next); vb = next; }
      },
    };
  }

  /* =====================================================================
     CLUSTER – generisches Cluster: Stack, Rollout, Platz schaffen,
     Rebalancing und Resume aus RAM. Zwei gleichwertige GPU-Nodes,
     beide Modelle haben auf beiden Nodes einen fertigen Snapshot.
     ===================================================================== */
  function clusterScene(svg) {
    const base = S('g', {}, svg), flowL = S('g', {}, svg), podL = S('g', {}, svg), topL = S('g', {}, svg);
    const COL = { qwen: 'var(--req-qwen)', mistral: 'var(--req-mistral)' };

    // --- Clients
    R(base, 30, 40, 200, 130, 'frame draw', 14, 0);
    T(base, 46, 66, 'Clients', 'lbl');
    T(base, 46, 84, 'OpenAI-compatible API', 'sub');
    for (let i = 0; i < 3; i++) chatIcon(base, 46 + i * 58, 108);

    // --- Gateway
    const gProxy = S('g', { class: 'kc' }, base);
    R(gProxy, 280, 40, 320, 130, 'frame kyb draw', 14, .2);
    T(gProxy, 296, 64, 'Kybernate gateway', 'lbl');
    T(gProxy, 296, 81, 'Queue · Routing · Wake-up · Scale-out', 'sub');
    const qCells = {};
    ['qwen', 'mistral'].forEach((m, r) => {
      const y = 108 + r * 22;
      T(gProxy, 296, y, m, 'mono');
      S('rect', { x: 368, y: y - 11, width: 218, height: 14, rx: 4, class: 'q-track' }, gProxy);
      qCells[m] = [];
      for (let i = 0; i < 10; i++) {
        const c = S('rect', { x: 371 + i * 21.3, y: y - 9, width: 18, height: 10, rx: 2.5, class: 'q-cell' }, gProxy);
        c.style.fill = COL[m]; c.style.opacity = .08;
        qCells[m].push(c);
      }
    });
    const repTxt = T(gProxy, 296, 157, '', 'tiny');

    // --- Control Plane
    R(base, 650, 40, 530, 130, 'frame draw', 14, .1);
    T(base, 666, 62, 'Control Plane', 'cap');
    R(base, 666, 74, 160, 82, 'frame inner draw', 10, .3);
    T(base, 746, 110, 'kube-apiserver', 'lbl', 'middle');
    T(base, 746, 130, 'Scheduler · etcd', 'sub', 'middle');
    const gOp = S('g', { class: 'kc' }, base);
    R(gOp, 842, 74, 322, 82, 'frame kyb draw', 10, .4);
    T(gOp, 858, 98, 'Kybernate CRDs', 'lbl');
    const crds = ['GPUNode', 'GPUWorkload', 'Model'].map((name, i) => {
      const g = S('g', {}, gOp);
      S('rect', { x: 856 + i * 102, y: 112, width: 98, height: 30, rx: 7, fill: 'rgba(214,79,45,.18)', stroke: 'rgba(238,138,95,.6)' }, g);
      T(g, 905 + i * 102, 131, name, 'tiny', 'middle').style.fill = 'var(--apricot-200)';
      return g;
    });

    // --- GPU-Nodes (generisch, gleich aufgebaut)
    function buildNode(x0, name, k8sPair) {
      const n = { x0 };
      R(base, x0, 220, 550, 430, 'frame draw', 16, .2);
      T(base, x0 + 18, 248, name, 'lbl');
      T(base, x0 + 18, 266, '8 GPUs · 4 NVLink pairs · RAM and disk tier', 'sub');
      T(base, x0 + 444, 249, 'PAIRS', 'tiny', 'end');
      n.map = [0, 1, 2, 3].map(p => ({
        sq: S('rect', { x: x0 + 452 + p * 20, y: 238, width: 15, height: 15, rx: 3, fill: 'none', stroke: 'var(--line-strong)' }, base),
        tx: T(base, x0 + 459.5 + p * 20, 249, '', 'tiny', 'middle'),
      }));
      n.agent = [x0 + 18, 278, 120, 32];
      n.dp = [x0 + 146, 278, 130, 32];
      R(base, ...n.agent, 'slot', 8);
      R(base, ...n.dp, 'slot', 8);
      R(base, x0 + 284, 278, 84, 32, 'k8s-chip', 8);
      T(base, x0 + 326, 298, 'kubelet', 'mono', 'middle');
      n.rt = S('g', { class: 'runtime' }, base);
      S('rect', { x: x0 + 18, y: 318, width: 514, height: 22, rx: 6 }, n.rt);
      T(n.rt, x0 + 275, 333, 'containerd · kybernate shim → runc · CRIU · cuda-checkpoint', null, 'middle');
      const gx = i => x0 + 24 + Math.floor(i / 2) * 130 + (i % 2) * 60;
      n.gpus = [];
      for (let i = 0; i < 8; i++) n.gpus.push(gpu(base, gx(i), 354, 52, 86, 'GPU' + i));
      for (let p = 0; p < 4; p++) S('rect', { x: gx(2 * p) + 36, y: 348, width: 40, height: 8, rx: 3, class: 'nvlink' }, base);
      n.slots = [0, 1, 2, 3].map(p => [gx(2 * p) - 2, 396, 116, 42]);
      n.slotX = [0, 1, 2, 3].map(p => gx(2 * p) + 56);
      R(base, x0 + 18, 456, 300, 178, 'frame inner', 10);
      T(base, x0 + 30, 474, 'RAM · warm', 'cap').style.fill = 'var(--warm)';
      n.ram = [];
      for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) n.ram.push([x0 + 30 + c * 142, 486 + r * 46, 134, 38]);
      R(base, x0 + 330, 456, 202, 178, 'frame inner', 10);
      T(base, x0 + 342, 474, 'Disk · cold', 'cap').style.fill = 'var(--cold)';
      n.genQ = [x0 + 342, 486, 178, 38];
      n.genM = [x0 + 342, 532, 178, 38];
      n.k8sPair = k8sPair;
      return n;
    }
    const N = [buildNode(30, 'gpu-node-1', -1), buildNode(610, 'gpu-node-2', 3)];

    // --- CPU-Node
    R(base, 30, 668, 550, 110, 'frame draw', 16, .4);
    T(base, 48, 694, 'cpu-node', 'lbl');
    T(base, 130, 694, 'Standard workloads', 'sub');
    ['web-7d9f', 'api-5c2b', 'redis-0', 'postgres-0', 'cron-etl'].forEach((nm, i) => {
      const x = 48 + i * 104, y = 712;
      const g = S('g', { class: 'pod k8s fade-in', style: `--d:${.6 + i * .06}s` }, base);
      S('rect', { x, y, width: 96, height: 40, rx: 8 }, g);
      T(g, x + 48, y + 24, nm, 'pod-t2', 'middle').style.fill = 'var(--ink)';
    });
    // --- Orte
    const L = { api: [688, 94, 116, 42] };
    N.forEach((n, i) => {
      const k = i + 1;
      n.slots.forEach((r, p) => { L[`n${k}p${p}`] = r; });
      n.ram.forEach((r, j) => { L[`r${k}:${j}`] = r; });
      L[`g${k}q`] = n.genQ; L[`g${k}m`] = n.genM;
    });
    const SLOTS = ['n1p0', 'n1p1', 'n1p2', 'n1p3', 'n2p0', 'n2p1', 'n2p2', 'n2p3'];
    const slotX = sl => N[+sl[1] - 1].slotX[+sl[3]];

    // --- Flüsse
    const hb = { color: 'var(--navy-300)', r: 2.4, speed: 150, every: 1.2 };
    const fHb = [
      new Flow(flowL, 'M305 220 C305 190, 720 200, 730 156', hb),
      new Flow(flowL, 'M885 220 C885 194, 780 194, 770 156', hb),
    ];
    const api = (d, label, o = {}) => new Flow(flowL, d, { cls: 'api', label, speed: 230, every: .9, ...o });
    const fKubectl = api('M130 40 C130 6, 540 2, 660 10 S746 40, 746 74', 'apply');
    const fWatch = [api('M1000 156 C1000 236, 78 214, 78 278', 'watch', { every: 1.4 }), api('M1010 156 C1010 226, 670 226, 670 278', 'watch', { every: 1.4 })];
    const fPool = [api('M241 278 C241 204, 700 214, 720 156', 'GPU pool', { every: 1.1 }), api('M821 278 C821 216, 790 200, 790 156', 'GPU pool', { every: 1.1 })];
    const fResume = [api('M560 170 C560 236, 78 226, 78 278', 'start', { every: .45 }), api('M590 170 C640 226, 670 236, 670 278', 'start', { every: .45 })];
    const fSuspend = [api('M540 170 C540 240, 98 230, 98 278', 'drain', { every: .45 }), api('M600 150 C660 214, 690 236, 690 278', 'drain', { every: .45 })];
    const fStatus = api('M670 278 C670 232, 760 210, 760 156', 'status', { every: .9 });

    const req = { speed: 280, every: .32 };
    const fCli = new Flow(flowL, 'M230 98 L280 98', { color: 'var(--req)', speed: 120, every: .2 });
    const fCliRes = new Flow(flowL, 'M280 124 L230 124', { color: 'var(--res)', speed: 120, every: .26, r: 2.8 });
    const fQ = {}, fM = {}, fR = {};
    SLOTS.forEach((sl, i) => {
      const px = 330 + i * 34, cx = slotX(sl);
      const d = `M${px} 170 C${px} 270, ${cx} 300, ${cx} 396`;
      fQ[sl] = new Flow(flowL, d, { ...req, color: COL.qwen });
      fM[sl] = new Flow(flowL, d, { ...req, color: COL.mistral });
      fR[sl] = new Flow(flowL, `M${cx - 18} 396 C${cx - 18} 300, ${px - 12} 270, ${px - 12} 170`, { ...req, color: 'var(--res)', r: 2.8, every: .4 });
    });
    const flows = [...fHb, fKubectl, ...fWatch, ...fPool, ...fResume, ...fSuspend, fStatus, fCli, fCliRes,
      ...Object.values(fQ), ...Object.values(fM), ...Object.values(fR)];

    // --- Pods
    const OP = w => [900, 118, w, 32];
    const sysPods = [];
    N.forEach((n, i) => {
      sysPods.push([new Pod(podL, 'node-agent', null, 'sys'), [{ s: 2.05 + i * .1, r: OP(120) }, { s: 2.5 + i * .1, r: n.agent }]]);
      sysPods.push([new Pod(podL, 'device plugin', null, 'sys'), [{ s: 2.25 + i * .1, r: OP(130) }, { s: 2.7 + i * .1, r: n.dp }]]);
    });
    const train = new Pod(podL, 'train-job', 'K8s · 2 GPUs', 'k8s');
    const gens = [['g1q', 'qwen3-32b'], ['g1m', 'mistral-24b'], ['g2q', 'qwen3-32b'], ['g2m', 'mistral-24b']]
      .map(([loc, name]) => ({ loc, pod: new Pod(podL, name, 'Snapshot', 'ckpt') }));

    const K = (...ks) => ks.map(([s, at, st]) => ({ s, at, st, r: L[at] }));
    const inst = (model, name, keys) => ({ model, pod: new Pod(podL, name, keys[0].st, 'm-' + model), keys });
    const Q = 'qwen3-32b', M = 'mistral-24b';
    const insts = [
      inst('qwen', Q, K([4.15, 'api', 'Restoring'], [4.45, 'n1p0', 'vLLM · TP2'])),
      inst('mistral', M, K([4.3, 'api', 'Restoring'], [4.6, 'n2p0', 'vLLM · TP2'], [6.15, 'n2p0', 'ends · standby'], [6.45, 'r2:0', 'Standby'], [6.6, 'r2:0', 'standby dropped'], [6.9, 'g2m', 'gone'])),
      inst('qwen', Q, K([7.1, 'g1q', 'Restoring'], [7.4, 'n1p1', 'Replica'])),
      inst('qwen', Q, K([7.2, 'g1q', 'Restoring'], [7.5, 'n1p2', 'Replica'])),
      inst('qwen', Q, K([7.3, 'g1q', 'Restoring'], [7.6, 'n1p3', 'Replica'], [8.25, 'n1p3', 'ends · standby'], [8.5, 'r1:0', 'Standby'], [10.7, 'r1:0', 'Resuming'], [10.95, 'n1p3', 'Replica'])),
      inst('qwen', Q, K([7.4, 'g2q', 'Restoring'], [7.7, 'n2p0', 'Replica'], [9.35, 'n2p0', 'ends · standby'], [9.6, 'r2:1', 'Standby'], [10.5, 'r2:1', 'Resuming'], [10.75, 'n2p0', 'Replica'])),
      inst('qwen', Q, K([7.5, 'g2q', 'Restoring'], [7.8, 'n2p1', 'Replica'], [9.05, 'n2p1', 'ends · standby'], [9.3, 'r2:0', 'Standby'], [10.6, 'r2:0', 'Resuming'], [10.85, 'n2p1', 'Replica'])),
      inst('qwen', Q, K([7.6, 'g2q', 'Restoring'], [7.9, 'n2p2', 'Replica'])),
      inst('mistral', M, K([8.55, 'g1m', 'Restoring'], [8.85, 'n1p3', 'vLLM · TP2'], [10.3, 'n1p3', 'ends · standby'], [10.55, 'r1:1', 'Standby'])),
      inst('mistral', M, K([9.3, 'g2m', 'Restoring'], [9.55, 'n2p1', 'Replica'], [10.2, 'n2p1', 'ends · standby'], [10.45, 'r2:2', 'Standby'])),
      inst('mistral', M, K([9.6, 'g2m', 'Restoring'], [9.85, 'n2p0', 'Replica'], [10.1, 'n2p0', 'ends · standby'], [10.35, 'r2:3', 'Standby'])),
    ];

    function life(p, s) {
      const k = p.keys;
      let idx = -1;
      for (let i = 0; i < k.length; i++) if (s >= k[i].s) idx = i;
      if (idx < 0) { p.pod.place(null); return { loc: null, st: null }; }
      const cur = k[idx], last = k[k.length - 1];
      let o = seg(s, k[0].s, k[0].s + .05);
      if (last.st === 'gone') o *= 1 - seg(s, last.s - .12, last.s);
      p.pod.place(track(k, s, 50), o);
      const st = cur.st === 'gone' ? k[idx - 1].st : cur.st;
      p.pod.text(st);
      p.pod.cls('sleep', /^Suspended|^Standby|^standby|Disk/.test(st));
      const next = k[idx + 1];
      return { loc: !next || next.at === cur.at ? cur.at : null, st: cur.st };
    }

    const coA = callout(topL), coB = callout(topL);
    const cam = camera(svg, [0, 0, 1200, 790], [
      [600, 400, 1200], [900, 130, 620], [600, 280, 1000], [600, 420, 1180], [600, 420, 1180], [440, 300, 900],
      [885, 440, 600], [600, 420, 1180], [305, 420, 600], [600, 420, 1180], [600, 420, 1180], [880, 640, 640],
    ]);

    return {
      update(s, dt, t) {
        cam(s);
        gOp.style.opacity = s < .95 ? .14 : 1;
        crds.forEach((c, i) => { c.style.opacity = seg(s, 1.25 + i * .18, 1.4 + i * .18); });
        gProxy.style.opacity = s < 4.9 ? .16 : 1;
        N.forEach(n => n.rt.classList.toggle('lit', s >= 4));

        for (const [pod, keys] of sysPods) pod.place(track(keys, s, 60), seg(s, keys[0].s, keys[0].s + .05));
        train.place(L.n2p3);
        gens.forEach(g => g.pod.place(s >= 4.5 ? L[g.loc] : null, seg(s, 4.5, 4.65)));

        // Belegung der Paare
        const occ = {}, serving = {};
        let nq = 0, nm = 0;
        for (const p of insts) {
          const st = life(p, s);
          if (st.loc && st.loc[0] === 'n') {
            occ[st.loc] = p.model;
            if (!/→/.test(st.st)) { serving[st.loc] = p.model; if (p.model === 'qwen') nq++; else nm++; }
          }
        }
        N.forEach((n, i) => {
          n.gpus.forEach((g, j) => {
            const p = Math.floor(j / 2);
            const kyb = i === 0 ? s >= 3.1 + j * .05 : p !== n.k8sPair && s >= 3.5 + j * .05;
            const k8s = p === n.k8sPair;
            g.set(kyb, k8s || !!occ[`n${i + 1}p${p}`], k8s);
          });
          n.map.forEach(({ sq, tx }, p) => {
            const m = p === n.k8sPair ? 'k8s' : occ[`n${i + 1}p${p}`];
            sq.setAttribute('fill', m === 'k8s' ? 'rgba(154,160,182,.25)' : m ? 'var(--hot)' : 'none');
            const ch = m === 'qwen' ? 'Q' : m === 'mistral' ? 'M' : m === 'k8s' ? 'K' : '';
            if (tx.textContent !== ch) tx.textContent = ch;
            tx.style.fill = m === 'k8s' ? 'var(--muted)' : 'var(--paper)';
          });
        });

        // Last
        let qLoad = 0;
        if (s >= 5) qLoad = 1;
        if (s >= 7) qLoad = 3;
        if (s >= 8) qLoad = 2.4;
        if (s >= 9) qLoad = 1.5;
        if (s >= 10.4) qLoad = 2.6;
        let mDemand = 0;
        if (within(s, 5, 6)) mDemand = .8;
        if (within(s, 8, 10.05)) mDemand = 2;
        const mServed = nm ? mDemand : 0;
        for (const sl of SLOTS) {
          const m = serving[sl];
          const qi = m === 'qwen' ? qLoad / nq : 0, mi = m === 'mistral' ? mServed / nm : 0;
          fQ[sl].set(qi); fM[sl].set(mi); fR[sl].set((qi + mi) * .8);
        }
        fCli.set(qLoad + mDemand);
        fCliRes.set((qLoad + mServed) * .8);

        const jit = Math.round((Math.sin(t * 2.1) + 1) * .8);
        const qq = qLoad ? clamp(Math.round(qLoad * 4 - nq * 1.7) + jit, 0, 10) : 0;
        let mq = 0;
        if (mDemand) mq = nm ? clamp(Math.round(mDemand * 3 - nm * 2) + jit, 0, 10) : Math.ceil(6 * seg(s, 8, 8.2));
        if (within(s, 5, 6)) mq = jit;
        qCells.qwen.forEach((c, i) => { c.style.opacity = i < qq ? 1 : .08; });
        qCells.mistral.forEach((c, i) => { c.style.opacity = i < mq ? 1 : .08; });
        const rt = s >= 5 ? `REPLICAS · QWEN ${nq} · MISTRAL ${nm}` : '';
        if (repTxt.textContent !== rt) repTxt.textContent = rt;

        // API-Calls
        fHb.forEach(f => f.set(.6));
        fKubectl.set(within(s, 1, 2) ? 1 : 0);
        fWatch[0].set(within(s, 2.5, 4) ? .5 : 0);
        fWatch[1].set(within(s, 2.6, 4) ? .5 : 0);
        fPool[0].set(within(s, 3, 4) ? .9 : 0);
        fPool[1].set(within(s, 3.4, 4) ? .9 : 0);
        fResume[0].set(within(s, 7.05, 7.4) || within(s, 8.5, 8.75) || within(s, 10.65, 10.95) ? 1 : 0);
        fResume[1].set(within(s, 7.35, 7.7) || within(s, 9.25, 9.7) || within(s, 10.45, 10.85) ? 1 : 0);
        fSuspend[0].set(within(s, 8.15, 8.35) || within(s, 10.25, 10.5) ? 1 : 0);
        fSuspend[1].set(within(s, 6, 6.2) || within(s, 9, 9.4) || within(s, 10.05, 10.35) ? 1 : 0);
        fStatus.set(within(s, 6.2, 6.6) || within(s, 8.4, 8.6) || within(s, 9.6, 9.9) || within(s, 10.4, 10.6) ? .8 : 0);
        for (const f of flows) f.update(dt);

        // Callouts
        const A = (txt, o = 1) => coA.show(305, 206, txt, o), B = (txt, o = 1) => coB.show(885, 206, txt, o);
        coA.hide(); coB.hide();
        if (within(s, 3.05, 4)) { A('8 GPUs in the Kybernate pool', seg(s, 3.05, 3.2)); B('6 GPUs Kybernate · 2 GPUs K8s', seg(s, 3.45, 3.6)); }
        else if (within(s, 4.1, 5)) { A('qwen running · snapshots on both nodes', seg(s, 4.4, 4.55)); B('mistral running · snapshots on both nodes', seg(s, 4.55, 4.7)); }
        else if (within(s, 6, 7)) B(s < 6.55 ? 'mistral idle · replica ends · standby in RAM' : 'RAM needed · standby dropped · snapshot stays');
        else if (within(s, 7, 8)) { A('qwen is hot · start on every free pair'); B(`qwen · ${nq} replicas across both nodes`, seg(s, 7.35, 7.5)); }
        else if (within(s, 8, 9)) { A(s < 8.5 ? 'Request for mistral · make room' : 'qwen replica ends · mistral runs here'); B(`qwen · ${nq} replicas`); }
        else if (within(s, 9, 10)) { A('mostly qwen · mistral runs here too'); B('mostly mistral · qwen runs here too', seg(s, 9.3, 9.45)); }
        else if (within(s, 10, 11)) { const back = s >= 10.5; A(back ? 'qwen standby resumes' : 'mistral quiet · replica ends'); B(back ? 'qwen standbys resume · seconds' : 'mistral quiet · replica ends'); }
      },
    };
  }

  /* =====================================================================
     LEBENSZYKLUS – Zustandsautomat mit Speicheranzeigen
     ===================================================================== */
  function lifecycleScene(svg) {
    const edgeL = S('g', {}, svg), tokL = S('g', {}, svg), nodeL = S('g', {}, svg), top = S('g', {}, svg);
    const info = {
      Ready: ['The API server and all tensor-parallel ranks are serving.', 'held', 'hot'],
      Draining: ['Admission is closed, running answers and SSE streams finish.', 'held', 'hot'],
      SuspendedRAM: ['cuda-checkpoint holds the GPU state of all ranks in host RAM. The processes keep running with CUDA locked.', 'released', 'warm'],
      SuspendedDisk: ['CRIU wrote the processes with their GPU state to the local disk. GPU and RAM are free, the pod keeps running for Kubernetes.', 'released', 'cold'],
      Restoring: ['A new lease for the whole set, if needed on other GPUs of the same model through a device map. Readiness waits until CUDA runs.', 'held', 'hot'],
    };
    const pos = { Ready: [320, 64], Draining: [535, 190], SuspendedRAM: [535, 392], SuspendedDisk: [320, 520], Restoring: [105, 392] };
    const subs = { Ready: 'lease held', Draining: 'admission closed', SuspendedRAM: 'ends · standby', SuspendedDisk: 'RAM → disk', Restoring: 'set leased' };
    const edges = {
      e1: 'M320 64 Q 480 70 535 190',
      e2: 'M535 190 L535 392',
      e3: 'M535 392 Q 520 505 320 520',
      e4: 'M320 520 Q 120 505 105 392',
      e5: 'M535 392 Q 320 455 105 392',
      e6: 'M105 392 Q 105 110 320 64',
    };
    const ep = {};
    for (const [k, d] of Object.entries(edges)) ep[k] = S('path', { d, class: 'edge draw', pathLength: 1, style: '--d:.3s' }, edgeL);
    const fail = S('path', { d: 'M105 392 Q 60 470 70 548', class: 'edge fail' }, edgeL);
    void fail;
    const nodes = {};
    for (const [name, [x, y]] of Object.entries(pos)) {
      const g = S('g', { class: 'st' }, nodeL);
      R(g, x - 82, y - 28, 164, 56, 'draw', 14, .1);
      T(g, x, y - 2, name, null, 'middle');
      T(g, x, y + 15, subs[name], 'st-sub', 'middle');
      nodes[name] = g;
    }
    const fg = S('g', { class: 'st' }, nodeL);
    R(fg, 20, 530, 110, 40, null, 12).setAttribute('stroke-dasharray', '4 4');
    T(fg, 75, 555, 'Failed', null, 'middle').style.fill = 'var(--orange-400)';

    // Speicheranzeigen in der Mitte
    const meters = {};
    [['VRAM', 'var(--hot)', 'hot'], ['RAM', 'var(--warm)', 'warm'], ['Disk', 'var(--cold)', 'cold']].forEach(([n, c, temp], i) => {
      const y = 234 + i * 38;
      T(nodeL, 220, y + 10, n, 'mono');
      T(nodeL, 428, y + 11, temp, 'tiny').style.fill = c;
      S('rect', { x: 270, y, width: 150, height: 14, rx: 5, class: 'meter-bg' }, nodeL);
      meters[n] = S('rect', { x: 270, y, width: 0, height: 14, rx: 5, fill: c }, nodeL);
    });
    T(nodeL, 320, 214, 'STATE LIVES IN', 'cap', 'middle');

    const token = S('g', {}, tokL);
    S('circle', { r: 16, fill: 'var(--orange)', opacity: .22 }, token);
    S('circle', { r: 8, fill: 'var(--orange-400)' }, token);
    const reqs = new Flow(top, 'M320 -10 L320 34', { color: 'var(--req)', speed: 90, every: .35, r: 3.4 });

    const M = { ready: [1, .1, 0], ram: [0, 1, 0], disk: [0, 0, 1] };
    const plan = [
      ['dwell', 'Ready', 1.8, 'ready'], ['move', 'e1', .7, 'ready'], ['dwell', 'Draining', 1.1, 'ready'],
      ['move', 'e2', .7, 'ram'], ['dwell', 'SuspendedRAM', 1.5, 'ram'], ['move', 'e5', .8, 'ram'],
      ['dwell', 'Restoring', 1, 'ready'], ['move', 'e6', .8, 'ready'],
      ['dwell', 'Ready', 1.5, 'ready'], ['move', 'e1', .7, 'ready'], ['dwell', 'Draining', 1.1, 'ready'],
      ['move', 'e2', .7, 'ram'], ['dwell', 'SuspendedRAM', 1.0, 'ram'], ['move', 'e3', .8, 'disk'],
      ['dwell', 'SuspendedDisk', 1.6, 'disk'], ['move', 'e4', .8, 'ram'], ['dwell', 'Restoring', 1.3, 'ready'], ['move', 'e6', .8, 'ready'],
    ];
    const total = plan.reduce((n, p) => n + p[2], 0);
    const elState = document.getElementById('lc-state'), elDesc = document.getElementById('lc-desc'), elLease = document.getElementById('lc-lease'), elTemp = document.getElementById('lc-temp');
    let clock = 0, shown = '', mv = [...M.ready];
    let edgeLens = null;

    return {
      update(_s, dt) {
        if (!edgeLens) edgeLens = Object.fromEntries(Object.entries(ep).map(([k, p]) => [k, p.getTotalLength()]));
        clock = (clock + (RM ? 0 : dt)) % total;
        let acc = 0, cur = plan[0], local = 0, prevMem = 'ready';
        for (let i = 0; i < plan.length; i++) {
          if (clock < acc + plan[i][2]) { cur = plan[i]; local = (clock - acc) / plan[i][2]; prevMem = plan[(i + plan.length - 1) % plan.length][3]; break; }
          acc += plan[i][2];
        }
        let state = shown;
        if (cur[0] === 'dwell') {
          const [x, y] = pos[cur[1]];
          token.setAttribute('transform', `translate(${x} ${y})`);
          state = cur[1];
        } else {
          const p = ep[cur[1]], L = edgeLens[cur[1]];
          const pt = p.getPointAtLength(ease(local) * L);
          token.setAttribute('transform', `translate(${pt.x.toFixed(1)} ${pt.y.toFixed(1)})`);
        }
        if (state !== shown) {
          shown = state;
          for (const [n, g] of Object.entries(nodes)) g.classList.toggle('on', n === state);
          elState.textContent = state;
          elDesc.textContent = info[state][0];
          elLease.textContent = info[state][1];
          elTemp.textContent = info[state][2];
          elTemp.className = 'lc-temp-' + info[state][2];
        }
        // Speicher interpolieren
        const from = M[prevMem], to = M[cur[3]];
        const k = cur[0] === 'move' || cur[1] === 'Restoring' ? ease(local) : 1;
        for (let i = 0; i < 3; i++) mv[i] = lerp(from[i], to[i], k);
        meters.VRAM.setAttribute('width', (150 * mv[0]).toFixed(1));
        meters.RAM.setAttribute('width', (150 * mv[1]).toFixed(1));
        meters.Disk.setAttribute('width', (150 * mv[2]).toFixed(1));
        reqs.set(shown === 'Ready' && cur[0] === 'dwell' ? 1 : 0).update(dt);
      },
    };
  }

  /* =====================================================================
     SCALE-OUT – ein Abbild, vier Replikate
     ===================================================================== */
  function scaleScene(svg) {
    const base = S('g', {}, svg), flowL = S('g', {}, svg), podL = S('g', {}, svg), top = S('g', {}, svg);
    R(base, 20, 250, 150, 140, 'frame draw', 14, 0);
    T(base, 36, 276, 'Clients', 'lbl');
    T(base, 36, 294, 'many requests', 'sub');
    chatIcon(base, 36, 316); chatIcon(base, 92, 316);

    R(base, 220, 150, 240, 340, 'frame kyb draw', 16, .1);
    T(base, 238, 178, 'Kybernate gateway', 'lbl');
    T(base, 238, 196, 'Model: qwen3-32b', 'sub');
    T(base, 238, 228, 'Queue', 'cap');
    const cells = [];
    for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) {
      const cell = S('rect', { x: 238 + c * 34, y: 240 + r * 26, width: 28, height: 18, rx: 4, class: 'q-cell' }, base);
      cell.style.fill = 'var(--req-qwen)'; cell.style.opacity = .08;
      cells.push(cell);
    }
    T(base, 238, 370, 'Wait time', 'cap');
    S('rect', { x: 238, y: 380, width: 204, height: 12, rx: 5, class: 'meter-bg' }, base);
    const wait = S('rect', { x: 238, y: 380, width: 0, height: 12, rx: 5, fill: 'var(--orange)' }, base);
    const repTxt = T(base, 238, 440, 'Replicas: 1', 'lbl');
    T(base, 238, 462, 'Round robin · SSE stays on its backend', 'sub');

    R(base, 510, 40, 570, 570, 'frame draw', 18, .2);
    T(base, 530, 68, 'gpu-node-1', 'lbl');
    T(base, 530, 86, '8 GPUs · 4 NVLink pairs · Kybernate pool', 'sub');
    const rowY = i => 108 + i * 100;
    const gpus = [], leases = [];
    for (let i = 0; i < 4; i++) {
      const y = rowY(i);
      gpus.push(gpu(base, 530, y, 86, 84, 'GPU' + 2 * i), gpu(base, 630, y, 86, 84, 'GPU' + (2 * i + 1)));
      S('rect', { x: 592, y: y - 5, width: 62, height: 9, rx: 3, class: 'nvlink' }, base);
      T(base, 744, y + 32, 'Pair ' + i, 'lbl');
      leases.push(T(base, 744, y + 52, 'free · Kybernate pool', 'mono'));
    }
    R(base, 740, 512, 320, 84, 'frame inner', 12);
    T(base, 756, 534, 'Disk · cold', 'cap').style.fill = 'var(--cold)';
    const TPL = [756, 544, 200, 40];
    const tpl = new Pod(podL, 'qwen3-32b', 'idle snapshot', 'ckpt');
    const P = i => [526, rowY(i) + 40, 194, 40];
    const reps = [0, 1, 2, 3].map(i => new Pod(podL, 'qwen3-32b', i ? `Replica ${i + 1}` : 'vLLM · TP2', 'm-qwen'));
    const keys = [null, [{ s: 1.1, r: TPL }, { s: 1.5, r: P(1) }], [{ s: 2.05, r: TPL }, { s: 2.42, r: P(2) }], [{ s: 2.2, r: TPL }, { s: 2.58, r: P(3) }]];
    const landed = [0, 1.5, 2.42, 2.58];

    const req = { color: 'var(--req-qwen)', speed: 300, every: .2 };
    const res = { color: 'var(--res)', speed: 300, every: .26, r: 2.8 };
    const fCli = new Flow(flowL, 'M170 312 L220 312', { ...req, speed: 120, every: .12 });
    const fCliR = new Flow(flowL, 'M220 330 L170 330', { ...res, speed: 120, every: .16 });
    const fRep = [0, 1, 2, 3].map(i => new Flow(flowL, `M460 312 C 494 312, 488 ${rowY(i) + 60}, 526 ${rowY(i) + 60}`, req));
    const fRepR = [0, 1, 2, 3].map(i => new Flow(flowL, `M526 ${rowY(i) + 72} C 486 ${rowY(i) + 72}, 492 330, 460 330`, res));
    const fLease = new Flow(flowL, 'M460 230 C 600 20, 960 20, 960 100', { cls: 'api', label: 'Lease · Set', speed: 260, every: .6 });
    const co = callout(top);
    let w = .9;
    const cam = camera(svg, [0, 0, 1100, 640], [[560, 320, 760], [700, 260, 640], [720, 360, 640]]);

    return {
      update(s, dt, t) {
        cam(s);
        tpl.place(TPL);
        reps[0].place(P(0));
        for (let i = 1; i < 4; i++) reps[i].place(track(keys[i], s, 70), seg(s, keys[i][0].s, keys[i][0].s + .05));
        const act = landed.map(l => s >= l);
        const n = act.filter(Boolean).length;
        gpus.forEach((g, j) => g.set(true, act[Math.floor(j / 2)]));
        leases.forEach((l, i) => {
          const txt = act[i] ? `Lease: GPU ${2 * i},${2 * i + 1} · :800${i}` : 'free · Kybernate pool';
          if (l.textContent !== txt) l.textContent = txt;
          l.style.fill = act[i] ? 'var(--apricot)' : '';
        });
        const load = 3;
        fCli.set(load); fCliR.set(load * .9);
        fRep.forEach((f, i) => f.set(act[i] ? load / n : 0));
        fRepR.forEach((f, i) => f.set(act[i] ? load / n * .9 : 0));
        fLease.set(within(s, 1, 1.3) || within(s, 1.95, 2.3) ? 1 : 0);
        for (const f of [fCli, fCliR, ...fRep, ...fRepR, fLease]) f.update(dt);
        const jit = Math.round((Math.sin(t * 2.4) + 1) * 1.2);
        const qn = n === 1 ? 20 + jit : n === 2 ? 10 + jit : 2 + jit;
        cells.forEach((c, i) => { c.style.opacity = i < qn ? 1 : .08; });
        const target = n === 1 ? .92 : n === 2 ? .5 : .14;
        w = lerp(w, target, Math.min(1, dt * 3));
        wait.setAttribute('width', (204 * w).toFixed(1));
        const rt = 'Replicas: ' + n;
        if (repTxt.textContent !== rt) repTxt.textContent = rt;
        if (within(s, 1, 1.6)) co.show(858, 214, 'Resume on pair 1', 1);
        else if (within(s, 1.95, 2.7)) co.show(858, 414, 'Resume on pairs 2 and 3', 1);
        else if (s < 1) co.show(340, 136, 'Queue fills up', seg(s, .1, .3));
        else co.hide();
      },
    };
  }

  /* =====================================================================
     BEREITSCHAFTSPLANER – Formen, Lernen, Planen, Aktivieren, Nachfüllen,
     Speicherort. Sechs Schritte, s ∈ [0, 6].
     ===================================================================== */
  function plannerScene(svg) {
    const base = S('g', {}, svg), flowL = S('g', {}, svg), podL = S('g', {}, svg), top = S('g', {}, svg);
    const MODELS = ['qwen', 'mistral', 'gemma'];
    const CC = { qwen: 'var(--req-qwen)', mistral: 'var(--req-mistral)', gemma: 'var(--req-gemma)' };
    const ROW = { qwen: 125, mistral: 190, gemma: 255 };

    // --- Clients mit drei Lastprofilen
    R(base, 20, 30, 180, 270, 'frame draw', 14, 0);
    T(base, 36, 56, 'Clients', 'lbl');
    T(base, 36, 74, 'three traffic patterns', 'sub');
    const sub = { qwen: 'frequent · bursts', mistral: 'medium · steady', gemma: 'rare' };
    for (const m of MODELS) {
      S('circle', { cx: 44, cy: ROW[m] - 4, r: 6, style: `fill:${CC[m]}` }, base);
      const t = T(base, 58, ROW[m], m, 'lbl-s'); t.style.fill = CC[m];
      T(base, 58, ROW[m] + 16, sub[m], 'tiny');
    }

    // --- Gateway: Zähler, Rate, Bedarfsereignisse, Wochenprofil
    R(base, 220, 30, 420, 270, 'frame kyb draw', 14, .1);
    T(base, 236, 56, 'Kybernate gateway', 'lbl');
    T(base, 236, 74, 'counts requests per model · in memory', 'sub');
    T(base, 236, 98, 'QUEUE', 'cap');
    T(base, 350, 98, 'RATE · EVENTS', 'cap');
    T(base, 470, 98, 'WEEK × 24 H', 'cap');
    const learn = { qwen: .92, mistral: .5, gemma: .1 };
    const EVENTS = { qwen: [.05, .1, .14, .3, .34, .38, .55, .6, .63, .8, .85, .9], mistral: [.2, .5, .75], gemma: [.66] };
    const prof = (m, d, h) => {
      const wd = d < 5;
      if (m === 'qwen') return wd ? (h >= 8 && h <= 18 ? (h === 9 ? 1 : .75) : h >= 19 && h <= 22 ? .3 : .05) : (h >= 10 && h <= 20 ? .2 : .04);
      if (m === 'mistral') return wd ? (h >= 9 && h <= 17 ? .5 : .14) : .1;
      return (d === 0 && h === 10) || (d === 3 && h === 14) ? .55 : .03;
    };
    const P = {};
    for (const m of MODELS) {
      const y = ROW[m], p = P[m] = {};
      T(base, 236, y - 6, m, 'mono').style.fill = CC[m];
      S('rect', { x: 236, y: y + 2, width: 100, height: 14, rx: 4, class: 'q-track' }, base);
      p.q = [0, 1, 2, 3, 4].map(i => {
        const c = S('rect', { x: 239 + i * 19.4, y: y + 4, width: 16, height: 10, rx: 2.5, class: 'q-cell' }, base);
        c.style.fill = CC[m]; c.style.opacity = .08;
        return c;
      });
      S('rect', { x: 350, y: y - 14, width: 104, height: 10, rx: 4, class: 'meter-bg' }, base);
      p.rate = S('rect', { x: 350, y: y - 14, width: 0, height: 10, rx: 4, style: `fill:${CC[m]}` }, base);
      S('line', { x1: 350, y1: y + 9, x2: 454, y2: y + 9, stroke: 'rgba(185,191,223,.25)' }, base);
      p.ev = EVENTS[m].map(u => S('rect', { x: 350 + u * 100, y: y + 2, width: 3, height: 13, rx: 1, style: `fill:${CC[m]}`, opacity: 0 }, base));
      p.heat = [];
      for (let d = 0; d < 7; d++) for (let h = 0; h < 24; h++) {
        const c = S('rect', { x: 470 + h * 6.5, y: y - 22 + d * 5, width: 5.5, height: 4, rx: 1, style: `fill:${CC[m]}`, opacity: .05 }, base);
        p.heat.push([c, prof(m, d, h)]);
      }
    }

    // --- Formen eines Modells (Schritt 1)
    const gForms = S('g', { class: 'kc' }, base);
    R(gForms, 680, 30, 500, 270, 'frame', 14);
    T(gForms, 696, 56, 'Forms of a model', 'lbl');
    T(gForms, 696, 74, 'time to the first answer, relative', 'sub');
    const FORMS = [
      ['Running', 'GPU set · VRAM', 'var(--hot)', 3, 'immediately'],
      ['Standby instance', 'host RAM, no GPU', 'var(--warm)', 26, 'seconds'],
      ['Image in page cache', 'RAM as file cache', 'rgba(111,123,184,.55)', 56, 'a little longer'],
      ['Image on disk', 'local disk', 'var(--cold)', 96, 'depends on the disk'],
      ['Cold start', 'nothing prepared', '#8a8fa8', 196, 'minutes'],
    ];
    FORMS.forEach(([name, where, col, w, lab], i) => {
      const y = 104 + i * 38;
      S('rect', { x: 696, y: y - 10, width: 14, height: 10, rx: 2, style: `fill:${col}` }, gForms);
      T(gForms, 718, y, name, 'lbl-s');
      T(gForms, 718, y + 14, where, 'tiny');
      S('rect', { x: 900, y: y - 6, width: 210, height: 8, rx: 4, class: 'meter-bg' }, gForms);
      S('rect', { x: 900, y: y - 6, width: w, height: 8, rx: 4, style: `fill:${col}` }, gForms);
      T(gForms, w > 150 ? 900 + w - 4 : 900 + w + 8, y + 14, lab, 'tiny', w > 150 ? 'end' : null);
    });

    // --- Speicherort (Schritt 6), an derselben Stelle
    const gStore = S('g', { class: 'kc' }, base);
    R(gStore, 680, 30, 500, 270, 'frame', 14);
    T(gStore, 696, 56, 'Where the numbers live', 'lbl');
    R(gStore, 696, 72, 220, 54, 'frame inner', 9);
    T(gStore, 708, 94, 'Metrics endpoint', 'lbl-s');
    T(gStore, 708, 112, 'counters from gateway memory', 'tiny');
    R(gStore, 932, 72, 232, 54, 'slot', 9);
    T(gStore, 944, 94, 'etcd · single requests', 'lbl-s').style.fill = 'var(--muted)';
    T(gStore, 944, 112, 'never written', 'tiny').style.fill = 'var(--hot-ink)';
    S('path', { d: 'M1120 82 L1148 110 M1148 82 L1120 110', stroke: 'var(--hot-ink)', 'stroke-width': 3, 'stroke-linecap': 'round' }, gStore);
    R(gStore, 696, 140, 468, 76, 'frame kyb', 9);
    T(gStore, 708, 162, 'etcd · status of the Model resource', 'lbl-s');
    T(gStore, 708, 180, 'moving averages · weekly profile · ramp-up distribution', 'tiny');
    T(gStore, 708, 196, 'measured times · the plan · at most once a minute', 'tiny');
    R(gStore, 696, 228, 468, 56, 'frame kyb', 9);
    T(gStore, 708, 250, 'etcd · status of each GPUNode', 'lbl-s');
    T(gStore, 708, 268, 'actual standbys and page-cache images, from the node agent', 'tiny');

    // --- Node: GPU-Sets, RAM-Budget, Disk
    R(base, 20, 330, 640, 450, 'frame draw', 16, .2);
    T(base, 36, 354, 'gpu-node', 'lbl');
    T(base, 112, 354, '4 GPU sets · host RAM budget · local disk', 'sub');
    const agent = new Pod(podL, 'node agent', null, 'sys');
    const gx = p => 36 + p * 156;
    const gpus = [];
    for (let p = 0; p < 4; p++) {
      gpus.push(gpu(base, gx(p) + 4, 370, 62, 84, 'GPU' + 2 * p), gpu(base, gx(p) + 72, 370, 62, 84, 'GPU' + (2 * p + 1)));
      S('rect', { x: gx(p) + 48, y: 365, width: 42, height: 8, rx: 3, class: 'nvlink' }, base);
      T(base, gx(p) + 69, 472, 'set ' + p, 'tiny', 'middle');
    }
    const SET = p => [gx(p) + 2, 404, 134, 42];
    T(base, 36, 500, 'HOST RAM · BUDGET', 'cap');
    S('rect', { x: 36, y: 508, width: 608, height: 56, rx: 8, class: 'meter-bg' }, base);
    S('rect', { x: 40, y: 512, width: 76, height: 48, rx: 6, fill: 'rgba(154,160,182,.22)' }, base);
    T(base, 78, 541, 'running', 'tiny', 'middle');
    S('rect', { x: 120, y: 512, width: 48, height: 48, rx: 6, class: 'slot' }, base);
    T(base, 144, 541, 'reserve', 'tiny', 'middle');
    const SLOT = [[172, 512, 88, 48], [264, 512, 88, 48], [356, 512, 88, 48], [448, 512, 88, 48], [540, 512, 72, 48]];
    const slotFrames = SLOT.map(r => { const f = R(base, ...r, 'slot', 6); f.style.opacity = 0; return f; });
    T(base, 36, 596, 'LOCAL DISK · IMAGES', 'cap');
    const DISK = { qwen: [36, 606, 196, 40], mistral: [242, 606, 196, 40], gemma: [448, 606, 196, 40] };
    for (const m of MODELS) new Pod(podL, m, 'image · disk', 'ckpt c-' + m).place(DISK[m]);
    const note = T(base, 36, 690, 'Running stateless replicas are disposable:', 'sub');
    const note2 = T(base, 36, 708, 'drained and terminated on a switch, not suspended.', 'sub');

    // --- Planer: Formel, Kandidaten, Hysterese
    const gPlan = S('g', { class: 'kc' }, base);
    R(gPlan, 680, 330, 500, 450, 'frame kyb draw', 16, .3);
    T(gPlan, 696, 356, 'Standby planner', 'lbl');
    T(gPlan, 696, 374, 'every minute and on every demand event', 'sub');
    T(gPlan, 696, 404, 'V(m,k) = α̂ · P(demand ≥ k) · w(k) · (t_fallback − t_standby)', 'mono').style.fill = 'var(--apricot-200)';
    T(gPlan, 696, 424, 'α̂ predicted demand rate · P from the ramp-up · w request share', 'tiny');
    T(gPlan, 696, 440, 'time saved against the next better form', 'tiny');
    T(gPlan, 696, 470, 'CANDIDATES BY VALUE PER GB', 'cap');
    const CANDS = [
      ['qwen', 'standby 1', 1, 0], ['qwen', 'standby 2', .74, 1], ['mistral', 'standby 1', .56, 2], ['qwen', 'standby 3', .42, 3],
      ['gemma', 'image · page cache', .3, 4], ['mistral', 'standby 2', .17, -1], ['gemma', 'standby 1', .07, -1],
    ];
    const cy = i => 490 + i * 34;
    const cand = CANDS.map(([m, what, v, slot], i) => {
      const g = S('g', {}, gPlan);
      const y = cy(i);
      T(g, 696, y + 4, m, 'lbl-s').style.fill = CC[m];
      T(g, 760, y + 4, what, 'tiny');
      S('rect', { x: 890, y: y - 6, width: 170, height: 10, rx: 4, class: 'meter-bg' }, g);
      S('rect', { x: 890, y: y - 6, width: 170 * v, height: 10, rx: 4, style: `fill:${CC[m]}` }, g);
      const st = T(g, 1070, y + 4, '', 'tiny');
      return { g, m, slot, st, y, image: /image/.test(what) };
    });
    T(gPlan, 696, 742, 'Hysteresis: replace a standby only for a candidate worth clearly more,', 'tiny');
    T(gPlan, 696, 758, '≥ 1.5× per GB, after 10 minutes · at most one change per minute', 'tiny');

    // --- Pods: laufende Repliken, Bereitschaft, Page-Cache
    const run = [
      { pod: new Pod(podL, 'mistral', 'running', 'm-mistral c-mistral'), at: 0 },
      { pod: new Pod(podL, 'mistral', 'running', 'm-mistral c-mistral'), at: 1 },
      { pod: new Pod(podL, 'gemma', 'running · idle', 'm-gemma c-gemma'), at: 2 },
    ];
    const plan = cand.filter(c => c.slot >= 0).map(c => ({ ...c, pod: new Pod(podL, c.m, c.image ? 'page cache' : 'standby', (c.image ? 'ckpt pc' : 'm-' + c.m + ' sleep') + ' c-' + c.m) }));
    const refill = [0, 1].map(() => new Pod(podL, 'qwen', 'refilling', 'm-qwen sleep c-qwen'));
    const rowBox = c => [880, c.y - 16, 180, 30];

    // --- Flüsse
    const fIn = {}, fOut = {};
    for (const m of MODELS) fIn[m] = new Flow(flowL, `M200 ${ROW[m] - 4} L236 ${ROW[m] - 4}`, { color: CC[m], speed: 70, every: .3, r: 3.4 });
    const toSet = (m, p) => new Flow(flowL, `M${330 + p * 20} 300 C ${330 + p * 20} 360, ${gx(p) + 69} 350, ${gx(p) + 69} 404`, { color: CC[m], speed: 220, every: .3, r: 3.4 });
    fOut.m0 = toSet('mistral', 0); fOut.m1 = toSet('mistral', 1); fOut.g2 = toSet('gemma', 2);
    fOut.q3 = toSet('qwen', 3); fOut.q2 = toSet('qwen', 2);
    const api = (d, label) => new Flow(flowL, d, { cls: 'api', label, speed: 200, every: .9 });
    const fMetrics = api('M640 110 C 660 110, 670 99, 696 99', 'counts');
    const fStats = api('M640 230 C 670 230, 670 178, 696 178', '≤ 1×/min');
    const fNode = api('M600 338 C 600 300, 640 260, 696 256', 'standbys');
    const flows = [...Object.values(fIn), ...Object.values(fOut), fMetrics, fStats, fNode];

    const co = callout(top), co2 = callout(top);
    const cam = camera(svg, [0, 0, 1200, 800], [[930, 165, 540], [330, 165, 640], [930, 560, 540], [340, 330, 680], [340, 560, 660], [930, 190, 560]]);

    return {
      update(s, dt, t) {
        cam(s);
        const step = Math.min(5, Math.floor(s));
        gForms.style.opacity = s < 1 ? 1 : 1 - seg(s, 1, 1.1);
        gForms.style.display = s >= 1.1 ? 'none' : '';
        gStore.style.opacity = seg(s, 4.95, 5.1);
        gStore.style.display = s < 4.95 ? 'none' : '';
        gPlan.style.opacity = s < 1.9 ? .25 : 1;
        note.style.opacity = note2.style.opacity = s < 1 ? 1 : .0;
        agent.place([532, 338, 116, 24]);

        // Lernen: Raten, Ereignisse, Wochenprofil
        const lr = s < 1 ? 0 : seg(s, 1.05, 1.7);
        for (const m of MODELS) {
          const p = P[m];
          p.rate.setAttribute('width', (104 * learn[m] * lr).toFixed(1));
          p.ev.forEach((e, i) => e.setAttribute('opacity', lr > (i + 1) / (p.ev.length + 1) ? 1 : 0));
          const hr = s < 1 ? 0 : seg(s, 1.2, 1.9);
          for (const [c, v] of p.heat) c.setAttribute('opacity', (.05 + .95 * v * hr).toFixed(2));
        }

        // Verkehr: qwen in Schüben, mistral gleichmäßig, gemma selten
        const burst = (Math.sin(t * 1.7) > .55 ? 3.2 : .35);
        const traffic = s >= 1;
        fIn.qwen.set(traffic ? (step === 3 && s < 3.5 ? 4 : step === 2 ? .8 : burst) : 0);
        fIn.mistral.set(traffic ? 1 : 0);
        fIn.gemma.set(traffic ? (Math.sin(t * .6) > .93 ? 1.2 : 0) : 0);

        // Planen: Kandidaten erscheinen, die besten wandern ins RAM-Budget
        cand.forEach((c, i) => {
          c.g.style.opacity = s < 2 ? .35 : .35 + .65 * seg(s, 2.02 + i * .03, 2.12 + i * .03);
          const txt = s < 2.2 ? '' : c.slot >= 0 ? (s >= 2.3 + c.slot * .1 ? 'in plan' : '') : (s >= 2.85 ? 'no room' : '');
          if (c.st.textContent !== txt) c.st.textContent = txt;
          c.st.style.fill = c.slot >= 0 ? 'var(--warm-ink)' : 'var(--muted)';
        });
        slotFrames.forEach((f, i) => { f.style.opacity = s >= 3.4 && (i === 0 || (i === 1 && s >= 3.75)) && s < 4.4 + i * .35 ? 1 : 0; });

        // Aktivierung: qwen 1 → freies Set 3, gemma wird geleert, qwen 2 → Set 2
        const q1 = plan[0], q2 = plan[1];
        plan.forEach((c, i) => {
          const into = SLOT[c.slot], from = rowBox(c), a = 2.3 + i * .1;
          let keys = [{ s: a - .18, r: from }, { s: a, r: into }];
          if (c === q1) keys = keys.concat([{ s: 3.25, r: into }, { s: 3.45, r: SET(3) }]);
          if (c === q2) keys = keys.concat([{ s: 3.72, r: into }, { s: 3.9, r: SET(2) }]);
          c.pod.place(s < 2 ? null : track(keys, s, 40), seg(s, a - .18, a - .1));
          if (c === q1 || c === q2) {
            const at = c === q1 ? 3.25 : 3.72, ready = c === q1 ? 3.5 : 3.95;
            c.pod.cls('sleep', s < at);
            c.pod.text(s < at ? 'standby' : s < ready ? 'resuming' : 'running');
          }
        });
        run.forEach((r, i) => {
          let o = 1;
          if (i === 2) {
            o = 1 - seg(s, 3.62, 3.7);
            r.pod.text(s >= 3.55 ? 'draining' : 'running · idle');
          }
          r.pod.place(SET(r.at), o);
        });
        gpus.forEach((g, j) => {
          const p = Math.floor(j / 2);
          const busy = p < 2 || (p === 2 && (s < 3.7 || s >= 3.9)) || (p === 3 && s >= 3.45);
          g.set(true, busy);
        });

        // Queue des Gateways: qwen wartet, bis die erste Replik antwortet
        const qq = within(s, 3.02, 3.5) ? Math.ceil(5 * seg(s, 3.02, 3.2)) : 0;
        P.qwen.q.forEach((c, i) => { c.style.opacity = i < qq ? 1 : .08; });
        P.mistral.q.forEach((c, i) => { c.style.opacity = s >= 1 && i < 1 + Math.round((Math.sin(t * 2) + 1) * .5) ? .9 : .08; });
        P.gemma.q.forEach(c => { c.style.opacity = .08; });
        fOut.m0.set(s >= 3 ? .5 : 0); fOut.m1.set(s >= 3 ? .5 : 0);
        fOut.g2.set(within(s, 3, 3.55) ? .15 : 0);
        fOut.q3.set(s >= 3.5 ? 1.4 : 0);
        fOut.q2.set(s >= 3.95 ? 1.2 : 0);

        // Nachfüllen: aus dem Abbild, ohne GPU, eins nach dem anderen
        refill.forEach((p, i) => {
          const a = 4.15 + i * .35;
          p.place(s < a ? null : track([{ s: a, r: DISK.qwen }, { s: a + .25, r: SLOT[i] }], s, 30), seg(s, a, a + .05));
          p.text(s < a + .25 ? 'refilling' : 'standby');
        });

        fMetrics.set(s >= 5 ? .8 : 0); fStats.set(s >= 5 ? .6 : 0); fNode.set(s >= 5 ? .6 : 0);
        for (const f of flows) f.update(dt);

        co.hide(); co2.hide();
        if (s < 1) { /* Hinweis steht als Text unten im Node */ }
        else if (s < 2) co.show(430, 318, 'learned: λ · demand events · weekly profile', seg(s, 1.2, 1.35));
        else if (s < 3) co.show(392, 494, s < 2.85 ? 'filled greedily by value per GB' : 'qwen 3× · mistral 1× · gemma page cache', seg(s, 2.2, 2.35));
        else if (s < 4) {
          if (s < 3.25) co.show(430, 318, 'no qwen replica ready · requests wait', seg(s, 3.02, 3.1));
          else if (s < 3.55) co.show(560, 394, 'standby → free set · seconds', 1);
          else if (s < 3.9) co.show(400, 394, 'lowest value: drain and terminate', 1);
          else co.show(470, 394, 'one after another · each joins routing', 1);
        } else if (s < 5) co.show(330, 494, 'refill from the image · no GPU · about a minute', seg(s, 4.1, 4.2));
        else co2.show(860, 318, 'single requests: never in etcd', seg(s, 5.1, 5.25));
      },
    };
  }

  /* =====================================================================
     Engine
     ===================================================================== */
  const scenes = [];
  function add(section, scene) {
    if (!section || !scene) return;
    const steps = [...section.querySelectorAll('.step')];
    let caption = null;
    const graphic = section.querySelector('.scrolly-graphic');
    if (steps.length && graphic) {
      caption = document.createElement('div');
      caption.className = 'm-caption';
      caption.setAttribute('aria-live', 'polite');
      graphic.appendChild(caption);
    }
    scenes.push({ section, scene, steps, caption, s: 0, vis: false, seen: false, last: -1 });
  }
  add(document.getElementById('distros'), distroScene(document.getElementById('distro-svg'), document.getElementById('distros')));
  add(document.getElementById('cluster'), clusterScene(document.getElementById('cluster-svg')));
  add(document.getElementById('lifecycle'), lifecycleScene(document.getElementById('lc-svg')));
  add(document.getElementById('scale'), scaleScene(document.getElementById('scale-svg')));
  add(document.getElementById('planner'), plannerScene(document.getElementById('planner-svg')));

  function measure(e, vh) {
    const r = e.section.getBoundingClientRect();
    e.vis = r.bottom > -40 && r.top < vh + 40;
    if (!e.vis) return;
    if (!e.seen && r.top < vh * .8) { e.seen = true; e.section.classList.add('in-view'); }
    if (e.steps.length) {
      const trig = vh * .6;
      let s = 0;
      for (let i = 0; i < e.steps.length; i++) {
        const sr = e.steps[i].getBoundingClientRect();
        if (sr.top <= trig) s = i + clamp((trig - sr.top) / sr.height);
      }
      e.s = s;
      const idx = Math.min(e.steps.length - 1, Math.floor(s));
      if (idx !== e.last) {
        e.last = idx;
        e.steps.forEach((st, i) => st.classList.toggle('active', i === idx));
        if (e.caption) {
          e.caption.innerHTML = e.steps[idx].querySelector('.card').innerHTML;
          e.caption.classList.remove('swap'); void e.caption.offsetWidth; e.caption.classList.add('swap');
        }
      }
    } else {
      e.s = clamp(-r.top / Math.max(1, r.height - vh));
    }
  }

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(.05, (now - last) / 1000);
    last = now;
    const vh = innerHeight;
    for (const e of scenes) {
      measure(e, vh);
      if (e.vis) e.scene.update(e.s, dt, now / 1000);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  /* =====================================================================
     LOGO-STACK – folgt den Kapiteln Intro, Hot, Warm, Cold
     ===================================================================== */
  function stackStory() {
    const figure = document.querySelector('.stack-figure');
    if (!figure) return;
    const chapters = [...document.querySelectorAll('.story .chapter')];
    const q = sel => figure.querySelector(sel);
    const L = { hot: q('#h-hot'), warm: q('#h-warm'), cold: q('#h-cold'), moon: q('#h-moon') };
    const heptFill = q('#h-hept').firstElementChild, heptLine = q('.hept-line'), orbit = q('.orbit');
    const shades = [...figure.querySelectorAll('.shade')];
    const tokA = q('#tok-a'), tokB = q('#tok-b');
    const keys = [...figure.querySelectorAll('.layer-key a')];
    const tiers = ['hot', 'warm', 'cold'];
    const narrow = matchMedia('(max-width: 900px)');
    let stops = [], frame = 0, current = -1;

    // Mitte der Oberseite einer Schicht bei gegebener Spreizung
    const top = {
      hot: e => 370 - 70 * e,
      warm: e => 370 + 60 + 20 * e,
      cold: e => 370 + 120 + 110 * e,
    };

    function render() {
      frame = 0;
      const y = Math.max(0, scrollY);
      let i = 0;
      while (i + 1 < stops.length && y >= stops[i + 1]) i++;
      const next = stops[i + 1];
      const f = next ? clamp((y - stops[i]) / (next - stops[i])) : 0;
      const exact = i + smooth(f);
      const idx = Math.round(exact);
      const p = motion.matches ? idx : exact;
      const e = motion.matches ? (idx > 0 ? 1 : 0) : smooth(clamp((p - .08) / .8));

      L.moon.setAttribute('transform', `translate(0 ${(-118 * e).toFixed(1)})`);
      L.hot.setAttribute('transform', `translate(0 ${(-70 * e).toFixed(1)})`);
      L.warm.setAttribute('transform', `translate(0 ${(60 + 20 * e).toFixed(1)})`);
      L.cold.setAttribute('transform', `translate(0 ${(120 + 110 * e).toFixed(1)})`);
      heptFill.style.opacity = 1 - .88 * e;
      heptLine.style.opacity = .55 * e;
      orbit.style.opacity = e;
      for (const s of shades) s.style.opacity = 1 - e;

      // Aktive Schicht hervorheben, die anderen abdunkeln
      const act = tiers.map((_, k) => clamp(1 - Math.abs(p - (k + 1))));
      tiers.forEach((name, k) => {
        const others = act.reduce((n, a, j) => n + (j === k ? 0 : a), 0);
        L[name].style.opacity = (1 - .5 * others).toFixed(3);
      });

      // Modell A wandert hot → warm → cold, Modell B übernimmt die GPU
      const ay = p <= 1 ? top.hot(e)
        : p <= 2 ? lerp(top.hot(e), top.warm(e), smooth(p - 1))
          : lerp(top.warm(e), top.cold(e), smooth(clamp(p - 2)));
      const k = narrow.matches ? ' scale(1.4)' : '';
      tokA.setAttribute('transform', `translate(512 ${ay.toFixed(1)})${k}`);
      tokA.setAttribute('opacity', clamp((p - .45) / .45).toFixed(3));
      tokA.classList.toggle('asleep', p >= 1.5);
      tokA.classList.toggle('deep', p >= 2.5);
      const bo = clamp((p - 1.35) / .45);
      tokB.setAttribute('transform', `translate(${(512 + 130 * (1 - smooth(bo))).toFixed(1)} ${top.hot(e).toFixed(1)})${k}`);
      tokB.setAttribute('opacity', bo.toFixed(3));

      if (idx !== current) {
        current = idx;
        keys.forEach((k, j) => {
          const on = j + 1 === idx;
          k.classList.toggle('on', on);
          if (on) k.setAttribute('aria-current', 'location'); else k.removeAttribute('aria-current');
        });
        chapters.forEach((c, j) => c.classList.toggle('current', j === idx));
      }
    }

    const schedule = () => { if (!frame) frame = requestAnimationFrame(render); };

    function measure() {
      const max = document.documentElement.scrollHeight - innerHeight;
      stops = chapters.map((c, k) => {
        if (!k) return 0;
        const margin = parseFloat(getComputedStyle(c).scrollMarginTop) || 0;
        // ein Kapitel wird aktiv, wenn es ein Viertel in den freien Bereich gerückt ist
        const lead = (innerHeight - margin) * .25;
        return clamp(c.getBoundingClientRect().top + scrollY - margin - lead, 1, Math.max(1, max));
      });
      schedule();
    }

    new ResizeObserver(measure).observe(document.querySelector('.story'));
    addEventListener('scroll', schedule, { passive: true });
    addEventListener('resize', measure);
    addEventListener('pageshow', measure);
    motion.addEventListener('change', schedule);
    measure();
  }

  /* =====================================================================
     STARTUP-TIMELINE – Kaltstart vs. Resume auf einer gemeinsamen Uhr
     ===================================================================== */
  function race() {
    const sheet = document.querySelector('.timing-sheet');
    if (!sheet) return;
    const rows = [...sheet.querySelectorAll('.trace-row')];
    const clock = sheet.querySelector('.clock');
    const replay = sheet.querySelector('.replay');
    const radios = [...sheet.querySelectorAll('input[name="window"]')];
    // Dauer der Animation je Skala in Sekunden Echtzeit
    const PLAY = { full: 5, early: 4 };
    let raf = 0, started = false;

    const scale = () => (radios.find(r => r.checked) || radios[0]).value;
    const horizon = () => (scale() === 'early' ? 20 : 240);

    function set(t, playing) {
      const h = horizon();
      sheet.style.setProperty('--t', t.toFixed(2));
      sheet.classList.toggle('playing', playing);
      clock.textContent = `${t < 10 ? t.toFixed(1) : Math.round(t)} s`;
      for (const row of rows) {
        const high = +row.dataset.high;
        const done = t >= high;
        const pending = !done && !playing && high > h;
        row.classList.toggle('done', done);
        row.classList.toggle('pending', pending);
        row.classList.toggle('flag-left', high / h > .5);
        const flag = row.querySelector('.flag');
        const txt = done ? 'Ready · serving' : pending ? 'still loading …' : '';
        if (flag.textContent !== txt) flag.textContent = txt;
      }
    }

    function play() {
      cancelAnimationFrame(raf);
      const h = horizon();
      if (motion.matches) { set(h, false); return; }
      const dur = PLAY[scale()] * 1000;
      const t0 = performance.now();
      const tick = now => {
        const k = clamp((now - t0) / dur);
        set(h * k, k < 1);
        if (k < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }

    set(horizon(), false);
    radios.forEach(r => r.addEventListener('change', play));
    replay.addEventListener('click', play);
    const io = new IntersectionObserver(entries => {
      if (!started && entries.some(en => en.isIntersecting)) { started = true; io.disconnect(); play(); }
    }, { threshold: .45 });
    io.observe(sheet);
  }

  /* =====================================================================
     Navigation und Einblenden
     ===================================================================== */
  function nav() {
    const links = [...document.querySelectorAll('.topnav a')];
    const byHref = new Map(links.map(a => [a.getAttribute('href').slice(1), a]));
    // Abschnitte ohne eigenen Link gehören zum vorherigen Link
    const owner = { hot: 'overview', warm: 'overview', cold: 'overview', cluster: 'stack', scale: 'scale-head', planner: 'standby', distros: 'platforms', services: 'platforms', components: null };
    const ids = ['overview', 'hot', 'warm', 'cold', 'timeline', 'k3s', 'stack', 'cluster', 'lifecycle', 'scale-head', 'scale', 'registry', 'standby', 'planner',
      'multi-gpu', 'dashboard', 'components', 'platforms', 'distros', 'services', 'roadmap', 'benefits'];
    const io = new IntersectionObserver(entries => {
      for (const en of entries) if (en.isIntersecting) {
        const id = en.target.id in owner ? owner[en.target.id] : en.target.id;
        const link = id && byHref.get(id);
        links.forEach(a => a.classList.toggle('active', a === link));
      }
    }, { rootMargin: '-45% 0px -50% 0px' });
    ids.forEach(id => { const el = document.getElementById(id); if (el) io.observe(el); });
  }

  function reveal() {
    const io = new IntersectionObserver(entries => {
      for (const en of entries) if (en.isIntersecting) {
        en.target.classList.add('in-view', 'seen');
        io.unobserve(en.target);
      }
    }, { rootMargin: '0px 0px -12% 0px' });
    document.querySelectorAll('.phase-sheet, .k3-map, .reveal').forEach(el => io.observe(el));
    document.querySelectorAll('.k3-node, .k3-notes > div').forEach((el, i) => {
      el.classList.add('reveal');
      el.style.transitionDelay = (i % 3) * .1 + 's';
      io.observe(el);
    });
    document.querySelectorAll('.comp').forEach((el, i) => {
      el.style.transitionDelay = (i % 3) * .08 + 's';
      io.observe(el);
    });
  }

  stackStory();
  race();
  nav();
  reveal();
})();
