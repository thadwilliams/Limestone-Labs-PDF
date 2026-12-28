// Copyright 2026 Limestone Labs LLC. SPDX-License-Identifier: Apache-2.0
'use strict';
// Clickable links on the page, with the Select tool and on signing links:
//   - the PDF's own links: web and email addresses, and jumps to another page (tables of contents)
//   - web and email addresses that are just typed in the text, like Acrobat and Chrome do
// Web links open in a new tab. pdf.js only gives `url` for http, https, ftp, mailto and tel, so a
// PDF can't run a script or open a local file from here.
// Uses tools.js (textMatches).

document.head.appendChild(Object.assign(document.createElement('style'), {textContent: `
.lnk{position:absolute;display:none;transform-origin:0 0;cursor:pointer}
.ov.t-select .lnk{display:block}
.lnk:hover,.lnk:focus-visible{background:rgba(37,99,235,.12);outline:calc(1px / var(--s)) solid rgba(37,99,235,.6)}
`}));

// an address in running text, without the punctuation that ends the sentence
const TEXT_LINK = /(?:https?:\/\/|\bwww\.)[^\s<>"]*[^\s<>".,;:!?)\]}'’”]|\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gi;
const PAGE_ACTIONS = {
  NextPage: i => i + 1, PrevPage: i => i - 1, FirstPage: () => 0, LastPage: () => S.pages.length - 1,
};

function linkEl(p, r, target) {
  const a = document.createElement('a'); a.className = 'lnk'; a.draggable = false;
  Object.assign(a.style, {left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px'});
  if (r.rot) a.style.transform = `rotate(${-r.rot}deg)`;
  if (target.url) { a.href = a.title = target.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  else { a.href = '#'; a.title = 'Go to page'; }
  a.onclick = e => {
    if (!target.url) e.preventDefault();
    if (S.mode === 'edit') { finishEditing(); select(null); }
    if (!target.url) followLink(p, target);
  };
  return a;
}
async function followLink(p, {dest, action}) {
  if (action) return scrollToPage(S.pages[PAGE_ACTIONS[action](S.pages.indexOf(p))]);
  let to, d;
  try {
    const js = S.sources[p.src].js;
    d = typeof dest === 'string' ? await js.getDestination(dest) : dest;
    const idx = Number.isInteger(d[0]) ? d[0] : await js.getPageIndex(d[0]);
    to = S.pages.find(q => q.src === p.src && q.idx === idx);
  } catch (e) { console.warn('link destination not found', e); }
  if (!to) return toast('The page this link goes to isn’t in the document', true);
  const kind = d[1]?.name, at = {XYZ: [d[2], d[3]], FitH: [null, d[2]], FitBH: [null, d[2]], FitR: [d[2], d[5]]}[kind] || [];
  scrollToPage(to, at[0], at[1]);
}
// x, y: the spot on the page in PDF units; without y, the top of the page
function scrollToPage(p, x, y) {
  if (!p) return;
  const view = $('#view'), el = DOM.get(p.id).el, {W, H, R} = dims(p);
  let down = 0;
  if (typeof y === 'number') {
    const m = ovMatrix(R, S.scale, W, H);
    down = Math.min(el.offsetHeight, Math.max(0, m[1] * ((x ?? p.view[0]) - p.view[0]) + m[3] * (p.view[3] - y) + m[5]));
  }
  view.scrollTop += el.getBoundingClientRect().top - view.getBoundingClientRect().top + down - 10;
}

// called once a page has been drawn; the layer stays with that page's DOM and drawOverlay puts it
// under the form fields and anything added to the page
EXT.pageRendered = async (p, d) => {
  const annots = await (await getPage(p.src, p.idx)).getAnnotations();
  const boxes = [], layer = document.createElement('div');
  for (const a of annots) {
    if (a.subtype !== 'Link') continue;
    const target = a.url ? {url: a.url} : a.dest ? {dest: a.dest} : PAGE_ACTIONS[a.action] ? {action: a.action} : null;
    if (!target) continue;
    // a link that wraps onto another line has one quad per line
    const rects = a.quadPoints?.length ? a.quadPoints.map(q => { const xs = q.map(c => c.x), ys = q.map(c => c.y); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; }) : [a.rect];
    for (const [x0, y0, x1, y1] of rects) {
      const r = {x: x0 - p.view[0], y: p.view[3] - y1, w: x1 - x0, h: y1 - y0};
      boxes.push(r); layer.append(linkEl(p, r, target));
    }
  }
  for (const m of await textMatches(p, TEXT_LINK)) {
    const url = /^https?:/i.test(m.text) ? m.text : /^www\./i.test(m.text) ? 'https://' + m.text : 'mailto:' + m.text;
    for (const r of m.rects) {
      const [dx, dy] = rotVec(r.w / 2, r.h / 2, r.rot || 0), cx = r.x + dx, cy = r.y + dy;
      if (boxes.some(b => cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h)) continue;   // the PDF already links it
      layer.append(linkEl(p, r, {url}));
    }
  }
  if (!layer.childElementCount || DOM.get(p.id) !== d) return;   // no links, or the page was laid out again meanwhile
  d.links = layer; d.ov.prepend(layer);
};
