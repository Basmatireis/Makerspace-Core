import { Button, Tile, Toggle } from '@carbon/react';
import { ChevronDown, ChevronUp } from '@carbon/icons-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useProto } from './protoState';

// Not product UI: switches that drive the mocked tablet, kept visually apart by a dashed border.
export function PrototypeBox({ onReset }: { onReset: () => void }) {
  const proto = useProto();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  return (
    <Tile className="proto-box">
      <div className="proto-box__head">
        <strong>Prototype</strong>
        <Button
          kind="ghost"
          size="sm"
          hasIconOnly
          renderIcon={open ? ChevronDown : ChevronUp}
          iconDescription={open ? 'Collapse' : 'Expand'}
          onClick={() => setOpen(!open)}
        />
      </div>
      {open && (
        <div className="proto-box__body">
          <Toggle
            id="proto-tap"
            size="sm"
            labelText="Tap check-out enabled"
            labelA="Off"
            labelB="On"
            toggled={proto.tapCheckOut}
            onToggle={proto.setTapCheckOut}
          />
          <Toggle
            id="proto-upload"
            size="sm"
            labelText="Tablet has file upload"
            labelA="Off"
            labelB="On"
            toggled={proto.tabletUpload}
            onToggle={proto.setTabletUpload}
          />
          <Button kind="ghost" size="sm" onClick={() => void navigate('/attendance')}>
            Open supervisor attendance view
          </Button>
          <Button kind="ghost" size="sm" onClick={() => void navigate('/u/7KQ2-M9')}>
            Open phone upload page
          </Button>
          <Button kind="ghost" size="sm" onClick={() => void navigate('/kiosk')}>
            Open kiosk
          </Button>
          <Button kind="danger--ghost" size="sm" onClick={onReset}>
            Reset
          </Button>
        </div>
      )}
    </Tile>
  );
}
