import { useEffect, useState } from 'react';
import { buildKeepsakeHtml, readStoredSession } from '../admin/wishesWrapped.js';

// The printable keepsake is a whole document of its own, so it replaces this one.
export default function KeepsakePage() {
  const [session] = useState(readStoredSession);

  useEffect(() => {
    if (!session?.wrapped) return;
    document.open();
    document.write(buildKeepsakeHtml(session));
    document.close();
  }, [session]);

  if (session?.wrapped) return null;
  return (
    <p style={{ padding: 40, textAlign: 'center' }}>
      Nothing to show yet. In the admin, open <strong>Wishes Wrapped</strong>, click <em>Generate Wrapped</em>, then <em>Keepsake PDF</em>.
    </p>
  );
}
