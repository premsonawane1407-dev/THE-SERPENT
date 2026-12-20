/**
 * STAGE 6 interface: there is none, on purpose. Only (1) the line of text of the current chapter, (2) a hairline with six
 * marks that wakes when the pointer moves and fades again, and (3) a quiet "begin again" at the very end.
 */
export function createFilm({ chapters, onSeekChapter, onRestart }) {
  const root = document.createElement('div');
  root.id = 'film';
  const css = document.createElement('style');
  css.textContent = `
    #film { position: fixed; inset: 0; pointer-events: none; z-index: 10; color: #e6efe2; font-family: "Segoe UI Light", "Helvetica Neue", "Avenir Next", Inter, system-ui, sans-serif; font-weight: 300; user-select: none; }
    #film .line { position: absolute; isolation: isolate; left: 0; right: 0; bottom: 13vh; text-align: center; font-size: clamp(12px, 1.35vw, 21px); letter-spacing: .62em; text-indent: .62em; text-transform: uppercase; opacity: 0; will-change: opacity, filter;
      text-shadow: 0 0 26px rgba(0,0,0,.95), 0 0 8px rgba(0,0,0,.85), 0 0 1px rgba(0,0,0,.9); padding: 0 6vw; }
    #film .line::before { content: ""; position: absolute; left: 50%; top: 50%; width: min(1100px, 92vw); height: 7.5em; transform: translate(-50%, -50%); z-index: -1; pointer-events: none;
      background: radial-gradient(closest-side, rgba(0,0,0,.72) 0%, rgba(0,0,0,.5) 45%, rgba(0,0,0,.18) 78%, rgba(0,0,0,0) 100%); }
    #film .line:empty::before { display: none; }
    #film .line.mid { bottom: auto; top: 46vh; }
    #film .rail { position: absolute; left: 50%; bottom: 3.2vh; width: min(520px, 62vw); height: 28px; transform: translateX(-50%); opacity: 0; transition: opacity .9s ease; pointer-events: auto; }
    #film .rail.on { opacity: 1; transition-duration: .25s; }
    #film .rail .bar { position: absolute; left: 0; right: 0; top: 18px; height: 1px; background: rgba(216,227,212,.22); }
    #film .rail .fill { position: absolute; left: 0; top: 18px; height: 1px; background: rgba(216,227,212,.75); width: 0; }
    #film .rail .mark { position: absolute; top: 12px; width: 13px; height: 13px; margin-left: -6px; cursor: pointer; }
    #film .rail .mark::after { content: ""; position: absolute; left: 5px; top: 5px; width: 3px; height: 3px; border-radius: 50%; background: rgba(216,227,212,.55); transition: transform .3s, background .3s; }
    #film .rail .mark:hover::after, #film .rail .mark.cur::after { background: #eef6ea; transform: scale(1.7); }
    #film .rail .name { position: absolute; left: 0; right: 0; top: -2px; text-align: center; font-size: 10px; letter-spacing: .5em; text-indent: .5em; color: rgba(216,227,212,.7); text-shadow: 0 0 8px #000; white-space: nowrap; }
    #film .keys { position: absolute; left: 3vw; bottom: 3.2vh; font-size: 10px; letter-spacing: .32em; color: rgba(216,227,212,.38); opacity: 0; transition: opacity .9s ease; text-shadow: 0 0 8px #000; }
    #film .keys.on { opacity: 1; transition-duration: .25s; }
    #film .again { position: absolute; left: 0; right: 0; top: 58vh; text-align: center; font-size: 11px; letter-spacing: .6em; text-indent: .6em; opacity: 0; transition: opacity .35s ease; pointer-events: none; cursor: pointer; color: rgba(216,227,212,.7); text-shadow: 0 0 10px #000; }
    #film .again.on { opacity: 1; pointer-events: auto; transition: opacity 2.4s ease 1.2s; }
    #film .again:hover { color: #fff; }
    #film.quiet .rail, #film.quiet .keys { display: none; }
    @media (max-width: 720px) { #film .keys { display: none; } #film .rail { bottom: 4.2vh; width: 78vw; } #film .line { letter-spacing: .4em; text-indent: .4em; bottom: 16vh; } }
  `;
  document.head.appendChild(css);

  const line = document.createElement('div');
  line.className = 'line';
  const rail = document.createElement('div');
  rail.className = 'rail';
  rail.innerHTML = '<div class="bar"></div><div class="fill"></div><div class="name"></div>';
  const fill = rail.querySelector('.fill');
  const nameEl = rail.querySelector('.name');
  const marks = chapters.map((c, i) => {
    const m = document.createElement('div');
    m.className = 'mark';
    m.dataset.i = i;
    m.addEventListener('click', () => onSeekChapter(i));
    m.addEventListener('pointerenter', () => (nameEl.textContent = c.name));
    m.addEventListener('pointerleave', () => (nameEl.textContent = chapters[cur].name));
    rail.appendChild(m);
    return m;
  });
  const keys = document.createElement('div');
  keys.className = 'keys';
  keys.textContent = 'SCROLL  ·  SPACE PAUSES  ·  \u2190 \u2192 CHAPTERS';
  const again = document.createElement('div');
  again.className = 'again';
  again.textContent = 'BEGIN AGAIN';
  again.addEventListener('click', () => onRestart());
  root.append(line, rail, keys, again);
  document.body.appendChild(root);

  let cur = 0;
  let lastText = '';
  let lastA = -1;
  let wake = 0;
  let wakeTimer = null;
  const hide = () => {
    rail.classList.remove('on');
    keys.classList.remove('on');
  };
  const show = () => {
    rail.classList.add('on');
    keys.classList.add('on');
    clearTimeout(wakeTimer);
    wakeTimer = setTimeout(hide, 3200);
  };
  window.addEventListener('pointermove', show);
  window.addEventListener('wheel', show, { passive: true });
  window.addEventListener('keydown', show);
  window.addEventListener('touchstart', show, { passive: true });
  marks.forEach((m, i) => (m.style.left = `${(i / (chapters.length - 1)) * 100}%`));
  nameEl.textContent = chapters[0].name;

  return {
    setText(text, a, pos) {
      if (text !== lastText) {
        line.textContent = text;
        line.classList.toggle('mid', pos === 'mid');
        lastText = text;
      }
      if (Math.abs(a - lastA) > 0.004) {
        lastA = a;
        line.style.opacity = a.toFixed(3);
        line.style.filter = a < 0.995 ? `blur(${((1 - a) * 5).toFixed(2)}px)` : 'none';
      }
    },
    setChapter(i) {
      cur = i;
      marks.forEach((m, k) => m.classList.toggle('cur', k === i));
      nameEl.textContent = chapters[i].name;
    },
    setProgress(p) {
      fill.style.width = `${(p * 100).toFixed(2)}%`;
    },
    setEnded(e) {
      again.classList.toggle('on', e);
    },
    /** the epilogue owns the screen: no rail, no key hints */
    setQuiet(q) {
      root.classList.toggle('quiet', q);
    },
    show,
    root,
  };
}
