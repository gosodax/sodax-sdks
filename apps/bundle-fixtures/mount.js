import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';

/** Renders `element` inside React Query, in a browser only: Next.js also runs each app's module while it builds. */
export function mount(element) {
  if (typeof document === 'undefined') return;
  const root = createRoot(document.createElement('div'));
  root.render(createElement(QueryClientProvider, { client: new QueryClient() }, element));
}
