// ==UserScript==
// @name         Vanne
// @namespace    https://vanne.nicolasgullon.fr
// @version      1.1.0
// @description  Coupe les reels d'Instagram. Garde les storys, les posts et les messages.
// @author       Nicolas Gullon
// @match        *://*.instagram.com/*
// @run-at       document-start
// @inject-into  content
// @grant        none
// @noframes
// @updateURL    https://vanne.nicolasgullon.fr/vanne.meta.js
// @downloadURL  https://vanne.nicolasgullon.fr/vanne.user.js
// ==/UserScript==

(function () {
  'use strict';

  /* ===== RÉGLAGES : tu peux changer ces nombres ===== */
  const MINUTES_PAR_JOUR = 5;     // la petite dose
  const HEURE_NOUVEAU_JOUR = 5;   // la dose revient à 5 h du matin, pas à minuit
  const SECONDES_POUR_OUVRIR = 3; // combien de temps tenir la vanne
  /* ================================================== */

  if (window.__vanne) return;
  window.__vanne = true;

  const TOTAL = MINUTES_PAR_JOUR * 60000;

  /* ---------- Mémoire (rien ne sort du téléphone) ---------- */
  const lire = (zone, cle) => { try { return JSON.parse(zone.getItem(cle)); } catch (e) { return null; } };
  const ecrire = (zone, cle, v) => { try { zone.setItem(cle, JSON.stringify(v)); } catch (e) { /* plein ou bloqué */ } };

  function jour() {
    const d = new Date(Date.now() - HEURE_NOUVEAU_JOUR * 3600000);
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }
  function compte() {
    const c = lire(localStorage, 'vanne');
    return c && c.jour === jour() ? c : { jour: jour(), pris: 0, evites: 0 };
  }
  function noter(champ, plus) {
    const c = compte();
    c[champ] += plus;
    ecrire(localStorage, 'vanne', c);
    return c;
  }
  const reste = () => Math.max(0, TOTAL - compte().pris);

  // d'où l'on vient, le laissez-passer du reel en cours, et si la dose est ouverte
  const etat = Object.assign({ avant: null, passe: null, dose: false }, lire(sessionStorage, 'vanne') || {});
  const garder = () => ecrire(sessionStorage, 'vanne', etat);

  /* ---------- Comprendre l'adresse ---------- */
  const RESERVES = new Set(['accounts', 'explore', 'direct', 'stories', 'reel', 'reels', 'p', 'tv', 'about', 'legal', 'challenge', 'oauth', 'web', 'api', 'privacy', 'create', 'notifications', 'your_activity', 'archive', 'emails', 'settings', 'developer', 'directory', 'popular', 'session', 'press', 'graphql', 'ajax', 'c', 's']);

  function comprendre(chemin) {
    const m = chemin.split('/').filter(Boolean);
    if (!m.length) return { type: 'accueil' };
    if (m[0] === 'reels' || m[0] === 'reel') {
      if (!m[1]) return { type: 'flux' };
      if (m[1] === 'audio') return { type: 'son' };
      return { type: 'reel', id: m[1], qui: null };
    }
    if (m[0] === 'direct') return { type: 'messages' };
    if (m[0] === 'stories') return { type: 'storys' };
    if (m[0] === 'explore') return { type: 'explorer' };
    if (m[0] === 'p' || m[0] === 'tv') return { type: 'post' };
    if (RESERVES.has(m[0])) return { type: 'autre' };
    if (m[1] === 'reel' && m[2]) return { type: 'reel', id: m[2], qui: m[0] };
    if (m[1] === 'p') return { type: 'post' };
    return { type: 'profil', qui: m[0] };
  }

  // Renvoie null si on laisse passer, sinon la raison du blocage.
  function juger(lieu) {
    const estReel = lieu.type === 'flux' || lieu.type === 'son' || lieu.type === 'reel';
    if (!estReel) {
      etat.passe = null;
      etat.dose = false;       // on quitte les reels : la vanne se referme
      etat.avant = lieu.type;
      return null;
    }
    if (etat.dose) return null;
    if (lieu.type !== 'reel') {
      etat.passe = null;
      etat.avant = 'flux';     // Instagram ouvre ensuite un reel précis : il ne doit pas passer pour un lien reçu
      return 'flux';
    }

    const p = etat.passe;
    if (p) {
      if (p.id === lieu.id) return null;                       // le même reel
      if (p.qui && p.qui === lieu.qui) { p.id = lieu.id; return null; } // un autre, sur le même profil
      return 'suivant';
    }
    // envoyé par un pote, lien ouvert depuis ailleurs, ou choisi sur un profil
    if (etat.avant === 'messages' || etat.avant === null) { etat.passe = { id: lieu.id, qui: null }; return null; }
    if (etat.avant === 'profil') { etat.passe = { id: lieu.id, qui: lieu.qui }; return null; }
    return 'flux';
  }

  /* ---------- Nettoyer les pages ---------- */
  const CSS_PAGE = `
    [data-vanne="cache"] { display: none !important; }
    [data-vanne="trou"]  { visibility: hidden !important; pointer-events: none !important; }
    [data-vanne="onglet"] { opacity: .3 !important; }
    html[data-vanne-sec] [data-vanne="onglet"] { display: none !important; }
    html[data-vanne-ferme] { overflow: hidden !important; }
  `;
  const LIEN_REEL = /^\/(?:[^/]+\/)?reels?\/(?!audio(?:\/|$))[^/]+/;
  const ONGLET = 'a[href="/reels/"], a[href^="/reels/?"], a[href="https://www.instagram.com/reels/"]';
  const ICONE_REEL = 'svg[aria-label="Clip"], svg[aria-label="Reel"], svg[aria-label="Reels"]';
  const chemin = (a) => { try { return new URL(a.getAttribute('href'), location.origin).pathname; } catch (e) { return ''; } };
  const menuReel = (a) => LIEN_REEL.test(chemin(a));

  const vus = new Set();
  function compterEvite(el) {
    const a = [...el.querySelectorAll('a[href]')].find(menuReel);
    const cle = a ? chemin(a) : el;
    if (vus.has(cle)) return;
    vus.add(cle);
    noter('evites', 1);
  }

  function estCarrousel(article) {
    if (article.querySelector('button[aria-label="Suivant"], button[aria-label="Next"]')) return true;
    return [...article.querySelectorAll('ul')].some((ul) => ul.children.length > 1 && ul.querySelector('li img, li video'));
  }
  function articleEstReel(article) {
    if ([...article.querySelectorAll('a[href]')].some(menuReel)) return true;
    return !!article.querySelector('video') && !estCarrousel(article);
  }

  function marquer(el, quoi) {
    if (el.getAttribute('data-vanne') === quoi) return false;
    el.setAttribute('data-vanne', quoi);
    return true;
  }

  function nettoyer() {
    const lieu = comprendre(location.pathname);

    document.querySelectorAll(ONGLET).forEach((a) => marquer(a, 'onglet'));

    if (lieu.type === 'accueil' || lieu.type === 'explorer') {
      document.querySelectorAll('article').forEach((art) => {
        const reel = articleEstReel(art);
        if (reel) {
          if (marquer(art, 'cache')) compterEvite(art);
          art.querySelectorAll('video').forEach((v) => v.pause());
        } else if (art.getAttribute('data-vanne') === 'cache') {
          art.removeAttribute('data-vanne'); // Instagram réutilise parfois les mêmes cases
        }
      });
    }

    if (lieu.type === 'accueil') {
      // les bandeaux « reels suggérés » glissés entre deux posts
      document.querySelectorAll('main a[href*="/reel"]').forEach((a) => {
        if (!menuReel(a) || a.closest('article, [data-vanne="cache"], nav')) return;
        let bloc = a;
        while (bloc.parentElement && bloc.parentElement.tagName !== 'MAIN' && !bloc.parentElement.querySelector('article')) bloc = bloc.parentElement;
        if (bloc.parentElement && bloc.parentElement.querySelector('article') && !bloc.querySelector('a[href^="/stories/"]')) marquer(bloc, 'cache');
      });
    }

    if (lieu.type === 'explorer') {
      document.querySelectorAll('main a[href]').forEach((a) => {
        if (a.closest('article')) return;
        const reel = menuReel(a) || (/\/p\//.test(chemin(a)) && !!a.querySelector(ICONE_REEL));
        if (reel) { if (marquer(a, 'trou')) compterEvite(a); }
        else if (a.getAttribute('data-vanne') === 'trou') a.removeAttribute('data-vanne');
      });
    }
  }

  /* ---------- La porte ---------- */
  const CSS_PORTE = `
    :host { all: initial; }
    * { box-sizing: border-box; margin: 0; }
    .porte, .montre { font-family: "DIN Condensed", "Avenir Next Condensed", "Roboto Condensed", "Arial Narrow", sans-serif; color: #f4f1e6;
      -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent; }
    .porte { position: fixed; inset: 0; z-index: 2147483647; background: #14307e; touch-action: none; overscroll-behavior: contain;
      padding: max(14px, env(safe-area-inset-top)) 14px max(14px, env(safe-area-inset-bottom)); display: flex; }
    .plaque { flex: 1; min-width: 0; min-height: 0; border: 5px solid #f4f1e6; border-radius: 22px; position: relative; display: flex; flex-direction: column;
      align-items: center; justify-content: space-between; padding: clamp(22px, 5vh, 46px) 20px clamp(18px, 3.4vh, 30px); text-align: center; }
    .vis { position: absolute; width: 11px; height: 11px; border-radius: 50%; background: #0c1f57; box-shadow: inset 0 0 0 2px #f4f1e6; }
    .vis:nth-of-type(1) { top: 11px; left: 11px } .vis:nth-of-type(2) { top: 11px; right: 11px }
    .vis:nth-of-type(3) { bottom: 11px; left: 11px } .vis:nth-of-type(4) { bottom: 11px; right: 11px }
    h1 { font-size: min(27vw, 17vh, 150px); line-height: .86; font-weight: 700; text-transform: uppercase; white-space: nowrap; }
    .haut { width: 100%; display: flex; flex-direction: column; align-items: center; }
    .dit { font-size: clamp(20px, 2.9vh, 25px); line-height: 1.18; max-width: 17em; margin-top: 10px; text-wrap: balance; }
    .roue { appearance: none; border: 0; background: none; padding: 0; cursor: pointer; touch-action: none; border-radius: 50%; width: min(56vw, 31vh, 270px); aspect-ratio: 1; display: block; }
    .roue:focus-visible, .retour:focus-visible { outline: 4px solid #ffd23f; outline-offset: 5px; }
    .roue svg { width: 100%; height: 100%; display: block; will-change: transform; }
    .roue[disabled] { cursor: default; } .roue[disabled] .fonte { fill: #0c1f57; } .roue[disabled] .trait { stroke: #0c1f57; }
    .fonte { fill: #d8321f; } .trait { stroke: #d8321f; } .moyeu { fill: #f4f1e6; }
    .doses { display: flex; gap: 9px; justify-content: center; }
    .goutte { width: 21px; height: 28px; display: block; }
    .goutte path { stroke: #f4f1e6; stroke-width: 2; } .goutte rect { fill: #f4f1e6; }
    .aide { font-size: 21px; line-height: 1.2; margin-top: 10px; min-height: 2.4em; }
    .retour { appearance: none; border: 0; border-radius: 12px; background: #f4f1e6; color: #14307e; font: inherit; font-size: 25px; font-weight: 700; padding: 15px 20px 12px; width: 100%; max-width: 330px; cursor: pointer; }
    .bas { width: 100%; display: flex; flex-direction: column; align-items: center; gap: 12px; }
    .montre { position: fixed; z-index: 2147483646; top: max(10px, env(safe-area-inset-top)); left: 50%; transform: translateX(-50%); pointer-events: none;
      background: #14307e; border: 3px solid #f4f1e6; border-radius: 10px; font-size: 25px; line-height: 1; font-weight: 700; padding: 7px 13px 4px; font-variant-numeric: tabular-nums; }
    .montre.fin { background: #d8321f; }
    @media (max-height: 560px) { .plaque { padding: 14px; gap: 6px } .aide { min-height: 0 } }
  `;

  const dents = [0, 60, 120, 180, 240, 300];
  const ROUE = `<svg viewBox="0 0 200 200" aria-hidden="true">
    <circle class="trait" cx="100" cy="100" r="80" fill="none" stroke-width="22"/>
    ${dents.map((a) => `<circle class="fonte" cx="100" cy="13" r="12.5" transform="rotate(${a} 100 100)"/>`).join('')}
    ${[0, 60, 120].map((a) => `<rect class="fonte" x="92" y="22" width="16" height="156" transform="rotate(${a} 100 100)"/>`).join('')}
    <circle class="fonte" cx="100" cy="100" r="33"/>
    <rect class="moyeu" x="87" y="87" width="26" height="26" rx="3"/></svg>`;

  function goutte(plein, n) {
    const h = Math.round(26 * plein);
    return `<svg class="goutte" viewBox="0 0 21 28" aria-hidden="true"><defs><clipPath id="g${n}"><path d="M10.5 2C13 7 19 12 19 18a8.5 8.5 0 0 1-17 0C2 12 8 7 10.5 2Z"/></clipPath></defs>
      <rect x="0" y="${27 - h}" width="21" height="${h}" clip-path="url(#g${n})"/><path fill="none" d="M10.5 2C13 7 19 12 19 18a8.5 8.5 0 0 1-17 0C2 12 8 7 10.5 2Z"/></svg>`;
  }
  const horloge = (ms) => { const s = Math.ceil(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  function enMots(ms) {
    const s = Math.ceil(ms / 1000), m = Math.floor(s / 60);
    if (!m) return s + ' seconde' + (s > 1 ? 's' : '');
    return m + ' min' + (s % 60 ? ' ' + (s % 60) + ' s' : '');
  }

  // Dans l'appli iPhone, colore les bords de l'écran et fait vibrer. Sans effet dans Safari.
  function dire(quoi) { try { window.webkit.messageHandlers.vanne.postMessage(quoi); } catch (e) { /* pas dans l'appli */ } }

  let hote, racine, porte = null, montre = null, boucle = 0, depuisClic = false;
  function preparer() {
    if (!hote) {
      hote = document.createElement('div');
      hote.id = 'vanne-hote';
      racine = hote.attachShadow({ mode: 'open' });
      const st = document.createElement('style');
      st.textContent = CSS_PORTE;
      racine.appendChild(st);
      const page = document.createElement('style');
      page.textContent = CSS_PAGE;
      hote.appendChild(page);
    }
    if (!hote.isConnected && document.documentElement) document.documentElement.appendChild(hote);
  }

  function ouvrirPorte(raison) {
    preparer();
    if (porte && porte.dataset.raison === raison) return;
    fermerPorte();
    const ms = reste(), fini = ms <= 0, n = compte().evites;
    const titre = raison === 'suivant' ? 'Stop' : fini ? 'À sec' : 'Fermé';
    const dit = raison === 'suivant' ? 'Tu voulais voir un seul reel. Le suivant ne passe pas.'
      : fini ? `Ta dose est finie. Elle revient à ${HEURE_NOUVEAU_JOUR} h du matin.`
      : n > 1 ? `${n} reels t’ont été épargnés aujourd’hui.` : 'Les reels ne passent plus ici.';
    const tenir = fini ? '' : `Il te reste ${enMots(ms)}.<br>Tiens la roue ${SECONDES_POUR_OUVRIR} secondes pour ouvrir.`;
    porte = document.createElement('div');
    porte.className = 'porte';
    porte.dataset.raison = raison;
    porte.setAttribute('role', 'dialog');
    porte.setAttribute('aria-modal', 'true');
    porte.setAttribute('aria-label', 'Reels bloqués');
    porte.innerHTML = `<div class="plaque"><i class="vis"></i><i class="vis"></i><i class="vis"></i><i class="vis"></i>
      <div class="haut"><h1>${titre}</h1><p class="dit">${dit}</p></div>
      <button class="roue" type="button" aria-label="Tenir pour ouvrir les reels" ${fini ? 'disabled' : ''}>${ROUE}</button>
      <div class="bas"><div><div class="doses">${Array.from({ length: Math.min(12, MINUTES_PAR_JOUR) }, (_, i) =>
        goutte(Math.max(0, Math.min(1, ms / (TOTAL / Math.min(12, MINUTES_PAR_JOUR)) - i)), i)).join('')}</div><p class="aide">${tenir}</p></div>
      <button class="retour" type="button">${raison === 'suivant' && etat.avant === 'messages' ? 'Retour aux messages' : 'Retour'}</button></div></div>`;
    racine.appendChild(porte);
    dire('fermee');
    const h1 = porte.querySelector('h1'), place = h1.parentElement.clientWidth;
    if (place && h1.offsetWidth > place) h1.style.fontSize = Math.floor(parseFloat(getComputedStyle(h1).fontSize) * place / h1.offsetWidth) + 'px';
    document.documentElement.setAttribute('data-vanne-ferme', '');
    porte.querySelector('.retour').addEventListener('click', repartir);
    if (!fini) brancherRoue(porte.querySelector('.roue'));
    couperVideos();
  }

  function fermerPorte() {
    cancelAnimationFrame(boucle);
    if (porte) { porte.remove(); dire('levee'); }
    porte = null;
    document.documentElement.removeAttribute('data-vanne-ferme');
  }

  function repartir() {
    const etaitClic = depuisClic, versMessages = etat.avant === 'messages', profil = etat.passe && etat.passe.qui;
    depuisClic = false;
    if (etaitClic) { fermerPorte(); return; }   // on n'avait pas encore quitté la page
    location.replace(versMessages ? '/direct/inbox/' : profil ? '/' + profil + '/' : '/');
  }

  function brancherRoue(roue) {
    const dessin = roue.querySelector('svg');
    let tenu = false, avance = 0, dernier = 0;
    const tourner = (t) => {
      const dt = Math.min(60, t - dernier);
      dernier = t;
      avance = Math.max(0, Math.min(1, avance + (tenu ? dt : -dt * 2.5) / (SECONDES_POUR_OUVRIR * 1000)));
      dessin.style.transform = `rotate(${-avance * 540}deg)`;
      if (avance >= 1) { prendreDose(); return; }
      if (tenu || avance > 0) boucle = requestAnimationFrame(tourner);
    };
    const prendre = () => { if (tenu) return; tenu = true; dernier = performance.now(); cancelAnimationFrame(boucle); boucle = requestAnimationFrame(tourner); };
    const lacher = () => { tenu = false; };
    roue.addEventListener('pointerdown', (e) => { e.preventDefault(); try { roue.setPointerCapture(e.pointerId); } catch (x) { /* tant pis */ } prendre(); });
    ['pointerup', 'pointercancel', 'lostpointercapture', 'blur'].forEach((n) => roue.addEventListener(n, lacher));
    roue.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); prendre(); } });
    roue.addEventListener('keyup', lacher);
    roue.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  function prendreDose() {
    dire('dose');
    etat.dose = true;
    etat.passe = null;
    garder();
    const surPlace = !depuisClic && comprendre(location.pathname).type !== 'autre';
    depuisClic = false;
    fermerPorte();
    if (!surPlace) { location.assign('/reels/'); return; }
    const v = videoVisible();
    if (v) v.play().catch(() => {});
  }

  /* ---------- Vidéos et temps ---------- */
  const couperVideos = () => document.querySelectorAll('video').forEach((v) => v.pause());
  const videoVisible = () => [...document.querySelectorAll('video')].find((v) => {
    const r = v.getBoundingClientRect();
    return r.top < innerHeight / 2 && r.bottom > innerHeight / 2;
  });
  document.addEventListener('play', (e) => {
    const cachee = e.target.closest && e.target.closest('[data-vanne="cache"]');
    if ((porte && !depuisClic) || cachee) e.target.pause();
  }, true);

  let dernierTemps = Date.now();
  function compterTemps() {
    const t = Date.now(), ecoule = Math.min(1500, t - dernierTemps);
    dernierTemps = t;
    const type = comprendre(location.pathname).type;
    const dedans = etat.dose && !porte && (type === 'flux' || type === 'reel' || type === 'son');
    if (!dedans) { if (montre) { montre.remove(); montre = null; } return; }
    if (document.visibilityState !== 'visible') return;
    noter('pris', ecoule);
    const ms = reste();
    if (ms <= 0) {
      etat.dose = false;
      etat.avant = 'flux';
      garder();
      if (montre) { montre.remove(); montre = null; }
      ouvrirPorte('fini');
      return;
    }
    preparer();
    if (!montre) { montre = document.createElement('div'); montre.className = 'montre'; racine.appendChild(montre); }
    montre.textContent = horloge(ms);
    montre.classList.toggle('fin', ms < 30000);
  }

  /* ---------- Le guet ---------- */
  let dernierChemin = null;
  function guetter() {
    if (!document.documentElement) return;
    preparer();
    document.documentElement.toggleAttribute('data-vanne-sec', reste() <= 0);
    if (location.pathname !== dernierChemin) {
      dernierChemin = location.pathname;
      depuisClic = false;
      const raison = juger(comprendre(dernierChemin));
      garder();
      if (raison) ouvrirPorte(raison); else fermerPorte();
    }
    if (porte && !depuisClic) couperVideos();
    if (document.body) nettoyer();
  }

  // Toucher l'onglet Reels montre la porte tout de suite, sans charger un seul reel.
  window.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest(ONGLET);
    if (!a || etat.dose) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    depuisClic = true;
    ouvrirPorte('flux');
  }, true);

  let attente = false;
  const bientot = () => { if (attente) return; attente = true; requestAnimationFrame(() => { attente = false; guetter(); }); };
  new MutationObserver(bientot).observe(document, { childList: true, subtree: true });
  window.addEventListener('popstate', guetter);
  window.addEventListener('pageshow', guetter);
  setInterval(() => { if (location.pathname !== dernierChemin) guetter(); }, 150);
  setInterval(compterTemps, 500);
  guetter();
})();
