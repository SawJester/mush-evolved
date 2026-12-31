// A printed document's Read window (#394): the rows travel on the item in the view (`ItemView.document`), so reading
// is client-only, free and private. Finola's lost analysis lists characters, some marked negative (not Mush); THE List
// (#266) lists characters with at least one Mush among them, or says none are left. A post-it shows the text its
// writer gave (actions/write_post_it.ts).

import { Dialog } from "@base-ui/react/dialog";
import type { CharacterId, DocumentState, ItemId } from "@mush2/shared";
import { type ReactNode, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { bustIcon } from "../art/assets.ts";
import { useNames } from "../i18n/names.ts";
import { FramedDialog } from "./FramedDialog.tsx";
import { ReportIconButton, useReportActions } from "./ReportDialog.tsx";

/**
 * The Read button (in the Inspect panel's action list, styled like the actions) and the window it opens, framed like a
 * terminal (terminal.css: the pale card under the deeper cyan title bar, the ID card's stock). Opening is single-click: it
 * spends nothing.
 */
export function DocumentReader({ document, item }: { document: DocumentState; item: ItemId }) {
  const { t } = useTranslation();
  const names = useNames();
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger>{t(($) => $.document.read)}</Dialog.Trigger>
      {document.kind === "post_it" ? (
        <PostItWindow text={document.text} item={item} />
      ) : document.kind === "lost_analysis" ? (
        <FramedDialog className="document-popup" heading={t(($) => $.document.lostAnalysisTitle)} closeLabel={t(($) => $.document.close)}>
          <Dialog.Description className="document-headline">{t(($) => $.document.lostAnalysisHeadline)}</Dialog.Description>
          <ul className="document-rows">
            {document.rows.map((row) => (
              <DocumentRow key={row.character} character={row.character}>
                {row.negative && <strong className="document-negative">{t(($) => $.document.negative)}</strong>}
              </DocumentRow>
            ))}
          </ul>
        </FramedDialog>
      ) : (
        <FramedDialog className="document-popup" heading={t(($) => $.document.theListTitle)} closeLabel={t(($) => $.document.close)}>
          <Dialog.Description className="document-headline">
            {document.characters.length === 0
              ? t(($) => $.document.theListNoMush)
              : document.characters.length === 1
                ? t(($) => $.document.theListCertainty, { name: names.character(document.characters[0]!) })
                : t(($) => $.document.theListHeadline)}
          </Dialog.Description>
          {document.characters.length > 0 && (
            <ul className="document-rows">
              {document.characters.map((character) => (
                <DocumentRow key={character} character={character} />
              ))}
            </ul>
          )}
        </FramedDialog>
      )}
    </Dialog.Root>
  );
}

/** A post-it's window, with Report beside its title; a blank one has nothing to report (#978). */
function PostItWindow({ text, item }: { text: string; item: ItemId }) {
  const { t } = useTranslation();
  const reportText = useReportActions()?.reportText;
  const textRef = useRef<HTMLParagraphElement>(null);
  const report = reportText && text !== "" && (
    <ReportIconButton label={t(($) => $.report.titlePostIt)} onClick={() => reportText({ targetKind: "post_it", item }, text)} />
  );
  return (
    // The text takes the focus, or Report would, as the window's first control.
    <FramedDialog
      className="document-popup"
      heading={t(($) => $.document.postItTitle)}
      closeLabel={t(($) => $.document.close)}
      actions={report}
      initialFocus={textRef}
    >
      <Dialog.Description ref={textRef} tabIndex={-1} className={text ? "document-headline post-it-text" : "document-headline sub"}>
        {text || t(($) => $.document.postItBlank)}
      </Dialog.Description>
    </FramedDialog>
  );
}

/** One named character on a document: their bust and name, then anything the document marks them with. */
function DocumentRow({ character, children }: { character: CharacterId; children?: ReactNode }) {
  const names = useNames();
  return (
    <li className="document-row">
      <img src={bustIcon(character)} alt="" />
      <span className="document-name">{names.character(character)}</span>
      {children}
    </li>
  );
}
