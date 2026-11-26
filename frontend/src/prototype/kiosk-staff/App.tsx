import { useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Attendance } from './Attendance';
import { Kiosk } from './Kiosk';
import { PhoneUpload } from './PhoneUpload';
import { LoginPlaceholder } from './LoginPlaceholder';
import { ProtoProvider } from './ProtoContext';
import { PrototypeBox } from './PrototypeBox';

export function App() {
  // Reset remounts everything, which drops the kiosk's local screen state as well as the shared mock state.
  const [generation, setGeneration] = useState(0);
  return (
    <ProtoProvider key={generation}>
      <Routes>
        <Route path="/kiosk" element={<Kiosk />} />
        <Route path="/attendance" element={<Attendance />} />
        <Route path="/u/:code" element={<PhoneUpload />} />
        <Route path="/login" element={<LoginPlaceholder />} />
        <Route path="*" element={<Navigate to="/kiosk" replace />} />
      </Routes>
      <PrototypeBox onReset={() => setGeneration((value) => value + 1)} />
    </ProtoProvider>
  );
}
