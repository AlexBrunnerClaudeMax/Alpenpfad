# AlpenPfad Schweiz 3.14

Einfache, sichere Alpen-App für Wanderer, Schneeschuhläufer und Skifahrer in der Schweiz. Läuft im Browser (auch installiert als App), auf dem Handy und auf dem Computer. Kein Konto, keine Werbung, alles Persönliche bleibt auf dem Gerät.

Online: https://alexbrunnerclaudemax.github.io/Alpenpfad/

## Funktionen (Stand 3.14.0)

- **Entdecken:** 1'093 Sommertouren (SchweizMobil, Geowege, 86 beliebte Klassiker), 1'489 Winterwanderungen und Schneeschuhtouren, 3'058 SAC-Skitouren, 76 Ausflugsziele, 85 Skigebiete. Sortiert nach Anreise, Wetter und Dauer. Badges trennen Kondition und Technik (z. B. «Kondition leicht · Bergweg T2»).
- **Tour:** genaue Linie, Höhenprofil (geglättet), Wetter am höchsten Punkt, Anreise mit ÖV oder Auto, Sperrungen von SchweizMobil, Hütten, Webcams, im Winter SLF-Lawinenbulletin passend zu den Höhen der Tour und Hinweis auf Wildruhezonen. Teilen, Merken, GPX-Export (alle Punkte mit Höhe), offline speichern.
- **Karte:** swisstopo-Landeskarte (Sommer/Winter), Luftbild, moderne Vektorkarte mit Relief, 3D. Ebenen: Wanderwege, Winterwege, Regen, Nebel, Schneehöhe, Webcams, Lawinen, steile Hänge (offizielle Legende), Wildruhezonen (BAFU), ÖV, Sehenswertes. Im Winter als Zusatz: Skigebiete (eigene blaue Symbole mit Name und Höhe, Ski-Knopf rechts auf der Karte) und Pistenplan (OpenSnowMap), beide standardmässig aus. «Kartenausschnitt offline puffern».
- **Route planen:** auf Wanderwegen (BRouter), geführt zu einem Ziel mit Haltestellen oder frei gezeichnet, Rückgängig, Höhenmeter mit Hysterese, Rundtour-Erkennung, Winterwarnung. GPX-Import (trkpt, rtept, wpt).
- **Wetter:** MeteoSchweiz-Modell ICON-CH über Open-Meteo, 48 Stunden und 16 Tage, Böen, Höhenwind (ca. 3000 m), Gewitterrisiko (Wettercode und CAPE), Regenradar mit Prognose (Grobraster, schonend für Open-Meteo), Schneehöhen der Messstationen, Webcams mit Livebild.
- **Meine:** gewählte Tour mit Packliste (Einträge löschbar), Merkliste, eigene und importierte Routen, Offline-Übersicht mit Löschen, Einstellungen (Hohe Kartenschärfe, Display wachhalten, KI, 1-Klick-Installation).
- **Unterwegs:** GPS-Spur wird laufend gespeichert (übersteht Neuladen), Fortschritt und Restzeit entlang der Route, Warnung «Abseits der Route» ab 80 m, Display wachhalten, gelaufene Spur als GPX.
- **Notruf:** immer ein Tipp entfernt. Koordinaten in LV95 und WGS84 mit Höhe, auch ohne GPS (letzter bekannter Standort oder Kartenmitte, klar gekennzeichnet), «Koordinaten kopieren» und «Notfall-SMS vorbereiten».
- **Planungs-KI:** gratis über Pollinations.ai, mit eigenem Claude-Schlüssel direkt bei Anthropic (Modell wählbar, Standard Claude Opus 5.5) oder über den eigenen Server `/api/ai`.

## Aufbau

- `index.html`, `css/app.css`, `vendor/` (MapLibre, Anthropic-SDK, QR-Code), 26 Module in `js/` plus `js/tilework.js` (Worker), `sw.js` (Offline, Zwischenspeicher).
- `data/` Kataloge (Touren pro Saison, Hütten, Ausflugsziele, Webcams, Skigebiete).
- `netlify/functions/ai.mjs` KI-Server (optional, braucht `ANTHROPIC_API_KEY`).

## Starten und bauen (Windows)

| Was | Wie |
|---|---|
| Lokal am PC | `start-server.bat` (nur dieser PC, 127.0.0.1) |
| Aufs Handy im Heim-WLAN | `Handy-App-Starten.bat` (Schalter `-Lan`, QR-Code auf `handy.html`) |
| Einzeldatei neu bauen | `powershell -ExecutionPolicy Bypass -File build-singlefile.ps1` → `AlpenPfad-Einzeldatei.html` |
| Alles prüfen | `powershell -ExecutionPolicy Bypass -File verify-all.ps1` (Syntax, kein Eszett, keine Emojis, Daten, Einzeldatei, `dist/`, Cloud-ZIP) |
| Deploy-Ordner | `node tools/build-dist.mjs` → `dist/` (nur die echten App-Dateien, auch für Capacitor) |

Der Proxy in `start-server.ps1` und `server.mjs` lässt nur http/https zu den Datenquellen der App durch (Whitelist).

## Datenquellen

swisstopo und geo.admin.ch (Karten, Höhen, Wanderwege, Hangneigung), BAFU (Wildruhezonen), SchweizMobil/ASTRA, transport.opendata.ch (Fahrplan), Open-Meteo mit MeteoSchweiz ICON-CH, MeteoSchweiz (Schneehöhen), SLF (Lawinenbulletin), RainViewer, Mapterhorn (Gelände), BRouter.de und OpenStreetMap, OpenSnowMap, Roundshot (Webcams), Wikipedia und Wikimedia Commons, Panoramax.

Routen, Wetter und Lawineninfos sind Planungshilfen. Im Notfall: Rega 1414 oder 112.
