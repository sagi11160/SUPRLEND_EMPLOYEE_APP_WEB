# Style Library — 12 Dribbble Design Styles (Full CSS Reference)

---

## 1. Glassmorphism
**Feel:** Futuristic, premium, layered depth
**Best for:** Dashboards, fintech, SaaS, music apps, portfolios

```css
.glass-card {
  background: rgba(255, 255, 255, 0.12);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 16px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.12);
}
```

---

## 2. Neumorphism (Soft UI)
**Feel:** Soft, tactile, modern, minimalist
**Best for:** Calculators, settings, music players, smart home

```css
.neumorph-card {
  background: #e0e5ec;
  border-radius: 20px;
  box-shadow: 8px 8px 16px #b8bec7, -8px -8px 16px #ffffff;
}
.neumorph-card.pressed {
  box-shadow: inset 4px 4px 8px #b8bec7, inset -4px -4px 8px #ffffff;
}
```

---

## 3. Dark Mode Premium
**Feel:** Elegant, sophisticated, immersive
**Best for:** Dashboards, analytics, media, dev tools, gaming

```css
:root {
  --bg-primary: #0f0f17;
  --bg-secondary: #1a1a2e;
  --bg-card: #16213e;
  --accent: #00d4ff;
  --accent-glow: 0 0 20px rgba(0, 212, 255, 0.3);
  --text-primary: #f0f0f0;
  --text-secondary: #8892b0;
}
```

---

## 4. Minimalism (Apple-Style)
**Feel:** Clean, premium, spacious, confident
**Best for:** Landing pages, product showcases, luxury brands

```css
:root {
  --bg: #fafafa;
  --text: #1d1d1f;
  --text-secondary: #86868b;
  --accent: #0071e3;
  --space-xl: 120px;
}
h1 {
  font-size: clamp(3rem, 8vw, 6rem);
  font-weight: 700;
  letter-spacing: -0.03em;
  line-height: 1.05;
}
```

---

## 5. Bento Grid
**Feel:** Modern, organized, playful, Apple-inspired
**Best for:** Feature showcases, dashboards, portfolios, about pages

```css
.bento-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  grid-auto-rows: 200px;
  gap: 16px;
}
.bento-card {
  border-radius: 20px;
  padding: 24px;
  transition: transform 0.3s ease, box-shadow 0.3s ease;
}
.bento-card:hover {
  transform: translateY(-4px);
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.12);
}
.span-2-col { grid-column: span 2; }
.span-2-row { grid-row: span 2; }
```

---

## 6. Gradient Mesh / Aurora
**Feel:** Vibrant, artistic, energetic
**Best for:** Creative agencies, music, AI products, startups

```css
.aurora-bg {
  background: linear-gradient(135deg, #667eea 0%, #764ba2 50%, #f093fb 100%);
  background-size: 400% 400%;
  animation: aurora 15s ease infinite;
}
@keyframes aurora {
  0%, 100% { background-position: 0% 50%; }
  50% { background-position: 100% 50%; }
}
```

---

## 7. Brutalist / Raw
**Feel:** Bold, rebellious, anti-design, artistic
**Best for:** Creative portfolios, agencies, art galleries

```css
:root {
  --bg: #ffffff;
  --text: #000000;
  --accent: #ff0000;
  --font-mono: 'JetBrains Mono', monospace;
  --border: 3px solid #000;
}
* { border-radius: 0 !important; }
h1 {
  font-family: var(--font-mono);
  font-size: 5rem;
  text-transform: uppercase;
  letter-spacing: -0.05em;
  line-height: 0.9;
}
```

---

## 8. 3D & Immersive
**Feel:** Modern, tech-forward, premium
**Best for:** Product showcases, gaming, tech, landing pages

```css
.card-3d {
  transform-style: preserve-3d;
  perspective: 1000px;
  transition: transform 0.5s ease;
}
.card-3d:hover {
  transform: rotateY(-5deg) rotateX(5deg) translateZ(20px);
}
.floating {
  animation: float 6s ease-in-out infinite;
}
@keyframes float {
  0%, 100% { transform: translateY(0px); }
  50% { transform: translateY(-20px); }
}
```

---

## 9. Retro / Vintage
**Feel:** Nostalgic, warm, handcrafted
**Best for:** Food brands, coffee shops, blogs, vintage stores

```css
:root {
  --bg: #faf3e8;
  --text: #2c1810;
  --accent: #c4843e;
  --accent-dark: #8b5e34;
  --cream: #f5ebe0;
}
```

---

## 10. Neon / Cyberpunk
**Feel:** Electric, futuristic, high-energy
**Best for:** Gaming, nightlife, tech, music, entertainment

```css
:root {
  --bg: #0a0a0a;
  --neon-cyan: #00fff5;
  --neon-pink: #ff00ff;
  --neon-purple: #bf00ff;
}
.neon-text {
  color: var(--neon-cyan);
  text-shadow:
    0 0 7px var(--neon-cyan),
    0 0 10px var(--neon-cyan),
    0 0 21px var(--neon-cyan),
    0 0 42px var(--neon-cyan);
}
```

---

## 11. Organic / Natural
**Feel:** Calming, eco-friendly, human
**Best for:** Wellness, health, organic food, meditation

```css
:root {
  --sage: #a8b5a0;
  --terracotta: #c4723a;
  --sand: #e8dcc8;
  --earth: #5c4a3a;
  --cream: #faf6f0;
}
.blob-shape {
  border-radius: 30% 70% 70% 30% / 30% 30% 70% 70%;
}
```

---

## 12. Editorial / Magazine
**Feel:** Sophisticated, typographic, intellectual
**Best for:** Blogs, news, publishing, luxury brands

```css
.editorial-layout {
  display: grid;
  grid-template-columns: 1fr 2fr 1fr;
  gap: 32px;
}
.drop-cap::first-letter {
  font-family: 'Playfair Display', serif;
  font-size: 4em;
  float: left;
  line-height: 0.8;
  margin-right: 8px;
  color: var(--accent);
}
```

---

## Typography Library

### Display / Headlines (Google Fonts)

| Font | Style | Best For |
|------|-------|----------|
| Space Grotesk | Modern geometric | Tech, SaaS |
| Clash Display | Bold modern | Startups, creative |
| Syne | Futuristic | Tech, innovation |
| Playfair Display | Elegant serif | Luxury, editorial |
| Outfit | Clean modern | Apps, dashboards |
| Unbounded | Rounded bold | Playful, friendly |
| Instrument Serif | Classic serif | Editorial, premium |
| DM Serif Display | Sharp serif | Branding, hero |
| Bricolage Grotesque | Characterful | Creative, unique |
| Fraunces | Quirky serif | Personality, warmth |
| JetBrains Mono | Technical mono | Dev tools, brutalist |
| Bodoni Moda | High contrast | Fashion, luxury |

### Body Text

| Font | Pairs With |
|------|-----------|
| DM Sans | Most display fonts |
| Plus Jakarta Sans | Playfair, Clash |
| General Sans | Any display font |
| Manrope | Syne, Outfit |
| Libre Franklin | Serif display fonts |

---

## Animation Patterns

### Staggered Reveal
```css
@keyframes fadeInUp {
  from { opacity: 0; transform: translateY(24px); }
  to { opacity: 1; transform: translateY(0); }
}
.reveal { animation: fadeInUp 0.6s ease forwards; opacity: 0; }
.reveal:nth-child(1) { animation-delay: 0.1s; }
.reveal:nth-child(2) { animation-delay: 0.2s; }
.reveal:nth-child(3) { animation-delay: 0.3s; }
```

### Button Hover
```css
.btn:hover {
  transform: translateY(-2px);
  box-shadow: 0 8px 24px rgba(99, 102, 241, 0.4);
}
.btn:active { transform: translateY(0); }
```

### Card Hover
```css
.card:hover {
  transform: translateY(-8px) scale(1.02);
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.15);
}
```

### Skeleton Loading
```css
@keyframes shimmer {
  0% { background-position: -200% 0; }
  100% { background-position: 200% 0; }
}
.skeleton {
  background: linear-gradient(90deg, #f0f0f0 25%, #e0e0e0 50%, #f0f0f0 75%);
  background-size: 200% 100%;
  animation: shimmer 1.5s ease-in-out infinite;
}
```

---

## Color Palette Templates

### Tech / SaaS
```
Primary: #6366f1    Accent: #06b6d4
Dark: #0f172a       Light: #f8fafc
```

### Fintech / Premium
```
Primary: #1a1a2e    Accent: #00d4ff
Success: #10b981    Error: #ef4444
```

### Health / Wellness
```
Primary: #a8b5a0    Accent: #c4723a
Warm: #e8dcc8       Light: #faf6f0
```

### Creative / Agency
```
Primary: #ff3366    Secondary: #6c5ce7
Accent: #ffd93d     Dark: #1a1a2e
```

### E-Commerce
```
Primary: #111111    Accent: #ff6b35
Warm: #fef3e2       Light: #ffffff
```
