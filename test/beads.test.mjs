// The engine in src/beads/index.html, by itself. Run with: node --test
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const page = fs.readFileSync(new URL('../src/beads/index.html', import.meta.url), 'utf8');
const [, engine] = page.match(/<script id="engine">(.*?)<\/script>/s);
const { glass, createNet } = new Function(`${engine}; return { glass, createNet };`)();

const COLOURS = [1, 2, 4, 8, 16];
const TAP = 0.12;

function randomFrom(seed) {
  let a = seed;
  const random = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  return { random, pick: list => list[Math.floor(random() * list.length)] };
}

const ends = net => [...net.threads].map(([thread, [way]]) => [thread, way.from, way.to]);
const lights = net => [...net.beads].map(glass.light);
const inFlight = net => [...net.threads.values()].flat().reduce((sum, way) => sum + way.flight.length, 0);

// The answer key: walk the whole net from the beads being held.
function flood(net) {
  const reach = bead => {
    const seen = new Set([bead]);
    for (const at of seen) {
      for (const [, a, b] of ends(net)) {
        if (a === at) seen.add(b);
        if (b === at) seen.add(a);
      }
    }
    return seen;
  };
  const light = new Map([...net.beads].map(bead => [bead, 0]));
  for (const bead of net.beads) {
    if (bead.touches > 0) for (const other of reach(bead)) light.set(other, light.get(other) | bead.colour);
  }
  return { reach, lights: [...light.values()] };
}

function ring(size, delay, updated = () => {}) {
  const net = createNet(updated);
  const beads = Array.from({ length: size }, (_, i) => net.add(glass.bead(COLOURS[i % 5])));
  beads.forEach((bead, i) => net.tie(bead, beads[(i + 1) % size], delay));
  return { net, beads };
}

function press(net, bead, seconds) {
  net.touch(bead);
  net.run(net.now + seconds);
  net.lift(bead);
}

test('without loops, the settled light is what a flood fill from the held beads finds', () => {
  let lit = 0, dark = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const { random, pick } = randomFrom(seed);
    const net = createNet(() => {});
    const beads = Array.from({ length: 2 + Math.floor(random() * 14) }, () => net.add(glass.bead(pick(COLOURS))));
    for (let round = 0; round < 6; round++) {
      for (let i = 0; i < 25; i++) {
        const act = random(), a = pick(beads), b = pick(beads);
        if (act < 0.3) net.touch(a);
        else if (act < 0.55 && a.touches > 0) net.lift(a);
        else if (act < 0.85 && !flood(net).reach(a).has(b)) net.tie(a, b, 0.1 + random());
        else if (act >= 0.85 && net.threads.size > 0) net.cut(pick([...net.threads.keys()]));
        net.run(net.now + random() * 0.2);
      }
      net.run(net.now + 30);
      assert.equal(inFlight(net), 0, `seed ${seed}: words still travelling`);
      assert.deepEqual(lights(net), flood(net).lights, `seed ${seed}, round ${round}`);
      for (const light of lights(net)) light > 0 ? lit++ : dark++;
    }
  }
  assert.ok(lit > 1000 && dark > 1000, `the nets should be a mix: ${lit} lit, ${dark} dark`);
});

test('a tap leaves two sparks chasing round a ring, for good', () => {
  const { net, beads } = ring(8, 0.32);
  press(net, beads[0], TAP);
  net.run(net.now + 1000);
  for (let i = 0; i < 100; i++) {
    net.run(net.now + 0.0371);
    const lit = lights(net).filter(light => light > 0).length;
    const travelling = [...net.threads.values()].flat().filter(way => way.flight.length > 0).length;
    assert.ok(lit <= 2, 'most of the ring is dark');
    assert.ok(travelling >= 2, 'both sparks are still travelling');
  }
});

test('a press longer than the way round leaves a ring lit, steady and saying nothing', () => {
  let updates = 0;
  const { net, beads } = ring(8, 0.32, () => { updates++; });
  press(net, beads[0], 8 * 0.32 + 0.1);
  net.run(net.now + 10);
  assert.equal(inFlight(net), 0);
  updates = 0;
  net.run(net.now + 1000);
  assert.equal(updates, 0);
  assert.deepEqual(lights(net), Array(8).fill(1));
});

test('a cut lets the ring go dark, and takes the spark that was on the thread', () => {
  for (const seconds of [TAP, 3]) {
    const { net, beads } = ring(8, 0.32);
    press(net, beads[0], seconds);
    net.run(net.now + 5);
    net.cut(0);
    net.run(net.now + 10);
    assert.deepEqual(lights(net), Array(8).fill(0));
  }

  const net = createNet(() => {});
  const [a, b] = [glass.bead(1), glass.bead(2)].map(net.add);
  const thread = net.tie(a, b, 1);
  press(net, a, TAP);
  net.cut(thread);
  net.tie(a, b, 1);
  net.run(net.now + 10);
  assert.deepEqual(lights(net), [0, 0]);
});

test('a spark on an open string is caught by tying the ends', () => {
  const net = createNet(() => {});
  const beads = COLOURS.map(colour => net.add(glass.bead(colour)));
  for (let i = 1; i < beads.length; i++) net.tie(beads[i - 1], beads[i], 0.32);
  press(net, beads[0], TAP);
  net.tie(beads[4], beads[0], 0.32);
  net.run(net.now + 1000);
  assert.equal(inFlight(net), 2);
});

test('two loops that share a stretch boil until they are solid light, in bounded work', () => {
  let updates = 0, busiest = 0, fullest = 0;
  const net = createNet(() => { updates++; });
  const { pick, random } = randomFrom(7);
  const beads = Array.from({ length: 40 }, (_, i) => net.add(glass.bead(COLOURS[i % 5])));
  for (let i = 1; i < beads.length; i++) net.tie(beads[i - 1], beads[i], 0.16 + 0.08 * Math.floor(random() * 6));
  while (net.threads.size < 64) net.tie(pick(beads), pick(beads), 0.16 + 0.08 * Math.floor(random() * 6));
  beads.slice(0, 5).forEach(net.touch);
  for (let i = 0; i < 6000; i++) {
    updates = 0;
    net.run(net.now + 0.01);
    if (i === TAP * 100) beads.slice(0, 5).forEach(net.lift);
    busiest = Math.max(busiest, updates);
    fullest = Math.max(fullest, inFlight(net));
  }
  console.log({ busiest, fullest });
  assert.ok(busiest < 200, `${busiest} updates in 10 ms`);
  assert.ok(fullest < 3000, `${fullest} words in flight`);
  assert.deepEqual(lights(net), Array(40).fill(31));
  assert.equal(inFlight(net), 0);
});
