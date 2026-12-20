// The asset attribution (CC BY-NC-SA), the non-commercial promise, credit for the mechanics adapted from eMush and Mush: Respored and the AGPL source link: a footer at the bottom of the lobby, and in
// the game at the top of the settings dialog (`as="p"`), under its header, where every player looks sooner or later.

import { Trans, useTranslation } from "react-i18next";

export function Credits({ className, as: Tag = "footer" }: { className?: string; as?: "footer" | "p" }) {
  const { t } = useTranslation();
  return (
    <Tag className={className ? `credits ${className}` : "credits"}>
      <Trans
        i18nKey={($) => $.credits.text}
        components={{
          mush: <em />,
          archive: <a href="https://github.com/motion-twin/WebGamesArchives" />,
          license: <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" />,
        }}
      />{" "}
      {t(($) => $.credits.nonCommercial)}{" "}
      <Trans
        i18nKey={($) => $.credits.mechanics}
        components={{
          emush: <a href="https://emush.eternaltwin.org/" />,
          respored: <a href="https://mushrespored.miraheze.org/" />,
        }}
      />
      {" "}
      <Trans
        i18nKey={($) => $.credits.source}
        components={{
          source: <a href="https://github.com/nearbear/mush-evolved" />,
          agpl: <a href="https://www.gnu.org/licenses/agpl-3.0.html" />,
        }}
      />
    </Tag>
  );
}
