import { useEffect } from 'react';

export function useDocumentTitle(sectionTitle?: string): void {
  useEffect(() => {
    document.title = sectionTitle ? `${sectionTitle} — RIVEN` : 'RIVEN — More than messages';
  }, [sectionTitle]);
}
