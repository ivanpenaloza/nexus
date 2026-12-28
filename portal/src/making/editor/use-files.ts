import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { useApi } from '../../api/api-context';
import { useSaveFile } from '../hooks';
import { keeperOf } from './keeper';

import type { Workspace } from '../types';
import type { Keeper, Link, OpenFile } from './keeper';

/** The files of a model while a person writes in them. Everything is saved by itself. */
export function useFiles(
  project: string,
  model: string,
  workspace: Workspace | undefined
): { keeper: Keeper; files: OpenFile[]; create: (path: string) => Promise<unknown> } {
  const { api, email } = useApi();
  const client = useQueryClient();
  const { mutateAsync: save } = useSaveFile(project, model);

  const link = useMemo<Link>(() => {
    const key = ['making', project, model, 'workspace'];
    return {
      save: async (file) => {
        const { version, ...about } = await save(file);
        client.setQueryData<Workspace>(key, (known) => {
          if (!known) return known;
          const others = known.files.filter(({ path }) => path !== file.path);
          const { kind, train_file, why_not } = about;
          const files = [...others, { path: file.path, text: file.text, version }];
          return { ...known, kind, train_file, why_not, files };
        });
        return { version };
      },
      read: async () => {
        const path = `/projects/${project}/models/${model}/workspace`;
        return (await api.get<Workspace>(path)).files;
      },
    };
  }, [api, client, model, project, save]);

  const name = `nexus.unsaved.${email}.${project}.${model}`;
  const keeper = useMemo(() => keeperOf(name, link), [name, link]);
  const files = useSyncExternalStore(keeper.subscribe, keeper.all);

  const found = workspace?.files;
  useEffect(() => {
    if (found) keeper.load(found);
  }, [keeper, found]);

  // Someone else may have changed the files since they were read the last time.
  const isFirst = useRef(true);
  useEffect(() => {
    if (!isFirst.current) return;
    isFirst.current = false;
    if (!found) return;
    void client.invalidateQueries({ queryKey: ['making', project, model, 'workspace'] });
  }, [client, found, model, project]);

  // Leaving the page saves at once; closing the browser asks before.
  useEffect(() => {
    const ask = (event: BeforeUnloadEvent) => {
      if (!keeper.hasUnsaved()) return;
      void keeper.flush();
      event.preventDefault();
    };
    window.addEventListener('beforeunload', ask);
    return () => {
      window.removeEventListener('beforeunload', ask);
      void keeper.flush();
    };
  }, [keeper]);

  const create = (path: string) => link.save({ path, text: '', version: null });
  return { keeper, files, create };
}
