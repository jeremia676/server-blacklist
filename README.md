# Server-Blacklist

Öffentliche Liste von Minecraft-Servern, auf denen der Client **Cheats immer deaktiviert** — still, ohne
Chat-Hinweis und ohne Freischaltung. Der Client lädt diese Datei, vergleicht die Serveradresse und schaltet
bei einem Treffer alle Cheat-Module ab.

- **Seite:** <https://jeremia676.github.io/server-blacklist/> – mit Adress-Prüfer, der dieselbe
  Normalisierung wie der Client verwendet.
- **Rohdaten:** [`blacklist.json`](blacklist.json)

## Verhalten im Client

1. Beim Start und danach stündlich wird `blacklist.json` geladen und im Client-Ordner
   (`server-blacklist.json`) zwischengespeichert. Ist GitHub nicht erreichbar, gilt der Cache.
2. Beim Verbinden wird nur die Domain verglichen: Port und Protokoll sind egal, ein Eintrag gilt auch für
   alle Subdomains (`donutsmp.net` deckt `play.donutsmp.net` mit ab).
3. Treffer: alle Cheat-Module werden sofort deaktiviert und im ClickGUI ausgeblendet – es erscheint
   **keine Meldung**, und das Freischalt-Wort im Chat wird ignoriert. Das gilt, bis du den Server verlässt.
4. Beim Verlassen oder Kick bleiben Cheats deaktiviert; sie schalten sich nicht wieder von selbst ein.
   Die Adresse wird aus der aktiven Verbindung gelesen, damit ein alter Eintrag nicht hängen bleibt.

## Whitelist

`whitelist.json` schützt Server: was dort steht, bleibt immer spielbar und darf deshalb nicht gleichzeitig auf der
Blacklist stehen (die Prüfung bricht sonst ab). Ändern darf die Whitelist nur der Owner – ein Pull Request, der
`whitelist.json` anfasst, wird nie automatisch gemerged, und im Client gewinnt die Whitelist, falls ein Server
versehentlich auf beiden Listen landet.

Der Client lädt beide Dateien (`blacklist-url` und `whitelist-url` in `Config > Server Blacklist`).

## Einträge

```json
{
  "version": 1,
  "updated": "2026-12-08",
  "servers": [
    { "address": "donutsmp.net", "added": "2026-12-08", "note": "optional" },
    { "address": "example.org", "added": "2026-12-08" }
  ]
}
```

Regeln, die die Prüfung erzwingt:

- `address` ist die **Domain**, klein geschrieben, ohne Port und ohne `minecraft://` – z. B. `donutsmp.net`
- ein Eintrag gilt für die Domain **und alle Subdomains**, `play.donutsmp.net` extra einzutragen ist unnötig
- wird doch ein Port mitgeschickt (`play.example.net:25566`), ignoriert der Client ihn; die Prüfung merkt es an
- keine doppelten Adressen
- `note` optional, maximal 200 Zeichen
- `added` optional, `JJJJ-MM-TT`

## Hinzufügen

Über die [Website](https://jeremia676.github.io/server-blacklist/) – Formular ausfüllen, fertig, kein GitHub-Konto
nötig. Jede IP darf **10 Server pro Tag** eintragen, doppelte Einträge kosten kein Kontingent. Der Eintrag landet
sofort in `blacklist.json`.

Alternativ weiterhin per Pull Request:

1. [Datei bearbeiten](https://github.com/jeremia676/server-blacklist/edit/main/blacklist.json) — GitHub legt
   automatisch einen Fork und einen Pull Request an.
2. Einen Eintrag in `servers` ergänzen, Format oben.
3. Der Workflow prüft die Datei. Ändert der PR **nur Ergänzungen**, wird er automatisch gemerged.

Für den Pull Request braucht GitHub ein Konto — im Client selbst meldet sich niemand an, die Liste wird
anonym geladen.

## Entfernen

Löschen darf nur der Owner. Ein PR, der einen bestehenden Eintrag entfernt oder verändert, wird deshalb
**nicht** automatisch gemerged, sondern bleibt zur Bestätigung offen und bekommt einen Kommentar.

## Warum eine eigene Liste

Server, die Mods per Schild- oder Amboss-Abfrage scannen, sind auf Dauer nicht verlässlich zu verstecken.
Statt dort gegen die Erkennung zu arbeiten, schaltet der Client die Cheats einfach ab — dieselbe Wirkung,
ohne Wettrüsten und ohne Überraschung für die anderen Spieler.

## Hinweis
Änderungen an `blacklist.json` sind nach ein bis fünf Minuten aktiv (GitHub-CDN); der Client lädt die Liste beim Start und danach stündlich neu.

## Backend (Direkteinträge)

Das Formular auf der Seite redet mit einem Cloudflare Worker (`backend/`), der das Tageslimit pro IP in KV zählt und
akzeptierte Domains per GitHub-API in `blacklist.json` schreibt. Deployen:

```bash
cd backend
npx wrangler login      # einmalig, kostenloses Konto
./deploy.sh             # legt KV an, setzt die Secrets und deployt
```

Danach die ausgegebene Worker-URL in `index.html` bei `const API = "…"` eintragen. Der Owner-Schlüssel, den
`deploy.sh` ausgibt, wird im Owner-Bereich der Seite eingetragen – damit lassen sich Whitelist-Einträge hinzufügen
und entfernen.
