// Keep the live page mounted until its neighbour has settled in the viewport.
export function bindCalendarNavigation(root, move, renderPage) {
  const page = target => target.closest?.('[data-calendar-pages]');
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let pointer, wideTouch, drag, settling, swallowClick = false;
  let wheel = 0, wheelTimer, wheelLocked = false, wheelScrolls = false;

  function start(point, target) {
    const view = page(target), grid = target.closest?.('.planner-scroll');
    if (!view) return null;
    const wide = grid && grid.scrollWidth > grid.clientWidth + 2;
    return { view, x:point.clientX, y:point.clientY, wide,
      previous:!wide || grid.scrollLeft <= 1, next:!wide || grid.scrollLeft + grid.clientWidth >= grid.scrollWidth - 1 };
  }
  function clean() {
    if (!drag) return;
    drag.track.style.transform = '';
    drag.track.classList.remove('is-dragging');
    drag.preview.remove();
    drag = null;
  }
  function translate(origin, dx) {
    const dir = dx < 0 ? 1 : -1;
    if (reduced() || !origin.view.isConnected) return;
    if (drag?.dir !== dir || drag.view !== origin.view) {
      clean();
      const track = origin.view.querySelector('.calendar-track');
      const preview = document.createElement('div');
      preview.className = 'calendar-page preview';
      preview.inert = true;
      preview.setAttribute('aria-hidden', 'true');
      preview.style.left = dir * 100 + '%';
      preview.innerHTML = renderPage(dir);
      track.append(preview);
      track.classList.add('is-dragging');
      drag = { view:origin.view, track, preview, dir, width:origin.view.clientWidth };
    }
    drag.dx = Math.sign(dx) * Math.min(Math.abs(dx), drag.width);
    drag.track.style.transform = 'translate3d(' + drag.dx + 'px,0,0)';
  }
  function settle(dir) {
    if (!drag) { if (dir) move(dir); return; }
    const {track, width, dx, view} = drag;
    const end = -dir * width;
    const animation = track.animate([{transform:'translateX(' + dx + 'px)'},{transform:'translateX(' + end + 'px)'}],
      {duration:reduced() ? 0 : Math.min(210, 105 + Math.abs(end-dx)/5), easing:'cubic-bezier(.2,.7,.25,1)', fill:'forwards'});
    settling = animation;
    animation.finished.then(() => {
      if (settling !== animation) return;
      if (dir && view.isConnected) move(dir);
      animation.cancel();
      clean();
      settling = null;
    }).catch(() => {});
  }
  function motion(origin, point, end) {
    if (!origin || settling) return;
    const x = point.clientX-origin.x, y = point.clientY-origin.y;
    if (!origin.axis && Math.max(Math.abs(x),Math.abs(y)) >= 8)
      origin.axis = Math.abs(x) > 1.5*Math.abs(y) ? 'x' : 'y';
    if (origin.axis !== 'x') return;
    if (!(x < 0 ? origin.next : origin.previous)) { if (drag) settle(0); return; }
    if (Math.abs(x) > 8) swallowClick = true;
    if (!end) { translate(origin,x); return; }
    settle(Math.abs(x) >= 48 ? (x < 0 ? 1 : -1) : 0);
  }
  root.addEventListener('pointerdown', e => {
    if (e.isPrimary) swallowClick = false;
    const origin = start(e,e.target);
    pointer = e.isPrimary && e.button === 0 && !settling && origin && !(origin.wide && e.pointerType === 'touch')
      ? {...origin,id:e.pointerId} : null;
  });
  root.addEventListener('pointermove', e => {
    if (pointer?.id !== e.pointerId) return;
    motion(pointer,e,false);
    if (pointer.axis === 'x' && drag && !pointer.view.hasPointerCapture(e.pointerId))
      pointer.view.setPointerCapture(e.pointerId);
  });
  root.addEventListener('pointerup', e => {
    if (pointer?.id === e.pointerId) motion(pointer,e,true);
    pointer = null;
  });
  root.addEventListener('pointercancel', () => { if (pointer && drag && !settling) settle(0); pointer=null; });
  // Wide grids keep native horizontal scrolling. An outward gesture starting at an edge turns the page.
  root.addEventListener('touchstart', e => {
    const origin = e.touches.length === 1 && start(e.touches[0], e.target);
    wideTouch = origin?.wide ? origin : null;
    if (e.touches.length > 1) { pointer=null; if (drag && !settling) settle(0); }
  }, {passive:true});
  root.addEventListener('touchmove', e => motion(wideTouch,e.touches[0],false), {passive:true});
  root.addEventListener('touchend', e => { if (!e.touches.length) motion(wideTouch,e.changedTouches[0],true); wideTouch=null; }, {passive:true});
  root.addEventListener('touchcancel', () => { if (wideTouch && drag && !settling) settle(0); wideTouch=null; });
  root.addEventListener('click', e => {
    if (swallowClick && e.detail) { e.preventDefault(); e.stopImmediatePropagation(); swallowClick=false; }
  }, true);
  root.addEventListener('dragstart', e => { if (pointer) e.preventDefault(); });
  root.addEventListener('wheel', e => {
    const origin = start(e,e.target);
    if (!origin || e.ctrlKey || Math.abs(e.deltaX) <= 1.5*Math.abs(e.deltaY)) return;
    if (!wheelTimer) wheelScrolls = e.deltaX < 0 ? !origin.previous : !origin.next;
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => {
      if (!wheelLocked && drag && !settling) settle(0);
      wheelTimer=null; wheelLocked=false; wheel=0;
    },220);
    if (wheelScrolls) return;
    e.preventDefault();
    if (wheelLocked || settling || pointer || wideTouch) return;
    wheel += e.deltaX * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? origin.view.clientWidth : 1);
    translate(origin,-wheel);
    if (Math.abs(wheel) >= 48) { wheelLocked=true; settle(Math.sign(wheel)); }
  }, {passive:false});
  root.addEventListener('keydown', e => {
    if (!page(e.target) || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !['ArrowLeft','ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    if (settling) { settling.cancel(); settling=null; }
    clean();
    move(e.key === 'ArrowLeft' ? -1 : 1);
    root.querySelector('[data-calendar-pages]')?.focus({preventScroll:true});
  });
}
