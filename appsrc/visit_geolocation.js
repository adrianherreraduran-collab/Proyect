"use strict";
const { isIP, BlockList } = require("node:net");
const { createHash } = require("node:crypto");
const blocked = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
])
  blocked.addSubnet(address, prefix);
for (const [address, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
  ["2001:db8::", 32],
])
  blocked.addSubnet(address, prefix, "ipv6");
const cache = new Map();
let active = 0;
async function locateVisit(address = "") {
  const ip = String(address).replace(/^::ffff:/i, "");
  const version = isIP(ip);
  if (!version || blocked.check(ip, version === 6 ? "ipv6" : "ipv4")) return {};
  const key = createHash("sha256").update(ip).digest("hex");
  const cached = cache.get(key);
  if (cached && cached.expires > Date.now()) return cached.value;
  if (active >= 4) return {};
  active += 1;
  try {
    const response = await fetch(
      "https://get.geojs.io/v1/ip/geo/" + encodeURIComponent(ip) + ".json",
      { signal: AbortSignal.timeout(1500), redirect: "error" },
    );
    if (!response.ok) throw new Error("Geolocation unavailable");
    const data = await response.json();
    const clean = (value) =>
      typeof value === "string" ? value.trim().slice(0, 120) : "";
    const value = {
      country: /^[A-Z]{2}$/.test(data.country_code || "")
        ? data.country_code
        : "",
      region: clean(data.region),
      city: clean(data.city),
    };
    cache.delete(key);
    cache.set(key, { value, expires: Date.now() + 3600000 });
    if (cache.size > 512) cache.delete(cache.keys().next().value);
    return value;
  } catch {
    cache.set(key, { value: {}, expires: Date.now() + 60000 });
    if (cache.size > 512) cache.delete(cache.keys().next().value);
    return {};
  } finally {
    active -= 1;
  }
}
module.exports = { locateVisit };
