import { describe, expect, it, vi } from 'vitest';
import { printLabels } from './printJob';
import { LabelPrintError, type UsbDevice } from './spoolLabels';

// jsdom has no canvas; the printer conversation is what is tested here.
vi.mock('./labelImage', () => ({
  renderLabel: (_label: unknown, height: number) => ({ width: 2, height, dots: new Uint8Array(2 * height).fill(1) }),
  bitmapToDataUrl: () => '',
}));

const statusBlock = ({ tape = 24, type = 0, error1 = 0 } = {}) => {
  const bytes = new Uint8Array(32);
  bytes.set([0x80, 0x20, 0x42, 0x30]);
  bytes[8] = error1;
  bytes[10] = tape;
  bytes[18] = type;
  return new DataView(bytes.buffer);
};

function fakePrinter(replies: DataView[], { claimFails = false } = {}) {
  const sent: Uint8Array[] = [];
  const device: UsbDevice & { closed: boolean } = {
    vendorId: 0x04f9,
    productId: 0x2074,
    opened: false,
    closed: false,
    configuration: {
      interfaces: [
        {
          interfaceNumber: 0,
          alternate: {
            endpoints: [
              { endpointNumber: 2, direction: 'out', type: 'bulk' },
              { endpointNumber: 1, direction: 'in', type: 'bulk' },
            ],
          },
        },
      ],
    },
    open: async () => {
      device.opened = true;
    },
    close: async () => {
      device.closed = true;
    },
    selectConfiguration: async () => undefined,
    claimInterface: async () => {
      if (claimFails) throw new DOMException('Unable to claim interface.', 'NetworkError');
    },
    releaseInterface: async () => undefined,
    transferOut: async (endpoint, data) => {
      expect(endpoint).toBe(2);
      sent.push(new Uint8Array(data as ArrayBuffer));
      return { status: 'ok' };
    },
    transferIn: async (endpoint) => {
      expect(endpoint).toBe(1);
      const data = replies.shift();
      return data ? { status: 'ok', data } : new Promise(() => undefined);
    },
  };
  return { device, sent };
}

const label = { displayId: 'S-PLA-BASIC-BLACK-01', title: 'PLA Basic Black', url: 'https://example.test/s/1' };

describe('printLabels', () => {
  it('asks for the status, prints each label after the previous one finished and closes the device', async () => {
    const { device, sent } = fakePrinter([
      statusBlock({ tape: 12 }),
      statusBlock({ type: 1 }),
      statusBlock({ type: 1 }),
    ]);
    await expect(printLabels(device, [label, label])).resolves.toBe(12);
    expect([...sent[0]]).toEqual([0x1b, 0x40, 0x1b, 0x69, 0x53]);
    expect(sent).toHaveLength(3);
    expect(sent[1].at(-1)).toBe(0x1a);
    expect(device.closed).toBe(true);
  });

  it('skips notifications queued before the status reply', async () => {
    const { device } = fakePrinter([statusBlock({ type: 1 }), statusBlock({ tape: 24 }), statusBlock({ type: 1 })]);
    await expect(printLabels(device, [label])).resolves.toBe(24);
  });

  it('reports printer errors without printing', async () => {
    const { device, sent } = fakePrinter([statusBlock({ tape: 0, error1: 0x01 })]);
    await expect(printLabels(device, [label])).rejects.toThrow('No tape is loaded.');
    expect(sent).toHaveLength(1);
    expect(device.closed).toBe(true);
  });

  it('explains a printer held by another driver', async () => {
    const { device } = fakePrinter([], { claimFails: true });
    const failure = printLabels(device, [label]);
    await expect(failure).rejects.toBeInstanceOf(LabelPrintError);
    await expect(failure).rejects.toThrow(/WinUSB/);
  });
});
