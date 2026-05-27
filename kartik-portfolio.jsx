import { useState, useEffect, useRef, useCallback } from "react";

// ─── Utility: cn helper ───────────────────────────────────────────────────────
const cn = (...classes) => classes.filter(Boolean).join(" ");

// ─── Smooth easing ────────────────────────────────────────────────────────────
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeInOutSine = (t) => -(Math.cos(Math.PI * t) - 1) / 2;

// ─── useInView hook ───────────────────────────────────────────────────────────
function useInView(options = {}) {
  const ref = useRef(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) { setInView(true); obs.disconnect(); } },
      { threshold: 0.15, ...options }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  return [ref, inView];
}

// ─── useScrollProgress ────────────────────────────────────────────────────────
function useScrollProgress() {
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    const h = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      setProgress(max > 0 ? window.scrollY / max : 0);
    };
    window.addEventListener("scroll", h, { passive: true });
    return () => window.removeEventListener("scroll", h);
  }, []);
  return progress;
}

// ─── Three.js-style WebGL Canvas: Aurora Sphere ──────────────────────────────
function AuroraSphere() {
  const canvasRef = useRef(null);
  const animRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = canvas.getContext("webgl", { antialias: true, alpha: true });
    if (!gl) return;

    const resize = () => {
      canvas.width = canvas.offsetWidth * window.devicePixelRatio;
      canvas.height = canvas.offsetHeight * window.devicePixelRatio;
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    resize();
    window.addEventListener("resize", resize);

    const vert = `
      attribute vec3 aPos;
      attribute vec3 aNorm;
      uniform mat4 uMVP;
      uniform mat4 uModel;
      uniform float uTime;
      varying vec3 vNorm;
      varying vec3 vPos;
      varying float vDisplace;
      void main() {
        float d = sin(aPos.x*4.0+uTime)*0.04 + sin(aPos.y*3.5+uTime*1.3)*0.035
                + sin(aPos.z*5.0+uTime*0.8)*0.03;
        vec3 p = aPos + aNorm * d;
        vDisplace = d;
        vNorm = aNorm;
        vPos = p;
        gl_Position = uMVP * vec4(p, 1.0);
      }
    `;
    const frag = `
      precision highp float;
      varying vec3 vNorm;
      varying vec3 vPos;
      varying float vDisplace;
      uniform float uTime;
      uniform vec3 uCam;
      void main() {
        vec3 n = normalize(vNorm);
        vec3 view = normalize(uCam - vPos);
        float fresnel = pow(1.0 - max(dot(n, view), 0.0), 3.5);
        float rim = pow(1.0 - max(dot(n, view), 0.0), 2.0);
        // Gold aurora colors
        vec3 c1 = vec3(0.784, 0.663, 0.42);  // muted gold
        vec3 c2 = vec3(0.2, 0.32, 0.45);     // slate blue
        vec3 c3 = vec3(0.96, 0.965, 0.95);   // off white
        float t = sin(vPos.y*3.0 + uTime*0.5) * 0.5 + 0.5;
        float t2 = sin(vPos.x*2.5 + uTime*0.7 + vDisplace*8.0)*0.5+0.5;
        vec3 col = mix(c2, c1, t);
        col = mix(col, c3, t2 * 0.3);
        col += fresnel * c1 * 0.8;
        col += rim * 0.15;
        float alpha = 0.55 + fresnel * 0.35;
        gl_FragColor = vec4(col, alpha);
      }
    `;

    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vert));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, frag));
    gl.linkProgram(prog);
    gl.useProgram(prog);

    // Build sphere geometry
    const lat = 80, lon = 80;
    const pos = [], norm = [], idx = [];
    for (let i = 0; i <= lat; i++) {
      const phi = (Math.PI * i) / lat;
      for (let j = 0; j <= lon; j++) {
        const theta = (2 * Math.PI * j) / lon;
        const x = Math.sin(phi) * Math.cos(theta);
        const y = Math.cos(phi);
        const z = Math.sin(phi) * Math.sin(theta);
        pos.push(x, y, z);
        norm.push(x, y, z);
      }
    }
    for (let i = 0; i < lat; i++) {
      for (let j = 0; j < lon; j++) {
        const a = i * (lon + 1) + j;
        const b = a + lon + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }

    const vbuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([...pos, ...norm]), gl.STATIC_DRAW);

    const ibuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);

    const n = pos.length / 3;
    const aPos = gl.getAttribLocation(prog, "aPos");
    const aNorm = gl.getAttribLocation(prog, "aNorm");
    gl.bindBuffer(gl.ARRAY_BUFFER, vbuf);
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(aNorm);
    gl.vertexAttribPointer(aNorm, 3, gl.FLOAT, false, 0, n * 12);

    const uMVP = gl.getUniformLocation(prog, "uMVP");
    const uModel = gl.getUniformLocation(prog, "uModel");
    const uTime = gl.getUniformLocation(prog, "uTime");
    const uCam = gl.getUniformLocation(prog, "uCam");

    // Matrix helpers
    const mat4 = {
      identity: () => [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1],
      perspective: (fov, aspect, near, far) => {
        const f = 1 / Math.tan(fov / 2);
        return [f/aspect,0,0,0, 0,f,0,0, 0,0,(far+near)/(near-far),-1, 0,0,2*far*near/(near-far),0];
      },
      rotY: (a) => [Math.cos(a),0,Math.sin(a),0, 0,1,0,0, -Math.sin(a),0,Math.cos(a),0, 0,0,0,1],
      rotX: (a) => [1,0,0,0, 0,Math.cos(a),-Math.sin(a),0, 0,Math.sin(a),Math.cos(a),0, 0,0,0,1],
      translate: (x,y,z) => [1,0,0,0, 0,1,0,0, 0,0,1,0, x,y,z,1],
      mul: (a, b) => {
        const r = new Array(16).fill(0);
        for (let i=0;i<4;i++) for (let j=0;j<4;j++) for (let k=0;k<4;k++)
          r[j*4+i] += a[k*4+i] * b[j*4+k];
        return r;
      }
    };

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.DEPTH_TEST);

    let mouseX = 0, mouseY = 0;
    const onMouse = (e) => {
      mouseX = (e.clientX / window.innerWidth - 0.5) * 2;
      mouseY = -(e.clientY / window.innerHeight - 0.5) * 2;
    };
    window.addEventListener("mousemove", onMouse);

    const start = performance.now();
    const draw = () => {
      const t = (performance.now() - start) / 1000;
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      const aspect = canvas.width / canvas.height;
      const proj = mat4.perspective(0.9, aspect, 0.1, 100);
      const view = mat4.translate(0, 0, -2.8);
      const model = mat4.mul(
        mat4.rotY(t * 0.18 + mouseX * 0.3),
        mat4.rotX(t * 0.08 + mouseY * 0.15)
      );
      const mv = mat4.mul(view, model);
      const mvp = mat4.mul(proj, mv);

      gl.uniformMatrix4fv(uMVP, false, mvp);
      gl.uniformMatrix4fv(uModel, false, model);
      gl.uniform1f(uTime, t);
      gl.uniform3f(uCam, 0, 0, 2.8);

      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibuf);
      gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0);

      animRef.current = requestAnimationFrame(draw);
    };
    draw();

    return () => {
      cancelAnimationFrame(animRef.current);
      window.removeEventListener("resize", resize);
      window.removeEventListener("mousemove", onMouse);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: "100%", height: "100%", display: "block" }}
    />
  );
}

// ─── Particle Field ───────────────────────────────────────────────────────────
function ParticleField() {
  const canvasRef = useRef(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    let w, h, particles = [], animId;

    const init = () => {
      w = canvas.width = canvas.offsetWidth;
      h = canvas.height = canvas.offsetHeight;
      particles = Array.from({ length: 80 }, () => ({
        x: Math.random() * w, y: Math.random() * h,
        vx: (Math.random() - 0.5) * 0.3, vy: (Math.random() - 0.5) * 0.3,
        r: Math.random() * 1.5 + 0.5,
        alpha: Math.random() * 0.4 + 0.1,
      }));
    };
    init();
    window.addEventListener("resize", init);

    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      particles.forEach(p => {
        p.x += p.vx; p.y += p.vy;
        if (p.x < 0) p.x = w; if (p.x > w) p.x = 0;
        if (p.y < 0) p.y = h; if (p.y > h) p.y = 0;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(200, 169, 107, ${p.alpha})`;
        ctx.fill();
      });
      // draw connections
      particles.forEach((a, i) => {
        particles.slice(i + 1).forEach(b => {
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < 120) {
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.strokeStyle = `rgba(200,169,107,${0.08 * (1 - d / 120)})`;
            ctx.lineWidth = 0.5;
            ctx.stroke();
          }
        });
      });
      animId = requestAnimationFrame(draw);
    };
    draw();
    return () => { cancelAnimationFrame(animId); window.removeEventListener("resize", init); };
  }, []);
  return <canvas ref={canvasRef} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }} />;
}

// ─── Animated Number ──────────────────────────────────────────────────────────
function AnimatedNumber({ target, suffix = "", duration = 1800 }) {
  const [val, setVal] = useState(0);
  const [ref, inView] = useInView();
  useEffect(() => {
    if (!inView) return;
    const start = performance.now();
    const step = (now) => {
      const t = Math.min((now - start) / duration, 1);
      setVal(Math.round(easeOutCubic(t) * target));
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, [inView, target, duration]);
  return <span ref={ref}>{val}{suffix}</span>;
}

// ─── Magnetic Button ──────────────────────────────────────────────────────────
function MagneticBtn({ children, className, onClick, href, ...props }) {
  const ref = useRef(null);
  const handleMove = (e) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = (e.clientX - cx) * 0.3;
    const dy = (e.clientY - cy) * 0.3;
    el.style.transform = `translate(${dx}px, ${dy}px)`;
  };
  const handleLeave = () => {
    if (ref.current) ref.current.style.transform = "translate(0,0)";
  };
  const Tag = href ? "a" : "button";
  return (
    <Tag
      ref={ref}
      className={className}
      onClick={onClick}
      href={href}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      style={{ transition: "transform 0.4s cubic-bezier(0.23,1,0.32,1)" }}
      {...props}
    >
      {children}
    </Tag>
  );
}

// ─── Reveal wrapper ───────────────────────────────────────────────────────────
function Reveal({ children, delay = 0, direction = "up", className = "" }) {
  const [ref, inView] = useInView();
  const transforms = { up: "translateY(40px)", down: "translateY(-40px)", left: "translateX(-40px)", right: "translateX(40px)" };
  return (
    <div
      ref={ref}
      className={className}
      style={{
        opacity: inView ? 1 : 0,
        transform: inView ? "none" : transforms[direction] || "translateY(40px)",
        transition: `opacity 0.9s cubic-bezier(0.23,1,0.32,1) ${delay}ms, transform 0.9s cubic-bezier(0.23,1,0.32,1) ${delay}ms`,
      }}
    >
      {children}
    </div>
  );
}

// ─── Tilt Card ────────────────────────────────────────────────────────────────
function TiltCard({ children, className = "" }) {
  const ref = useRef(null);
  const handleMove = (e) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    el.style.transform = `perspective(800px) rotateY(${x * 12}deg) rotateX(${-y * 12}deg) scale(1.02)`;
  };
  const handleLeave = () => {
    if (ref.current) ref.current.style.transform = "perspective(800px) rotateY(0) rotateX(0) scale(1)";
  };
  return (
    <div
      ref={ref}
      className={className}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      style={{ transition: "transform 0.5s cubic-bezier(0.23,1,0.32,1)", transformStyle: "preserve-3d" }}
    >
      {children}
    </div>
  );
}

// ─── ScrollProgress bar ───────────────────────────────────────────────────────
function ScrollBar() {
  const p = useScrollProgress();
  return (
    <div style={{ position: "fixed", top: 0, left: 0, right: 0, height: "2px", zIndex: 9999, background: "rgba(200,169,107,0.15)" }}>
      <div style={{ height: "100%", width: `${p * 100}%`, background: "linear-gradient(90deg,#C8A96B,#E8D5A3)", transition: "width 0.1s linear", boxShadow: "0 0 8px #C8A96B80" }} />
    </div>
  );
}

// ─── Navbar ───────────────────────────────────────────────────────────────────
function Navbar({ activeSection }) {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const h = () => setScrolled(window.scrollY > 40);
    window.addEventListener("scroll", h, { passive: true });
    return () => window.removeEventListener("scroll", h);
  }, []);

  const links = ["About","Projects","Team","Journey","Skills","Vision","Contact"];
  const scroll = (id) => {
    document.getElementById(id.toLowerCase())?.scrollIntoView({ behavior: "smooth" });
    setOpen(false);
  };

  return (
    <nav style={{
      position: "fixed", top: 0, left: 0, right: 0, zIndex: 1000,
      padding: "0 2rem",
      background: scrolled ? "rgba(15,23,42,0.85)" : "transparent",
      backdropFilter: scrolled ? "blur(20px)" : "none",
      borderBottom: scrolled ? "1px solid rgba(200,169,107,0.1)" : "none",
      transition: "all 0.4s ease",
      display: "flex", alignItems: "center", justifyContent: "space-between",
      height: "64px",
    }}>
      <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: "1.2rem", fontWeight: 600, color: "#C8A96B", letterSpacing: "0.05em", cursor: "pointer" }}
        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>
        KY
      </div>
      {/* Desktop links */}
      <div style={{ display: "flex", gap: "2rem" }} className="hide-mobile">
        {links.map(l => (
          <button key={l} onClick={() => scroll(l)}
            style={{
              background: "none", border: "none", cursor: "pointer",
              color: activeSection === l.toLowerCase() ? "#C8A96B" : "rgba(250,247,242,0.6)",
              fontFamily: "'DM Sans', sans-serif", fontSize: "0.85rem", letterSpacing: "0.08em",
              textTransform: "uppercase", fontWeight: 500,
              transition: "color 0.3s ease", padding: "4px 0",
              borderBottom: activeSection === l.toLowerCase() ? "1px solid #C8A96B" : "1px solid transparent",
            }}>
            {l}
          </button>
        ))}
      </div>
      {/* Mobile hamburger */}
      <button onClick={() => setOpen(!open)} className="show-mobile"
        style={{ background: "none", border: "none", cursor: "pointer", color: "#C8A96B", fontSize: "1.4rem" }}>
        {open ? "✕" : "☰"}
      </button>
      {/* Mobile menu */}
      {open && (
        <div style={{
          position: "fixed", top: "64px", left: 0, right: 0, bottom: 0,
          background: "rgba(15,23,42,0.97)", backdropFilter: "blur(20px)",
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "2rem",
          zIndex: 999,
        }}>
          {links.map(l => (
            <button key={l} onClick={() => scroll(l)}
              style={{ background: "none", border: "none", cursor: "pointer", color: "#FAF7F2", fontFamily: "'Cormorant Garamond', serif", fontSize: "2rem", fontWeight: 600 }}>
              {l}
            </button>
          ))}
        </div>
      )}
    </nav>
  );
}

// ─── Hero Section ─────────────────────────────────────────────────────────────
function HeroSection() {
  const [loaded, setLoaded] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    setTimeout(() => setLoaded(true), 300);
    const id = setInterval(() => setTick(t => t + 1), 50);
    return () => clearInterval(id);
  }, []);

  const scroll = (id) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });

  const words = ["Founder.", "Builder.", "Visionary.", "Explorer."];
  const wordIndex = Math.floor(tick / 60) % words.length;
  const charProgress = (tick % 60) / 60;
  const currentWord = words[wordIndex];
  const visibleChars = Math.floor(charProgress * currentWord.length);

  return (
    <section id="hero" style={{
      minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center",
      position: "relative", overflow: "hidden", background: "#0F172A",
    }}>
      <ParticleField />
      {/* Gradient orbs */}
      <div style={{ position: "absolute", top: "15%", right: "10%", width: "500px", height: "500px",
        background: "radial-gradient(circle, rgba(200,169,107,0.08) 0%, transparent 70%)",
        borderRadius: "50%", animation: "float1 8s ease-in-out infinite", pointerEvents: "none" }} />
      <div style={{ position: "absolute", bottom: "20%", left: "5%", width: "400px", height: "400px",
        background: "radial-gradient(circle, rgba(51,65,85,0.3) 0%, transparent 70%)",
        borderRadius: "50%", animation: "float2 10s ease-in-out infinite", pointerEvents: "none" }} />

      {/* 3D Sphere */}
      <div style={{ position: "absolute", right: "0", top: "50%", transform: "translateY(-50%)",
        width: "min(600px, 55vw)", height: "min(600px, 55vw)", opacity: 0.7 }} className="hide-mobile">
        <AuroraSphere />
      </div>
      <div style={{ position: "absolute", right: "50%", transform: "translateX(50%) translateY(-30%)",
        top: "0", width: "280px", height: "280px", opacity: 0.4 }} className="show-mobile">
        <AuroraSphere />
      </div>

      <div style={{ position: "relative", zIndex: 2, maxWidth: "900px", padding: "0 2rem", paddingTop: "80px" }}>
        <div style={{
          opacity: loaded ? 1 : 0, transform: loaded ? "none" : "translateY(20px)",
          transition: "all 0.8s ease 0.2s",
          fontFamily: "'DM Sans', sans-serif", fontSize: "0.75rem", letterSpacing: "0.25em",
          color: "#C8A96B", textTransform: "uppercase", marginBottom: "1.5rem",
          display: "flex", alignItems: "center", gap: "0.75rem"
        }}>
          <span style={{ display: "inline-block", width: "32px", height: "1px", background: "#C8A96B" }} />
          Student Entrepreneur · India · 2025
        </div>

        <h1 style={{
          opacity: loaded ? 1 : 0, transform: loaded ? "none" : "translateY(30px)",
          transition: "all 1s ease 0.4s",
          fontFamily: "'Cormorant Garamond', serif",
          fontSize: "clamp(3rem, 8vw, 7rem)",
          fontWeight: 700, lineHeight: 1.05, color: "#FAF7F2",
          marginBottom: "0.5rem", letterSpacing: "-0.02em"
        }}>
          Building for the<br />
          <span style={{ color: "#C8A96B", fontStyle: "italic" }}>Long Game.</span>
        </h1>

        <div style={{
          opacity: loaded ? 1 : 0, transform: loaded ? "none" : "translateY(20px)",
          transition: "all 0.8s ease 0.7s",
          fontFamily: "'Cormorant Garamond', serif",
          fontSize: "clamp(1.4rem, 3vw, 2.2rem)",
          color: "rgba(250,247,242,0.5)", marginBottom: "2rem",
          fontWeight: 400, fontStyle: "italic"
        }}>
          Kartik Yadav — &nbsp;
          <span style={{ color: "#C8A96B", borderRight: "2px solid #C8A96B", paddingRight: "4px", animation: "blink 0.8s step-end infinite" }}>
            {currentWord.slice(0, visibleChars)}
          </span>
        </div>

        <p style={{
          opacity: loaded ? 1 : 0, transform: loaded ? "none" : "translateY(20px)",
          transition: "all 0.8s ease 0.9s",
          fontFamily: "'DM Sans', sans-serif",
          fontSize: "clamp(0.95rem, 2vw, 1.1rem)",
          color: "rgba(250,247,242,0.5)", maxWidth: "560px",
          lineHeight: 1.75, marginBottom: "3rem"
        }}>
          Student entrepreneur from India building digital brands, future technology concepts,
          and preparing for a global future in business and computer science.
        </p>

        <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap",
          opacity: loaded ? 1 : 0, transform: loaded ? "none" : "translateY(20px)",
          transition: "all 0.8s ease 1.1s" }}>
          <MagneticBtn
            onClick={() => scroll("about")}
            style={{
              padding: "0.9rem 2rem", borderRadius: "4px",
              background: "linear-gradient(135deg, #C8A96B, #E8D5A3)",
              color: "#0F172A", border: "none", cursor: "pointer",
              fontFamily: "'DM Sans', sans-serif", fontSize: "0.85rem",
              fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase",
            }}>
            Explore Journey
          </MagneticBtn>
          <MagneticBtn
            onClick={() => scroll("contact")}
            style={{
              padding: "0.9rem 2rem", borderRadius: "4px",
              background: "transparent",
              color: "#FAF7F2", border: "1px solid rgba(200,169,107,0.4)", cursor: "pointer",
              fontFamily: "'DM Sans', sans-serif", fontSize: "0.85rem",
              fontWeight: 500, letterSpacing: "0.08em", textTransform: "uppercase",
              backdropFilter: "blur(10px)",
            }}>
            Get in Touch
          </MagneticBtn>
        </div>

        {/* Scroll indicator */}
        <div style={{ marginTop: "5rem", display: "flex", alignItems: "center", gap: "1rem",
          opacity: loaded ? 0.5 : 0, transition: "opacity 0.8s ease 1.5s" }}>
          <div style={{ width: "1px", height: "40px", background: "linear-gradient(to bottom, transparent, #C8A96B)", animation: "scrollPulse 2s ease-in-out infinite" }} />
          <span style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.7rem", letterSpacing: "0.2em", color: "#C8A96B", textTransform: "uppercase" }}>Scroll</span>
        </div>
      </div>
    </section>
  );
}

// ─── About Section ────────────────────────────────────────────────────────────
function AboutSection() {
  const stats = [
    { num: 4, suffix: "+", label: "Active Projects" },
    { num: 3, suffix: "+", label: "Years Building" },
    { num: 16, suffix: "", label: "Years Old" },
    { num: 1, suffix: "", label: "Vision: Global" },
  ];
  return (
    <section id="about" style={{ background: "#FAF7F2", padding: "8rem 2rem", position: "relative", overflow: "hidden" }}>
      <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: "1px", background: "linear-gradient(90deg, transparent, #C8A96B40, transparent)" }} />
      <div style={{ maxWidth: "1100px", margin: "0 auto" }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "5rem", alignItems: "center" }} className="grid-single">
          <div>
            <Reveal>
              <div style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.7rem", letterSpacing: "0.25em", color: "#C8A96B", textTransform: "uppercase", marginBottom: "1rem", display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <span style={{ width: "24px", height: "1px", background: "#C8A96B", display: "inline-block" }} />
                About
              </div>
            </Reveal>
            <Reveal delay={100}>
              <h2 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: "clamp(2.5rem,5vw,4rem)", fontWeight: 700, color: "#0F172A", lineHeight: 1.1, marginBottom: "1.5rem", letterSpacing: "-0.02em" }}>
                Kartik<br />
                <span style={{ color: "#C8A96B", fontStyle: "italic" }}>Yadav</span>
              </h2>
            </Reveal>
            <Reveal delay={200}>
              <div style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.8rem", letterSpacing: "0.12em", color: "#334155", textTransform: "uppercase", marginBottom: "1.5rem", fontWeight: 500 }}>
                Student Entrepreneur · Future Computer Engineer · Founder
              </div>
            </Reveal>
            <Reveal delay={300}>
              <p style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "1.05rem", color: "#334155", lineHeight: 1.8, marginBottom: "1.2rem" }}>
                A globally-minded student entrepreneur from India focused on technology, startups, digital brands, and future innovation.
              </p>
              <p style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "1rem", color: "#334155", lineHeight: 1.8 }}>
                Passionate about building meaningful systems, global businesses, and future-oriented technology while preparing for international education and entrepreneurship.
              </p>
            </Reveal>
          </div>
          <div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1.5rem" }}>
              {stats.map((s, i) => (
                <Reveal key={i} delay={i * 100}>
                  <TiltCard>
                    <div style={{
                      background: "linear-gradient(135deg, #0F172A 0%, #1E293B 100%)",
                      borderRadius: "12px", padding: "2rem", textAlign: "center",
                      border: "1px solid rgba(200,169,107,0.15)",
                    }}>
                      <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: "3rem", fontWeight: 700, color: "#C8A96B" }}>
                        <AnimatedNumber target={s.num} suffix={s.suffix} />
                      </div>
                      <div style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.75rem", letterSpacing: "0.1em", color: "rgba(250,247,242,0.5)", textTransform: "uppercase", marginTop: "0.5rem" }}>
                        {s.label}
                      </div>
                    </div>
                  </TiltCard>
                </Reveal>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

// ─── Founder Story ────────────────────────────────────────────────────────────
function StorySection() {
  const paragraphs = [
    { label: "The Obsession", text: "At 12, something shifted. While most kids were playing games, Kartik was consuming startup stories, studying businesses, and asking questions no one around him was asking. The obsession wasn't manufactured — it arrived like gravity. Quiet. Inevitable. Total." },
    { label: "The Weight", text: "It didn't come from comfort. Financial struggles within the family shaped a mindset that most people spend decades trying to build. He watched sacrifice happen in real time — and decided, early, that the cycle ends with him." },
    { label: "The Isolation", text: "There's a specific kind of loneliness that comes from thinking differently. When everyone around you is optimizing for a safe job, and you're quietly sketching global systems — the silence between you grows. He sat with that silence. And kept building anyway." },
    { label: "The Beginning", text: "Content creation. Trading. Digital experiments. Not all of it worked. Some of it failed publicly. But every experiment taught a lesson that no classroom could. He wasn't trying to win early. He was trying to learn fast." },
    { label: "The Vision", text: "He doesn't just want to leave India. He wants to earn the right to return to it differently — not as someone who escaped, but as someone who came back with the world in his hands. Germany. Then the world. Then whatever comes after." },
    { label: "The Long Game", text: "At 16, he's not claiming to have arrived. He's documenting the beginning. The real journey — NeoOS, global companies, Kardashev-level ambition — that story is still being written. This website is chapter one." },
  ];

  return (
    <section id="story" style={{ background: "#0F172A", padding: "8rem 2rem", position: "relative", overflow: "hidden" }}>
      <div style={{ position: "absolute", inset: 0, background: "radial-gradient(ellipse at 50% 50%, rgba(200,169,107,0.04) 0%, transparent 60%)", pointerEvents: "none" }} />
      <div style={{ maxWidth: "900px", margin: "0 auto" }}>
        <Reveal>
          <div style={{ textAlign: "center", marginBottom: "5rem" }}>
            <div style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.7rem", letterSpacing: "0.25em", color: "#C8A96B", textTransform: "uppercase", marginBottom: "1rem" }}>Founder Story</div>
            <h2 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: "clamp(2.5rem,5vw,4rem)", fontWeight: 700, color: "#FAF7F2", lineHeight: 1.1, letterSpacing: "-0.02em" }}>
              A Story Still<br /><span style={{ color: "#C8A96B", fontStyle: "italic" }}>Being Written.</span>
            </h2>
          </div>
        </Reveal>

        {paragraphs.map((p, i) => (
          <Reveal key={i} delay={i * 80}>
            <div style={{
              marginBottom: "3rem", padding: "2.5rem",
              borderLeft: "2px solid rgba(200,169,107,0.2)",
              paddingLeft: "2.5rem",
              position: "relative",
            }}>
              <div style={{ position: "absolute", left: "-5px", top: "2.5rem", width: "8px", height: "8px", borderRadius: "50%", background: "#C8A96B" }} />
              <div style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.65rem", letterSpacing: "0.2em", color: "#C8A96B", textTransform: "uppercase", marginBottom: "0.75rem" }}>
                {String(i + 1).padStart(2, "0")} — {p.label}
              </div>
              <p style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: "clamp(1.1rem,2.2vw,1.35rem)", color: "rgba(250,247,242,0.8)", lineHeight: 1.8, fontWeight: 400 }}>
                {p.text}
              </p>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

// ─── Projects Section ─────────────────────────────────────────────────────────
const projects = [
  {
    name: "NeoOS",
    tag: "Future Technology",
    desc: "A futuristic technology ecosystem and aerospace-oriented vision focused on AI systems, advanced hardware, future computing, and humanity's long-term technological evolution.",
    status: "Concept Phase",
    color: "#C8A96B",
    icon: "◈",
    accent: "rgba(200,169,107,0.08)",
  },
  {
    name: "Vedra",
    tag: "Consumer Brand",
    desc: "A modern premium herbal and wellness brand focused on creating aesthetic, trustworthy, and globally scalable consumer products.",
    status: "Active",
    color: "#7BA68A",
    icon: "◉",
    accent: "rgba(123,166,138,0.08)",
  },
  {
    name: "AeroSet",
    tag: "Ecommerce",
    desc: "A modern ecommerce and branding experiment inspired by premium travel and lifestyle products.",
    status: "Experiment",
    color: "#8BA8C8",
    icon: "◎",
    accent: "rgba(139,168,200,0.08)",
  },
  {
    name: "Veltrix",
    tag: "Digital Commerce",
    desc: "A creator-powered affiliate ecommerce system designed around modern branding, social media marketing, and scalable digital commerce.",
    status: "Building",
    color: "#C88B8B",
    icon: "◆",
    accent: "rgba(200,139,139,0.08)",
  },
];

function ProjectsSection() {
  return (
    <section id="projects" style={{ background: "#FAF7F2", padding: "8rem 2rem", position: "relative" }}>
      <div style={{ maxWidth: "1100px", margin: "0 auto" }}>
        <Reveal>
          <div style={{ marginBottom: "4rem" }}>
            <div style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.7rem", letterSpacing: "0.25em", color: "#C8A96B", textTransform: "uppercase", marginBottom: "1rem", display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <span style={{ width: "24px", height: "1px", background: "#C8A96B", display: "inline-block" }} />Projects
            </div>
            <h2 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: "clamp(2.5rem,5vw,4rem)", fontWeight: 700, color: "#0F172A", lineHeight: 1.1, letterSpacing: "-0.02em" }}>
              What I'm<br /><span style={{ color: "#C8A96B", fontStyle: "italic" }}>Building.</span>
            </h2>
          </div>
        </Reveal>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "1.5rem" }}>
          {projects.map((p, i) => (
            <Reveal key={i} delay={i * 100}>
              <TiltCard>
                <div style={{
                  background: "#0F172A", borderRadius: "16px",
                  padding: "2.5rem", height: "100%", cursor: "pointer",
                  border: "1px solid rgba(200,169,107,0.1)",
                  position: "relative", overflow: "hidden",
                  transition: "border-color 0.3s ease",
                }}>
                  <div style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, background: p.accent, pointerEvents: "none" }} />
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "1.5rem" }}>
                    <span style={{ fontSize: "2rem", color: p.color }}>{p.icon}</span>
                    <span style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.65rem", letterSpacing: "0.15em", color: p.color, textTransform: "uppercase", padding: "0.25rem 0.75rem", borderRadius: "100px", border: `1px solid ${p.color}40` }}>
                      {p.status}
                    </span>
                  </div>
                  <div style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.65rem", letterSpacing: "0.15em", color: "rgba(250,247,242,0.4)", textTransform: "uppercase", marginBottom: "0.5rem" }}>{p.tag}</div>
                  <h3 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: "2rem", fontWeight: 700, color: "#FAF7F2", marginBottom: "1rem" }}>{p.name}</h3>
                  <p style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.9rem", color: "rgba(250,247,242,0.55)", lineHeight: 1.7 }}>{p.desc}</p>
                </div>
              </TiltCard>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

// ─── Co-Founder ───────────────────────────────────────────────────────────────
function CoFounderSection() {
  return (
    <section id="team" style={{ background: "#0F172A", padding: "8rem 2rem", position: "relative", overflow: "hidden" }}>
      <div style={{ position: "absolute", inset: 0, background: "radial-gradient(ellipse at 30% 50%, rgba(51,65,85,0.3) 0%, transparent 60%)", pointerEvents: "none" }} />
      <div style={{ maxWidth: "900px", margin: "0 auto" }}>
        <Reveal>
          <div style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.7rem", letterSpacing: "0.25em", color: "#C8A96B", textTransform: "uppercase", marginBottom: "1rem", display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <span style={{ width: "24px", height: "1px", background: "#C8A96B", display: "inline-block" }} />Co-Founder
          </div>
        </Reveal>
        <Reveal delay={100}>
          <h2 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: "clamp(2.5rem,5vw,4rem)", fontWeight: 700, color: "#FAF7F2", lineHeight: 1.1, marginBottom: "4rem", letterSpacing: "-0.02em" }}>
            Built Together.<br /><span style={{ color: "#C8A96B", fontStyle: "italic" }}>Always.</span>
          </h2>
        </Reveal>

        <Reveal delay={200}>
          <TiltCard>
            <div style={{
              background: "linear-gradient(135deg, rgba(255,255,255,0.04), rgba(255,255,255,0.01))",
              backdropFilter: "blur(20px)",
              borderRadius: "20px", padding: "3rem",
              border: "1px solid rgba(200,169,107,0.15)",
              display: "grid", gridTemplateColumns: "auto 1fr", gap: "3rem", alignItems: "center"
            }} className="grid-single">
              <div style={{ textAlign: "center" }}>
                <div style={{
                  width: "120px", height: "120px", borderRadius: "50%",
                  background: "linear-gradient(135deg, #1E293B, #334155)",
                  border: "2px solid rgba(200,169,107,0.3)",
                  display: "flex", alignItems: "center", justifyContent: "center",
                  fontFamily: "'Cormorant Garamond', serif", fontSize: "3rem", color: "#C8A96B", fontWeight: 700,
                  boxShadow: "0 0 40px rgba(200,169,107,0.1)",
                }}>
                  B
                </div>
                <div style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.65rem", letterSpacing: "0.15em", color: "#C8A96B", textTransform: "uppercase", marginTop: "1rem" }}>Co-Founder</div>
              </div>
              <div>
                <h3 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: "2.5rem", fontWeight: 700, color: "#FAF7F2", marginBottom: "0.5rem" }}>Bhavya</h3>
                <div style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.75rem", letterSpacing: "0.12em", color: "rgba(250,247,242,0.4)", textTransform: "uppercase", marginBottom: "1.5rem" }}>
                  5+ Years · Partner in Everything
                </div>
                <p style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "1rem", color: "rgba(250,247,242,0.65)", lineHeight: 1.8, marginBottom: "1.2rem" }}>
                  Bhavya is Kartik's closest friend and long-term co-builder. They have been friends for over 5 years and are building every major project together — NeoOS, Vedra, and ventures yet to be named.
                </p>
                <p style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.95rem", color: "rgba(250,247,242,0.5)", lineHeight: 1.8 }}>
                  The partnership is built on ambition, trust, loyalty, and a shared vision for creating globally impactful systems and companies. Two minds. One direction.
                </p>
                <div style={{ marginTop: "2rem", display: "flex", gap: "1rem" }}>
                  {["NeoOS", "Vedra", "Veltrix"].map(tag => (
                    <span key={tag} style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.7rem", letterSpacing: "0.1em", color: "#C8A96B", padding: "0.25rem 0.75rem", borderRadius: "100px", border: "1px solid rgba(200,169,107,0.3)", textTransform: "uppercase" }}>
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </TiltCard>
        </Reveal>
      </div>
    </section>
  );
}

// ─── Vision Section ───────────────────────────────────────────────────────────
function VisionSection() {
  const pillars = [
    { icon: "🌐", title: "International Education", desc: "Germany and beyond — pursuing the world's best institutions and ecosystems." },
    { icon: "🚀", title: "Global Entrepreneurship", desc: "Building companies that operate beyond borders, cultures, and time zones." },
    { icon: "⚡", title: "Advanced Technology", desc: "From AI to aerospace — pushing the frontier of what's computationally possible." },
    { icon: "🏗", title: "Meaningful Systems", desc: "Not products. Systems. Platforms that create compounding value over decades." },
    { icon: "🌍", title: "Human-Scale Impact", desc: "Moving toward Kardashev-level thinking — technology that expands civilization." },
    { icon: "🔗", title: "Global Networks", desc: "Connecting with the brightest minds on every continent." },
  ];
  return (
    <section id="vision" style={{ background: "#FAF7F2", padding: "8rem 2rem", position: "relative" }}>
      <div style={{ maxWidth: "1100px", margin: "0 auto" }}>
        <Reveal>
          <div style={{ textAlign: "center", marginBottom: "5rem" }}>
            <div style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.7rem", letterSpacing: "0.25em", color: "#C8A96B", textTransform: "uppercase", marginBottom: "1rem" }}>Vision</div>
            <h2 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: "clamp(2.5rem,5vw,4rem)", fontWeight: 700, color: "#0F172A", lineHeight: 1.1, letterSpacing: "-0.02em", marginBottom: "1.5rem" }}>
              Thinking Beyond<br /><span style={{ color: "#C8A96B", fontStyle: "italic" }}>Borders.</span>
            </h2>
            <p style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "1.05rem", color: "#334155", maxWidth: "600px", margin: "0 auto", lineHeight: 1.8 }}>
              The next generation of builders will not be limited by geography. Technology, the internet, and global access to information have made it possible for young founders to learn globally, build globally, and create impact beyond traditional limitations.
            </p>
          </div>
        </Reveal>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "1.5rem" }}>
          {pillars.map((p, i) => (
            <Reveal key={i} delay={i * 80}>
              <div style={{
                background: "#0F172A", borderRadius: "12px", padding: "2rem",
                border: "1px solid rgba(200,169,107,0.1)",
                transition: "transform 0.3s ease, border-color 0.3s ease",
                cursor: "default",
              }}
                onMouseEnter={e => { e.currentTarget.style.borderColor = "rgba(200,169,107,0.3)"; e.currentTarget.style.transform = "translateY(-4px)"; }}
                onMouseLeave={e => { e.currentTarget.style.borderColor = "rgba(200,169,107,0.1)"; e.currentTarget.style.transform = "translateY(0)"; }}>
                <div style={{ fontSize: "1.8rem", marginBottom: "1rem" }}>{p.icon}</div>
                <h3 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: "1.4rem", fontWeight: 600, color: "#FAF7F2", marginBottom: "0.75rem" }}>{p.title}</h3>
                <p style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.9rem", color: "rgba(250,247,242,0.5)", lineHeight: 1.7 }}>{p.desc}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

// ─── Timeline Section ─────────────────────────────────────────────────────────
function TimelineSection() {
  const events = [
    { year: "Age 12", title: "The Obsession Begins", desc: "Discovered startups, business, and the idea that ordinary people could build extraordinary things. The world shifted.", side: "left" },
    { year: "2022", title: "Content & Early Experiments", desc: "First content creation attempts. Trading experiments. Learning how digital systems work from the inside.", side: "right" },
    { year: "2023", title: "Trading & Learning Phase", desc: "Deep dive into financial markets, branding, and digital commerce. Building the mental models for business.", side: "left" },
    { year: "2024", title: "Digital Projects Launch", desc: "Vedra, AeroSet, and Veltrix take shape. Real projects with real stakes. Learning accelerates.", side: "right" },
    { year: "2025", title: "Germany Preparation", desc: "German language learning begins. International applications researched. The global move is becoming concrete.", side: "left" },
    { year: "Now", title: "Portfolio & Ecosystem", desc: "Building personal brand, expanding the startup ecosystem, creating opportunities for a global future.", side: "right" },
    { year: "Future", title: "NeoOS & Beyond", desc: "The long-term vision — aerospace, AI, advanced systems. Building toward humanity's next chapter.", side: "left" },
  ];

  return (
    <section id="journey" style={{ background: "#0F172A", padding: "8rem 2rem", position: "relative", overflow: "hidden" }}>
      <div style={{ maxWidth: "900px", margin: "0 auto" }}>
        <Reveal>
          <div style={{ textAlign: "center", marginBottom: "5rem" }}>
            <div style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.7rem", letterSpacing: "0.25em", color: "#C8A96B", textTransform: "uppercase", marginBottom: "1rem" }}>Journey</div>
            <h2 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: "clamp(2.5rem,5vw,4rem)", fontWeight: 700, color: "#FAF7F2", lineHeight: 1.1, letterSpacing: "-0.02em" }}>
              The Road<br /><span style={{ color: "#C8A96B", fontStyle: "italic" }}>So Far.</span>
            </h2>
          </div>
        </Reveal>

        <div style={{ position: "relative" }}>
          {/* Center line */}
          <div style={{ position: "absolute", left: "50%", top: 0, bottom: 0, width: "1px", background: "linear-gradient(to bottom, transparent, rgba(200,169,107,0.4) 10%, rgba(200,169,107,0.4) 90%, transparent)", transform: "translateX(-50%)" }} className="hide-mobile" />

          {events.map((e, i) => (
            <Reveal key={i} delay={i * 100} direction={e.side === "left" ? "left" : "right"}>
              <div style={{
                display: "flex",
                justifyContent: e.side === "left" ? "flex-end" : "flex-start",
                marginBottom: "2.5rem",
                paddingLeft: e.side === "right" ? "calc(50% + 2rem)" : "0",
                paddingRight: e.side === "left" ? "calc(50% + 2rem)" : "0",
              }} className="timeline-item">
                <div style={{
                  background: "linear-gradient(135deg, rgba(255,255,255,0.04), rgba(255,255,255,0.01))",
                  backdropFilter: "blur(10px)",
                  borderRadius: "12px", padding: "1.5rem 2rem",
                  border: "1px solid rgba(200,169,107,0.15)",
                  maxWidth: "380px", width: "100%",
                  position: "relative",
                }}>
                  <div style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.65rem", letterSpacing: "0.2em", color: "#C8A96B", textTransform: "uppercase", marginBottom: "0.5rem" }}>{e.year}</div>
                  <h3 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: "1.4rem", fontWeight: 600, color: "#FAF7F2", marginBottom: "0.5rem" }}>{e.title}</h3>
                  <p style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.85rem", color: "rgba(250,247,242,0.5)", lineHeight: 1.7 }}>{e.desc}</p>
                  {/* Dot */}
                  <div style={{ position: "absolute", top: "50%", [e.side === "left" ? "right" : "left"]: "-2.5rem", transform: "translateY(-50%)", width: "10px", height: "10px", borderRadius: "50%", background: "#C8A96B", boxShadow: "0 0 12px rgba(200,169,107,0.5)" }} className="hide-mobile" />
                </div>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

// ─── Skills Section ───────────────────────────────────────────────────────────
function SkillsSection() {
  const skills = [
    { name: "Entrepreneurship", level: 82 },
    { name: "Branding", level: 78 },
    { name: "Startup Thinking", level: 85 },
    { name: "Content Creation", level: 75 },
    { name: "Ecommerce", level: 70 },
    { name: "Creative Direction", level: 80 },
    { name: "Global Strategy", level: 72 },
    { name: "Technology Vision", level: 88 },
    { name: "Social Media", level: 73 },
    { name: "Leadership", level: 76 },
    { name: "Trading", level: 65 },
    { name: "UI/UX Direction", level: 71 },
  ];

  return (
    <section id="skills" style={{ background: "#FAF7F2", padding: "8rem 2rem" }}>
      <div style={{ maxWidth: "1100px", margin: "0 auto" }}>
        <Reveal>
          <div style={{ marginBottom: "4rem" }}>
            <div style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.7rem", letterSpacing: "0.25em", color: "#C8A96B", textTransform: "uppercase", marginBottom: "1rem", display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <span style={{ width: "24px", height: "1px", background: "#C8A96B", display: "inline-block" }} />Skills
            </div>
            <h2 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: "clamp(2.5rem,5vw,4rem)", fontWeight: 700, color: "#0F172A", lineHeight: 1.1, letterSpacing: "-0.02em" }}>
              The Toolkit<br /><span style={{ color: "#C8A96B", fontStyle: "italic" }}>So Far.</span>
            </h2>
          </div>
        </Reveal>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "2rem" }}>
          {skills.map((s, i) => (
            <SkillBar key={i} skill={s} delay={i * 60} />
          ))}
        </div>
      </div>
    </section>
  );
}

function SkillBar({ skill, delay }) {
  const [ref, inView] = useInView();
  return (
    <Reveal delay={delay}>
      <div ref={ref} style={{ marginBottom: "0.5rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.6rem" }}>
          <span style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.85rem", fontWeight: 500, color: "#0F172A" }}>{skill.name}</span>
          <span style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.75rem", color: "#C8A96B" }}>{skill.level}%</span>
        </div>
        <div style={{ height: "3px", background: "rgba(15,23,42,0.1)", borderRadius: "100px", overflow: "hidden" }}>
          <div style={{
            height: "100%", borderRadius: "100px",
            background: "linear-gradient(90deg, #C8A96B, #E8D5A3)",
            width: inView ? `${skill.level}%` : "0%",
            transition: `width 1.2s cubic-bezier(0.23,1,0.32,1) ${delay * 0.3}ms`,
            boxShadow: "0 0 8px rgba(200,169,107,0.4)",
          }} />
        </div>
      </div>
    </Reveal>
  );
}

// ─── Currently Building ───────────────────────────────────────────────────────
function CurrentlySection() {
  const items = [
    { icon: "▸", text: "Personal brand development & global positioning", active: true },
    { icon: "▸", text: "Ecommerce experiments with Veltrix and AeroSet", active: true },
    { icon: "▸", text: "NeoOS — long-term technology ecosystem concept", active: true },
    { icon: "▸", text: "German language learning (A2 → B1 target)", active: true },
    { icon: "▸", text: "Internship research and international applications", active: false },
    { icon: "▸", text: "Global networking and founder community building", active: false },
    { icon: "▸", text: "Future-tech research: AI, aerospace, computation", active: false },
    { icon: "▸", text: "Portfolio documentation and professional positioning", active: false },
  ];
  return (
    <section id="building" style={{ background: "#0F172A", padding: "8rem 2rem" }}>
      <div style={{ maxWidth: "1100px", margin: "0 auto" }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "5rem", alignItems: "center" }} className="grid-single">
          <div>
            <Reveal>
              <div style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.7rem", letterSpacing: "0.25em", color: "#C8A96B", textTransform: "uppercase", marginBottom: "1rem", display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: "#4ADE80", display: "inline-block", animation: "pulse 2s infinite" }} />
                Currently Active
              </div>
            </Reveal>
            <Reveal delay={100}>
              <h2 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: "clamp(2.5rem,5vw,4rem)", fontWeight: 700, color: "#FAF7F2", lineHeight: 1.1, letterSpacing: "-0.02em", marginBottom: "1.5rem" }}>
                What I'm<br /><span style={{ color: "#C8A96B", fontStyle: "italic" }}>Building Now.</span>
              </h2>
            </Reveal>
            <Reveal delay={200}>
              <p style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "1rem", color: "rgba(250,247,242,0.5)", lineHeight: 1.8 }}>
                Every day is a new iteration. These are the active threads — the things being researched, built, and prepared for.
              </p>
            </Reveal>
          </div>
          <div>
            {items.map((item, i) => (
              <Reveal key={i} delay={i * 60}>
                <div style={{
                  display: "flex", alignItems: "flex-start", gap: "1rem",
                  padding: "1rem 0", borderBottom: "1px solid rgba(255,255,255,0.05)",
                  transition: "opacity 0.3s ease",
                  opacity: item.active ? 1 : 0.45,
                }}>
                  <span style={{ color: "#C8A96B", marginTop: "2px", flexShrink: 0 }}>{item.icon}</span>
                  <span style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.95rem", color: item.active ? "rgba(250,247,242,0.8)" : "rgba(250,247,242,0.4)", lineHeight: 1.6 }}>{item.text}</span>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

// ─── Global Goals ─────────────────────────────────────────────────────────────
function GlobalGoalsSection() {
  const goals = [
    { flag: "🇩🇪", country: "Germany", desc: "Pursue world-class engineering education in Germany. Build roots in Europe's most innovative ecosystem." },
    { flag: "🇺🇸", country: "United States", desc: "Expand into the world's largest startup ecosystem. Network with the best builders on the planet." },
    { flag: "🌍", country: "Global Ventures", desc: "Build companies that are stateless by design — created in one country, operating across all of them." },
    { flag: "🚀", country: "Beyond", desc: "Contribute to technologies that will define the next century of human civilization." },
  ];
  return (
    <section id="global" style={{ background: "#FAF7F2", padding: "8rem 2rem" }}>
      <div style={{ maxWidth: "1100px", margin: "0 auto" }}>
        <Reveal>
          <div style={{ textAlign: "center", marginBottom: "5rem" }}>
            <div style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.7rem", letterSpacing: "0.25em", color: "#C8A96B", textTransform: "uppercase", marginBottom: "1rem" }}>Global Goals</div>
            <h2 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: "clamp(2.5rem,5vw,4rem)", fontWeight: 700, color: "#0F172A", lineHeight: 1.1, letterSpacing: "-0.02em" }}>
              The World<br /><span style={{ color: "#C8A96B", fontStyle: "italic" }}>Is the Market.</span>
            </h2>
          </div>
        </Reveal>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))", gap: "1.5rem" }}>
          {goals.map((g, i) => (
            <Reveal key={i} delay={i * 100}>
              <TiltCard>
                <div style={{
                  background: "#0F172A", borderRadius: "16px", padding: "2.5rem",
                  border: "1px solid rgba(200,169,107,0.1)", height: "100%",
                  transition: "border-color 0.3s ease",
                }}>
                  <div style={{ fontSize: "2.5rem", marginBottom: "1.5rem" }}>{g.flag}</div>
                  <h3 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: "1.6rem", fontWeight: 600, color: "#FAF7F2", marginBottom: "1rem" }}>{g.country}</h3>
                  <p style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.9rem", color: "rgba(250,247,242,0.5)", lineHeight: 1.7 }}>{g.desc}</p>
                </div>
              </TiltCard>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

// ─── Contact Section ──────────────────────────────────────────────────────────
function ContactSection() {
  const [form, setForm] = useState({ name: "", email: "", message: "" });
  const [status, setStatus] = useState("idle"); // idle | loading | success | error

  const handleSubmit = async () => {
    if (!form.name || !form.email || !form.message) return;
    setStatus("loading");
    try {
      const res = await fetch("https://formspree.io/f/xeedrqev", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify(form),
      });
      if (res.ok) { setStatus("success"); setForm({ name: "", email: "", message: "" }); }
      else setStatus("error");
    } catch { setStatus("error"); }
    setTimeout(() => setStatus("idle"), 5000);
  };

  const inputStyle = {
    width: "100%", padding: "1rem 1.25rem",
    background: "rgba(255,255,255,0.04)",
    border: "1px solid rgba(200,169,107,0.2)",
    borderRadius: "8px", color: "#FAF7F2",
    fontFamily: "'DM Sans', sans-serif", fontSize: "0.95rem",
    outline: "none", boxSizing: "border-box",
    transition: "border-color 0.3s ease",
  };

  return (
    <section id="contact" style={{ background: "#0F172A", padding: "8rem 2rem", position: "relative", overflow: "hidden" }}>
      <div style={{ position: "absolute", bottom: "0", right: "10%", width: "400px", height: "400px",
        background: "radial-gradient(circle, rgba(200,169,107,0.06) 0%, transparent 70%)",
        borderRadius: "50%", pointerEvents: "none" }} />
      <div style={{ maxWidth: "700px", margin: "0 auto" }}>
        <Reveal>
          <div style={{ textAlign: "center", marginBottom: "4rem" }}>
            <div style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.7rem", letterSpacing: "0.25em", color: "#C8A96B", textTransform: "uppercase", marginBottom: "1rem" }}>Contact</div>
            <h2 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: "clamp(2.5rem,5vw,4rem)", fontWeight: 700, color: "#FAF7F2", lineHeight: 1.1, letterSpacing: "-0.02em", marginBottom: "1.5rem" }}>
              Let's Build<br /><span style={{ color: "#C8A96B", fontStyle: "italic" }}>Something.</span>
            </h2>
            <p style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "1rem", color: "rgba(250,247,242,0.5)", lineHeight: 1.8 }}>
              Open to conversations about technology, startups, international opportunities, and long-term collaborations.
            </p>
          </div>
        </Reveal>

        <Reveal delay={200}>
          <TiltCard>
            <div style={{
              background: "linear-gradient(135deg, rgba(255,255,255,0.04), rgba(255,255,255,0.01))",
              backdropFilter: "blur(20px)", borderRadius: "20px", padding: "3rem",
              border: "1px solid rgba(200,169,107,0.15)",
            }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1.25rem", marginBottom: "1.25rem" }}>
                <input
                  placeholder="Your Name"
                  value={form.name}
                  onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                  style={inputStyle}
                  onFocus={e => e.target.style.borderColor = "rgba(200,169,107,0.5)"}
                  onBlur={e => e.target.style.borderColor = "rgba(200,169,107,0.2)"}
                />
                <input
                  placeholder="Your Email"
                  type="email"
                  value={form.email}
                  onChange={e => setForm(f => ({ ...f, email: e.target.value }))}
                  style={inputStyle}
                  onFocus={e => e.target.style.borderColor = "rgba(200,169,107,0.5)"}
                  onBlur={e => e.target.style.borderColor = "rgba(200,169,107,0.2)"}
                />
              </div>
              <textarea
                placeholder="Your message..."
                rows={5}
                value={form.message}
                onChange={e => setForm(f => ({ ...f, message: e.target.value }))}
                style={{ ...inputStyle, resize: "vertical", marginBottom: "1.5rem", display: "block" }}
                onFocus={e => e.target.style.borderColor = "rgba(200,169,107,0.5)"}
                onBlur={e => e.target.style.borderColor = "rgba(200,169,107,0.2)"}
              />

              {status === "success" && (
                <div style={{ textAlign: "center", color: "#4ADE80", fontFamily: "'DM Sans', sans-serif", marginBottom: "1rem", padding: "0.75rem", background: "rgba(74,222,128,0.1)", borderRadius: "8px" }}>
                  ✓ Message sent. I'll be in touch.
                </div>
              )}
              {status === "error" && (
                <div style={{ textAlign: "center", color: "#F87171", fontFamily: "'DM Sans', sans-serif", marginBottom: "1rem", padding: "0.75rem", background: "rgba(248,113,113,0.1)", borderRadius: "8px" }}>
                  Something went wrong. Try again or email directly.
                </div>
              )}

              <MagneticBtn
                onClick={handleSubmit}
                style={{
                  width: "100%", padding: "1rem",
                  background: status === "loading" ? "rgba(200,169,107,0.5)" : "linear-gradient(135deg, #C8A96B, #E8D5A3)",
                  border: "none", borderRadius: "8px", cursor: status === "loading" ? "wait" : "pointer",
                  color: "#0F172A", fontFamily: "'DM Sans', sans-serif", fontSize: "0.85rem",
                  fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase",
                  display: "flex", alignItems: "center", justifyContent: "center", gap: "0.5rem",
                }}>
                {status === "loading" ? "Sending..." : "Send Message →"}
              </MagneticBtn>
            </div>
          </TiltCard>
        </Reveal>

        <Reveal delay={400}>
          <div style={{ marginTop: "3rem", display: "flex", justifyContent: "center", gap: "1rem" }}>
            {[
              { label: "LinkedIn", href: "#", icon: "in" },
              { label: "Instagram", href: "#", icon: "◉" },
              { label: "Email", href: "mailto:kartik@example.com", icon: "@" },
            ].map(link => (
              <a key={link.label} href={link.href}
                style={{
                  padding: "0.75rem 1.5rem", borderRadius: "8px",
                  background: "rgba(255,255,255,0.04)",
                  border: "1px solid rgba(200,169,107,0.2)",
                  color: "rgba(250,247,242,0.7)",
                  fontFamily: "'DM Sans', sans-serif", fontSize: "0.8rem",
                  letterSpacing: "0.08em", textDecoration: "none",
                  textTransform: "uppercase", display: "flex", alignItems: "center", gap: "0.5rem",
                  transition: "all 0.3s ease",
                }}
                onMouseEnter={e => { e.currentTarget.style.borderColor = "rgba(200,169,107,0.5)"; e.currentTarget.style.color = "#C8A96B"; }}
                onMouseLeave={e => { e.currentTarget.style.borderColor = "rgba(200,169,107,0.2)"; e.currentTarget.style.color = "rgba(250,247,242,0.7)"; }}>
                <span style={{ fontWeight: 700 }}>{link.icon}</span> {link.label}
              </a>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}

// ─── Footer ───────────────────────────────────────────────────────────────────
function Footer() {
  return (
    <footer style={{ background: "#080E1A", padding: "4rem 2rem", borderTop: "1px solid rgba(200,169,107,0.1)" }}>
      <div style={{ maxWidth: "1100px", margin: "0 auto", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "2rem" }}>
        <div>
          <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: "2rem", fontWeight: 700, color: "#C8A96B", letterSpacing: "0.05em", marginBottom: "0.25rem" }}>Kartik Yadav</div>
          <div style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.75rem", letterSpacing: "0.15em", color: "rgba(250,247,242,0.3)", textTransform: "uppercase" }}>Student Entrepreneur · India</div>
        </div>
        <div style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.75rem", color: "rgba(250,247,242,0.2)", letterSpacing: "0.05em", textAlign: "center" }}>
          © 2025 Kartik Yadav — All Rights Reserved<br />
          <span style={{ color: "rgba(200,169,107,0.4)", fontSize: "0.65rem", letterSpacing: "0.1em" }}>BUILDING THE LONG GAME</span>
        </div>
        <div style={{ display: "flex", gap: "1.5rem" }}>
          {["About","Projects","Vision","Contact"].map(link => (
            <button key={link} onClick={() => document.getElementById(link.toLowerCase())?.scrollIntoView({ behavior: "smooth" })}
              style={{ background: "none", border: "none", cursor: "pointer", color: "rgba(250,247,242,0.3)", fontFamily: "'DM Sans', sans-serif", fontSize: "0.75rem", letterSpacing: "0.1em", textTransform: "uppercase", transition: "color 0.3s ease" }}
              onMouseEnter={e => e.currentTarget.style.color = "#C8A96B"}
              onMouseLeave={e => e.currentTarget.style.color = "rgba(250,247,242,0.3)"}>
              {link}
            </button>
          ))}
        </div>
      </div>
    </footer>
  );
}

// ─── Loading Screen ───────────────────────────────────────────────────────────
function LoadingScreen({ onDone }) {
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    const steps = [0, 15, 35, 55, 75, 90, 100];
    let i = 0;
    const advance = () => {
      if (i < steps.length) { setProgress(steps[i]); i++; setTimeout(advance, 180); }
      else setTimeout(onDone, 400);
    };
    setTimeout(advance, 200);
  }, []);
  return (
    <div style={{
      position: "fixed", inset: 0, background: "#0F172A", zIndex: 9999,
      display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
      transition: progress === 100 ? "opacity 0.6s ease 0.3s" : "none",
      opacity: progress === 100 ? 0 : 1,
    }}>
      <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: "1.5rem", color: "#C8A96B", fontWeight: 600, letterSpacing: "0.2em", marginBottom: "3rem", textTransform: "uppercase" }}>
        Kartik Yadav
      </div>
      <div style={{ width: "200px", height: "1px", background: "rgba(200,169,107,0.2)", borderRadius: "100px", overflow: "hidden", marginBottom: "1rem" }}>
        <div style={{ height: "100%", width: `${progress}%`, background: "linear-gradient(90deg,#C8A96B,#E8D5A3)", transition: "width 0.3s ease", boxShadow: "0 0 8px #C8A96B" }} />
      </div>
      <div style={{ fontFamily: "'DM Sans', sans-serif", fontSize: "0.65rem", letterSpacing: "0.25em", color: "rgba(200,169,107,0.4)", textTransform: "uppercase" }}>
        {progress < 100 ? "Loading..." : "Ready"}
      </div>
    </div>
  );
}

// ─── Main App ─────────────────────────────────────────────────────────────────
export default function App() {
  const [loaded, setLoaded] = useState(false);
  const [activeSection, setActiveSection] = useState("hero");

  useEffect(() => {
    const sections = ["hero","about","story","projects","team","journey","skills","building","global","vision","contact"];
    const obs = new IntersectionObserver(entries => {
      entries.forEach(entry => { if (entry.isIntersecting) setActiveSection(entry.target.id); });
    }, { threshold: 0.3 });
    sections.forEach(id => { const el = document.getElementById(id); if (el) obs.observe(el); });
    return () => obs.disconnect();
  }, [loaded]);

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,600;0,700;1,400;1,600;1,700&family=DM+Sans:wght@300;400;500;600&display=swap');
        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
        html { scroll-behavior: smooth; }
        body { background: #0F172A; color: #FAF7F2; -webkit-font-smoothing: antialiased; }
        ::-webkit-scrollbar { width: 4px; }
        ::-webkit-scrollbar-track { background: #0F172A; }
        ::-webkit-scrollbar-thumb { background: rgba(200,169,107,0.4); border-radius: 100px; }
        @keyframes float1 { 0%,100%{transform:translateY(0) scale(1)} 50%{transform:translateY(-30px) scale(1.05)} }
        @keyframes float2 { 0%,100%{transform:translateY(0)} 50%{transform:translateY(20px)} }
        @keyframes blink { 0%,100%{opacity:1} 50%{opacity:0} }
        @keyframes scrollPulse { 0%,100%{opacity:0.4} 50%{opacity:1} }
        @keyframes pulse { 0%,100%{box-shadow:0 0 0 0 rgba(74,222,128,0.4)} 50%{box-shadow:0 0 0 6px transparent} }
        @media (max-width: 768px) {
          .hide-mobile { display: none !important; }
          .show-mobile { display: block !important; }
          .grid-single { grid-template-columns: 1fr !important; gap: 2.5rem !important; }
          .timeline-item { padding-left: 1.5rem !important; padding-right: 0 !important; justify-content: flex-start !important; }
        }
        @media (min-width: 769px) {
          .show-mobile { display: none !important; }
          .hide-mobile { display: flex !important; }
        }
        input::placeholder, textarea::placeholder { color: rgba(250,247,242,0.25); }
      `}</style>

      {!loaded && <LoadingScreen onDone={() => setLoaded(true)} />}
      {loaded && (
        <div>
          <ScrollBar />
          <Navbar activeSection={activeSection} />
          <HeroSection />
          <AboutSection />
          <StorySection />
          <ProjectsSection />
          <CoFounderSection />
          <TimelineSection />
          <SkillsSection />
          <CurrentlySection />
          <GlobalGoalsSection />
          <VisionSection />
          <ContactSection />
          <Footer />
        </div>
      )}
    </>
  );
}
