# Kybernate – Website

Statische Seite für Kybernate. Die Seite ist auf **Englisch** (`lang="en"`), diese Beschreibung bleibt auf Deutsch. Sie hat keine Abhängigkeiten, braucht keinen Build-Schritt und lädt keine externen Ressourcen wie Fonts, CDNs oder Tracking.

Die Seite ist eine **Produktseite**: Sie erklärt, was Kybernate ist, was es tut, welche Vorteile es bringt und auf welchen Technologien es aufbaut. Versionen, Phasen und Entwicklungsstände gehören nicht auf die Seite; die stehen in `kybernate/ROADMAP.md` und im Plan. Als Plattform steht nur K3s auf der Seite, bis weitere Distributionen unterstützt werden. Das Aussehen (Farben, Typografie, Karten, Scroll-Animationen) bleibt unverändert.

```sh
open website/index.html          # direkt im Browser
# oder
python3 -m http.server -d website 8080
```

## Aufbau

| Datei | Inhalt |
| --- | --- |
| `index.html` | Inhalt und Struktur aller Abschnitte |
| `css/style.css` | Farbsystem, Layout, Szenen-Styles |
| `js/main.js` | Logo-Stack, Wettlauf in der Startup-Timeline, SVG-Szenen (Cluster, K3s), Navigation, Einblenden |
| `js/dashboard.js` | Interaktives Dashboard mit Beispieldaten (Oberfläche auf Englisch): fünf Nodes, zwei davon mit gleichem Profil, Snapshots pro Node mit Herkunft (gebaut oder aus der Registry) und nächster Start pro Model |
| `assets/kybernate-mark.svg` | Bildmarke (Siebeneck, Mond, drei Layer) |
| `assets/kybernate-logo-light.svg` / `-dark.svg` | Logo mit Schriftzug für helle und dunkle Hintergründe |
| `assets/favicon.svg` | Favicon (= Bildmarke) |

## Abschnitte

Jedes Thema steht an genau einer Stelle. Details wie der Lebenszyklus, die Formel des Bereitschaftsplaners, Multi-GPU und die Dienste der Distributionen gehören in die Doku im Repository `kybernate`, nicht auf die Seite.

1. **Intro und Modellzustände** (`#overview`, `#hot`, `#warm`, `#cold`): „Let models sleep. Keep GPUs busy.“ Rechts zerlegt sich das Logo in seine drei Schichten; Modell A wandert von der GPU über den RAM auf die Disk, Modell B übernimmt die GPU. Nur hier stehen die Zielzeiten je Stufe.
2. **Why Kybernate** (`#benefits`): vier Vorteile: mehr Modelle pro GPU, Sekunden statt Minuten, folgt dem Bedarf, passt zu Stack und Cluster.
3. **Speed** (`#timeline`): Kaltstart gegen die Ziele für Bereitschaft (RAM), Page-Cache und lokale Disk; die NVIDIA-Messung pro Prozess ist nur verlinkt.
4. **How it works** (`#stack`, `#cluster`, `#components`): Scrollytelling mit zwei GPU-Nodes in elf Schritten: Cluster, CRDs, Node-Agent, Reservierung, Runtime (inklusive Multi-GPU), Gateway, Leerlauf und Bereitschaftsplaner, Rollout über alle Nodes, Platz schaffen, Rebalancing, zurück aus dem RAM. Darunter die Komponenten mit je einem Satz und die Links auf die Charts.
5. **Snapshots** (`#registry`): drei Karten: Node-Profil, Registry (holen statt bauen, Prüfung, Aufräumen), Migration mit Fencing.
6. **Dashboard** (`#dashboard`): interaktive Demo mit Beispieldaten.
7. **Platforms** (`#platforms`, `#distros`): K3s, RKE2 und kubeadm je als 3-Node-Cluster in drei Schritten; Kybernate läuft oberhalb der Control Plane.
8. **Get started** (`#roadmap`): vier Schritte von GPU-Node bis zum ersten Model, Link auf GitHub.
9. **Footer:** Project foundations (cuda-checkpoint, CRIU) und die rechtlichen Links von CloudCourse.

Zahlen auf der Seite stammen nur aus den Quellen der Übersichtsseite (externe Kaltstart-Messung, Kybernate-Ziele, NVIDIA-Benchmark). Die Szenen sind schematisch, die Dashboard-Daten sind Beispiele. Eigene Labormessungen und Testumgebungen erscheinen hier nicht. Das Cold-Tier heißt „local disk“, NVMe steht nur als Empfehlung und beim hardwarespezifischen Ziel.

## Farbraum

Die Farben leiten sich aus der CloudCourse-Bildmarke ab (`cloudcourse.de/logos/bildmarke-farbe.svg`):

| Rolle | Wert |
| --- | --- |
| CloudCourse Navy | `#2e365f` (Siebeneck, Dashboard-Kopf) |
| CloudCourse Orange | `#d64f2d` (Layer 1, Akzente) |
| Orange (warm) | `#f0913f` / `#d2732a` (Layer 2) |
| Periwinkle (aus Navy abgeleitet) | `#6f7bb8` / `#4b5690` (Layer 3) |
| Papier | `#f5f1ea` (Mond) |
| Seitenhintergrund | `#151a35` |

Pakete in den Szenen haben eigene, helle Farben und nutzen nie die Temperaturfarben: `--req-qwen` (Cyan), `--req-mistral` (Lime), `--req-gemma` (Orchidee) für Requests je Modell, `--req` für Requests ohne Modellbezug, `--res` für Responses und `--api` (Gold) für API-Calls. Die Legenden unter den Szenen zeigen dieselben Farben.

Die drei Layer des Logos sind eine Temperaturskala und werden auf der ganzen Seite so verwendet: **Rot = hot** (Zustand im VRAM), **Orange = warm** (im RAM), **Blau = cold** (auf der lokalen Disk des Nodes). Die Tokens heißen `--hot`, `--warm` und `--cold`, für Text auf dem dunklen Hintergrund gibt es hellere Varianten (`--hot-ink`, `--warm-ink`, `--cold-ink`). Alle Farben stehen als CSS-Variablen in `:root` in `css/style.css`. Die Pool-Zugehörigkeit einer GPU ist bewusst neutral gehalten: Navy für den Kybernate-Pool, grau gestrichelt für den K8s-Pool.

## Szenen und Bewegung

Der Logo-Stack wird aus der Scroll-Position berechnet: Jedes Kapitel hat einen Haltepunkt, dazwischen wird weich übergeblendet.

Die SVG-Szenen bekommen pro Frame einen Scroll-Fortschritt `s`. Bei Abschnitten mit `.step`-Karten entspricht `s` dem Index der aktiven Karte plus dem bereits gescrollten Anteil, zum Beispiel `6.4` für Karte 7 zu 40 %. Pods fliegen über Wegpunkte (`track()`), Requests und API-Calls als Partikel entlang von Pfaden (`Flow`). Auf schmalen Screens zoomt eine Kamera den `viewBox` auf den Bereich, um den es im aktiven Schritt geht, und der Text der Karte erscheint unter der Grafik.

Bei `prefers-reduced-motion` springt der Stack direkt in den Zustand des aktuellen Kapitels, die Timeline zeigt sofort das Endbild, Partikel und Dauer-Animationen entfallen. Die scrollgesteuerten Zustände der Szenen bleiben.

Die Navigation blendet unter 1400 px Platforms aus, unter 1080 px zusätzlich Speed und Snapshots, unter 900 px die ganze Leiste. Die Tiers sind über die Legende unter dem Logo erreichbar.

## Urheberschaft und Lizenz

Die Seite stammt von Andre Lohmann (<lohmann.andre@gmail.com>) und wird von der [CloudCourse GmbH](https://cloudcourse.de/) veröffentlicht.

© 2026 CloudCourse GmbH. Alle Rechte vorbehalten.

## GitHub Pages

Die Seite liegt im Repository `kybernate/kybernate.io` und wird von dort ausgeliefert.

1. **Quelle:** Unter **Settings → Pages** „Deploy from a branch“ wählen, Branch `main`, Ordner `/(root)`.
2. **Domain:** Die Datei `CNAME` enthält `kybernate.io`. Unter **Custom domain** steht dieselbe Domain.
3. **Jekyll:** `.nojekyll` schaltet Jekyll ab. Die Dateien werden unverändert ausgeliefert.
