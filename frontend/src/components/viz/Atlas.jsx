import { useEffect, useRef } from "react";

/**
 * The hero visual: a slowly turning 3D globe of papers (teal nodes + citation
 * links). Three regions are empty — the gaps — and glow amber as they rotate
 * into view. An orbiting scan ring sweeps the surface. Mouse tilts the globe.
 * Pure canvas, no deps, honors prefers-reduced-motion.
 */
const GAPS = [
  { lat: 0.35, lon: 0.6, r: 0.42 },
  { lat: -0.5, lon: 2.6, r: 0.36 },
  { lat: 0.1, lon: 4.4, r: 0.33 },
];

function fib(n) {
  const pts = [];
  const g = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / (n - 1)) * 2;
    const r = Math.sqrt(1 - y * y);
    const t = g * i;
    pts.push([Math.cos(t) * r, y, Math.sin(t) * r]);
  }
  return pts;
}
const fromLatLon = (lat, lon) => [Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export default function Atlas({ density = 340 }) {
  const ref = useRef(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas.getContext("2d");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf, w, h, dpr;
    let rotY = 0.4, tiltX = -0.32, targetTilt = -0.32, targetSpin = 0;

    const gapVecs = GAPS.map((g) => ({ v: fromLatLon(g.lat, g.lon), cos: Math.cos(g.r) }));
    const pts = fib(density)
      .map((p) => {
        const jitter = 1 + (Math.random() - 0.5) * 0.06;
        return [p[0] * jitter, p[1] * jitter, p[2] * jitter];
      })
      .filter((p) => gapVecs.every((g) => dot(p, g.v) / Math.hypot(...p) < g.cos))
      .map((p) => ({ p, hot: Math.random() < 0.08, s: 0.6 + Math.random() * 1.1 }));

    // links: connect each point to its 2 nearest neighbours (computed once)
    const links = [];
    for (let i = 0; i < pts.length; i++) {
      const near = [];
      for (let j = 0; j < pts.length; j++) {
        if (i === j) continue;
        const a = pts[i].p, b = pts[j].p;
        const d = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
        near.push([d, j]);
      }
      near.sort((x, y) => x[0] - y[0]);
      for (let k = 0; k < 2; k++) if (near[k][1] > i && near[k][0] < 0.06) links.push([i, near[k][1]]);
    }

    // a few long "citation arcs" between hot nodes
    const hots = pts.map((x, i) => (x.hot ? i : -1)).filter((i) => i >= 0);
    const arcs = [];
    for (let k = 0; k < Math.min(7, hots.length - 1); k++) arcs.push([hots[k], hots[(k * 3 + 2) % hots.length]]);

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      const r = canvas.getBoundingClientRect();
      w = r.width; h = r.height;
      canvas.width = w * dpr; canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function project(v, R, cx, cy) {
      // rotate Y then X
      const cy_ = Math.cos(rotY), sy = Math.sin(rotY);
      let x = v[0] * cy_ - v[2] * sy;
      let z = v[0] * sy + v[2] * cy_;
      let y = v[1];
      const cx_ = Math.cos(tiltX), sx = Math.sin(tiltX);
      const y2 = y * cx_ - z * sx;
      const z2 = y * sx + z * cx_;
      const persp = 2.6 / (2.6 - z2);
      return { x: cx + x * R * persp, y: cy + y2 * R * persp, z: z2, k: persp };
    }

    function onMove(e) {
      const r = canvas.getBoundingClientRect();
      const nx = (e.clientX - r.left) / r.width - 0.5;
      const ny = (e.clientY - r.top) / r.height - 0.5;
      targetTilt = -0.32 + ny * 0.5;
      targetSpin = nx * 0.006;
    }

    function draw(t) {
      ctx.clearRect(0, 0, w, h);
      const cx = w / 2, cy = h / 2, R = Math.min(w, h) * 0.36;

      if (!reduce) {
        rotY += 0.0016 + targetSpin;
        tiltX += (targetTilt - tiltX) * 0.04;
      }

      // atmosphere
      const atm = ctx.createRadialGradient(cx, cy, R * 0.75, cx, cy, R * 1.45);
      atm.addColorStop(0, "rgba(53,224,196,0.10)");
      atm.addColorStop(0.5, "rgba(111,183,255,0.05)");
      atm.addColorStop(1, "rgba(139,124,255,0)");
      ctx.fillStyle = atm;
      ctx.beginPath(); ctx.arc(cx, cy, R * 1.45, 0, Math.PI * 2); ctx.fill();

      // globe body
      const body = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R * 1.05);
      body.addColorStop(0, "rgba(40,58,100,0.55)");
      body.addColorStop(1, "rgba(8,12,24,0.2)");
      ctx.fillStyle = body;
      ctx.beginPath(); ctx.arc(cx, cy, R * 1.02, 0, Math.PI * 2); ctx.fill();

      const P = pts.map((x) => project(x.p, R, cx, cy));

      // gaps (amber voids) — glow when facing the viewer
      gapVecs.forEach((g, i) => {
        const c = project(g.v, R, cx, cy);
        if (c.z < -0.1) return;
        const pulse = reduce ? 0.6 : 0.6 + 0.3 * Math.sin(t / 900 + i * 2.1);
        const gr = R * 0.42 * c.k * (0.55 + c.z * 0.45);
        const grad = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, gr);
        grad.addColorStop(0, `rgba(255,196,90,${0.55 * pulse * (0.45 + c.z)})`);
        grad.addColorStop(0.5, `rgba(245,182,66,${0.16 * pulse})`);
        grad.addColorStop(1, "rgba(245,182,66,0)");
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(c.x, c.y, gr, 0, Math.PI * 2); ctx.fill();
        // dashed survey ring
        ctx.save();
        ctx.setLineDash([3, 5]);
        ctx.lineDashOffset = reduce ? 0 : -t / 60;
        ctx.strokeStyle = `rgba(245,182,66,${0.85 * Math.max(0, c.z)})`;
        ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.ellipse(c.x, c.y, gr * 0.55, gr * 0.55 * (0.5 + c.z * 0.5), 0, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
        // centre marker
        ctx.fillStyle = `rgba(255,214,130,${0.9 * Math.max(0, c.z)})`;
        ctx.beginPath(); ctx.arc(c.x, c.y, 2.2, 0, Math.PI * 2); ctx.fill();
      });

      // links
      ctx.lineWidth = 0.7;
      for (const [a, b] of links) {
        const A = P[a], B = P[b];
        const z = (A.z + B.z) / 2;
        if (z < -0.6) continue;
        ctx.strokeStyle = `rgba(53,224,196,${0.05 + 0.22 * ((z + 1) / 2) ** 2})`;
        ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.stroke();
      }

      // citation arcs
      arcs.forEach(([a, b], i) => {
        const A = P[a], B = P[b];
        if (A.z < 0 || B.z < 0) return;
        const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
        const lift = 1.25;
        const qx = cx + (mx - cx) * lift, qy = cy + (my - cy) * lift;
        ctx.strokeStyle = `rgba(139,124,255,${0.35 * Math.min(A.z, B.z) + 0.1})`;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.quadraticCurveTo(qx, qy, B.x, B.y); ctx.stroke();
        if (!reduce) {
          const f = ((t / 2400) + i * 0.17) % 1;
          const x = (1 - f) ** 2 * A.x + 2 * (1 - f) * f * qx + f * f * B.x;
          const y = (1 - f) ** 2 * A.y + 2 * (1 - f) * f * qy + f * f * B.y;
          ctx.fillStyle = "rgba(200,190,255,0.9)";
          ctx.beginPath(); ctx.arc(x, y, 1.6, 0, Math.PI * 2); ctx.fill();
        }
      });

      // nodes (back to front)
      const order = P.map((p, i) => i).sort((a, b) => P[a].z - P[b].z);
      for (const i of order) {
        const p = P[i], n = pts[i];
        const depth = (p.z + 1) / 2;
        const r = n.s * p.k * (n.hot ? 1.9 : 1.1);
        if (n.hot && p.z > 0) {
          ctx.shadowColor = "rgba(53,224,196,0.9)"; ctx.shadowBlur = 14;
          ctx.fillStyle = `rgba(140,255,232,${0.5 + depth * 0.5})`;
        } else {
          ctx.shadowBlur = 0;
          ctx.fillStyle = `rgba(${170 + depth * 60},${200 + depth * 40},255,${0.1 + depth * 0.75})`;
        }
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.shadowBlur = 0;

      // orbit scan ring
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-0.38);
      ctx.strokeStyle = "rgba(111,183,255,0.18)";
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(0, 0, R * 1.32, R * 0.36, 0, 0, Math.PI * 2); ctx.stroke();
      const a = reduce ? 1 : t / 2600;
      const sx = Math.cos(a) * R * 1.32, sy = Math.sin(a) * R * 0.36;
      const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, 16);
      sg.addColorStop(0, "rgba(111,183,255,0.9)"); sg.addColorStop(1, "rgba(111,183,255,0)");
      ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(sx, sy, 16, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#dff0ff"; ctx.beginPath(); ctx.arc(sx, sy, 2.4, 0, Math.PI * 2); ctx.fill();
      ctx.restore();

      if (!reduce) raf = requestAnimationFrame(draw);
    }

    resize();
    window.addEventListener("resize", resize);
    canvas.addEventListener("pointermove", onMove);
    if (reduce) draw(0); else raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      canvas.removeEventListener("pointermove", onMove);
    };
  }, [density]);

  return <canvas ref={ref} aria-label="A rotating globe of research papers with glowing gaps" role="img"
                 style={{ width: "100%", height: "100%", display: "block" }} />;
}
