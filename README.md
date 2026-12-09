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
