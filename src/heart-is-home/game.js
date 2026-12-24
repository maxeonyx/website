// Home is where the Heart is, as Godot 3.0.6 ran it: the game's own scripts, and the part of Godot's 2D collision solver they lean on.
// It's a skill game, so this follows the engine step for step, in 32-bit floats. f() rounds the way each of its sums did.
import levels from "./levels.js";

const f = Math.fround;
export const STEP = f(1 / 60);

// Vectors are [x, y].
const add = ([ax, ay], [bx, by]) => [f(ax + bx), f(ay + by)];
const sub = ([ax, ay], [bx, by]) => [f(ax - bx), f(ay - by)];
const times = ([x, y], n) => { const by = f(n); return [f(x * by), f(y * by)]; };
const minus = ([x, y]) => [-x, -y];
const dot = ([ax, ay], [bx, by]) => f(f(ax * bx) + f(ay * by));
const length = (a) => f(Math.sqrt(dot(a, a)));
const unit = (a) => { const l = length(a); return l === 0 ? a : [f(a[0] / l), f(a[1] / l)]; };
const tangent = ([x, y]) => [y, -x];
const slide = (a, normal) => sub(a, times(normal, dot(a, normal)));
const isZero = ([x, y]) => x === 0 && y === 0;

// The player is an upright capsule. Every wall is a set of convex pieces, as Godot cut them.
const RADIUS = f(9.751), HEIGHT = f(8.35485), MARGIN = f(0.08);
const PARALLEL = 0.99998, EPSILON = 0.00001;
const FLOOR = f(Math.cos(f(Math.PI / 4))), SLOPE_STOP = 5, MAX_SLIDES = 4;

const pieces = levels.flatMap(({ bodies }) => bodies.flatMap(({ kind, origin, polygons }) => polygons.map((flat) => {
  const local = Array.from({ length: flat.length / 2 }, (_, i) => [f(flat[2 * i]), f(flat[2 * i + 1])]);
  const points = local.map((p) => add(p, origin.map(f)));
  const next = (list, i) => list[(i + 1) % list.length];
  const xs = points.map(([x]) => x), ys = points.map(([, y]) => y);
  return {
    kind, local, points,
    normals: local.map((p, i) => unit(tangent(sub(next(local, i), p)))),
    sides: points.map((p, i) => tangent(unit(sub(next(points, i), p)))),
    left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys),
  };
})));

const near = ([x, y], [mx, my] = [0, 0]) => {
  const w = RADIUS + MARGIN, h = HEIGHT / 2 + RADIUS + MARGIN;
  const left = x + Math.min(mx, 0) - w, right = x + Math.max(mx, 0) + w, top = y + Math.min(my, 0) - h, bottom = y + Math.max(my, 0) + h;
  return pieces.filter((p) => p.left < right && p.right > left && p.top < bottom && p.bottom > top);
};

// How far apart capsule and piece are along an axis: [to one side, to the other]. A gap if the first is above 0 or the second below.
function overlap(at, motion, margin, piece, axis) {
  const [x, y] = axis, n = unit(axis);
  const nx = f(n[0] * RADIUS), ny = f(f(n[1] * RADIUS) + (n[1] > 0 ? HEIGHT : -HEIGHT) * 0.5);
  const along = (px, py) => f(f(x * px) + f(y * py));
  let one = along(f(nx + at[0]), f(ny + at[1])), other = along(f(at[0] - nx), f(at[1] - ny));
  let low = Math.min(one, other), high = Math.max(one, other);
  if (motion !== undefined) {
    const [ax, ay] = add(at, motion);
    one = along(f(nx + ax), f(ny + ay));
    other = along(f(ax - nx), f(ay - ny));
    low = Math.min(low, one, other);
    high = Math.max(high, one, other);
  }
  low = f(low - margin);
  high = f(high + margin);
  let min = Infinity, max = -Infinity;
  for (const [px, py] of piece.points) {
    const d = along(px, py);
    if (d < min) min = d;
    if (d > max) max = d;
  }
  const half = f(high - low) * 0.5, middle = f(low + high) * 0.5;
  return [f(f(min - half) - middle), f(f(max + half) - middle)];
}

function* axes(at, motion, piece) {
  if (motion !== undefined) {
    yield unit(motion);
    yield tangent(unit(motion));
  }
  yield [1, 0];
  for (const [i, point] of piece.points.entries()) {
    for (const half of [0.5, -0.5]) {
      const end = add(at, [0, f(HEIGHT * half)]);
      yield unit(sub(end, point));
      if (motion !== undefined) yield unit(sub(add(end, motion), point));
    }
    yield piece.sides[i];
  }
}

// The axis they overlap least along, pointing from piece to capsule, or undefined if they're apart.
function shallowest(at, motion, margin, piece) {
  let depth = 1e15, best;
  for (let axis of axes(at, motion, piece)) {
    if (Math.abs(axis[0]) < EPSILON && Math.abs(axis[1]) < EPSILON) axis = [0, 1];
    const [low, high] = overlap(at, motion, margin, piece, axis);
    if (low > 0 || high < 0) return undefined;
    if (high < -low) {
      if (high < depth) { depth = high; best = axis; }
    } else if (-low < depth) { depth = -low; best = minus(axis); }
  }
  return best;
}
const touches = (at, piece, motion) => shallowest(at, motion !== undefined && isZero(motion) ? undefined : motion, 0, piece) !== undefined;

// The parts of each that reach furthest towards the other: a point, or an edge's two ends.
function capsuleSupport(at, n) {
  if (Math.abs(n[1]) < 1 - PARALLEL) {
    const side = f(unit([n[0], 0])[0] * RADIUS);
    return [0.5, -0.5].map((half) => add([side, f(HEIGHT * half)], at));
  }
  return [add([f(n[0] * RADIUS), f(f(n[1] * RADIUS) + (n[1] > 0 ? HEIGHT : -HEIGHT) * 0.5)], at)];
}
function pieceSupport({ local, points, normals }, n) {
  let furthest = -1e10, best;
  for (const [i, point] of local.entries()) {
    const d = dot(n, point);
    if (d > furthest) { furthest = d; best = points[i]; }
    if (dot(normals[i], n) > PARALLEL) return [points[i], points[(i + 1) % points.length]];
  }
  return [best];
}

// Pairs of [point on the capsule, point on the piece] where they overlap, counting the margin round the capsule.
function contacts(at, piece) {
  const axis = shallowest(at, undefined, MARGIN, piece);
  if (axis === undefined) return [];
  const ours = capsuleSupport(at, unit(minus(axis))).map((p) => add(p, times(minus(axis), MARGIN)));
  const theirs = pieceSupport(piece, unit(axis));
  const onto = ([p], [a, b]) => { // the nearest point to p on the line through an edge
    const along = sub(b, a), l = length(along);
    if (l < 1e-10) return a;
    const n = [f(along[0] / l), f(along[1] / l)];
    return add(a, times(n, dot(n, sub(p, a))));
  };
  if (ours.length === 1) return [[ours[0], theirs.length === 1 ? theirs[0] : onto(ours, theirs)]];
  if (theirs.length === 1) return [[onto(theirs, ours), theirs[0]]];
  const drop = (p, level) => sub(p, times(axis, f(dot(axis, p) - level)));
  const sideways = tangent(axis);
  const ends = [...ours.map((p) => ({ p, ours: true })), ...theirs.map((p) => ({ p, ours: false }))];
  const middle = ends.map((end) => ({ ...end, along: dot(sideways, end.p) })).sort((a, b) => a.along - b.along).slice(1, 3);
  return middle
    .map(({ p, ours: mine }) => mine ? [p, drop(p, dot(axis, theirs[0]))] : [drop(p, dot(axis, ours[0])), p])
    .filter(([a, b]) => dot(axis, a) <= dot(axis, b) - EPSILON);
}

// Moves the capsule as far as it goes. What it hit, if anything, comes with the motion that was left.
function move(from, motion) {
  let at = from;
  for (let tries = 0; tries < 4; tries++) {
    let push = [0, 0];
    for (const piece of near(at)) for (const [a, b] of contacts(at, piece)) push = add(push, times(sub(b, a), 0.4));
    if (isZero(push)) break;
    at = add(at, push);
  }

  let safe = 1, unsafe = 1;
  const heading = unit(motion);
  for (const piece of near(at, motion)) {
    if (!touches(at, piece, motion)) continue;
    if (touches(at, piece)) { safe = 0; unsafe = 0; break; }
    let low = 0, high = 1;
    for (let i = 0; i < 8; i++) {
      const middle = (low + high) * 0.5;
      const [apart, past] = overlap(at, times(motion, middle), 0, piece, heading);
      if (apart <= 0 && past >= 0 && touches(at, piece, times(motion, middle))) high = middle;
      else low = middle;
    }
    if (low < safe) { safe = low; unsafe = high; }
  }

  let hit;
  if (safe < 1) {
    const there = add(at, times(motion, unsafe));
    let deepest = 0;
    for (const piece of near(there)) for (const [a, b] of contacts(there, piece)) {
      const out = sub(b, a), l = length(out);
      if (l > deepest) { deepest = l; hit = { kind: piece.kind, normal: [f(out[0] / l), f(out[1] / l)] }; }
    }
  }
  const gone = hit === undefined ? motion : times(motion, safe);
  const travel = add(gone, sub(at, from));
  return { at: add(from, travel), hit: hit && { ...hit, travel, left: sub(motion, gone) } };
}

const JUMP = 400, RUN = 35, DRAG = 20, GRAVITY = 20, MAX_RUN = 400, MAX_FALL = 800;
const FLING = 1000, MIN_FLING = 300, FLING_COST = 0.25;
const RECHARGE = 0.1, DISCHARGE = 0.2;
const DEATH_LASTS = 1, BOTTOM = 350;

// What's held down, and since when. A press or release counts in the step after it, as it did in Godot.
export class Controls {
  stick = [0, 0];
  #actions = {};
  #steps = 0;

  press(action, pressed) { if (this.held(action) !== pressed) this.#actions[action] = { pressed, step: this.#steps }; }
  held(action) { return this.#actions[action]?.pressed ?? false; }
  pressed(action) { return this.held(action) && this.#actions[action].step === this.#steps; }
  released(action) { return this.#actions[action]?.pressed === false && this.#actions[action].step === this.#steps; }
  stepped() { this.#steps++; }
}

export class Game {
  aim = [1, 0];
  look = "charging"; // "full", "charging" or "aiming": the ring's colour
  finished = false;
  #controls;
  #dead; // seconds until the next life
  #floor = false;
  #touching = false;

  constructor(controls, level = 0) {
    this.#controls = controls;
    this.#enter(level);
  }

  get dead() { return this.#dead !== undefined; }
  get camera() { return levels[this.level].camera; }

  #enter(level) {
    this.level = level;
    this.at = levels[level].spawn.map(f);
    this.velocity = [0, 0];
    this.grabbing = false;
    this.rising = false; // jump still held
    this.#rest();
    this.charge = 1;
  }
  #rest() { this.charging = true; this.look = "charging"; }
  #die() { this.#dead ??= DEATH_LASTS; }

  // One sixtieth of a second of movement.
  step() {
    if (this.dead) return;
    if (this.#controls.released("jump") || this.#controls.released("attach")) this.rising = false;
    if (this.grabbing) this.#hold();
    else this.#go();
  }

  #hold() {
    this.aim = this.#controls.stick.map(f);
    if (!this.#controls.released("grab")) return;
    const size = this.charge * (FLING - MIN_FLING) + MIN_FLING;
    const enough = this.charge >= FLING_COST;
    this.charge = enough ? this.charge - FLING_COST : 0;
    this.velocity = times(times(unit(this.aim), enough ? 1 : 0), size);
    this.grabbing = false;
    this.#rest();
  }

  #go() {
    for (const kind of this.#slide()) {
      // Two touches of the finish in one step skip a level, as they always could.
      if (kind === "finish") this.#enter((this.level + 1) % levels.length);
      if (kind === "heart") this.finished = true;
      if (kind === "enemy") this.#die();
    }

    let [x, y] = this.velocity;
    y = f(y + (y < 0 && this.rising ? GRAVITY / 2 : GRAVITY));
    x = Math.abs(x) < DRAG ? 0 : f(x - Math.sign(x) * DRAG);
    if (this.#controls.held("left")) x = f(x - RUN);
    if (this.#controls.held("right")) x = f(x + RUN);
    if (Math.abs(x) > MAX_RUN) x = Math.sign(x) * MAX_RUN;
    if (Math.abs(y) > MAX_FALL) y = Math.sign(y) * MAX_FALL;

    if (this.#controls.held("grab") && this.#touching) {
      this.charging = false;
      this.look = "aiming";
      this.grabbing = true;
    }
    if (this.#floor && this.#controls.pressed("jump")) {
      this.rising = true;
      y = f(y - JUMP);
    }
    this.velocity = [x, y];
  }

  // Slides along what it meets, and says what it met.
  #slide() {
    let motion = times(this.velocity, STEP), velocity = this.velocity;
    this.#floor = false;
    this.#touching = false;
    const met = [];
    for (let i = 0; i < MAX_SLIDES; i++) {
      const { at, hit } = move(this.at, motion);
      this.at = at;
      if (hit === undefined) break;
      this.#touching = true;
      if (-hit.normal[1] >= FLOOR) {
        this.#floor = true;
        if (length(hit.travel) < 1 && Math.abs(velocity[0]) < SLOPE_STOP) {
          this.at = sub(at, hit.travel);
          velocity = [0, 0];
          break;
        }
      }
      motion = slide(hit.left, hit.normal);
      velocity = slide(velocity, hit.normal);
      met.push(hit.kind);
      if (isZero(motion)) break;
    }
    this.velocity = velocity;
    return met;
  }

  // What Godot did once a frame, however long the frame.
  idle(seconds) {
    if (this.dead) {
      this.#dead -= seconds;
      if (this.#dead >= 0) return;
      this.#dead = undefined;
      this.#enter(this.level);
    }
    if (this.at[1] > BOTTOM) return this.#die();
    this.charge += (this.charging ? RECHARGE : -DISCHARGE) * seconds;
    if (this.charge > 1) { this.charge = 1; this.look = "full"; }
    if (this.charge < 0) this.charge = 0;
  }
}
