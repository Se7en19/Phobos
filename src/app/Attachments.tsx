import { t } from "@/state/i18n";
import { useEffect, useRef, useState } from "react";
import StreamingMessage from "@/components/ui/streaming-message";
import { Icon } from "../ui/Icon";
import { Viewer } from "../ui/Viewer";
import { CopyButton } from "../ui/CopyButton";
import { toast } from "../ui/toast";
import { expandPastedText, type Msg } from "../state/chat";
import { CopyFlight } from "@/components/ui/copy-flight";
import { openPdf, readImage } from "../ipc";
import { copyText, openContextMenu, withSelection } from "../ui/ContextMenu";

const IMAGE = /\.(png|jpe?g|gif|webp)$/i;
const baseName = (f: string) => f.slice(f.lastIndexOf("/") + 1);

export function UserMessage({ message }: { message: Extract<Msg, { role: "user" }> }) {
  const { images = [], files = [], text, pasted } = message;
  const collapsed = pasted && Object.keys(pasted).some((key) => text.includes(key));
  const card = useRef<HTMLDivElement>(null);
  const photos = files.filter((path) => IMAGE.test(path));
  const documents = files.filter((path) => !IMAGE.test(path));

  return (
    <div className="user-msg">
      {(images.length > 0 || photos.length > 0) && (
        <ul className="msg-attachments msg-images" aria-label={t("Images")}>
          {images.map((path, n) => <li key={path}><Attachment path={path} image={n + 1} /></li>)}
          {photos.map((path) => <li key={path}><Attachment path={path} /></li>)}
        </ul>
      )}
      {(text || documents.length > 0) && (
        <div className="user-card" ref={card} onContextMenu={(e) => openContextMenu(e, withSelection([{ label: t("Copy message"), disabled: !text, onSelect: () => copyText(expandPastedText(text, pasted ?? {})) }]))}>
        <StreamingMessage role="user" content={collapsed ? "" : text}>
          {documents.length > 0 && (
            <ul className="msg-attachments" aria-label={t("Attachments")}>
              {documents.map((path) => <li key={path}><Attachment path={path} /></li>)}
            </ul>
          )}
          {collapsed && <div className="msg-text"><PastedText text={text} pasted={pasted} /></div>}
        </StreamingMessage>
        {text && <CopyFlight size="xs" label={false} value={expandPastedText(text, pasted ?? {})} from={card} aria-label={t("Copy message")} />}
        </div>
      )}
    </div>
  );
}

// Imagen del disco como URL de objeto; null si ya no está (las pegadas se borran a la semana).
function useImage(path: string, enabled: boolean) {
  const [url, setUrl] = useState<string | null>();
  useEffect(() => {
    if (!enabled) return;
    let made: string | undefined, live = true;
    readImage(path).then((bytes) => { made = URL.createObjectURL(new Blob([bytes])); if (live) setUrl(made); }, () => live && setUrl(null));
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [path, enabled]);
  return url;
}

// Adjunto en un mensaje enviado: miniatura de imagen (abre la vista previa), PDF (abre el visor
// del sistema) u otro archivo referenciado (solo su nombre).
function Attachment({ path, image }: { path: string; image?: number }) {
  const isImage = image !== undefined || IMAGE.test(path);
  const url = useImage(path, isImage);
  const [open, setOpen] = useState(false);
  const name = image ? t("Image {0}", image) : baseName(path);

  if (isImage && url !== null) return (
    <>
      <button type="button" className="msg-thumb" aria-label={t("Preview {0}", name)} title={name} disabled={!url} onClick={() => setOpen(true)}>
        {url && <img src={url} alt="" />}
      </button>
      {open && url && <Viewer kind="image" title={name} onClose={() => setOpen(false)}><img className="viewer-img" src={url} alt={name} /></Viewer>}
    </>
  );
  if (/\.pdf$/i.test(path)) return (
    <button type="button" className="msg-file" title={path} onClick={() => openPdf(path).catch((e) => toast(String(e), "error"))}>
      <Icon name="file-text" size={14} /><span>{name}</span>
    </button>
  );
  return (
    <span className="msg-file" data-static title={isImage ? t("This image is no longer available") : path}>
      <Icon name={isImage ? "alert-circle" : "file-code"} size={14} /><span>{name}</span>
    </span>
  );
}

const MARKER = /(\[(?:Pasted text #|#)\d+ \+(\d+)(?: lines)?\])/;

// Texto del usuario con cada bloque pegado como enlace compacto; al pulsarlo se abre en un panel lateral.
function PastedText({ text, pasted }: { text: string; pasted?: Record<string, string> }) {
  const [shown, setShown] = useState<string>();
  if (!pasted) return <>{text}</>;
  const parts = text.split(MARKER);
  // split con dos grupos: [texto, marcador, líneas, texto, …]
  return (
    <>
      {parts.map((part, i) => {
        if (i % 3 === 2) return null;
        if (i % 3 === 0 || !(part in pasted)) return part;
        return <button key={i} type="button" className="pasted-link" onClick={() => setShown(part)}><Icon name="file-text" size={14} />{t("Pasted text, {0} lines", Number(parts[i + 1]))}</button>;
      })}
      {shown && (
        <Viewer kind="side" title={t("Pasted text")} onClose={() => setShown(undefined)} actions={<CopyButton text={pasted[shown]} label={t("Copy pasted text")} />}>
          <pre className="viewer-text" tabIndex={0}>{pasted[shown]}</pre>
        </Viewer>
      )}
    </>
  );
}
