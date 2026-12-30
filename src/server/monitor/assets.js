const path = require("node:path");
const lucide = require("lucide");

// Serve a single local SVG sprite. Names below are Lucide component names.
const names = [
  "LayoutDashboard",
  "Bell",
  "Globe",
  "Link2",
  "Cpu",
  "CalendarDays",
  "RefreshCw",
  "ChevronRight",
  "ArrowRight",
  "ArrowUpRight",
  "Download",
  "Play",
  "Settings2",
  "CircleCheck",
  "CircleAlert",
  "TriangleAlert",
  "Gauge",
  "Check",
  "Clock3",
  "X",
  "Menu",
  "FileSpreadsheet",
  "ClipboardList",
  "RotateCcw",
  "ListChecks",
  "ExternalLink",
  "CalendarClock",
  "ShieldCheck",
  "ShoppingBag",
  "TrendingDown",
  "HeartPulse",
  "SearchCheck",
  "Sparkles",
  "House",
  "Image",
  "Video",
  "Stamp",
  "Code",
  "Images",
  "Languages",
  "FileUp",
  "FileText",
  "Package",
  "MapPin",
  "NotebookPen",
  "Tags",
  "Search",
  "History",
  "Files",
  "Cloud",
  "Wrench",
];

function symbol(name) {
  const nodes = lucide[name].map(([type, attrs]) => {
    const attributes = Object.entries(attrs)
      .map(([key, value]) => `${key}="${value}"`)
      .join(" ");
    return `<${type} ${attributes}/>`;
  });
  return `<symbol id="${name}" viewBox="0 0 24 24">${nodes.join("")}</symbol>`;
}

function registerAssets(app) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg">${names.map(symbol).join("")}</svg>`;
  app.get("/icons.svg", (_, res) => res.type("svg").send(svg));
  app.get("/manrope.woff2", (_, res) =>
    res.sendFile(
      path.resolve(
        __dirname,
        "../../../node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2",
      ),
    ),
  );
}

module.exports = { registerAssets };
