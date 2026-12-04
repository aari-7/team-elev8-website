// Shared behaviour for every content page: menu, footer year, scroll state,
// the contact form, and the Elev8 Live join box where present.
import './styles/site.css';

document.documentElement.classList.add('js');

/* ---------- header ---------- */
const nav = document.getElementById('nav');
const onScroll = () => nav?.classList.toggle('is-scrolled', window.scrollY > 8);
onScroll();
window.addEventListener('scroll', onScroll, { passive: true });

const toggle = document.getElementById('navToggle');
const links = document.getElementById('navLinks');
if (toggle && links) {
  const set = (open) => {
    links.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('menu-open', open);
  };
  toggle.addEventListener('click', () => set(!links.classList.contains('is-open')));
  links.addEventListener('click', (e) => e.target.closest('a') && set(false));
  document.addEventListener('keydown', (e) => e.key === 'Escape' && set(false));
  matchMedia('(min-width: 961px)').addEventListener('change', () => set(false));
}

for (const el of document.querySelectorAll('[data-year]')) el.textContent = new Date().getFullYear();

/* ---------- seasons: highlight the year in view ---------- */
const yearLinks = [...document.querySelectorAll('.year-nav a')];
if (yearLinks.length && 'IntersectionObserver' in window) {
  const byId = new Map(yearLinks.map((a) => [a.hash.slice(1), a]));
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        yearLinks.forEach((a) => a.removeAttribute('aria-current'));
        const link = byId.get(e.target.id);
        link?.setAttribute('aria-current', 'true');
        link?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    },
    { rootMargin: '-35% 0px -60% 0px' },
  );
  document.querySelectorAll('.season').forEach((s) => io.observe(s));
}

/* ---------- gallery arrows ---------- */
const gallery = document.getElementById('gallery');
for (const btn of document.querySelectorAll('[data-gallery]')) {
  btn.addEventListener('click', () => {
    const step = gallery.querySelector('figure')?.offsetWidth || 300;
    gallery.scrollBy({ left: Number(btn.dataset.gallery) * (step + 16), behavior: 'smooth' });
  });
}

/* ---------- gentle reveal as sections come into view ---------- */
if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const targets = document.querySelectorAll('main .section .section-head, main .card, main .programme, main .season, main .timeline li, main .facts, main .list, main .data-table, main .faq, main .cta-band, main .photo');
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add('in');
        io.unobserve(e.target);
      }
    },
    { rootMargin: '0px 0px -6% 0px' },
  );
  targets.forEach((el) => {
    // Anything already on screen at load stays put; only content below the fold animates.
    if (el.getBoundingClientRect().top < window.innerHeight) return;
    el.classList.add('rv');
    io.observe(el);
  });
}

/* ---------- Elev8 Live join box ---------- */
const joinCode = document.getElementById('joinCode');
joinCode?.addEventListener('input', () => {
  joinCode.value = joinCode.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
});

/* ---------- contact form ---------- */
const form = document.getElementById('contactForm');
if (form && import.meta.env.VITE_STATIC) {
  // The static host has no server to receive messages.
  const notice = document.createElement('div');
  notice.className = 'form';
  notice.innerHTML = '<h2>Our message form is not available yet</h2><p class="muted">This version of the site cannot receive messages. Until it can, please reach the team through Dhirubhai Ambani International School.</p>';
  form.replaceWith(notice);
  const lede = document.querySelector('.page-head .lede');
  if (lede) lede.textContent = 'Where to find the team, and how we can help your school.';
} else if (form) {
  const note = document.getElementById('contactNote');
  const sendBtn = document.getElementById('contactSend');
  const noteDefault = note.innerHTML;

  // ?topic=sponsorship etc. preselects the subject.
  const wanted = new URLSearchParams(location.search).get('topic');
  const option = wanted && form.querySelector(`option[data-key="${CSS.escape(wanted)}"]`);
  if (option) option.selected = true;

  const fieldError = (input, message) => {
    const field = input.closest('.field');
    field.querySelector('.error')?.remove();
    field.classList.toggle('has-error', !!message);
    input.setAttribute('aria-invalid', String(!!message));
    if (!message) return input.removeAttribute('aria-describedby');
    const p = document.createElement('p');
    p.className = 'error';
    p.id = `${input.id}Error`;
    p.textContent = message;
    input.setAttribute('aria-describedby', p.id);
    field.appendChild(p);
  };

  const validate = (input) => {
    const v = input.value.trim();
    let message = '';
    if (input.name === 'name' && !v) message = 'Tell us your name.';
    if (input.name === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) message = 'Enter an email address we can reply to, like name@school.org.';
    if (input.name === 'message' && v.length < 10) message = 'Add a few more words so we know how to help.';
    fieldError(input, message);
    return !message;
  };

  const checked = [form.elements.name, form.elements.email, form.elements.message];
  checked.forEach((input) => input.addEventListener('blur', () => input.value && validate(input)));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const bad = checked.filter((input) => !validate(input));
    if (bad.length) return bad[0].focus();

    sendBtn.disabled = true;
    sendBtn.textContent = 'Sending…';
    note.className = 'form-note';
    note.innerHTML = noteDefault;
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(new FormData(form))),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'The message did not send. Please try again.');
      form.reset();
      note.textContent = 'Thanks. Your message has been sent, and a team member will reply by email.';
      note.classList.add('is-ok');
    } catch (err) {
      note.textContent = err instanceof TypeError ? 'We could not reach the server. Check your connection and try again.' : err.message;
      note.classList.add('is-bad');
    } finally {
      sendBtn.disabled = false;
      sendBtn.textContent = 'Send message';
    }
  });
}
