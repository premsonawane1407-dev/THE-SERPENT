/**
 * STAGE 6 interface: there is almost none, on purpose. Only (1) the line of text of the current chapter, (2) a hairline with six
 * marks, one per stage, placed where the stage starts in film time (so the progress line passes through them as it plays); it is
 * faint at rest, wakes when the pointer moves, stays awake while it is hovered, and a click on a mark jumps straight to that stage,
 * and (3) a quiet "begin again" at the very end.
 * chapters: [{ name, t }], duration: the film's length in the same seconds as t.
 */
export function createFilm({ chapters, duration = 0, onSeekChapter, onRestart }) {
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
    #film .rail { position: absolute; left: 50%; bottom: 3.2vh; width: min(520px, 62vw); height: 32px; transform: translateX(-50%); opacity: .3; transition: opacity .9s ease; pointer-events: auto; }
    #film .rail.on { opacity: 1; transition-duration: .25s; }
    #film .rail .bar { position: absolute; left: 0; right: 0; top: 22px; height: 1px; background: rgba(216,227,212,.26); }
    #film .rail .fill { position: absolute; left: 0; top: 22px; height: 1px; background: rgba(216,227,212,.8); width: 0; }
    #film .rail .mark { position: absolute; top: 9px; width: 30px; height: 28px; margin-left: -15px; cursor: pointer; outline: none; -webkit-tap-highlight-color: transparent; }
    #film .rail .mark::after { content: ""; position: absolute; left: 12px; top: 10px; width: 5px; height: 5px; border-radius: 50%; background: rgba(216,227,212,.6); transition: transform .3s, background .3s; }
    #film .rail .mark.done::after { background: rgba(238,246,234,.9); }
    #film .rail .mark::before { content: ""; position: absolute; left: 7px; top: 5px; width: 14px; height: 14px; border-radius: 50%; border: 1px solid rgba(238,246,234,0); transition: border-color .3s, transform .3s; }
    #film .rail .mark:hover::after, #film .rail .mark:focus-visible::after { background: #fff; transform: scale(1.5); }
    #film .rail .mark.cur::after { background: #eef6ea; transform: scale(1.3); }
    #film .rail .mark.cur::before, #film .rail .mark:hover::before, #film .rail .mark:focus-visible::before { border-color: rgba(238,246,234,.55); }
    #film .rail .mark:active::before { transform: scale(.82); }
    #film .rail .name { position: absolute; left: 0; right: 0; top: 0; text-align: center; font-size: 10px; letter-spacing: .5em; text-indent: .5em; color: rgba(216,227,212,.7); text-shadow: 0 0 8px #000; white-space: nowrap; }
    #film .keys { position: absolute; left: 0; right: 0; bottom: calc(3.2vh + 44px); text-align: center; text-indent: .32em; font-size: 10px; letter-spacing: .32em; color: rgba(216,227,212,.38); opacity: 0; transition: opacity .9s ease; text-shadow: 0 0 8px #000; }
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
  let cur = 0;
  const paintChapter = (i) => {
    cur = i;
    marks.forEach((m, k) => {
      m.classList.toggle('cur', k === i);
      m.classList.toggle('done', k < i);
    });
    nameEl.textContent = chapters[i].name;
  };
  const marks = chapters.map((c, i) => {
    const m = document.createElement('div');
    m.className = 'mark';
    m.dataset.i = i;
    m.setAttribute('role', 'button');
    m.setAttribute('tabindex', '0');
    m.setAttribute('aria-label', `Jump to ${c.name}`);
    const go = () => {
      paintChapter(i); // answer at once: the film only reports the new chapter after the cut
      onSeekChapter(i);
    };
    m.addEventListener('click', go);
    m.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return; // Space and the arrows stay the film's own keys
      e.preventDefault();
      e.stopPropagation();
      go();
    });
    m.addEventListener('pointerenter', () => (nameEl.textContent = c.name));
    m.addEventListener('pointerleave', () => (nameEl.textContent = chapters[cur].name));
    rail.appendChild(m);
    return m;
  });
  const keys = document.createElement('div');
  keys.className = 'keys';
  keys.textContent = 'SCROLL  ·  SPACE PAUSES  ·  \u2190 \u2192 CHAPTERS  ·  CLICK A MARK TO JUMP';
  const again = document.createElement('div');
  again.className = 'again';
  again.textContent = 'BEGIN AGAIN';
  again.addEventListener('click', () => onRestart());
  root.append(line, rail, keys, again);
  document.body.appendChild(root);

  let lastText = '';
  let lastA = -1;
  let wakeTimer = null;
  let hovered = false;
  const hide = () => {
    if (hovered) return show(); // never fade out from under the pointer
    rail.classList.remove('on');
    keys.classList.remove('on');
  };
  function show() {
    rail.classList.add('on');
    keys.classList.add('on');
    clearTimeout(wakeTimer);
    wakeTimer = setTimeout(hide, hovered ? 6000 : 3200);
  }
  rail.addEventListener('pointerenter', () => {
    hovered = true;
    show();
  });
  rail.addEventListener('pointerleave', () => {
    hovered = false;
    show();
  });
  window.addEventListener('pointermove', show);
  window.addEventListener('wheel', show, { passive: true });
  window.addEventListener('keydown', show);
  window.addEventListener('touchstart', show, { passive: true });
  // each mark sits where its stage begins in film time, so the progress line reaches it exactly when the stage starts
  const at = (c, i) => (duration > 0 && c.t != null ? c.t / duration : i / Math.max(1, chapters.length - 1));
  marks.forEach((m, i) => (m.style.left = `${(at(chapters[i], i) * 100).toFixed(3)}%`));
  paintChapter(0);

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
      paintChapter(i);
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
