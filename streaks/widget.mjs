// Exchange with the Daycount widget in the Claude app (source in claude-widget/).
// The widget cannot read this browser's storage. Streaks go over as a line of text that
// you paste into the widget's "Habits" setting. Check-ins come back in a link.
import { shift, stats, today, validDate } from "./model.mjs";

const FIELD = 100; // The most characters that a widget setting takes.
const REMEMBER = 120; // Days. The widget's link reaches back 90.

// Commas and semicolons separate habits in the setting, so names go without them.
const plain = (name) => name.replace(/[,;\s]+/g, " ").trim();
const same = (a, b) => plain(a).toLowerCase() === plain(b).toLowerCase();

// "2026-12-25 Reading 12✓, Yoga 5": streaks on that day, ✓ when it is already done.
export function habitsLine(data, date = today()) {
  const active = data.habits.filter((h) => !h.archived);
  let line = date,
    count = 0;
  for (const h of active) {
    const name = plain(h.name);
    const part = `${name} ${stats(h.entries, date).current}${h.entries[date] ? "✓" : ""}`;
    const next = `${line}${count ? "," : ""} ${part}`;
    if (!name || next.length > FIELD) continue;
    line = next;
    count++;
  }
  return { line, count, left: active.length - count };
}

// Reads "#widget=1&h=Reading|20261224-20261225", as a whole link or from the "#" on.
export function parseCheckins(text) {
  const params = new URLSearchParams(String(text).trim().replace(/^[^#]*#/, ""));
  const fail = () => {
    throw Error("No widget check-ins were found.");
  };
  const items = params.getAll("h");
  if (params.get("widget") !== "1" || !items.length || items.length > 50) fail();
  const iso = (s) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}`;
  return items.map((item) => {
    const cut = item.lastIndexOf("|"),
      name = item.slice(0, cut).trim(),
      dates = [];
    if (cut < 1 || !name || name.length > 100) fail();
    for (const run of item.slice(cut + 1).split(",")) {
      const [, a, b = a] = /^(\d{8})(?:-(\d{8}))?$/.exec(run) ?? fail();
      const end = iso(b);
      if (!validDate(iso(a)) || !validDate(end) || a > b) fail();
      for (let d = iso(a); d <= end; d = shift(d, 1)) {
        if (dates.length > 366) fail();
        dates.push(d);
      }
    }
    return { name, dates };
  });
}

// Adds check-ins to `data`, matched by name. `seen` lists the days that came in before,
// by category id: a day that you removed here does not come back with the next link.
export function importCheckins(data, checkins, seen = {}, date = today()) {
  const oldest = shift(date, -REMEMBER),
    next = {},
    added = [],
    missing = [];
  for (const [id, dates] of Object.entries(seen))
    next[id] = dates.filter((d) => d >= oldest);
  for (const { name, dates } of checkins) {
    const matches = data.habits.filter((h) => same(h.name, name));
    const habit = matches.find((h) => !h.archived) ?? matches[0];
    if (!habit) {
      missing.push(name);
      continue;
    }
    const known = new Set(next[habit.id]);
    let days = 0;
    for (const d of dates) {
      if (d > date || d < oldest || known.has(d)) continue;
      known.add(d);
      if (Object.hasOwn(habit.entries, d)) continue;
      habit.entries[d] = { note: "" };
      days++;
    }
    next[habit.id] = [...known].sort();
    if (days) added.push({ name: habit.name, days });
  }
  return { added, missing, seen: next };
}
