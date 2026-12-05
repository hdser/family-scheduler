// Delegate to the calendar so a page change can replace the grid during a gesture.
export function bindCalendarNavigation(root, move) {
  const page = (target) => target.closest?.('[data-calendar-pages]');
  const scroller = (target) => target.closest?.('.planner-scroll');
  const scrollable = (target) => target && target.scrollWidth > target.clientWidth + 2;
  let pointer,
    wideTouch,
    swallowClick = false;
  let wheel = 0,
    wheelLocked = false,
    wheelScrolls = false,
    wheelTimer;

  function startAt(point, grid) {
    return {
      x: point.clientX,
      y: point.clientY,
      previous: !scrollable(grid) || grid.scrollLeft <= 1,
      next: !scrollable(grid) || grid.scrollLeft + grid.clientWidth >= grid.scrollWidth - 1,
    };
  }
  function finish(start, point) {
    const x = point.clientX - start.x,
      y = point.clientY - start.y;
    if (Math.abs(x) < 48 || Math.abs(x) < 1.5 * Math.abs(y) || !(x < 0 ? start.next : start.previous)) return;
    swallowClick = true;
    move(x < 0 ? 1 : -1);
  }
  root.addEventListener('pointerdown', (e) => {
    swallowClick = false;
    const grid = scroller(e.target);
    pointer =
      e.isPrimary && e.button === 0 && page(e.target) && !(e.pointerType === 'touch' && scrollable(grid))
        ? { id: e.pointerId, ...startAt(e, grid) }
        : null;
  });
  root.addEventListener('pointercancel', () => {
    pointer = null;
  });
  root.addEventListener('pointerup', (e) => {
    if (pointer?.id === e.pointerId && page(e.target)) finish(pointer, e);
    pointer = null;
  });
  // Native panning cancels pointer events in wide grids. A new outward swipe from an edge still turns the page.
  root.addEventListener(
    'touchstart',
    (e) => {
      const grid = scroller(e.target);
      wideTouch = e.touches.length === 1 && scrollable(grid) ? startAt(e.touches[0], grid) : null;
    },
    { passive: true },
  );
  root.addEventListener(
    'touchend',
    (e) => {
      if (wideTouch && e.touches.length === 0) finish(wideTouch, e.changedTouches[0]);
      wideTouch = null;
    },
    { passive: true },
  );
  root.addEventListener('touchcancel', () => {
    wideTouch = null;
  });
  root.addEventListener(
    'click',
    (e) => {
      if (swallowClick && e.detail) {
        e.preventDefault();
        e.stopImmediatePropagation();
        swallowClick = false;
      }
    },
    true,
  );
  root.addEventListener('dragstart', (e) => {
    if (pointer) e.preventDefault();
  });
  root.addEventListener(
    'wheel',
    (e) => {
      if (!page(e.target) || e.ctrlKey || Math.abs(e.deltaX) <= 1.5 * Math.abs(e.deltaY)) return;
      if (!wheelTimer) {
        const edge = startAt(e, scroller(e.target));
        wheelScrolls = e.deltaX < 0 ? !edge.previous : !edge.next;
      }
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => {
        wheelTimer = null;
        wheelLocked = false;
        wheel = 0;
      }, 220);
      if (wheelScrolls) return;
      e.preventDefault();
      if (wheelLocked) return;
      wheel += e.deltaX * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? root.clientWidth : 1);
      if (Math.abs(wheel) >= 48) {
        wheelLocked = true;
        move(Math.sign(wheel));
      }
    },
    { passive: false },
  );
  root.addEventListener('keydown', (e) => {
    if (
      !page(e.target) ||
      e.altKey ||
      e.ctrlKey ||
      e.metaKey ||
      e.shiftKey ||
      !['ArrowLeft', 'ArrowRight'].includes(e.key)
    )
      return;
    e.preventDefault();
    move(e.key === 'ArrowLeft' ? -1 : 1);
    root.querySelector('[data-calendar-pages]')?.focus({ preventScroll: true });
  });
}
