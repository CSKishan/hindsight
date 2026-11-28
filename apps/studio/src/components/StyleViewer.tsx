/**
 * The image-style samples at full size (2048×1152), in a modal on the native <dialog>: ← and →
 * step through the styles, Escape closes, and "Use this style" picks the one on screen.
 */
import { IMAGE_STYLES } from '@hindsight/core';
import { useEffect, useRef } from 'react';

export const styleSample = (id: string, full = false) =>
  `${import.meta.env.BASE_URL}styles/${full ? 'full/' : ''}${id}.webp`;

export function StyleViewer(props: {
  /** Index into IMAGE_STYLES, or null when closed. */
  index: number | null;
  /** The style in use, if a built-in one. */
  current: string | null;
  onIndex: (i: number | null) => void;
  onUse: (id: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const { index, onIndex } = props;
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (index !== null && !d.open) d.showModal();
    if (index === null && d.open) d.close();
  }, [index]);

  const n = IMAGE_STYLES.length;
  const style = index === null ? null : IMAGE_STYLES[index];
  // The latest index, so quick key presses don't step from a stale value.
  const at = useRef(index);
  useEffect(() => {
    at.current = index;
  }, [index]);
  const step = (by: number) => {
    if (at.current === null) return;
    at.current = (at.current + by + n) % n;
    onIndex(at.current);
  };

  return (
    <dialog
      ref={ref}
      className="style-viewer"
      aria-labelledby="style-viewer-title"
      onCancel={(e) => {
        e.preventDefault();
        onIndex(null);
      }}
      onClick={(e) => {
        // A click on the backdrop (the dialog element itself) closes it.
        if (e.target === e.currentTarget) onIndex(null);
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          step(1);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          step(-1);
        }
      }}
    >
      {style && index !== null && (
        <div className="style-viewer-body">
          <div className="style-viewer-head">
            <h2 id="style-viewer-title">
              {style.name}
              <span className="dim small"> · {style.summary}</span>
            </h2>
            <span className="dim small mono">
              {index + 1} / {n}
            </span>
            <button
              type="button"
              className="btn small-btn"
              aria-label="Close"
              autoFocus
              onClick={() => onIndex(null)}
            >
              ✕
            </button>
          </div>
          <div className="style-viewer-stage">
            <button
              type="button"
              className="btn style-viewer-nav"
              aria-label="Previous style"
              onClick={() => step(-1)}
            >
              ‹
            </button>
            <img
              key={style.id}
              src={styleSample(style.id, true)}
              alt={`${style.name} sample: two founders in a 1990s garage office`}
              width={2048}
              height={1152}
              data-testid="style-viewer-image"
            />
            <button
              type="button"
              className="btn style-viewer-nav"
              aria-label="Next style"
              onClick={() => step(1)}
            >
              ›
            </button>
          </div>
          <div className="style-viewer-foot">
            <p className="small">{style.block}</p>
            <div className="row">
              <a
                className="btn small-btn"
                href={styleSample(style.id, true)}
                target="_blank"
                rel="noreferrer"
              >
                Open full size
              </a>
              <button
                type="button"
                className="btn small-btn primary"
                disabled={props.current === style.id}
                onClick={() => {
                  props.onUse(style.id);
                  onIndex(null);
                }}
              >
                {props.current === style.id ? 'In use' : 'Use this style'}
              </button>
            </div>
          </div>
        </div>
      )}
    </dialog>
  );
}
