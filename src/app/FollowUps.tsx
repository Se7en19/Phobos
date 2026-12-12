import { t } from "@/state/i18n";
import type { ChatState } from "../state/chat";
import { Icon } from "../ui/Icon";

export function FollowUps({ chat, remove, resume }: { chat: ChatState; remove: (id: string) => void; resume: () => void }) {
  const messages = chat.followUps;
  if (!messages?.length) return null;

  return (
    <section className="follow-ups" aria-label={t("Queued messages")}>
      <div className="follow-ups-head">
        <span role="status">{chat.followUpsPaused
          ? t(messages.length === 1 ? "{0} paused message" : "{0} paused messages", messages.length)
          : t(messages.length === 1 ? "{0} queued message" : "{0} queued messages", messages.length)}</span>
        {chat.followUpsPaused && <button type="button" className="btn btn-secondary" disabled={!!chat.turnId} onClick={resume}>{t("Resume queue")}</button>}
      </div>
      <ul>
        {messages.map(({ id, request }) => (
          <li key={id}>
            <span title={request.shown?.text ?? request.prompt}>{request.shown?.text ?? request.prompt}</span>
            <button type="button" className="btn btn-ghost btn-icon" aria-label={t("Remove queued message")} onClick={() => remove(id)}><Icon name="x" size={14} /></button>
          </li>
        ))}
      </ul>
    </section>
  );
}
