import type { ChatState } from "../state/chat";
import { Icon } from "../ui/Icon";

export function FollowUps({ chat, remove, resume }: { chat: ChatState; remove: (id: string) => void; resume: () => void }) {
  const messages = chat.followUps;
  if (!messages?.length) return null;

  return (
    <section className="follow-ups" aria-label="Queued messages">
      <div className="follow-ups-head">
        <span role="status">{messages.length} {chat.followUpsPaused ? "paused" : "queued"} {messages.length === 1 ? "message" : "messages"}</span>
        {chat.followUpsPaused && <button type="button" className="btn btn-secondary" disabled={!!chat.turnId} onClick={resume}>Resume queue</button>}
      </div>
      <ul>
        {messages.map(({ id, request }) => (
          <li key={id}>
            <span title={request.shown?.text ?? request.prompt}>{request.shown?.text ?? request.prompt}</span>
            <button type="button" className="btn btn-ghost btn-icon" aria-label="Remove queued message" onClick={() => remove(id)}><Icon name="x" size={14} /></button>
          </li>
        ))}
      </ul>
    </section>
  );
}
