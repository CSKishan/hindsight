/** In-page confirmation dialog for destructive actions (SPEC §15), on the native <dialog>. */
import { useCallback, useEffect, useRef, useState } from 'react';

interface Ask {
  title: string;
  body: string;
  confirm: string;
  resolve: (ok: boolean) => void;
}

export function useConfirm(): [
  React.ReactNode,
  (title: string, body: string, confirm: string) => Promise<boolean>,
] {
  const [ask, setAsk] = useState<Ask | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (ask && d && !d.open) d.showModal();
  }, [ask]);
  const close = (ok: boolean) => {
    ref.current?.close();
    ask?.resolve(ok);
    setAsk(null);
  };
  const confirm = useCallback(
    (title: string, body: string, label: string) =>
      new Promise<boolean>((resolve) => setAsk({ title, body, confirm: label, resolve })),
    [],
  );
  const node = ask ? (
    <dialog
      ref={ref}
      className="confirm"
      aria-labelledby="confirm-title"
      aria-describedby="confirm-body"
      onCancel={(e) => {
        e.preventDefault();
        close(false);
      }}
    >
      <h2 id="confirm-title">{ask.title}</h2>
      <p id="confirm-body">{ask.body}</p>
      <div className="row">
        <button type="button" className="btn" autoFocus onClick={() => close(false)}>
          Cancel
        </button>
        <button type="button" className="btn danger" onClick={() => close(true)}>
          {ask.confirm}
        </button>
      </div>
    </dialog>
  ) : null;
  return [node, confirm];
}
