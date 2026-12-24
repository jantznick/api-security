import { Outlet, useLocation } from 'react-router-dom';
import { useEffect } from 'react';
import pageMeta from '../lib/pageMeta.json';
import { trackView } from '../lib/track';
import SiteFooter from './SiteFooter';
import SiteHeader from './SiteHeader';

export default function Layout() {
  const { pathname } = useLocation();

  useEffect(() => {
    window.scrollTo(0, 0);
    document.title = pageMeta[pathname]?.title || 'Page not found | API Glimpse';
    trackView(pathname);
  }, [pathname]);

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="flex-1">
        <Outlet />
      </main>
      <SiteFooter />
    </div>
  );
}
