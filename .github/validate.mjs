/* Validates blacklist.json / whitelist.json and decides whether a pull request only adds entries. */

import { readFileSync, appendFileSync } from "node:fs";
import { dirname, join } from "node:path";

const ADDRESS = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:[0-9]{1,5})?$/;
const MAX_ENTRIES = 5000;

function fail(message) {
  console.error(`::error::${message}`);
  console.error(`\n✗ ${message}`);
  process.exit(1);
}

function out(key, value) {
  const line = `${key}=${value}\n`;
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, line);
  console.log(`${key}=${value}`);
}

function load(path) {
  let raw;
  try {
    raw = readFileSync(path, "utf8");
  } catch {
    fail(`${path} nicht gefunden.`);
  }

  try {
    return JSON.parse(raw);
  } catch (e) {
    fail(`${path} ist kein gültiges JSON: ${e.message}`);
  }
}

/* The list stores domains, so "play.example.net:25566" and "play.example.net" are the same server. */
function hostOf(address) {
  const [host] = address.split(":");
  return host.replace(/\.$/, "");
}

/* An entry covers its own domain and every subdomain of it. */
function covered(host, domain) {
  return host === domain || host.endsWith(`.${domain}`);
}

function normalize(list, path) {
  if (!list || typeof list !== "object" || Array.isArray(list)) fail(`${path}: Wurzel muss ein Objekt sein.`);
  if (list.version !== 1) fail(`${path}: "version" muss 1 sein.`);
  if (!Array.isArray(list.servers)) fail(`${path}: "servers" muss ein Array sein.`);
  if (list.servers.length > MAX_ENTRIES) fail(`${path}: zu viele Einträge (max ${MAX_ENTRIES}).`);

  const seen = new Map();

  for (const [i, entry] of list.servers.entries()) {
    const where = `${path}: servers[${i}]`;

    if (!entry || typeof entry !== "object" || Array.isArray(entry)) fail(`${where} muss ein Objekt sein.`);

    const address = entry.address;
    if (typeof address !== "string") fail(`${where}.address muss ein String sein.`);
    if (address !== address.toLowerCase()) fail(`${where}.address muss klein geschrieben sein: "${address}".`);
    if (!ADDRESS.test(address)) fail(`${where}.address ist keine gültige Adresse: "${address}".`);

    const host = hostOf(address);
    if (host !== address) console.log(`  · Port wird ignoriert, die Liste gilt für die ganze Domain: "${address}" → "${host}"`);

    if (seen.has(host)) fail(`${where}: "${host}" steht schon in servers[${seen.get(host)}].`);
    if (entry.note !== undefined && (typeof entry.note !== "string" || entry.note.length > 200))
      fail(`${where}.note: String, maximal 200 Zeichen.`);
    if (entry.added !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(entry.added)))
      fail(`${where}.added: Datum als JJJJ-MM-TT.`);

    seen.set(host, i);
  }

  // A domain already covers all of its subdomains, so a second entry for one is dead weight.
  for (const [host, i] of seen) {
    for (const [other, j] of seen) {
      if (i === j) continue;
      if (host.endsWith(`.${other}`))
        console.log(`  · servers[${i}] "${host}" ist schon von servers[${j}] "${other}" abgedeckt.`);
    }
  }

  return { hosts: [...seen.keys()], entries: list.servers.map((s) => JSON.stringify({ address: hostOf(s.address), note: s.note ?? null })) };
}

function checkConflicts(black, white, blackPath, whitePath) {
  for (const host of black) {
    for (const domain of white) {
      if (covered(host, domain))
        fail(`"${host}" steht in ${blackPath}, wird aber von "${domain}" aus ${whitePath} abgedeckt – ein Server kann nicht auf beiden Listen stehen.`);
      if (covered(domain, host))
        fail(`"${domain}" steht in ${whitePath}, deckt aber "${host}" aus ${blackPath} mit ab – ein Server kann nicht auf beiden Listen stehen.`);
    }
  }
}

const blackPath = process.argv[2] ?? "blacklist.json";
const basePath = process.argv[3];
const whitePath = process.argv[4] ?? join(dirname(blackPath), "whitelist.json");

const black = normalize(load(blackPath), blackPath);
if (black.entries.length === 0) fail(`${blackPath}: die Liste darf nicht leer sein.`);

let white = { hosts: [], entries: [] };
try {
  readFileSync(whitePath, "utf8");
  white = normalize(load(whitePath), whitePath);
} catch {
  console.log(`  · keine ${whitePath}, wird als leer behandelt.`);
}

checkConflicts(black.hosts, white.hosts, blackPath, whitePath);

if (basePath) {
  const base = normalize(load(basePath), basePath);
  const headSet = new Set(black.entries);
  const removed = base.entries.filter((entry) => !headSet.has(entry));

  if (removed.length) {
    out("additions_only", "false");
    out("removed", removed.length);
    console.log(`\n→ ${removed.length} Eintrag/Einträge entfernt oder geändert – Owner entscheidet.`);
    for (const entry of removed) console.log(`  - ${entry}`);
  } else {
    out("additions_only", "true");
    out("removed", 0);
    console.log(`\n→ nur Ergänzungen (${black.entries.length - base.entries.length} neu) – kann automatisch übernommen werden.`);
  }
}

console.log(`\n✓ ${black.entries.length} Einträge geprüft${white.entries.length ? `, ${white.entries.length} auf der Whitelist` : ""}.`);
