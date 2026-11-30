import type { ModuleId } from '../types/models';
import foundation from './bod-template/00-foundation.md?raw';
import network from './bod-template/01-network.md?raw';
import storage from './bod-template/02-storage.md?raw';
import cpuNodes from './bod-template/03-cpu-nodes.md?raw';
import gpuNodes from './bod-template/04-gpu-nodes.md?raw';
import edgeNetwork from './bod-template/05-edge-network.md?raw';
import controlPlane from './bod-template/06-control-plane.md?raw';

export interface ModuleContent {
  id: ModuleId;
  /** Path relative to repo docs/ */
  sourcePath: string;
  markdown: string;
  /** Optional downloadable reference under public/ */
  docxHref?: string;
  docxLabel?: string;
}

export const MODULE_CATALOG: Record<ModuleId, ModuleContent> = {
  foundation: {
    id: 'foundation',
    sourcePath: 'docs/bod-template/00-foundation.md',
    markdown: foundation,
  },
  network: {
    id: 'network',
    sourcePath: 'docs/bod-template/01-network.md',
    markdown: network,
  },
  storage: {
    id: 'storage',
    sourcePath: 'docs/bod-template/02-storage.md',
    markdown: storage,
  },
  'cpu-nodes': {
    id: 'cpu-nodes',
    sourcePath: 'docs/bod-template/03-cpu-nodes.md',
    markdown: cpuNodes,
    docxHref: '/docs/CPU_Node_2.0_BoD_Module_template.docx',
    docxLabel: 'CPU_Node_2.0_BoD_Module_template.docx',
  },
  'gpu-nodes': {
    id: 'gpu-nodes',
    sourcePath: 'docs/bod-template/04-gpu-nodes.md',
    markdown: gpuNodes,
  },
  'edge-network': {
    id: 'edge-network',
    sourcePath: 'docs/bod-template/05-edge-network.md',
    markdown: edgeNetwork,
  },
  'control-plane': {
    id: 'control-plane',
    sourcePath: 'docs/bod-template/06-control-plane.md',
    markdown: controlPlane,
  },
};

export function getModuleContent(id: string): ModuleContent | undefined {
  return MODULE_CATALOG[id as ModuleId];
}
