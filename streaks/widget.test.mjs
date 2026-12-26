import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { addRange, shift, stats } from "./model.mjs";
import { habitsLine, importCheckins, parseCheckins } from "./widget.mjs";

// Runs the real widget with stand-ins for the drawing functions of the Claude app.
const source = await readFile(new URL("../claude-widget/widget.js", import.meta.url), "utf8");
const nodes = ["Text", "Icon", "VStack", "HStack", "ZStack", "Spacer", "Path", "Button", "Link", "List", "Dots", "Gauge", "Progress"];
const node = (type) => (...args) => {
  const kids = args.flat(9).filter((x) => x !== null && x !== undefined && x !== false);
  const isNode = (x) => typeof x !== "object" || x.type;
  return {
    type,
    text: kids.filter((x) => typeof x !== "object").join(""),
    url: type === "Link" ? args[0] : undefined,
    ...Object.assign({}, ...kids.filter((x) => !isNode(x))),
    kids: kids.filter((x) => typeof x === "object" && isNode(x)),
  };
};
const widget = new Function(...nodes, `let widget;\n${source}\nreturn widget;`)(...nodes.map(node));
const walk = (n) => [n, ...n.kids.flatMap(walk)];
const sizes = { small: [162, 162], medium: [342, 162], large: [342, 358], extraLarge: [342, 554], extraWide: [742, 358] };

function phone(habits) {
  const state = structuredClone(widget.initialState);
  const ctx = (date, family = "small", hour = 9) => {
    const [y, m, d] = date.split("-").map(Number);
    return {
      state, family, now: new Date(y, m - 1, d, hour).getTime(), locale: "en-US",
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      width: sizes[family]?.[0], height: sizes[family]?.[1],
      ...(habits === undefined ? {} : { settings: { habits } }),
    };
  };
  return {
    state,
    draw: (date, family) => walk(widget.render(ctx(date, family))),
    tap: (date, action, args) => widget.actions[action](ctx(date), args),
    set: (text) => (habits = text),
    ctx,
  };
}
const words = (drawn) => drawn.filter((n) => n.type === "Text").map((n) => n.text);
const button = (drawn, name) =>
  drawn.find((n) => n.type === "Button" && n.action === "mark" && n.args.k === name);
const link = (drawn) => drawn.find((n) => n.type === "Link").url;

const day = "2026-03-10"; // Two days after the US clocks change.
const habit = (id, name, ranges = [], extra = {}) => {
  const h = { id, name, icon: "✦", entries: {}, ...extra };
  for (const [a, b] of ranges) addRange(h, a, b, "private note", "2027-01-01");
  return h;
};
const data = (...habits) => ({ version: 1, habits });

test("the line for the widget has names and streaks, no notes, and fits its setting", () => {
  const d = data(
    habit("a", "Reading", [["2026-03-01", day]]),
    habit("b", "Eat fruit, veg;  nuts", [["2026-03-08", "2026-03-09"]]),
    habit("c", "Old", [["2026-03-01", day]], { archived: true }),
    habit("d", "Vitamin 3"),
  );
  assert.deepEqual(habitsLine(d, day), {
    line: "2026-03-10 Reading 10✓, Eat fruit veg nuts 2, Vitamin 3 0",
    count: 3,
    left: 0,
  });
  const many = data(...Array.from({ length: 30 }, (_, i) => habit(`${i}`, `Category ${i}`)));
  const result = habitsLine(many, day);
  assert.ok(result.line.length <= 100);
  assert.equal(result.count + result.left, 30);
});

test("the widget shows the app's streak on that day and on later days", () => {
  for (const ranges of [
    [],
    [[day, day]],
    [["2026-03-01", "2026-03-09"]],
    [["2026-03-01", "2026-03-08"]],
    [["2024-01-01", day]],
    [["2025-06-01", "2026-02-20"], ["2026-03-05", day]],
  ]) {
    const d = data(habit("a", "Vitamin 3", ranges));
    const p = phone(habitsLine(d, day).line);
    for (const later of [0, 1, 2, 40]) {
      const date = shift(day, later);
      const n = stats(d.habits[0].entries, date).current;
      const drawn = words(p.draw(date));
      assert.ok(drawn.includes("Vitamin 3"), drawn.join("|"));
      assert.ok(
        drawn.includes(n ? `${n} day${n === 1 ? "" : "s"}` : "Day 1"),
        `${JSON.stringify(ranges)} +${later}: ${drawn.join("|")} should show ${n}`,
      );
    }
  }
});

test("check in on the widget, and the app adds each day once", () => {
  const d = data(
    habit("a", "Café & 100% | ☀", [["2026-03-08", "2026-03-09"]]),
    habit("b", "Yoga"),
  );
  const p = phone(habitsLine(d, day).line);
  const k = "café & 100% | ☀";
  p.tap(day, "mark", { k, on: true });
  p.tap(day, "mark", { k, on: true });
  p.tap(shift(day, 1), "mark", { k, on: true });
  p.tap(shift(day, 1), "mark", { k: "yoga", on: true });
  const later = shift(day, 1);
  assert.ok(words(p.draw(later, "large")).includes("4 days"));

  const first = importCheckins(d, parseCheckins(link(p.draw(later, "large"))), {}, later);
  assert.deepEqual(first.added, [{ name: "Café & 100% | ☀", days: 2 }, { name: "Yoga", days: 1 }]);
  assert.equal(stats(d.habits[0].entries, later).current, 4);

  // Removed in the app: the same link again must not bring it back.
  delete d.habits[1].entries[later];
  const again = importCheckins(d, parseCheckins(link(p.draw(later, "medium"))), first.seen, later);
  assert.deepEqual(again.added, []);
  assert.deepEqual(d.habits[1].entries, {});
});

test("undo works on the widget, also for a day that came from the app", () => {
  const p = phone("2026-03-10 Reading 3✓, Yoga 0");
  assert.equal(button(p.draw(day, "medium"), "reading").args.on, false);
  p.tap(day, "mark", { k: "reading", on: false });
  assert.ok(words(p.draw(day, "medium")).includes("2 days"));
  p.tap(day, "mark", { k: "reading", on: true });
  assert.ok(words(p.draw(day, "medium")).includes("3 days"));
  p.tap(day, "mark", { k: "yoga", on: true });
  p.tap(day, "mark", { k: "yoga", on: false });
  assert.deepEqual(p.state.log.yoga, []);
  // A tap on yesterday's picture, after midnight, changes nothing.
  p.tap(shift(day, 1), "mark", { k: "reading", on: false });
  assert.ok(words(p.draw(shift(day, 1), "medium")).includes("3 days"));
});

test("a new line from the app keeps what was checked in on the widget", () => {
  const p = phone("Reading, Yoga");
  p.tap(day, "mark", { k: "reading", on: true });
  p.set("2026-03-10 Yoga 7, Reading 5");
  assert.ok(words(p.draw(day, "medium")).includes("6 days"));
  assert.ok(words(p.draw(day, "medium")).includes("7 days"));
});

test("small moves on after 2 minutes, long lists put open habits first", () => {
  const p = phone("One, Two, Three, Four, Five");
  p.tap(day, "mark", { k: "one", on: true });
  assert.ok(words(p.draw(day)).includes("One"));
  const at = widget.timeline(p.ctx(day))[0].at;
  const later = walk(widget.render({ ...p.ctx(day), now: at }));
  assert.ok(words(later).includes("Two"));
  const list = walk(widget.render({ ...p.ctx(day, "medium"), now: at })).find((n) => n.type === "List");
  assert.equal(list.kids.at(-1).args.k, "one");
});

test("every size draws, with the example, odd text and nothing done or all done", () => {
  for (const text of [undefined, "", " , ,", "Solo", "2026-03-10", "2026-02-31 A 3", "a, A , a", "x".repeat(100)])
    for (const all of [false, true]) {
      const p = phone(text);
      if (all) for (const b of p.draw(day, "extraWide").filter((n) => n.action === "mark")) p.tap(day, "mark", b.args);
      for (const family of Object.keys(sizes)) {
        const drawn = words(p.draw(day, family)).join("|");
        assert.ok(drawn && !/NaN|undefined|null|Infinity/.test(drawn), `${text}: ${drawn}`);
      }
      for (const draw of Object.values(widget.lockScreen)) draw(p.ctx(day));
    }
});

test("foreign and damaged links are refused, unknown names and future days skipped", () => {
  for (const text of ["", "hello", "#widget=1", "#widget=2&h=A|20260310", "#widget=1&h=A", "#widget=1&h=|20260310",
    "#widget=1&h=A|20260231", "#widget=1&h=A|20260310-20260301", "#widget=1&h=A|19000101-20260301"])
    assert.throws(() => parseCheckins(text), /No widget check-ins/, text);
  const d = data(habit("a", "Reading"));
  const result = importCheckins(d, parseCheckins("#widget=1&h=reading|20260311&h=Gone|20260310"), {}, day);
  assert.deepEqual(result, { added: [], missing: ["Gone"], seen: { a: [] } });
  assert.deepEqual(d.habits[0].entries, {});
});
