// A book whose pages bend like paper. The turning leaf is cut into upright strips; each strip leans
// a little further than the one before it, so together they form a curve. No canvas, no dependencies.
class Flipbook {
  /* Options: width and height of one page, single (one page at a time), index, duration in ms,
     onTurn(index) when a turn is certain, onRest(index) when the page lies flat, onTap(event, side) */
  constructor(el, leaves, options) {
    this.el = el; this.leaves = leaves; this.count = leaves.length; this.index = 0; this.turn = null; this.press = null;
    this.duration = 950;
    el.classList.add('flipbook');
    const part = (name) => { const div = document.createElement('div'); div.className = name; el.append(div); return div; };
    this.base = part('fb-base');
    el.append(...leaves);
    this.casts = [part('fb-cast'), part('fb-cast')];
    this.stage = part('fb-turn');
    this.listen();
    this.layout(options);
  }
  layout(options) {
    this.finish();
    Object.assign(this, options);
    this.index = this.first(options.index ?? this.index);
    const { el, width, height, single } = this, spine = single ? 0 : width;
    Object.assign(el.style, { width: (single ? 1 : 2) * width + 'px', height: height + 'px', perspective: Math.max(1500, width * 5.2) + 'px' });
    el.classList.toggle('single', single);
    for (const leaf of this.leaves) Object.assign(leaf.style, { width: width + 'px', height: height + 'px' });
    this.casts.forEach((cast, i) => Object.assign(cast.style, { left: (i ? spine : 0) + 'px', width: width + 'px' }));
    this.stage.style.left = spine + 'px';
    this.rest(...this.sides(this.index));
  }

  /* The cover stands alone, then come pairs */
  first(i) { i = Math.min(this.count - 1, Math.max(0, i)); return this.single || i === 0 || i % 2 ? i : i - 1; }
  sides(i) { return this.single || i === 0 ? [null, i] : [i, i + 1 < this.count ? i + 1 : null]; }
  get last() { return this.first(this.count - 1); }
  step(way) { const size = this.single || (way > 0 ? this.index === 0 : this.index === 1) ? 1 : 2; return this.index + way * size; }
  can(way) { return way > 0 ? this.index < this.last : this.index > 0; }
  get busy() { return !!this.turn; }

  rest(left, right) {
    this.leaves.forEach((leaf, i) => {
      const on = i === left || i === right;
      leaf.hidden = !on;
      if (on) this.dress(leaf, i === left);
    });
    const { width, single } = this;
    this.base.hidden = left === null && right === null;
    Object.assign(this.base.style, { left: (left === null && !single ? width : 0) + 'px', width: (left !== null && right !== null ? 2 : 1) * width + 'px' });
  }
  dress(leaf, isLeft) {
    leaf.classList.toggle('--left', isLeft); leaf.classList.toggle('--right', !isLeft);
    leaf.style.left = (isLeft || this.single ? 0 : this.width) + 'px';
  }

  /* Turns */
  next() { this.go(this.step(1)); }
  prev() { this.go(this.step(-1)); }
  go(i) {
    const to = this.first(i);
    if (this.turn?.sure || (this.turn && this.turn.to !== to)) this.finish();
    if (to === this.index) return this.turn && this.settle(0);
    if (!this.turn) this.begin(to);
    this.settle(1);
  }
  jump(i) { this.finish(); this.index = this.first(i); this.rest(...this.sides(this.index)); this.onTurn?.(this.index); this.onRest?.(this.index); }
  /* Lifts the edge and lets it fall back, to show that the page can be turned */
  hint() { if (this.turn || !this.can(1) || !this.duration) return; this.begin(this.step(1)); this.settle(.2, () => this.settle(0)); }
  begin(to) {
    const { index, single, width, height } = this, way = to > index ? 1 : -1;
    const [fromLeft, fromRight] = this.sides(index), [toLeft, toRight] = this.sides(to);
    const front = way > 0 ? fromRight : toRight, back = single ? null : way > 0 ? toLeft : fromLeft;
    this.rest(way > 0 ? fromLeft : toLeft, way > 0 ? toRight : fromRight);
    const count = width < 260 ? 10 : 18;
    const cuts = Array.from({ length: count + 1 }, (_, i) => Math.round(i * width / count)); // whole pixels keep the seams closed
    // Covers are board, so they hardly bend
    const bend = front === 0 || (back !== null && back === this.count - 1) ? .1 : .5;
    const face = (page, offset, isBack) => {
      const div = document.createElement('div'), shade = document.createElement('i');
      div.className = isBack ? 'fb-face fb-back' : 'fb-face';
      if (page !== null) {
        const copy = this.leaves[page].cloneNode(true);
        copy.hidden = false; this.dress(copy, isBack); copy.style.left = -offset + 'px';
        div.append(copy);
      }
      div.append(shade);
      return { div, shade };
    };
    const strips = Array.from({ length: count }, (_, i) => {
      const div = document.createElement('div'), size = cuts[i + 1] - cuts[i], extra = i < count - 1 ? 4 : 0;
      const a = face(front, cuts[i], false), b = face(back, width - cuts[i + 1] - extra, true);
      div.className = 'fb-strip';
      // A small overlap hides the seams, also where the page stands steep
      Object.assign(div.style, { width: size + extra + 'px', height: height + 'px' });
      div.append(a.div, b.div);
      return { div, a, b, size };
    });
    this.stage.replaceChildren(...strips.map((s) => s.div));
    this.turn = { to, way, strips, bend, at: 0, sure: false };
    this.draw(0);
  }
  draw(at) {
    const { turn, single } = this, { strips, bend, way } = turn, count = strips.length;
    turn.at = at;
    const angleAt = (u) => { const lean = Math.PI * Math.min(1, Math.max(0, at * (1 + bend) - bend * (1 - u))); return way > 0 ? lean : Math.PI - lean; };
    const shadow = (most, facing) => `rgb(27 10 30/${(most * (1 - Math.max(0, facing))).toFixed(3)})`;
    let x = 0, z = 0;
    strips.forEach(({ div, a, b, size }, i) => {
      const angle = angleAt((i + .5) / count), cos = Math.cos(angle), sin = Math.sin(angle);
      div.style.transform = `translate3d(${x.toFixed(2)}px,0,${z.toFixed(2)}px) rotateY(${(-angle).toFixed(4)}rad)`;
// Shading runs smoothly from one edge of the strip to the other, so the strips do not show
      const near = Math.cos(angleAt(i / count)), far = Math.cos(angleAt((i + 1) / count));
      a.shade.style.background = `linear-gradient(90deg,${shadow(.42, near)},${shadow(.42, far)})`;
      b.shade.style.background = `linear-gradient(90deg,${shadow(.34, -far)},${shadow(.34, -near)})`;
      // One page at a time: the leaf leaves over the edge, so it fades instead of vanishing
      if (single) { const flat = way > 0 ? at : 1 - at; div.style.visibility = flat > .97 ? 'hidden' : ''; a.div.style.opacity = b.div.style.opacity = Math.min(1, (1 - flat) * 3.5); }
      x += size * cos; z += size * sin;
    });
    const lift = Math.sin(Math.PI * at);
    this.casts[0].style.opacity = single || this.base.style.left !== '0px' ? 0 : lift * .6 * (way > 0 ? at : 1 - at);
    this.casts[1].style.opacity = lift * .8 * (way > 0 ? 1 - at : at);
  }
  settle(goal, then) {
    const { turn } = this;
    if (goal === 1 && !turn.sure) { turn.sure = true; this.index = turn.to; this.onTurn?.(this.index); }
    if (this.turn !== turn) return;
    cancelAnimationFrame(this.frame);
    const from = turn.at, distance = Math.abs(goal - from), ms = this.duration * Math.max(.3, Math.sqrt(distance));
    if (!this.duration) return this.finish();
    // From rest a page speeds up and slows down; let go in mid-air it only slows down
    const ease = from < .1 ? (x) => (x < .5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2) * .55 + Math.sin(x * Math.PI / 2) * .45 : (x) => 1 - (1 - x) ** 3;
    let start = 0;
    const tick = (now) => {
      start ||= now;
      const x = Math.min(1, (now - start) / ms);
      this.draw(from + (goal - from) * ease(x));
      if (x < 1) this.frame = requestAnimationFrame(tick);
      else if (goal === 0 || goal === 1) this.finish();
      else then?.();
    };
    this.frame = requestAnimationFrame(tick);
  }
  finish() {
    if (!this.turn) return;
    cancelAnimationFrame(this.frame);
    this.turn = null;
    this.stage.replaceChildren();
    for (const cast of this.casts) cast.style.opacity = 0;
    this.rest(...this.sides(this.index));
    this.onRest?.(this.index);
  }
  destroy() { this.duration = 0; this.finish(); this.stop.abort(); this.el.remove(); }

  /* Dragging anywhere on a page turns it; its outer edge lifts under the mouse */
  way(e) { const r = this.el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width; return { x, way: x < .5 ? -1 : 1, edge: x < (this.single ? .2 : .11) || x > (this.single ? .8 : .89) }; }
  listen() {
    this.stop = new AbortController();
    const on = (target, type, f, more) => target.addEventListener(type, f, { signal: this.stop.signal, ...more });
    on(this.el, 'dragstart', (e) => e.preventDefault());
    on(this.el, 'pointerdown', (e) => { if (!e.button && e.isPrimary) this.press = { id: e.pointerId, x: e.clientX, y: e.clientY, last: e.clientX, time: e.timeStamp, speed: 0, drag: false }; });
    on(this.el, 'click', (e) => { if (this.dragged) { e.preventDefault(); e.stopPropagation(); this.dragged = false; } }, { capture: true });
    on(this.el, 'pointermove', (e) => { if (!this.press && e.pointerType === 'mouse' && !e.buttons) this.peel(e); });
    on(this.el, 'pointerleave', () => { if (this.turn && !this.turn.sure && !this.press) this.settle(0); });
    on(window, 'pointermove', (e) => {
      const { press } = this;
      if (press?.id !== e.pointerId) return;
      const dx = e.clientX - press.x;
      if (!press.drag) {
        if (Math.abs(dx) < 7 || Math.abs(dx) < Math.abs(e.clientY - press.y)) return;
        const way = dx < 0 ? 1 : -1;
        if (this.turn && (this.turn.sure || this.turn.way !== way)) this.finish();
        if (!this.can(way)) { this.press = null; return; }
        if (!this.turn) this.begin(this.step(way));
        cancelAnimationFrame(this.frame);
        press.drag = true; press.way = way;
        const r = this.el.getBoundingClientRect(), spine = this.single ? r.left : r.left + r.width / 2;
        press.travel = this.single ? r.width * .9 : Math.max(r.width * .3, Math.abs(press.x - spine) * 2);
        this.el.classList.add('held');
      }
      press.speed = .7 * press.speed + .3 * (e.clientX - press.last) / Math.max(1, e.timeStamp - press.time);
      press.last = e.clientX; press.time = e.timeStamp;
      this.draw(Math.min(1, Math.max(0, -dx * press.way / press.travel)));
    });
    const up = (e) => {
      const { press } = this;
      if (press?.id !== e.pointerId) return;
      this.press = null; this.el.classList.remove('held');
      if (press.drag) {
        this.dragged = true; setTimeout(() => { this.dragged = false; });
        const speed = -press.speed * press.way;
        if (this.turn) this.settle(e.type === 'pointerup' && (speed > .25 || (this.turn.at > .45 && speed > -.25)) ? 1 : 0);
      } else if (e.type === 'pointerup' && !e.target.closest?.('a')) this.onTap?.(e, this.way(e));
    };
    on(window, 'pointerup', up); on(window, 'pointercancel', up);
  }
  peel(e) {
    const { edge, way } = this.way(e), wanted = edge && this.duration && this.can(way) && !e.target.closest('a');
    if (this.turn?.sure) return;
    if (!wanted) { if (this.turn && !this.turn.falling) { this.turn.falling = true; this.settle(0); } return; }
    if (this.turn && this.turn.way !== way) this.finish();
    if (this.turn && !this.turn.falling) return;
    if (!this.turn) this.begin(this.step(way));
    this.turn.falling = false; this.settle(.16);
  }
  /* A second finger means pinching, not turning */
  letGo() { this.press = null; this.el.classList.remove('held'); if (this.turn && !this.turn.sure) this.settle(0); }
}
