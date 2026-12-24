import { wallTime } from '../dates';
import type { RenderData, RenderMachine } from '../types';
import { fitSize } from './fit';
import { clockText, durationText, WORDS, type Language } from './posterText';
import { SegmentBar } from './SegmentBar';

// The printers at work: one or two with their figures below the picture, three as rows with the figures on it.

const TYPE_SIZE = { 1: 150, 2: 86, 3: 104 } as const;
const NAME_WIDTH = { 1: 560, 2: 640, 3: 560 } as const;

const percent = (machine: RenderMachine) => (machine.progressPercent === null ? null : `${machine.progressPercent}%`);

function Picture({ machine, data }: { machine: RenderMachine; data: RenderData }) {
  return (
    <div className="po-live__picture" role="img" aria-label={machine.name}>
      {data.cameraView?.(machine)}
    </div>
  );
}

function doneText(machine: RenderMachine, data: RenderData, language: Language) {
  if (machine.remainingMinutes === null) return null;
  const end = wallTime(data.now + machine.remainingMinutes * 60_000, data.timeZone);
  return WORDS[language].doneAt(clockText(end));
}

export function LiveScene({
  printers,
  data,
  language,
}: {
  printers: readonly RenderMachine[];
  data: RenderData;
  language: Language;
}) {
  const count = Math.min(3, Math.max(1, printers.length)) as 1 | 2 | 3;
  const nameSize = (machine: RenderMachine) => ({
    fontSize: `${fitSize([machine.name], NAME_WIDTH[count], TYPE_SIZE[count])}px`,
  });
  const badge = <span className="po-k po-live__badge">{WORDS[language].live}</span>;
  if (count === 3)
    return (
      <div className="po-live po-live--3">
        {badge}
        {printers.map((machine) => (
          <div key={machine.machineId} className="po-live__row">
            <Picture machine={machine} data={data} />
            <div className="po-live__caption">
              <div>
                <p className="po-m">{doneText(machine, data, language)}</p>
                <p className="po-k" style={nameSize(machine)}>
                  {machine.name}
                </p>
              </div>
              <p className="po-k">{percent(machine)}</p>
            </div>
            <div className="po-live__strip" aria-hidden="true">
              <i style={{ inlineSize: `${machine.progressPercent ?? 0}%` }} />
            </div>
          </div>
        ))}
      </div>
    );
  return (
    <div className={`po-live po-live--${count}`}>
      {printers.map((machine) => (
        <div key={machine.machineId} className="po-live__printer">
          {badge}
          <Picture machine={machine} data={data} />
          <div className="po-info">
            <div className="po-info__head">
              <p className="po-k" style={nameSize(machine)}>
                {machine.name}
              </p>
              <p className="po-k po-info__figure">{percent(machine)}</p>
            </div>
            <SegmentBar share={(machine.progressPercent ?? 0) / 100} growing={machine.state === 'printing'} />
            <div className="po-m po-info__foot">
              <span>{doneText(machine, data, language)}</span>
              <span>
                {machine.remainingMinutes !== null && WORDS[language].left(durationText(machine.remainingMinutes))}
              </span>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
