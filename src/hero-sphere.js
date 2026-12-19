import './hero-sphere.css';

const CDN = 'https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/';
const FILM_URL = CDN + 'hf_20260922_195107_ed3f055a-3a13-4a71-b743-e10310454246.mp4';

function initHeroSphere() {
  const bg = document.querySelector('.section-hero-bg');
  if (!bg || bg.dataset.sphereInit === '1') return;
  bg.dataset.sphereInit = '1';

  // Ensure the original Mavelo 3D morphing hero background video plays cleanly
  const heroBgVid = bg.querySelector('.hero-background-video video');
  if (heroBgVid) {
    heroBgVid.muted = true;
    heroBgVid.defaultMuted = true;
    heroBgVid.playsInline = true;
    heroBgVid.loop = true;
    heroBgVid.addEventListener('canplay', () => heroBgVid.play().catch(() => {}), {once: true});
    heroBgVid.play().catch(() => {});
  }

  // Mount Macro-Eye Intro Film on body (no preloader, no skip button)
  const intro = document.createElement('div');
  intro.id = 'intro';
  intro.innerHTML = `<video id="film" muted playsinline preload="auto" disablepictureinpicture src="${FILM_URL}"></video><div class="veil"></div>`;
  document.body.appendChild(intro);

  const film = intro.querySelector('#film');

  // Intro Film Reveal Logic (1.6x playback, auto-reveal on end or fallback)
  let introDone = false;
  function revealHome() {
    if (introDone) return;
    introDone = true;
    intro.classList.add('veiling');
    setTimeout(() => {
      intro.classList.add('out');
      setTimeout(() => {
        if (intro.parentNode) intro.parentNode.removeChild(intro);
      }, 700);
    }, 650);
  }

  let startedPlaying = false;
  film.muted = true;
  film.defaultMuted = true;
  film.playsInline = true;
  film.addEventListener('playing', () => {
    startedPlaying = true;
  }, {once: true});
  film.addEventListener('timeupdate', () => {
    if (film.duration && film.currentTime >= film.duration - 0.55) revealHome();
  });
  film.addEventListener('ended', revealHome);
  film.addEventListener('error', revealHome);

  function startFilm() {
    if (introDone) return;
    try {
      film.muted = true;
      film.playbackRate = 1.6;
      const p = film.play();
      if (p && p.catch) {
        p.catch((err) => {
          if (err && err.name === 'AbortError') return;
          revealHome();
        });
      }
    } catch (_) {
      revealHome();
    }
  }
  if (film.readyState >= 2) {
    startFilm();
  } else {
    film.addEventListener('canplay', startFilm, {once: true});
    startFilm();
  }
  setTimeout(() => {
    if (!startedPlaying) revealHome();
  }, 9000);

  // Interactive Audio scan song toggles (ON / OFF)
  let activeAudio = null;
  let activeCard = null;
  function stopActiveAudio() {
    if (activeAudio) {
      activeAudio.pause();
      activeAudio.currentTime = 0;
      activeAudio = null;
    }
    if (activeCard) {
      activeCard.classList.remove('is-playing');
      const btn = activeCard.querySelector('.ts-audio-toggle');
      if (btn) {
        btn.setAttribute('aria-pressed', 'false');
        const lbl = btn.querySelector('.ts-audio-label');
        if (lbl) lbl.textContent = 'OFF';
      }
      activeCard = null;
    }
  }
  document.querySelectorAll('.ts-audio-toggle').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const card = btn.closest('.ts-audio-card');
      const src = btn.dataset.audioSrc;
      if (!card || !src) return;
      if (activeCard === card) {
        stopActiveAudio();
        return;
      }
      stopActiveAudio();
      const audio = new Audio(src);
      audio.loop = true;
      audio.play().catch(() => {});
      activeAudio = audio;
      activeCard = card;
      card.classList.add('is-playing');
      btn.setAttribute('aria-pressed', 'true');
      const lbl = btn.querySelector('.ts-audio-label');
      if (lbl) lbl.textContent = 'ON';
    });
  });

  // Sync .approache 4 background images + 4 headlines + step glow index with scroll progress
  const approacheSec = document.querySelector('section.approache');
  const approacheWrap = document.querySelector('.approache-wrap');
  const approacheSlides = document.querySelectorAll('.approache-bg .ts-approache-slide');
  const approacheTexts = document.querySelectorAll('.approache-top .approache-text');
  if (approacheSec && approacheSlides.length === 4) {
    let lastIdx = -1;
    let rafPending = false;
    function syncApproacheBg() {
      rafPending = false;
      const rect = approacheSec.getBoundingClientRect();
      const total = Math.max(1, rect.height - window.innerHeight);
      const p = Math.max(0, Math.min(0.999, -rect.top / total));
      const activeIdx = Math.min(3, Math.floor(p * 4));
      if (activeIdx !== lastIdx) {
        lastIdx = activeIdx;
        if (approacheWrap) approacheWrap.setAttribute('data-step-idx', String(activeIdx));
        approacheSlides.forEach((img, i) => {
          img.classList.toggle('is-active', i === activeIdx);
        });
        approacheTexts.forEach((txt, i) => {
          txt.classList.toggle('is-active', i === activeIdx);
        });
      }
    }
    function onScrollApproache() {
      if (!rafPending) {
        rafPending = true;
        requestAnimationFrame(syncApproacheBg);
      }
    }
    window.addEventListener('scroll', onScrollApproache, {passive: true});
    syncApproacheBg();
  }

  // Service accordion: allow closing an open item on 2nd click
  const serviceSec = document.querySelector('#what-you-scan');
  if (serviceSec) {
    serviceSec.querySelectorAll('.service-right-top').forEach((header) => {
      header.addEventListener('click', (e) => {
        const card = header.parentElement;
        const body = card ? card.querySelector('.service-right-bottom') : null;
        if (!card || !body) return;
        const isCollapsed = card.classList.contains('ts-service-collapsed');
        const bodyHeight = body.getBoundingClientRect().height;
        if (isCollapsed) {
          card.classList.remove('ts-service-collapsed');
        } else if (bodyHeight > 24) {
          e.stopPropagation();
          e.preventDefault();
          card.classList.add('ts-service-collapsed');
        }
      }, true);
    });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initHeroSphere);
} else {
  initHeroSphere();
}
