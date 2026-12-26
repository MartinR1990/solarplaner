# Solarplaner

Planungstool für Photovoltaik auf dem eigenen Dach: 3D-Ansicht mit echtem Schattenwurf, Regler für Uhrzeit, Monat und Aufstellwinkel, Auswertung als Grafik, Tabelle und PDF.

Die Hausdaten im Ordner `daten/` sind verschlüsselt (AES-256-GCM, Schlüssel aus dem Passwort mit PBKDF2). Ohne Passwort lässt sich das Tool öffnen, aber es zeigt nichts an. Entschlüsselt wird nur im Browser.

## So wird gerechnet

- **Dächer:** Neigung und Ausrichtung aus Laserscan-Punkten, Lage am Luftbild ausgerichtet
- **Schatten:** Höhenmodell mit 50 cm Raster im Umkreis von 150 m, Bäume sind im Winter lichtdurchlässiger als im Sommer
- **Ertrag:** alle Stunden eines typischen Jahres, für jedes Modul einzeln, mit Temperatur, Wind und Schwachlicht
- **Wetter:** Satellitendaten SARAH-3, geeicht auf den Deutschen Wetterdienst (Mittel 2016–2025)

Statik, Dachzustand, Brandschutzabstände und die elektrische Auslegung prüft das Tool nicht.

## Dateien

| Datei | Aufgabe |
|---|---|
| `engine.js` | Sonnenstand, Schatten, Modulbelegung, Ertrag |
| `scene.js` | 3D-Ansicht |
| `charts.js`, `report.js` | Diagramme und PDF-Bericht |
| `app.js`, `worker.js` | Bedienung, Rechnen im Hintergrund |
| `tresor.js` | Entschlüsselung |

## Quellen

Geobasis NRW (dl-de/zero-2-0), EUMETSAT CM SAF SARAH-3 und ERA5/Copernicus über Open-Meteo (CC BY 4.0), Deutscher Wetterdienst. Enthält [three.js](https://threejs.org) und [jsPDF](https://github.com/parallax/jsPDF), beide MIT-Lizenz.
