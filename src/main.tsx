import '@fontsource-variable/bricolage-grotesque';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { adoptKeyFromUrl, editKeyFor } from './lib/my-trips';
import { Editor } from './pages/Editor';
import { Home } from './pages/Home';
import { Message } from './pages/Message';
import { Remote } from './pages/Remote';
import { Viewer } from './pages/Viewer';
import './styles.css';

/**
 * /                 your trips
 * /t/:slug          edit a trip        (owner key)
 * /t/:slug/remote   presenter remote   (owner key)
 * /r/:slug          viewer phone
 * /r/:slug/screen   TV or laptop, with the join QR
 */
function App() {
  const [area, slug, view] = location.pathname.split('/').filter(Boolean);
  if (!area) return <Home />;
  if (area === 'r' && slug) return <Viewer slug={slug} bigScreen={view === 'screen'} />;
  if (area === 't' && slug) {
    adoptKeyFromUrl(slug);
    const key = editKeyFor(slug);
    if (!key)
      return (
        <Message title="This page is for the trip's owner">
          Open it on the device where you made the trip, or scan the remote code shown there.
        </Message>
      );
    return view === 'remote' ? <Remote slug={slug} editKey={key} /> : <Editor slug={slug} editKey={key} />;
  }
  return <Message title="Page not found">Check the link, or go back to your trips.</Message>;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
