# Mobile performance: root causes and fixes (Dec 18)

PageSpeed (mobile) reported 61, with LCP 5.1 s and CLS 0.42. Lighthouse 12,
run here against production (`/home`, signed out, simulated slow 4G),
gave **score 63, LCP 28.2 s, FCP 4.5 s**. The largest element is the first
Home hero photo.

## Root causes (LCP)
1. **The hero photo was lazy-loaded.** `<img loading="lazy">` on the page's
   largest element, so the browser waited until layout to start it (9.4 s
   load delay in the trace).
2. **The slideshow downloaded every photo at once.** `HeroSlides` mounted
   every slide and preloaded all of them (`new Image()` × 6–10), about 4 MB
   of JPEGs at 250–750 KB each, all competing with the first one on a phone
   connection. That accounts for most of the 17 s "render delay".
3. **Each slide faded in from opacity 0 over 1.4 s**, the first one too.
4. **One 927 KB JavaScript bundle.** Every page (Admin, Chats, Events…) was
   imported up front in `App.jsx`, so nothing could show until all of it had
   downloaded and run.
5. **Render-blocking Google Fonts** with six families, two of them unused
   (Archivo, Plus Jakarta Sans: `design.css` replaces them).
6. **Heavy card photos** in `public/images/communities|events|city` (up to
   570 KB for a card shown at ~400 px).
7. The start screen stayed up for at least 700 ms.

## CLS
No meaningful shift reproduced in the lab, either on production (0) or
after these changes (0.014, from the web font swapping in). The 0.42 in
PageSpeed most likely came from elements appearing above content after
their data arrived. Pages now load behind a placeholder that holds their
space (`.page-loading`), and photos in posts carry width/height and
aspect-ratio (Media.jsx). If PageSpeed still reports a high CLS, its "Avoid
large layout shifts" list will name the element.

## What changed
| Fix | Where |
|---|---|
| First hero photo eager, `fetchpriority="high"`, no fade-in; later photos join one at a time, just before their turn | `src/pages/Home.jsx` (HeroSlides, HeroPhoto), `plan-nov12.css` |
| Phone-sized hero copies (`*-m.jpg`, 1080 px, ~175 KB vs 250–750 KB) via `srcset` | `public/images/hero/*-m.jpg` |
| Visitor hero photo preloaded from the HTML | `index.html` |
| Card photos recompressed (max 900 px; 40–70% smaller) | `public/images/{communities,events,city}` |
| Pages load on demand (`React.lazy`); main bundle 927 KB → 473 KB | `src/App.jsx` |
| Fonts: 4 used families only, loaded without blocking first paint | `index.html` |
| Start screen minimum 700 → 300 ms | `LoadingScreen.jsx` |

## Result (Lighthouse 12, mobile, same settings, local production build)
| | Before (prod) | After |
|---|---|---|
| Performance | 63 | 77–81 |
| LCP | 28.2 s | 4.8–5.8 s |
| FCP | 4.5 s | 2.0 s |
| CLS | 0 | 0.014 |
| Accessibility / SEO | – | 100 / 100 |

PageSpeed's own numbers will differ: it runs from the US against Vercel.
Check it again after deploying.

## Still worth doing (not done)
- **CSS: 425 KB in 13 stylesheets** that override one another (styles →
  redesign → theme → neon → glass → … → design). They all block the first
  paint. Merging them and removing dead rules is the next big win, but it
  touches every page's look, so it needs its own careful pass.
- The members' Home map (MapLibre, 1 MB) loads after the page; it could wait
  until the hero is on screen and the browser is idle.
