// TemplateChoice.tsx: „Vorlage“ on `/neu` and in the wall's dialog „Vorlage“ (PLAN.md 7.2, no. 36): one group of option
// fields, „Ohne Vorlage“ first, then every template of the catalogue (packages/shared, domain/template.ts). Every row
// shows, in this order: the option field with the template's name as its label; under it its short description, which
// a screen reader reads with the name (`aria-describedby`); and a small preview of its fields as they lie on the
// surface, a drawing for the eye (`aria-hidden`), with the fields' titles as a line of text beside it that the screen
// reader reads too. No template carries a third party's name (templates/texts.ts).
import { useTranslation } from "react-i18next";
import { TEMPLATE_IDS, TEMPLATES, templateTexts, type TemplateId, type TemplateLanguage } from "@ideabeam/shared";

type Props = {
  lang: TemplateLanguage;
  /** the template chosen, or null: „Ohne Vorlage“ */
  value: TemplateId | null;
  onChange(template: TemplateId | null): void;
  /** the ids are made from it: `/neu` and the dialog may stand on one page */
  id: string;
  /** in the dialog „Vorlage“, whose text says what a template does: no line of help under the legend */
  bare?: boolean;
};

export function TemplateChoice({ lang, value, onChange, id, bare = false }: Props) {
  const { t } = useTranslation();
  const part = (template: string, what: string) => `${id}-${template}-${what}`;
  return (
    <fieldset className="app-templates" aria-describedby={bare ? undefined : `${id}-help`}>
      <legend className="sb-field__label">{t("template.legend")}</legend>
      {!bare && (
        <p className="sb-field__help" id={`${id}-help`}>
          {t("template.help")}
        </p>
      )}
      <ul className="sb-list">
        <li className="app-method" data-template="none">
          <label className="sb-radio app-method__choice">
            <input
              type="radio"
              name={id}
              value=""
              checked={value === null}
              onChange={() => onChange(null)}
              aria-describedby={part("none", "short")}
            />
            <span className="app-method__name">{t("template.none")}</span>
          </label>
          <p className="app-method__short" id={part("none", "short")}>
            {t("template.noneShort")}
          </p>
        </li>
        {TEMPLATE_IDS.map((template) => {
          const texts = templateTexts(lang, template);
          const { fields, columns } = TEMPLATES[template];
          const titles = fields.map((key) => texts.fields[key]?.title ?? key);
          return (
            <li key={template} className="app-method" data-template={template}>
              <label className="sb-radio app-method__choice">
                <input
                  type="radio"
                  name={id}
                  value={template}
                  checked={value === template}
                  onChange={() => onChange(template)}
                  aria-describedby={`${part(template, "short")} ${part(template, "fields")}`}
                />
                <span className="app-method__name">{texts.name}</span>
              </label>
              <p className="app-method__short" id={part(template, "short")}>
                {texts.short}
              </p>
              <div className="app-template__preview">
                {/* the fields as they lie on the surface, small: for the eye; the line beside it says the same */}
                <div
                  className="app-template__boxes"
                  aria-hidden="true"
                  style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
                >
                  {titles.map((title, at) => (
                    <span key={fields[at]} className="app-template__box">
                      {title}
                    </span>
                  ))}
                </div>
                <p className="sb-visually-hidden" id={part(template, "fields")}>
                  {t("template.fields", { fields: titles.join(", ") })}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}
