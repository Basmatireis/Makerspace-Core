import { Button } from '@carbon/react';
import { ArrowLeft } from '@carbon/icons-react';
import { useNavigate } from 'react-router-dom';

// Stands in for the app's real sign-in page (/login), which needs the API and is not part of this prototype.
export function LoginPlaceholder() {
  const navigate = useNavigate();
  return (
    <main className="proto-login">
      <Button kind="ghost" renderIcon={ArrowLeft} onClick={() => void navigate('/kiosk')}>
        Back to kiosk
      </Button>
      <h1>Sign in</h1>
      <p>Prototype placeholder: the app&apos;s normal sign-in page (/login) opens here, with your own account.</p>
    </main>
  );
}
