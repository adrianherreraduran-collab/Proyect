"use strict";
const dayFormat = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Atlantic/Canary",
});
function visitRange(query = {}, today = dayFormat.format(new Date())) {
  const end = query.to || today;
  const previous = new Date(today + "T12:00:00Z");
  previous.setUTCDate(previous.getUTCDate() - 29);
  const start = query.from || previous.toISOString().slice(0, 10);
  const valid = (value) =>
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
  if (
    !valid(start) ||
    !valid(end) ||
    start > end ||
    (Date.parse(end) - Date.parse(start)) / 86400000 > 3660
  ) {
    const error = new Error(
      "Elige fechas válidas y un intervalo máximo de diez años.",
    );
    error.status = 400;
    throw error;
  }
  return { from: start, to: end };
}
function summarizeVisits(
  days,
  locations,
  range,
  today = dayFormat.format(new Date()),
) {
  const daily = [],
    monthly = new Map(),
    grouped = new Map();
  for (
    let cursor = new Date(range.from + "T12:00:00Z");
    cursor.toISOString().slice(0, 10) <= range.to;
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  ) {
    const day = cursor.toISOString().slice(0, 10),
      visits = Number(days[day] || 0),
      month = day.slice(0, 7);
    daily.push({ day, visits });
    monthly.set(month, (monthly.get(month) || 0) + visits);
  }
  const periodTotal = daily.reduce((sum, row) => sum + row.visits, 0);
  for (const row of locations) {
    if (row.day < range.from || row.day > range.to) continue;
    const key = JSON.stringify([
      row.country || "",
      row.region || "",
      row.city || "",
    ]);
    const value = grouped.get(key) || {
      country: row.country || "",
      region: row.region || "",
      city: row.city || "",
      visits: 0,
    };
    value.visits += Number(row.visits);
    grouped.set(key, value);
  }
  const unlocated =
    periodTotal -
    [...grouped.values()].reduce((sum, row) => sum + row.visits, 0);
  if (unlocated > 0) {
    const key = JSON.stringify(["", "", ""]);
    const value = grouped.get(key) || {
      country: "",
      region: "",
      city: "",
      visits: 0,
    };
    value.visits += unlocated;
    grouped.set(key, value);
  }
  return {
    today: Number(days[today] || 0),
    month: Object.entries(days)
      .filter(([date]) => date.startsWith(today.slice(0, 7)))
      .reduce((sum, [, count]) => sum + Number(count), 0),
    total: Object.values(days).reduce((sum, count) => sum + Number(count), 0),
    ...range,
    periodTotal,
    daily: daily.reverse(),
    monthly: [...monthly]
      .map(([month, visits]) => ({ month, visits }))
      .reverse(),
    locations: [...grouped.values()].sort((a, b) => b.visits - a.visits),
  };
}
module.exports = { visitRange, summarizeVisits, dayFormat };
