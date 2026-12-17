import {agentsByName} from './agents.js';
import './agent-showcase.css';

const section = document.querySelector('#agents');
const cardWindow = document.querySelector('.agent-card-window');
const bgs = section ? [...section.querySelectorAll('.project-bg')].reverse() : [];
const cards = cardWindow ? [...cardWindow.querySelectorAll('[data-agent]')].reverse() : [];

for (const card of cards) {
  const agent = agentsByName[(card.dataset.agent || '').toUpperCase()];
  if (agent) card.setAttribute('aria-description', agent.description);
}

let targetPos = 0;
let currentPos = 0;
let rafId = 0;

function getTargetPos() {
  if (!section || cards.length < 2) return 0;
  const rect = section.getBoundingClientRect();
  const scrollable = Math.max(1, section.offsetHeight - window.innerHeight);
  const progress = Math.max(0, Math.min(1, -rect.top / scrollable));
  return progress * (cards.length - 1);
}

function render(pos) {
  const maxIdx = cards.length - 1;
  const clamped = Math.max(0, Math.min(maxIdx, pos));
  const baseIdx = Math.min(maxIdx, Math.floor(clamped));
  const frac = clamped - baseIdx;
  const activeIdx = Math.round(clamped);

  cards.forEach((el, idx) => {
    const delta = idx - clamped;
    const pct = delta <= -1 ? -100 : delta >= 1 ? 100 : delta * 100;
    const isPrimary = idx === activeIdx;
    el.tabIndex = isPrimary ? 0 : -1;
    el.setAttribute('aria-hidden', String(!isPrimary));
    el.style.pointerEvents = isPrimary ? 'auto' : 'none';
    el.style.zIndex = delta >= 0 && delta < 1 ? '3' : delta > -1 && delta < 0 ? '2' : '1';
    el.style.transform = `translate3d(0, ${pct.toFixed(3)}%, 0)`;
    el.style.opacity = '1';
  });

  bgs.forEach((el, idx) => {
    let op = 0;
    if (idx === baseIdx) {
      op = baseIdx === maxIdx ? 1 : 1 - frac;
    } else if (idx === baseIdx + 1) {
      op = frac;
    }
    el.style.opacity = op.toFixed(3);
    el.style.zIndex = idx === baseIdx + 1 ? '2' : idx === baseIdx ? '1' : '0';
  });
}

function tick() {
  rafId = 0;
  targetPos = getTargetPos();
  const diff = targetPos - currentPos;
  if (Math.abs(diff) <= 0.0008) {
    currentPos = targetPos;
    render(currentPos);
    return;
  }
  currentPos += diff * 0.11;
  render(currentPos);
  rafId = window.requestAnimationFrame(tick);
}

function onScrollOrResize() {
  targetPos = getTargetPos();
  if (!rafId) {
    rafId = window.requestAnimationFrame(tick);
  }
}

if (section && cards.length) {
  currentPos = getTargetPos();
  targetPos = currentPos;
  render(currentPos);
  window.addEventListener('scroll', onScrollOrResize, {passive: true});
  window.addEventListener('resize', onScrollOrResize, {passive: true});
}
