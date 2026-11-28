# Messung Etappe 4b: „Ordnen“ mit einem eigenen Schlüssel bei DeepSeek

Gemessen am 28.11.2026 mit `scripts/measure-key.mjs deepseek`, Modell `deepseek-flash` ohne Nachdenken, mit dem
Schlüssel des Betreibers, der den Lauf selbst gestartet hat. Rohdaten:
[`messung/roh/schluessel-deepseek.json`](messung/roh/schluessel-deepseek.json).

**Nur zum Messen.** DeepSeek rechnet in China. Der Betreiber hat am 28.11.2026 entschieden, DeepSeek nur zu messen und
nicht in der App anzubieten: Es steht in keiner Liste der App, und die Content-Security-Policy lässt einen Browser
`api.deepseek.com` nicht erreichen (`packages/arrange/src/providers.ts`, `DEEPSEEK`).

**Ergebnis:** DeepSeek hält die Abnahme (ARI mindestens 0,7 auf beiden Testwänden) deutlich, und schneller als jedes
bisher gemessene Modell: 4 bis 5 Sekunden für 250 Zettel.

## 1 Ergebnisse

Je Testwand 250 Zettel, Titel auf Deutsch, Reihenfolge 1, zwei Läufe hintereinander.

| Wand | Lauf | ARI | Richtig | Ohne Gruppe | Dauer | Aufrufe | Tokens gelesen + geschrieben |
|---|---|---|---|---|---|---|---|
| Onboarding | 1 | 0,81 | 0,93 | 0 % | 4,1 s | 6 | 16.766 + 1.315 |
| Onboarding | 2 | 0,79 | 0,92 | 0 % | 4,3 s | 6 | 16.621 + 1.284 |
| Stadtteil | 1 | 0,92 | 0,96 | 0 % | 5,3 s | 6 | 17.632 + 1.486 |
| Stadtteil | 2 | 0,88 | 0,98 | 0 % | 4,6 s | 6 | 17.342 + 1.425 |

Kein Aufruf blieb ohne Antwort, keine Antwort fiel durch die Prüfung. Zum Vergleich Cloudflares Modell im Produkt
(`messung-4a.md`): ARI 0,81 bis 0,91, 10 bis 22 Sekunden.

**Was danebenlag:** Auf der Onboarding-Wand teilt DeepSeek das Thema „erste Aufgaben“ in zwei Gruppen („Klare Pläne
und Ziele“ und „Erste echte Aufgaben“), und die erste nimmt einige Zettel anderer Themen auf. Auf der Stadtteil-Wand
macht es aus fünf Themen sechs Gruppen: einmal eine kleine Gruppe „Familien, Kinder und Jugend“ (12 Zettel), einmal
„Mängel“ geteilt in Meldungen und Sicherheit.

## 2 Was ein Lauf kostet

Rund 17.000 Tokens gelesen und 1.400 geschrieben je Wand. Zum Preis der Stoßzeiten (0,30 und 1,20 US-Dollar je
Million, Montag bis Freitag 01 bis 04 und 06 bis 10 Uhr UTC) sind das etwa 0,7 Cent, sonst die Hälfte. Gelesen am
28.11.2026 auf api-docs.deepseek.com.

## 3 Wie DeepSeek gefragt wird

Dieselben Prompts und dieselbe Prüfung wie bei den anderen Anbietern, mit einem Unterschied: DeepSeeks API nimmt für
die Antwort kein Schema an, nur `response_format: json_object`. Das Schema steht deshalb am Ende des System-Prompts
(`packages/arrange/src/provider-calls.ts`, `deepseekCall`). Die Prüfung jeder Antwort ist dieselbe; sie hat in den
vier Läufen nichts verworfen.

## 4 Ein Lauf, der nicht zählt

Der erste Lauf ging mit `--board both`: beide Wände als eine, 500 Zettel in zehn Themen unter der Frage der
Onboarding-Wand. Die App bildet höchstens sechs Gruppen, also kann das kein Modell lösen: DeepSeek legte alle 250
Stadtteil-Zettel in eine Gruppe, ARI 0,27. Die Abnahme misst jede Wand für sich; der Lauf steht nur der
Vollständigkeit halber in den Rohdaten.

## 5 Nicht geprüft

- Titel auf Englisch (`--lang en`) und die schmutzigen Zettel (`--dirty`).
- Mehr als zwei Läufe und andere Reihenfolgen (`--seed`).
- Ob DeepSeek Antworten an einen Browser lesbar zurückgibt (CORS): Für die App ist das nicht nötig, solange DeepSeek
  dort nicht angeboten wird.
