# OVHcloud AI Endpoints für „Eigener Schlüssel“

Gelesen und ohne Schlüssel ausprobiert am 28.11.2026, für den Eintrag `OVH` in `packages/arrange/src/providers.ts`.
Anlass: Der Inhaber will DeepSeek anbieten, aber in der EU gerechnet (PLAN.md 7.2, Nr. 34). DeepSeeks eigene API
scheidet aus: Ihre Bedingungen (Abschnitt 2.2) verbieten, den Schlüssel im Browser zu verwenden, und DeepSeek
speichert in China.

## Ergebnis

| Frage | Antwort | Quelle |
|---|---|---|
| Adresse | `https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions` | Readme des Modells, Katalog |
| Modell | `DeepSeek-V4.1-Flash-1017`, live, kein Testdienst | `/v1/models`, Katalog |
| Preis je Million Tokens | 0,27 € gelesen, 1,08 € geschrieben (0,31 und 1,25 US-Dollar); Abrechnung monatlich danach | Katalog |
| Schlüssel | nur aus einem Public-Cloud-Projekt mit Zahlungsmittel | Getting started |
| Ort | Rechenzentren in der EU, laut Katalog Frankreich | Besondere Bedingungen, Anhang „AI Endpoints“ |
| Speicherung | keine: Eingaben und Antworten nur für die Dauer der Anfrage, weder gespeichert noch gesichert. Protokolle ohne Inhalt, mit Schlüssel und IP-Adresse (1 Jahr) | ebenda |
| Training | nein | ebenda |
| Schema der Antwort | `json_schema` mit `strict` | Katalog, OpenAPI des Routers |
| Nachdenken | an, solange nichts anderes gesagt ist; die Begründung steht in `message.reasoning` | Aufruf ohne Schlüssel |
| Abschalten des Nachdenkens | `reasoning_effort` steht im OpenAPI des Routers mit `none`; ob das bei diesem Modell wirkt, ist **nicht gesehen** | OpenAPI |
| Browser (CORS) | Preflight, 403, 200 und 429 tragen `access-control-allow-origin: *` | Aufrufe mit `Origin: https://ideabeam.de` |

## Was der Eintrag daraus macht

- Die Anfrage hat die Form der von Mistral (`ovhCall`): Schema, `temperature: 0`, `reasoning_effort: "none"` und
  `max_tokens` mit Platz für das Nachdenken (`thinks: true`, THINKING_RESERVE), falls `none` nicht wirkt.
- Fakten im Dialog: in der EU, dort nicht gespeichert, kein Training.
- Angeboten wird OVHcloud jeder Moderation, ohne Messung (PLAN.md 7.2, Nr. 35). Gemessen ist das Modell bei
  DeepSeek selbst (docs/messung-4b-deepseek.md), nicht bei OVHcloud. Wer Zahlen will: `OVH_API_KEY=… node
  scripts/measure-key.mjs ovh` zeigt die Güte bei OVHcloud und, an den geschriebenen Tokens, ob das Nachdenken aus
  ist.

## Nicht geprüft

- Ob `reasoning_effort: "none"` das Nachdenken abschaltet und ob `strict` durchgesetzt wird.
- Die Höchstzahl geschriebener Tokens (die Quellen nennen 262.144 und 384.000), die Umsatzsteuer, das genaue
  Rechenzentrum.
- `access-control-allow-headers: *` deckt `Authorization` nach dem Fetch-Standard nicht ab; Chromium und Firefox
  lassen es heute zu (wie in docs/ki-anbieter-4b.md, 3.3).

Nebenwirkung der Prüfung: Ein Aufruf ohne Schlüssel hat das anonyme Kontingent dieser IP-Adresse für das Modell bis
Jahresende verbraucht (ein Aufruf im Jahr). Aufrufe mit Schlüssel betrifft das nicht.

## Quellen

- Katalog: https://catalog.endpoints.ai.ovh.net/rest/v1/models_v2
- Modelle und OpenAPI: https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/models,
  https://oai.endpoints.kepler.ai.cloud.ovh.net/doc/DeepSeek-V4.1-Flash-1017/openapi.json
- Besondere Bedingungen (Fassung vom 18.11.2026), Anhang 10 „AI Endpoints“:
  https://contract.eu.ovhapis.com/1.0/pdf/Conditions_particulieres_OVH_Stack-gb.pdf
- Schlüssel anlegen: https://docs.ovhcloud.com/en/guides/public-cloud/ai-machine-learning/ai-endpoints-getting-started
- DeepSeeks Bedingungen, Abschnitt 2.2:
  https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html
