# Solarplaner

Planungstool für Photovoltaik auf dem eigenen Dach: 3D-Ansicht mit echtem Schattenwurf, Regler für Uhrzeit, Monat, Aufstellwinkel und Anzahl der Module, Auswertung als Grafik, Tabelle und PDF.

Die Hausdaten im Ordner `daten/` sind verschlüsselt (AES-256-GCM, Schlüssel aus dem Passwort mit PBKDF2). Ohne Passwort lässt sich das Tool öffnen, aber es zeigt nichts an. Entschlüsselt wird nur im Browser.

## Dachanlage oder Balkonkraftwerk

Jedes Haus hat zwei getrennte Planungen. Bei der Dachanlage ist jede Fläche zunächst voll belegt. Mit weniger Modulen sucht das Tool die besten zusammenhängenden Plätze, ein Klick in der 3D-Ansicht ändert sie von Hand.

Beim Balkonkraftwerk begrenzt der Wechselrichter die Leistung in jeder Stunde auf 800 W. Über 2.000 Wp Modulleistung erscheint ein Hinweis. Module an Wand oder Geländer rechnet das Tool noch nicht.

## Modulgröße und Speichergröße

Länge, Breite und Leistung der Module lassen sich auf den Millimeter und auf 1 Wp genau eingeben, auch in cm oder m. Danach belegt das Tool alle Flächen neu. Die Angaben gelten für alle Häuser. Passen Leistung und Größe nicht zusammen, erscheint ein Hinweis.

Die Speichergröße gilt je Haus und je Art der Anlage: 1 bis 40 kWh bei der Dachanlage, 0,5 bis 10 kWh beim Balkonkraftwerk, als genauer Wert oder mit dem Schieber.

## Einzelne Module drehen

Auf flachen Flächen lässt sich jedes Modul einzeln drehen und neigen: Modul in der 3D-Ansicht anklicken oder unter „Einzelne Module drehen“ auswählen.

## Verbrauch, Speicher und Optimierung

Zu jedem Haus gehören ein Stromverbrauch und ein Tagesmuster, auf Wunsch auch ein Speicher. Das Tool zeigt, wie viel Solarstrom selbst genutzt, gespeichert oder eingespeist wird und welche Speichergröße sich wie auswirkt.

„Beste Aufstellung suchen“ vergleicht Winkel, Himmelsrichtungen, Verteilung der Module und die Ladeweise des Speichers. Es gibt drei Ziele: höchste Ersparnis, meister Eigenverbrauch oder meiste kWh. Der vorherige Stand lässt sich wiederherstellen.

## So wird gerechnet

- **Dächer:** Neigung und Ausrichtung aus Laserscan-Punkten, Lage am Luftbild ausgerichtet
- **Schatten:** Höhenmodell mit 50 cm Raster im Umkreis von 150 m, Bäume sind im Winter lichtdurchlässiger als im Sommer
- **Ertrag:** alle Stunden eines typischen Jahres, für jedes Modul einzeln, mit Temperatur, Wind und Schwachlicht
- **Verbrauch:** Standardlastprofil Haushalt (BDEW H0) in Stundenschritten. Kurze Verbrauchsspitzen fehlen darin, der echte Eigenverbrauch liegt meist etwas niedriger
- **Speicher:** rund 90 % Wirkungsgrad, Leistung gleich halbe Kapazität je Stunde. Vorausschauendes Laden rechnet mit perfekter Wettervorhersage
- **Wetter:** Satellitendaten SARAH-3, geeicht auf den Deutschen Wetterdienst (Mittel 2016–2025)

Statik, Dachzustand, Brandschutzabstände und die elektrische Auslegung prüft das Tool nicht.

## Dateien

| Datei | Aufgabe |
|---|---|
| `engine.js` | Sonnenstand, Schatten, Modulbelegung, Ertrag |
| `speicher.js` | Stromverbrauch, Speicher, Eigenverbrauch |
| `optimierer.js` | Sucht die beste Aufstellung |
| `scene.js` | 3D-Ansicht |
| `charts.js`, `report.js` | Diagramme und PDF-Bericht |
| `app.js`, `worker.js` | Bedienung, Rechnen im Hintergrund |
| `tresor.js` | Entschlüsselung |

## Quellen

Geobasis NRW (dl-de/zero-2-0), EUMETSAT CM SAF SARAH-3 und ERA5/Copernicus über Open-Meteo (CC BY 4.0), Deutscher Wetterdienst. Enthält [three.js](https://threejs.org) und [jsPDF](https://github.com/parallax/jsPDF), beide MIT-Lizenz.
