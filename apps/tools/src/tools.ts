import { Store, navigate, type Session } from '@sr/client';
import type { ModuleInfo, NavItem } from '@sr/shell';
import { FILES, FILES_NAV, createFiles } from '@sr/view-files';
import { GALLERY, GALLERY_NAV, createGallery } from '@sr/view-gallery';
import { NOTES, NOTES_NAV, createNotes } from '@sr/view-notes';
import { SHARE, SHARE_NAV, createShare } from '@sr/view-share';
import type { ComponentChildren } from 'preact';
import { Catalog } from './catalog';
import { Recent } from './recent';
import { importSorted, type Exporters, type Importers, type Keeping } from './transfer';
import { APPS, Workspace, type AppId } from './workspace';

interface AppPart {
  module: ModuleInfo;
  nav: NavItem[];
  bare(path: string): boolean;
  view(path: string): ComponentChildren;
}

/** All four apps with one login. They are the same as in the single programs. */
export function createTools(session: Session) {
  const workspace = new Workspace(session);
  const { routers } = workspace;
  const notes = createNotes(session, routers.notes);
  const gallery = createGallery(session, routers.gallery);
  const share = createShare(session, routers.share);
  const files = createFiles(session, routers.files);
  const sources = {
    notes: notes.notes,
    gallery: gallery.gallery,
    shares: share.shares,
    files: files.files,
  };
  const query = new Store('');
  session.onLock(() => query.set(''));

  let modules = '';
  session.onUnlock(() => {
    modules = session.account.modules.join();
    // The administration may have switched apps on or off since the page was loaded.
    void session.refreshAccount().catch(() => {});
  });
  session.phase.subscribe(() => {
    const phase = session.phase.value;
    if (phase.name !== 'open' || phase.account.modules.join() === modules) return;
    modules = phase.account.modules.join();
    for (const { fresh } of Object.values(sources)) void fresh.refresh();
  });

  const apps: Record<AppId, AppPart> = {
    notes: { module: NOTES, nav: NOTES_NAV, bare: notes.isEditor, view: notes.view },
    gallery: { module: GALLERY, nav: GALLERY_NAV, bare: gallery.isBare, view: gallery.view },
    share: { module: SHARE, nav: SHARE_NAV, bare: () => false, view: share.view },
    files: { module: FILES, nav: FILES_NAV, bare: files.isBare, view: files.view },
  };
  const exporters: Exporters = {
    notes: notes.collect,
    gallery: gallery.collect,
    files: files.collect,
  };
  const importers: Importers = {
    notes: notes.importFiles,
    gallery: gallery.importFiles,
    files: files.importFiles,
  };
  return {
    ...sources,
    apps,
    modules: APPS.map((app) => apps[app].module),
    workspace,
    query,
    catalog: new Catalog(sources),
    recent: new Recent(session, workspace),
    addFiles: files.addFiles,
    exporters,
    async importFiles(chosen: File[], target: Keeping | 'sorted'): Promise<string> {
      const before = files.files.uploads.active || gallery.gallery.uploads.active;
      const allowed = session.account.modules as AppId[];
      const text = await importSorted(chosen, target, importers, allowed);
      const uploading = files.files.uploads.active || gallery.gallery.uploads.active;
      // The overview shows the uploads of all apps.
      if (target === 'sorted' && uploading && !before) navigate('/');
      return text;
    },
  };
}

export type Tools = ReturnType<typeof createTools>;
