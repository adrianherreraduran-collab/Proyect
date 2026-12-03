(() => {
  const countryNames = new Intl.DisplayNames(["es"], { type: "region" });
  const number = (value) => Number(value || 0).toLocaleString("es-ES");
  let revision = 0;
  function dateLabel(value) {
    return new Date(value + "T12:00:00Z").toLocaleDateString("es-ES");
  }
  function table(title, headings, rows) {
    const section = document.createElement("section");
    const heading = document.createElement("h3");
    heading.textContent = title;
    section.append(heading);
    const scroll = document.createElement("div");
    scroll.className = "visit-table-scroll";
    scroll.tabIndex = 0;
    const element = document.createElement("table");
    const thead = element.createTHead();
    const header = thead.insertRow();
    headings.forEach((label) => {
      const th = document.createElement("th");
      th.scope = "col";
      th.textContent = label;
      header.append(th);
    });
    const tbody = element.createTBody();
    for (const values of rows) {
      const row = tbody.insertRow();
      for (const value of values) row.insertCell().textContent = value;
    }
    if (!rows.length) {
      const cell = tbody.insertRow().insertCell();
      cell.colSpan = headings.length;
      cell.textContent = "Sin visitas en este período";
    }
    scroll.append(element);
    section.append(scroll);
    return section;
  }
  window.loadWebsiteVisits = async function () {
    const card = document.getElementById("websiteVisits");
    const detail = document.getElementById("websiteVisitDetail");
    if (session?.user?.role !== "admin") {
      card.hidden = detail.hidden = true;
      return;
    }
    const current = ++revision;
    card.hidden = detail.hidden = false;
    const status = document.getElementById("visitStatus");
    const from = document.getElementById("visitFrom");
    const to = document.getElementById("visitTo");
    const tables = document.getElementById("visitTables");
    status.textContent = "Cargando visitas…";
    tables.replaceChildren();
    const query = new URLSearchParams();
    if (from.value) query.set("from", from.value);
    if (to.value) query.set("to", to.value);
    try {
      const data = await api("/api/admin/website-visits?" + query);
      if (current !== revision) return;
      from.value = data.from;
      to.value = data.to;
      document.getElementById("websiteVisitsToday").textContent = number(
        data.today,
      );
      document.getElementById("websiteVisitsTotal").textContent = number(
        data.total,
      );
      document.getElementById("websiteVisitsMonth").textContent = number(
        data.month,
      );
      status.textContent =
        number(data.periodTotal) +
        " visitas del " +
        dateLabel(data.from) +
        " al " +
        dateLabel(data.to);
      tables.append(
        table(
          "Por día",
          ["Fecha", "Visitas"],
          data.daily.map((row) => [dateLabel(row.day), number(row.visits)]),
        ),
        table(
          "Por mes",
          ["Mes", "Visitas"],
          data.monthly.map((row) => [
            new Date(row.month + "-01T12:00:00Z").toLocaleDateString("es-ES", {
              month: "long",
              year: "numeric",
            }),
            number(row.visits),
          ]),
        ),
        table(
          "Ubicación aproximada",
          ["País", "Región", "Ciudad", "Visitas"],
          data.locations.map((row) => [
            row.country ? countryNames.of(row.country) : "Sin ubicación",
            row.region || "—",
            row.city || "—",
            number(row.visits),
          ]),
        ),
      );
    } catch (error) {
      if (current === revision)
        status.textContent = error.message || "Contador no disponible";
    }
  };
  const visitDetail = document.getElementById("websiteVisitDetail");
  const visitCard = document.getElementById("websiteVisits");
  visitCard.addEventListener("click", () => {
    visitDetail.open = true;
    visitCard.setAttribute("aria-expanded", "true");
    visitDetail.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  visitDetail.addEventListener("toggle", () => {
    visitCard.setAttribute("aria-expanded", String(visitDetail.open));
  });
  document.getElementById("visitFilter").addEventListener("submit", (event) => {
    event.preventDefault();
    window.loadWebsiteVisits();
  });
  document.getElementById("visitYear").addEventListener("click", () => {
    const end =
      document.getElementById("visitTo").value ||
      new Intl.DateTimeFormat("sv-SE", { timeZone: "Atlantic/Canary" }).format(
        new Date(),
      );
    document.getElementById("visitTo").value = end;
    const start = new Date(end.slice(0, 7) + "-01T12:00:00Z");
    start.setUTCMonth(start.getUTCMonth() - 11);
    document.getElementById("visitFrom").value = start
      .toISOString()
      .slice(0, 10);
    window.loadWebsiteVisits();
  });
})();
