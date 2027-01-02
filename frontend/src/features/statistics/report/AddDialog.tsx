import { createPortal } from 'react-dom';
import { Modal } from '@carbon/react';
import type { Numbers } from '../store';
import { BlockView } from './BlockView';
import { BLOCKS, newBlock, PICTURES, type Block, type BlockType } from './model';
import type { Lang } from './words';

const SHOWN = PICTURES.map((item) => ({
  ...item,
  block: newBlock('chart', { picture: item.id, limit: 6, size: 'tall', compare: false }),
}));
/** Everything a report can hold, with the pictures as they look for this period. */
export function AddDialog({
  open,
  lang,
  stats,
  onClose,
  onAdd,
}: {
  open: boolean;
  lang: Lang;
  stats: Numbers;
  onClose: () => void;
  onAdd: (type: BlockType, patch?: Partial<Block>) => void;
}) {
  return createPortal(
    <Modal
      open={open}
      passiveModal
      size="lg"
      modalHeading="Add to the report"
      onRequestClose={onClose}
      className="rp-add"
    >
      {open && (
        <>
          <section>
            <h3>Text and numbers</h3>
            <ul className="rp-add__plain">
              {BLOCKS.filter((item) => item.id !== 'chart').map((item) => (
                <li key={item.id}>
                  <button type="button" onClick={() => onAdd(item.id)}>
                    {item.label}
                  </button>
                </li>
              ))}
            </ul>
          </section>
          {[
            ...new Set(
              SHOWN.filter((item) => stats.seesVisitors || item.group !== 'Visitors').map((item) => item.group),
            ),
          ].map((group) => (
            <section key={group}>
              <h3>{group}</h3>
              <ul>
                {SHOWN.filter((item) => item.group === group).map((item) => (
                  <li key={item.id}>
                    <button type="button" aria-label={item.label} onClick={() => onAdd('chart', { picture: item.id })}>
                      <span className="rp-add__view" inert>
                        <span className="rp-page">
                          <BlockView block={item.block} lang={lang} stats={stats} />
                        </span>
                      </span>
                      <span>{item.label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </Modal>,
    document.body,
  );
}
