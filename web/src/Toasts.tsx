// Transient messages (rate limits, rejected actions). The viewport is portaled and fixed-positioned,
// so showing one never shifts the layout.

import { Toast } from "@base-ui/react/toast";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { CloseButton } from "./hud/CloseButton.tsx";

const toastManager = Toast.createToastManager();

/**
 * Distinct messages stack up to the provider's limit; repeating an identical message replaces the existing one
 * (closing first so a limited copy re-enters at the top with a fresh timer) instead of filling slots with duplicates.
 */
function show(message: string, type: "error" | "warning" | "success"): void {
  const id = `${type}\0${message}`;
  toastManager.close(id);
  toastManager.add({ id, description: message, type, timeout: 4000 });
}
export const showError = (message: string): void => show(message, "error");
export const showSuccess = (message: string): void => show(message, "success");
export const showWarning = (message: string): void => show(message, "warning");

export type ToastLink = { label: string; href: string };
/** The text of a `showNotice` toast. `automatic` marks it as an automatic message: no person decided it. */
type NoticeText = { heading: ReactNode; body: ReactNode; automatic?: boolean };
type ToastData = { link?: ToastLink; notice?: NoticeText };

/**
 * A notice that stays until acted on, with one button and an optional link (web/src/buildCheck.ts). The transient
 * toasts above only ever close their own, so they can show beside this without replacing it.
 */
export function showUpdateAvailable(message: string, actionLabel: string, onAction: () => void, link?: ToastLink): void {
  toastManager.add({
    description: message,
    type: "update",
    timeout: 0,
    priority: "high",
    actionProps: { children: actionLabel, onClick: onAction },
    ...(link ? { data: { link } satisfies ToastData } : {}),
  });
}

/**
 * A notice from the site about the player's account that stays until its × is pressed (sanctions/AccountNotices.tsx). Returns a function that takes it away without calling `onClose`.
 */
export function showNotice({ id, heading, body, automatic, onClose }: NoticeText & { id: string; onClose: () => void }): () => void {
  let withdrawn = false;
  toastManager.add({
    id,
    type: "notice",
    timeout: 0,
    priority: "high",
    data: { notice: { heading, body, automatic } } satisfies ToastData,
    onClose: () => {
      if (!withdrawn) onClose();
    },
  });
  return () => {
    withdrawn = true;
    toastManager.close(id);
  };
}

function NoticeContent({ notice, onClose }: { notice: NoticeText; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <>
      <div className="toast-notice-head">
        <div>
          {notice.automatic && <span className="toast-notice-label">{t(($) => $.common.automaticMessage)}</span>}
          <Toast.Title className="toast-notice-heading">{notice.heading}</Toast.Title>
        </div>
        <CloseButton onClose={onClose} />
      </div>
      <Toast.Description className="toast-notice-body" render={<div />}>
        {notice.body}
      </Toast.Description>
    </>
  );
}

function ToastList() {
  const { toasts } = Toast.useToastManager<ToastData>();
  return toasts.map((toast) => {
    const notice = toast.data?.notice;
    if (notice) {
      // No swiping it away: its text can scroll, and only the × should close it.
      return (
        <Toast.Root key={toast.id} toast={toast} className="toast" data-type={toast.type} swipeDirection={[]}>
          <NoticeContent notice={notice} onClose={() => toastManager.close(toast.id)} />
        </Toast.Root>
      );
    }
    const link = toast.data?.link;
    return (
      <Toast.Root key={toast.id} toast={toast} className="toast" data-type={toast.type}>
        <Toast.Description className="toast-text" />
        {link ? (
          <span className="toast-actions">
            <a href={link.href} target="_blank" rel="noopener noreferrer" className="toast-link">
              {link.label}
            </a>
            <Toast.Action className="toast-action" />
          </span>
        ) : (
          <Toast.Action className="toast-action" />
        )}
      </Toast.Root>
    );
  });
}

export function ToastProvider({ children }: { children: ReactNode }) {
  return (
    <Toast.Provider toastManager={toastManager} limit={3}>
      {children}
      <Toast.Portal>
        <Toast.Viewport className="toast-viewport">
          <ToastList />
        </Toast.Viewport>
      </Toast.Portal>
    </Toast.Provider>
  );
}
