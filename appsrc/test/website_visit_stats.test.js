"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  visitRange,
  summarizeVisits,
  dayFormat,
} = require("../website_visit_stats");
const { locateVisit } = require("../visit_geolocation");

test("la migración conserva visitas antiguas, cruza meses y completa días sin visitas", async () => {
  const persistence = require("../persistent_store_v17");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "visit-migration-"));
  const file = path.join(directory, "state.json");
  persistence.config(file);
  fs.writeFileSync(
    file + ".visits.json",
    JSON.stringify({ "2026-01-31": 5, "2026-02-01": 2 }),
  );
  await persistence.websiteVisits(true, {
    day: "2026-02-02",
    location: { country: "ES", region: "Canarias", city: "Tuineje" },
  });
  await persistence.websiteVisits(true, { day: "2026-02-02" });
  const result = await persistence.websiteVisits(false, {
    day: "2026-02-02",
    from: "2026-01-31",
    to: "2026-02-03",
  });
  assert.equal(result.total, 9);
  assert.equal(result.month, 4);
  assert.equal(result.periodTotal, 9);
  assert.deepEqual(
    result.daily.map((row) => row.visits),
    [0, 2, 2, 5],
  );
  assert.deepEqual(result.monthly, [
    { month: "2026-02", visits: 4 },
    { month: "2026-01", visits: 5 },
  ]);
  assert.equal(result.locations.find((row) => !row.country).visits, 8);
  assert.equal(
    result.locations.find((row) => row.city === "Tuineje").visits,
    1,
  );
  assert.ok(!fs.readFileSync(file + ".visits.json", "utf8").includes("ip"));
  const filtered = await persistence.websiteVisits(false, {
    from: "2026-02-02",
    to: "2026-02-02",
  });
  assert.equal(filtered.periodTotal, 2);
  assert.equal(filtered.total, 9);
  fs.rmSync(directory, { recursive: true });
});

test("rangos y fechas se validan y el día se calcula en Canarias", () => {
  assert.equal(
    dayFormat.format(new Date("2026-07-01T23:30:00Z")),
    "2026-07-02",
  );
  assert.deepEqual(visitRange({}, "2026-03-01"), {
    from: "2026-01-31",
    to: "2026-03-01",
  });
  for (const range of [
    { from: "2026-02-30" },
    { from: "2026-03-02", to: "2026-03-01" },
    { from: "2000-01-01", to: "2026-01-01" },
    { from: ["2026-01-01"] },
  ]) {
    assert.throws(() => visitRange(range), { status: 400 });
  }
  const result = summarizeVisits({}, [], {
    from: "2026-02-01",
    to: "2026-02-02",
  });
  assert.equal(result.locations.length, 0);
  assert.equal(result.daily.length, 2);
});

test("la ubicación falla sin perder la visita y las direcciones privadas no se consultan", async () => {
  const original = global.fetch;
  let calls = 0;
  global.fetch = async () => {
    calls++;
    throw Error("timeout");
  };
  try {
    for (const ip of [
      "127.0.0.1",
      "::1",
      "10.0.0.1",
      "::ffff:192.168.1.1",
      "not-an-ip",
    ])
      assert.deepEqual(await locateVisit(ip), {});
    assert.equal(calls, 0);
    assert.deepEqual(await locateVisit("8.8.8.8"), {});
    assert.deepEqual(await locateVisit("8.8.8.8"), {});
    assert.equal(calls, 1);
    global.fetch = async () =>
      new Response(
        JSON.stringify({
          country_code: "ES",
          region: "Canarias",
          city: "Tuineje",
        }),
        { status: 200 },
      );
    assert.deepEqual(await locateVisit("1.1.1.1"), {
      country: "ES",
      region: "Canarias",
      city: "Tuineje",
    });
  } finally {
    global.fetch = original;
  }
});
