import { useEffect, useRef } from "react";

/**
 * The signature visual: papers as drifting nodes, citation links between them,
 * and glowing amber "gaps" in the sparse regions — the whitespace the product
 * exists to find. Pure canvas, no deps. Honors prefers-reduced-motion.
 */
export default function Constellation() {
  const ref = useRef(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas.getContext("2d");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf;
    let w, h, dpr;

    const N = 46;
    const nodes = Array.from({ length: N }, () => ({
      x: Math.random(),
      y: Math.random(),
      vx: (Math.random() - 0.5) * 0.00022,
      vy: (Math.random() - 0.5) * 0.00022,
      r: 1.1 + Math.random() * 2.0,
      hot: Math.random() < 0.16, // a few brighter "landmark" papers
    }));

    // Two fixed "gap" regions — the sparse whitespace we highlight.
    const gaps = [
      { x: 0.32, y: 0.64, r: 0.16 },
      { x: 0.7, y: 0.34, r: 0.13 },
    ];

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      w = rect.width;
      h = rect.height;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function draw(t) {
      ctx.clearRect(0, 0, w, h);

      // glowing gaps
      gaps.forEach((g, i) => {
        const pulse = reduce ? 0.5 : 0.5 + 0.28 * Math.sin(t / 1400 + i * 2);
        const gx = g.x * w, gy = g.y * h, gr = g.r * Math.min(w, h);
        const grad = ctx.createRadialGradient(gx, gy, 0, gx, gy, gr);
        grad.addColorStop(0, `rgba(245,182,66,${0.16 * pulse})`);
        grad.addColorStop(1, "rgba(245,182,66,0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(gx, gy, gr, 0, Math.PI * 2);
        ctx.fill();
      });

      // links
      for (let i = 0; i < N; i++) {
        for (let j = i + 1; j < N; j++) {
          const a = nodes[i], b = nodes[j];
          const dx = (a.x - b.x) * w, dy = (a.y - b.y) * h;
          const d = Math.hypot(dx, dy);
          if (d < 120) {
            ctx.strokeStyle = `rgba(53,224,196,${0.14 * (1 - d / 120)})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(a.x * w, a.y * h);
            ctx.lineTo(b.x * w, b.y * h);
            ctx.stroke();
          }
        }
      }

      // nodes
      nodes.forEach((n) => {
        if (!reduce) {
          n.x += n.vx; n.y += n.vy;
          if (n.x < 0.02 || n.x > 0.98) n.vx *= -1;
          if (n.y < 0.02 || n.y > 0.98) n.vy *= -1;
        }
        const x = n.x * w, y = n.y * h;
        if (n.hot) {
          ctx.shadowColor = "rgba(53,224,196,0.9)";
          ctx.shadowBlur = 12;
          ctx.fillStyle = "#7ff0dd";
        } else {
          ctx.shadowBlur = 0;
          ctx.fillStyle = "rgba(200,215,255,0.72)";
        }
        ctx.beginPath();
        ctx.arc(x, y, n.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      });

      if (!reduce) raf = requestAnimationFrame(draw);
    }

    resize();
    window.addEventListener("resize", resize);
    if (reduce) draw(0);
    else raf = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return <canvas ref={ref} style={{ width: "100%", height: "100%", display: "block" }} />;
}
