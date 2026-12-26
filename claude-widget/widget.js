// Daycount: check in on daily habits and keep their streaks. Companion of the web app at APP.
// "Habits" in Edit Widget takes names ("Reading, Yoga"), or the line that the web app copies:
// "2026-12-25 Reading 12✓, Yoga 5" = the streaks on that day, ✓ if that day is already done.
const APP = "https://wesmelon.github.io/daycount/streaks/";
const EXAMPLE = "Multivitamin, Reading, Movement";
const BADGES = [10, 30, 50, 100, 365];   // the same as in the web app
const STAY = 120000;   // small stays on the habit that was tapped for 2 minutes, then shows the next open one

const settingsOf = ctx => ctx.settings ?? Object.fromEntries(Object.entries(widget.settings).map(([key, s]) => [key, s.default]));
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const system = ({ ground = { light: "#FFFFFF", dark: "#1F1F1F" }, well = { light: "#F4F4F4", dark: "#2C2C2C" }, ink = { light: "#1A1A1A", dark: "#EFEFEF" }, gray = { light: "#1A1A1AB3", dark: "#EFEFEFB3" }, accent = ink } = {}) => {
  const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: ink, lineLimit: 1, ...o }), pill = (label, color, { icon, font = 15, ...o }) => HStack({ spacing: 6, clip: "capsule", ...o }, icon ? Icon(icon, { font: 17, weight: "semibold", color }) : null, t(label, font, "semibold", { color, padding: { trailing: icon ? 4 : 0 } }));
  return { ground, well, ink, gray, accent, t, pill, second: (s, font = 15, o = {}) => t(s, font, "regular", { color: gray, ...o }),
    main: (label, action, args, o) => Button({ action, args }, pill(label, ground, { height: 40, padding: { horizontal: 16 }, background: ink, ...o })),
    quiet: (label, action, args, o) => Button({ action, args }, pill(label, ink, { height: 40, padding: { horizontal: 12 }, border: { color: { color: ink, opacity: 0.35 }, width: 1 }, ...o })),
    root: { containerBackground: { linear: [ground, ground] }, tint: accent, color: ink, design: "rounded", lineGap: 3, padding: 4, ...FULL } }; };
const { t, pill, second, main, quiet, ground, well, ink, gray, accent, root } = system({
  ground: { light: "#14604A", dark: "#0D3A2D" }, well: { light: "#2B7660", dark: "#1D5443" },
  ink: "#FFFFFF", gray: "#FFFFFFCC", accent: "#CDEB6E" });
const LEFT = { maxWidth: "infinity", frameAlign: "leading", textAlign: "leading" };

// Dates: a day is a whole number, the count of calendar days since Jan 1 1970.
const DAY = 86400000;
const dayAt = (year, month, day) => Date.UTC(year, month - 1, day) / DAY;
const FORMATS = new Map(), formatOf = (locale, options) => { const key = locale + JSON.stringify(options); if (!FORMATS.has(key)) FORMATS.set(key, new Intl.DateTimeFormat(locale, options)); return FORMATS.get(key); };
const dayOf = (when, zone) => {
  if (typeof when === "string" && /^\d{4}-\d{2}-\d{2}([T ][\d:.]+)?$/.test(when)) return dayAt(+when.slice(0, 4), +when.slice(5, 7), +when.slice(8, 10));
  if (typeof when === "number" && Math.abs(when) < 1e7) return when;
  const date = new Date(typeof when === "number" && when >= 1e9 && when < 4e9 ? when * 1000 : when ?? NaN), p = {};
  if (isNaN(date)) return NaN;
  for (const { type, value } of formatOf("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(date)) p[type] = +value;
  return dayAt(p.year, p.month, p.day);
};
const sayDay = (day, locale, options = { weekday: "short", month: "short", day: "numeric" }) => formatOf(locale, { ...options, timeZone: "UTC" }).format(new Date(day * DAY));
const count = (n, one, many = one + "s") => n + " " + (+n === 1 ? one : many);
const midnights = (now, n = 3) => Array.from({ length: n }, (_, i) => { const d = new Date(now); return { at: new Date(d.getFullYear(), d.getMonth(), d.getDate() + i + 1).getTime() + 1000, state: {} }; });
const streak = (markOf, today) => { if (markOf(today) === false) return 0; let n = 0; for (let day = markOf(today) ? today : today - 1; markOf(day) && n < 3660; day--) n++; return n; };

// The log of a habit is a list of runs, [first day, last day], so that years of check-ins stay small.
const inRuns = (runs, day) => runs.some(([a, b]) => day >= a && day <= b);
const addDay = (runs, day) => [...runs, [day, day]].sort((x, y) => x[0] - y[0]).reduce((all, [a, b]) => { const last = all.at(-1); if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b); else all.push([a, b]); return all; }, []);
const cutDay = (runs, day) => runs.flatMap(([a, b]) => (day < a || day > b ? [[a, b]] : [[a, day - 1], [day + 1, b]].filter(([x, y]) => x <= y)));
const keyOf = name => name.toLowerCase();

// "Habits" as text, into names with the run that each had in the web app.
const parse = text => {
  const [, date, rest] = /^\s*(\d{4}-\d{2}-\d{2})?[\s:]*([\s\S]*)$/.exec(text), day = date ? dayOf(date) : NaN, seen = new Set();
  return rest.split(/[,;\n]/).map(part => {
    const whole = part.trim().replace(/\s+/g, " "), [, name, n, tick] = (date && /^(.*\S) (\d{1,5}) ?(✓?)[\uFE0E\uFE0F]?$/.exec(whole)) || [, whole, 0, ""];
    const end = day - (tick ? 0 : 1);
    return { name, k: keyOf(name), run: +n > 0 ? [end - n + 1, end] : null };
  }).filter(x => x.name && !seen.has(x.k) && seen.add(x.k)).slice(0, 20);
};
const habitsOf = ctx => {
  const { log, no } = ctx.state, today = dayOf(ctx.now, ctx.timeZone), typed = parse(settingsOf(ctx).habits || "");
  return (typed.length ? typed : parse(EXAMPLE)).map(x => {
    const runs = log[x.k] ?? [], markOf = day => inRuns(runs, day) || (!!x.run && inRuns([x.run], day) && no[x.k] !== day) || undefined;
    return { ...x, runs, done: !!markOf(today), n: streak(markOf, today), week: Array.from({ length: 7 }, (_, i) => (markOf(today - 6 + i) ? 1 : 0)) };
  });
};
// Opens the web app with the last 90 days of check-ins behind the "#", which stays on the device.
const linkOf = (ctx, list) => {
  const from = dayOf(ctx.now, ctx.timeZone) - 89, iso = day => new Date(day * DAY).toISOString().slice(0, 10).replace(/-/g, "");
  const parts = list.map(x => [x.name, x.runs.filter(([, b]) => b >= from).map(([a, b]) => iso(Math.max(a, from)) + (b > Math.max(a, from) ? "-" + iso(b) : "")).join(",")]).filter(([, days]) => days);
  return APP + (parts.length ? "#widget=1" + parts.map(([name, days]) => "&h=" + encodeURIComponent(name + "|" + days)).join("") : "");
};

// The motif: Daycount's disc as a ring with 1 part for each habit, lime when it is done.
const ring = (list, size) => { const n = list.length, line = Math.round(size * 0.17), gap = n > 1 ? Math.min(7, 90 / n) : 0;
  const arcs = done => list.flatMap((x, i) => { if (x.done !== done) return []; const from = -90 + i * 360 / n + gap, r = from * Math.PI / 180; return [["M", 0.5 + Math.cos(r) / 2, 0.5 + Math.sin(r) / 2], ["A", 0.5, 0.5, 0.5, from, -90 + (i + 1) * 360 / n - gap]]; });
  const part = done => { const d = arcs(done); return d.length ? Path({ d, width: size - line, height: size - line, stroke: done ? accent : { color: ink, opacity: 0.25 }, lineWidth: line }) : null; };
  return ZStack({ width: size, height: size, accentable: true, label: list.filter(x => x.done).length + " of " + n + " done" }, part(false), part(true)); };
// More habits than fit: what is done goes to the end, but not while the person is still tapping.
const fresh = (ctx, at) => !!at && ctx.now - at < STAY;
const inOrder = (ctx, list, most) => (list.length <= most ? list : [...list].sort((a, b) => (a.done && !fresh(ctx, ctx.state.taps[a.k])) - (b.done && !fresh(ctx, ctx.state.taps[b.k]))));
const openOf = list => list.filter(x => !x.done);
const toGo = list => (openOf(list).length ? openOf(list).length + " to go" : "All done");
const daysOf = x => (x.n ? count(x.n, "day") : "Day 1");
const row = (h, font, week) => x => Button({ action: "mark", args: { k: x.k, on: !x.done } }, HStack({ spacing: 12, height: h, maxWidth: "infinity" },
  VStack({ align: "leading", spacing: 4, ...LEFT }, t(x.name, font, "semibold", LEFT), second(x.n ? count(x.n, "day") : "Day 1 today", font, { ...LEFT, contentTransition: "numericText" })),
  week ? Dots({ data: x.week, columns: 7, gap: 0.3, shape: "rounded", color: accent, empty: { color: ink, opacity: 0.2 }, today: 6, width: 98, height: 14, label: x.week.reduce((a, b) => a + b, 0) + " of the last 7 days" }) : null,
  Icon(x.done ? "check-circle" : "circle", { font: 28, style: x.done ? "fill" : "bold", color: x.done ? accent : ink, effect: { value: x.done }, label: (x.done ? "Done, " : "Not done, ") + x.name })));
const save = url => Link(url, pill("Save to Daycount", ink, { height: 32, font: 13, padding: { horizontal: 12 }, border: { color: { color: ink, opacity: 0.35 }, width: 1 } }));

// Hero of large and up: the ring beside what is left today.
const hero = (ctx, list, h) => { const size = Math.min(h, 120);
  return HStack({ spacing: 16, height: h, maxWidth: "infinity", frameAlign: "leading" }, ring(list, size),
    VStack({ align: "leading", spacing: 0 }, second("Habits today"), t(toGo(list), 28, "bold", { contentTransition: "numericText", accentable: true }), Spacer({ minLength: 8, maxHeight: 8 }), save(linkOf(ctx, list)))); };
// The habit that is closest to its next badge, and the day it gets there.
const badge = (ctx, list) => {
  const today = dayOf(ctx.now, ctx.timeZone), next = list.map(x => { const at = BADGES.find(b => b > x.n); return at && { x, at, day: today + at - x.n - (x.done ? 0 : 1) }; }).filter(Boolean).sort((a, b) => a.day - b.day)[0];
  return VStack({ align: "leading", spacing: 6, maxWidth: "infinity" }, second("Next badge", 15, LEFT),
    t(next ? next.x.name : "Every badge earned", 20, "bold", { ...LEFT, minScale: 0.75 }), next ? second(next.at + " days on " + sayDay(next.day, ctx.locale), 15, LEFT) : null,
    HStack({ spacing: 8, maxWidth: "infinity", margin: { top: 6, horizontal: -4 } }, BADGES.map(b => { const has = !next || b <= next.x.n; return t(b, 15, "bold", { color: has ? "#12382C" : ink, background: has ? accent : well, height: 36, maxWidth: "infinity", cornerRadius: 12, ...(has ? { border: { color: ink, width: 2 } } : {}) }); })));
};

widget = {
  layout: 2,
  settings: { habits: { title: "Habits", type: "text", default: EXAMPLE } },
  // log: check-ins made here, by habit. no: a day from the web app's streak that was undone here. focus: what small shows after a tap. taps: when each habit was tapped last.
  initialState: { log: {}, no: {}, focus: null, taps: {} },
  refreshMinutes: 720,
  leftOut: { medium: ["show"], large: ["show"], extraLarge: ["show"] },
  actions: {
    mark(ctx, { k, on }) {
      const s = ctx.state, today = dayOf(ctx.now, ctx.timeZone), x = habitsOf(ctx).find(h => h.k === k);
      if (!x) return;
      s.focus = { k, at: ctx.now };
      s.taps = { ...s.taps, [k]: ctx.now };
      if (x.done === on) return;   // a tap on an old picture
      s.log = { ...s.log, [k]: on ? addDay(x.runs, today) : cutDay(x.runs, today) };
      s.no = { ...s.no, [k]: on ? null : today };
    },
    show(ctx, { k }) { ctx.state.focus = { k, at: ctx.now }; },
  },
  timeline(ctx) { const until = Math.max(ctx.state.focus?.at ?? 0, ...Object.values(ctx.state.taps)) + STAY; return [...(until > ctx.now ? [{ at: until + 1000, state: {} }] : []), ...midnights(ctx.now)]; },
  render(ctx) {
    const W = ctx.width, H = ctx.height, f = ctx.family, list = habitsOf(ctx), n = list.length;
    const base = { ...root, align: "leading", spacing: 0 };
    if (f === "small") {   // 1 habit: the next open one, its streak, its button
      const { focus } = ctx.state, x = (fresh(ctx, focus?.at) && list.find(h => h.k === focus.k)) || openOf(list)[0] || list[0], after = list[(list.indexOf(x) + 1) % n];
      return VStack(base, HStack({ align: "top", spacing: 6, height: 36, maxWidth: "infinity" }, t(x.name, 13, "semibold", { ...LEFT, lineLimit: 2 }), ring(list, 20)),
        t(daysOf(x), 34, "bold", { ...LEFT, minScale: 0.7, contentTransition: "numericText", accentable: true }), Spacer({ minLength: 0 }),
        HStack({ spacing: 8, maxWidth: "infinity", margin: -4 }, (x.done ? quiet : main)(x.done ? "Undo" : "Check in", "mark", { k: x.k, on: !x.done }, { maxWidth: "infinity", padding: 0 }),
          n > 1 ? Button({ action: "show", args: { k: after.k } }, Icon("caret-right", { label: "Next habit", font: 17, weight: "semibold", color: ink, width: 40, height: 40, clip: "circle", background: well })) : null));
    }
    const room = H - 40, fit = (h, most, line = 24) => (n <= most ? Math.floor(h / n) : Math.floor((h - line) / (most - 1)));
    if (f === "medium") return HStack({ ...root, spacing: 20 },
      VStack({ spacing: 8, width: 92 }, Link(linkOf(ctx, list), ring(list, 76)), t(toGo(list), 20, "bold", { contentTransition: "numericText", accentable: true })),
      List({ id: "habits", spacing: 0 }, inOrder(ctx, list, 3).map(row(fit(room, 3), 13))));
    if (f === "extraWide") { const w = (W - 72) / 2;
      return HStack({ ...root, spacing: 32 }, VStack({ align: "leading", spacing: 0, width: w, maxHeight: "infinity" }, hero(ctx, list, 120), Spacer({ minLength: 0 }), badge(ctx, list)),
        List({ id: "habits", spacing: 0 }, inOrder(ctx, list, 5).map(row(fit(room, 5), 15, true)))); }
    // The rows have their height, the top has the rest: with 1 or 2 habits the ring grows.
    const xl = f === "extraLarge", rows = xl ? 228 : 210, most = 4, h = Math.min(xl ? 76 : 70, fit(rows, most)), bottom = xl ? 146 : 0, top = room - bottom - 16 - Math.min(rows, h * n);
    return VStack(base, hero(ctx, list, top), Spacer({ minLength: 16 }), VStack({ height: n > most ? rows : h * n, maxWidth: "infinity" }, List({ id: "habits", spacing: 0 }, inOrder(ctx, list, most).map(row(h, 15, true)))),
      xl ? Spacer({ minLength: 0 }) : null, xl ? badge(ctx, list) : null);
  },
  extraWide: ctx => widget.render(ctx),
  lockScreen: {
    circular: ctx => { const list = habitsOf(ctx), left = openOf(list).length; return Gauge({ value: list.length - left, max: list.length, valueLabel: list.length - left + "/" + list.length, label: "Habits done", style: "circularCapacity" }); },
    rectangular: ctx => { const list = habitsOf(ctx), x = openOf(list)[0]; return VStack({ align: "leading", spacing: 3, ...LEFT },
      t(x ? x.name : "All habits done", 15, "semibold", { color: undefined }), Text(x ? (x.n ? count(x.n, "day") + ", not yet" : "Day 1 today") : "Back tomorrow", { font: 15, lineLimit: 1 }), Progress({ value: list.length - openOf(list).length, total: list.length })); },
    inline: ctx => { const left = openOf(habitsOf(ctx)).length; return Text(left ? count(left, "habit") + " to go" : "All habits done"); },
  },
};
