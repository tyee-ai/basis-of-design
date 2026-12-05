import { blankSiteBod } from '../data/seed';
import { migrateSitePlatform } from './gpuPlatform';
import type {
  BodStatus,
  CduTopology,
  CoolingMode,
  SiteGpuRail,
  SiteBod,
} from '../types/models';
import type { ParseImportResult, ParsedSiteImport } from './siteBodImport';
const COOLING_MODES: CoolingMode[] = ['liquid', 'air', 'hybrid', 'rdhx'];
const CDU_TOPOLOGIES: CduTopology[] = [
  'in-rack',
  'end-of-row',
  'perimeter',
  'none (air-only)',
];
const PLACEHOLDER = /\{\{[^}]+\}\}|\[TBD\]|N\/A|n\/a/i;

function cleanCell(raw: string): string {
  return raw
    .replace(/\*+/g, '')
    .replace(/`+/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*→.*$/, '')
    .trim();
}

const UNITS_ONLY =
  /^(?:mw|kw|kva|kwh|%|°c|c|u|mm|kg|lb|l\/min|cfm|vac|v|phase|or)+\b[\s/(·,\-–—]*/i;

function isFilled(value: string | undefined): value is string {
  if (!value) return false;
  const v = value.trim();
  if (!v) return false;
  if (PLACEHOLDER.test(v) && !v.replace(PLACEHOLDER, '').trim()) return false;
  if (PLACEHOLDER.test(v)) {
    const stripped = stripPlaceholders(v);
    return isMeaningfulValue(stripped);
  }
  return isMeaningfulValue(v);
}

function stripPlaceholders(value: string): string {
  return value
    .replace(/\{\{[^}]+\}\}/g, '')
    .replace(/\[TBD\]/gi, '')
    .replace(/\s*\/\s*$/, '')
    .replace(/^\s*\/\s*/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function isMeaningfulValue(v: string): boolean {
  if (!v || v === '/' || v === '·' || v === '-' || v === '—') return false;
  const cleaned = v.replace(UNITS_ONLY, '').replace(/[()\s/·,\-–—]+/g, '').trim();
  if (!cleaned) return false;
  // Reject leftover unit fragments like "MW (or kW)"
  if (/^(mw|kw|kva|or|and)(\s+(mw|kw|kva|or|and))*$/i.test(v.trim())) return false;
  return true;
}

/** Collect label → value from markdown tables and **Label:** value lines. */
function collectFields(text: string): Map<string, string> {
  const map = new Map<string, string>();

  const set = (label: string, value: string) => {
    const key = label.toLowerCase().replace(/\s+/g, ' ').trim();
    const cleaned = cleanCell(value);
    if (!isFilled(cleaned)) return;
    if (!map.has(key)) map.set(key, stripPlaceholders(cleaned));
  };

  // Markdown table rows: | Label | Value | … |
  for (const line of text.split(/\r?\n/)) {
    if (!line.includes('|')) continue;
    const cells = line
      .split('|')
      .map((c) => c.trim())
      .filter((c, i, arr) => !(i === 0 && c === '') && !(i === arr.length - 1 && c === ''));
    if (cells.length < 2) continue;
    const label = cells[0];
    const labelLower = label.toLowerCase();
    if (/^[-: ]+$/.test(label) || labelLower === 'field') continue;
    if (labelLower === 'attribute' || labelLower === 'item') continue;
    if (labelLower === 'parameter' || labelLower === 'family') continue;
    // Skip SU baseline / numeric data rows (e.g. | B300 | 72 | 576 |)
    if (
      cells.length >= 3 &&
      !/\s/.test(label.trim()) &&
      /^\d/.test(cells[1].replace(/,/g, '').trim())
    ) {
      continue;
    }
    set(label, cells[1]);
  }

  // **Label:** value  or  Label: value
  const kvRe =
    /(?:^|\n)(?:#{1,6}\s*)?(?:\*\*)?([A-Za-z][^:\n|]{1,80}?)(?:\*\*)?\s*:\s*(.+?)(?=\n|$)/g;
  let m: RegExpExecArray | null;
  while ((m = kvRe.exec(text)) !== null) {
    set(m[1], m[2]);
  }

  // Bold lead-in on same line as Foundation header fields
  const boldRe =
    /\*\*([^*]+):\*\*\s*([^\n*]+)/g;
  while ((m = boldRe.exec(text)) !== null) {
    set(m[1], m[2]);
  }

  return map;
}

function keyMatches(key: string, needle: string): boolean {
  if (key === needle) return true;
  // Short needles (e.g. "site", "project") are exact-only so they do not
  // steal longer keys like "site / hall power budget".
  if (needle.length < 10) return false;
  // Allow "Site / hall / suite" for needle "site / hall" etc.
  if (key.startsWith(`${needle} /`) || key.startsWith(`${needle} (`)) return true;
  if (key.startsWith(`${needle} —`) || key.startsWith(`${needle} –`)) return true;
  return false;
}

function findField(
  fields: Map<string, string>,
  ...needles: (string | RegExp)[]
): string | undefined {
  const keys = [...fields.keys()];
  for (const needle of needles) {
    if (typeof needle === 'string') {
      const n = needle.toLowerCase();
      const hit = keys.find((k) => keyMatches(k, n));
      if (hit && isFilled(fields.get(hit))) return fields.get(hit);
    } else {
      const hit = keys.find((k) => needle.test(k));
      if (hit && isFilled(fields.get(hit))) return fields.get(hit);
    }
  }
  return undefined;
}

function parseNumber(raw: string | undefined): number | undefined {
  if (!raw || !isFilled(raw)) return undefined;
  const m = raw.replace(/,/g, '').match(/(-?\d+(?:\.\d+)?)/);
  if (!m) return undefined;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : undefined;
}

function parsePowerMw(raw: string | undefined): number | undefined {
  if (!raw || !isFilled(raw)) return undefined;
  const lower = raw.toLowerCase();
  const n = parseNumber(raw);
  if (n == null) return undefined;
  if (/\bkw\b/.test(lower) && !/\bmw\b/.test(lower)) return n / 1000;
  return n;
}

function parseCoolingMode(raw: string | undefined): CoolingMode | undefined {
  if (!raw) return undefined;
  const lower = raw.toLowerCase();
  if (/\brdhx\b/.test(lower)) return 'rdhx';
  if (/\bhybrid\b/.test(lower)) return 'hybrid';
  if (/\bliquid\b/.test(lower)) return 'liquid';
  if (/\bair\b/.test(lower)) return 'air';
  return pickEnumLoose(raw, COOLING_MODES);
}

function parseCdu(raw: string | undefined): CduTopology | undefined {
  if (!raw) return undefined;
  const lower = raw.toLowerCase();
  if (/in[- ]?rack/.test(lower)) return 'in-rack';
  if (/end[- ]?of[- ]?row/.test(lower)) return 'end-of-row';
  if (/perimeter/.test(lower)) return 'perimeter';
  if (/air[- ]?only|none/.test(lower)) return 'none (air-only)';
  return pickEnumLoose(raw, CDU_TOPOLOGIES);
}

function parseRail(raw: string | undefined): SiteGpuRail | undefined {
  if (!raw) return undefined;
  if (/nvl\s*72|rack\s*scale/i.test(raw)) return 'Rack Scale / NVL72';
  if (/nvl\s*8|hgx|rack\s*server/i.test(raw)) return 'HGX / NVL8 rack server';
  return undefined;
}

function parseStatus(raw: string | undefined): BodStatus | undefined {
  if (!raw) return undefined;
  const lower = raw.toLowerCase();
  if (lower.includes('arb')) return 'issued';
  if (lower.includes('approved')) return 'approved';
  if (lower.includes('issued') || lower.includes('construction')) return 'issued';
  if (lower.includes('draft') || lower.includes('planning') || lower.includes('quote')) {
    return 'draft';
  }
  return undefined;
}

function pickEnumLoose<T extends string>(
  raw: string,
  allowed: readonly T[],
): T | undefined {
  const lower = raw.toLowerCase();
  return allowed.find((a) => lower.includes(a.toLowerCase()));
}

function firstHeading(text: string): string | undefined {
  const m = text.match(/^#\s+(.+)$/m);
  return m?.[1]?.trim();
}

function guessSiteCodeFromName(name: string): string | undefined {
  const m = name.match(/\b([A-Z]{2,5}\d{1,3})\b/);
  return m?.[1];
}

function mappedCount(site: ParsedSiteImport['site'], base: ReturnType<typeof blankSiteBod>): number {
  let n = 0;
  if (site.name && site.name !== base.name) n++;
  if (site.siteCode && site.siteCode !== base.siteCode) n++;
  if (site.location && site.location !== base.location) n++;
  if (site.gpuFamily && site.gpuFamily !== base.gpuFamily) n++;
  if (site.powerBudgetMw && site.powerBudgetMw !== base.powerBudgetMw) n++;
  if (site.suCount && site.suCount !== base.suCount) n++;
  if (site.coolingMode && site.coolingMode !== base.coolingMode) n++;
  if (site.coolant && site.coolant !== base.coolant) n++;
  if (site.cduTopology && site.cduTopology !== base.cduTopology) n++;
  if (site.status && site.status !== base.status) n++;
  if (site.gpuRail && site.gpuRail !== base.gpuRail) n++;
  if (
    site.northSouth.leafCount ||
    site.northSouth.spineCount ||
    site.northSouth.superSpineCount
  )
    n++;
  if (
    site.eastWest.leafCount ||
    site.eastWest.spineCount ||
    site.eastWest.superSpineCount
  )
    n++;
  if (site.cpu.nodeCount) n++;
  if (site.storage.nodeCount || site.storage.capacityPb) n++;
  return n;
}

export interface DocumentParseOptions {
  defaultTemplateId: string;
  fileName?: string;
  /** Always attach full document text as artifactBody (default true). */
  attachArtifact?: boolean;
}

/**
 * Best-effort SiteBod mapping from a BoD markdown / plain-text document.
 * Always keeps the full text as artifactBody when attachArtifact is true.
 */
export function parseSiteBodFromDocument(
  text: string,
  options: DocumentParseOptions,
): ParseImportResult {
  const warnings: string[] = [];
  const base = blankSiteBod(options.defaultTemplateId);
  const fields = collectFields(text);
  const site: ParsedSiteImport['site'] = { ...base };

  const title = firstHeading(text);
  const project = findField(fields, 'project', 'project / bod name', 'bod name');
  const siteHall = findField(
    fields,
    'site / hall / suite',
    'site / cluster code',
    /^site\s*\/\s*hall\s*\/\s*suite$/,
    'site code',
    'site / cluster',
  );
  const location = findField(fields, 'location', 'city', 'region');
  const gpuFamily = findField(fields, 'gpu family', 'primary platform');
  const gpuRail = findField(fields, 'gpu rail', 'gpu rail / form', 'rail / form');
  const suCount = findField(fields, 'su count', 'su count (this build)', 'scalable unit count');
  const power = findField(
    fields,
    'site / hall power budget',
    'hall power budget',
    'site power budget',
    'power budget',
  );
  const cooling =
    findField(fields, 'cooling mode', 'cooling class', 'cooling') ||
    text.match(/\*\*Cooling class:\*\*\s*([^\n*]+)/i)?.[1];
  const coolant = findField(fields, 'coolant');
  const cdu = findField(fields, 'cdu topology');
  const status = findField(fields, 'status');
  const nsCount = findField(
    fields,
    'front-end',
    'north-south',
    'n-s switch',
    'front-end (north-south)',
  );
  const ewCount = findField(fields, 'east-west', 'e-w switch');

  if (isFilled(project)) site.name = stripPlaceholders(project);
  else if (title) site.name = title.replace(/^Platform Basis of Design\s*[—–-]\s*/i, '').trim();

  if (isFilled(siteHall)) {
    const parts = stripPlaceholders(siteHall).split(/\s*\/\s*/);
    const code = parts[0]?.trim() || '';
    if (/^[A-Za-z0-9][A-Za-z0-9._-]{1,24}$/.test(code)) {
      site.siteCode = code;
    }
  }
  if (!site.siteCode && site.name) {
    const guessed = guessSiteCodeFromName(site.name);
    if (guessed) {
      site.siteCode = guessed;
      warnings.push(`Inferred site code “${guessed}” from document title/name.`);
    }
  }

  if (isFilled(location)) site.location = stripPlaceholders(location);

  if (isFilled(gpuFamily)) {
    let fam = stripPlaceholders(gpuFamily);
    // "Blackwell Ultra B300" / "NVIDIA HGX B300 …" → prefer short family token
    const famMatch = fam.match(/\b(H100|H200|B200|B300|GB300|Vera Rubin)\b/i);
    if (famMatch) fam = famMatch[1];
    site.gpuFamily = fam;
  }

  const rail = parseRail(gpuRail) || parseRail(findField(fields, 'platform class'));
  if (rail) site.gpuRail = rail;

  const su = parseNumber(suCount);
  if (su != null) site.suCount = su;

  const mw = parsePowerMw(power);
  if (mw != null) site.powerBudgetMw = mw;

  const cool = parseCoolingMode(cooling ?? undefined);
  if (cool) site.coolingMode = cool;

  if (isFilled(coolant)) {
    const c = stripPlaceholders(coolant);
    const pg = c.match(/\b(PG\d+)\b/i);
    site.coolant = pg ? pg[1].toUpperCase() : c.split(/\s+/)[0];
  }

  const topo = parseCdu(cdu);
  if (topo) site.cduTopology = topo;

  const st = parseStatus(status);
  if (st) site.status = st;

  // Best-effort switch counts from "8 × …" style notes → leafCount
  const nsN = parseNumber(nsCount);
  if (nsN != null && /switch|leaf|count|×|x\b/i.test(nsCount || '')) {
    site.northSouth = {
      ...site.northSouth,
      leafCount: nsN,
      notes: nsCount || '',
    };
  }
  const ewN = parseNumber(ewCount);
  if (ewN != null && /switch|leaf|count|×|x\b|nic/i.test(ewCount || '')) {
    site.eastWest = {
      ...site.eastWest,
      leafCount: ewN,
      notes: ewCount || '',
    };
  }

  const attach = options.attachArtifact !== false;
  if (attach) {
    site.artifactBody = text;
    site.artifactFileName = options.fileName || site.artifactFileName || '';
  }

  const mapped = mappedCount(site, base);
  if (mapped === 0) {
    warnings.push(
      'No structured fields matched — full document attached as artifact; fill identity on the edit form.',
    );
    if (!site.name && options.fileName) {
      site.name = options.fileName.replace(/\.[^.]+$/, '');
    }
  } else if (!site.name || !site.siteCode || !site.location) {
    const missing = [
      !site.name && 'name',
      !site.siteCode && 'site code',
      !site.location && 'location',
    ].filter(Boolean);
    warnings.push(
      `Partial field mapping (${mapped} fields). Missing: ${missing.join(', ')}. Full text kept as artifact.`,
    );
  } else {
    warnings.push(
      `Mapped ${mapped} field(s) from document; full text attached as artifact for review.`,
    );
  }

  // Ensure register-required fields have something usable
  if (!site.name) site.name = options.fileName?.replace(/\.[^.]+$/, '') || 'Imported BoD';
  if (!site.siteCode) site.siteCode = 'TBD';
  if (!site.location) site.location = 'TBD';

  if (site.siteCode === 'TBD' || site.location === 'TBD') {
    warnings.push('Placeholder TBD used for missing required identity — edit after import.');
  }

  const platform = migrateSitePlatform({
    gpuFamily: site.gpuFamily,
    gpuRail: site.gpuRail,
    suCount: site.suCount,
    coolingMode: site.coolingMode,
    eastWest: site.eastWest,
  });
  site.gpuRail = platform.gpuRail;
  site.hgxNodeCount = platform.hgxNodeCount;
  site.nvl72RackCount = platform.nvl72RackCount;
  site.gpuCount = platform.gpuCount;
  site.gpuCountKept = platform.gpuCountKept;
  site.eastWestFabric = platform.eastWestFabric;
  site.racks = platform.racks;

  return {
    items: [
      {
        site,
        sourceSiteCode: site.siteCode !== 'TBD' ? site.siteCode : undefined,
      },
    ],
    warnings,
  };
}

/** Back-compat thin wrapper used by Register existing. */
export function scrapeIdentityFromMarkdown(md: string): {
  name?: string;
  siteCode?: string;
  location?: string;
  gpuFamily?: string;
} {
  const result = parseSiteBodFromDocument(md, {
    defaultTemplateId: 'tmpl-canonical',
    attachArtifact: false,
  });
  const s = result.items[0]?.site;
  if (!s) return {};
  return {
    name: s.name || undefined,
    siteCode: s.siteCode !== 'TBD' ? s.siteCode : undefined,
    location: s.location !== 'TBD' ? s.location : undefined,
    gpuFamily: s.gpuFamily || undefined,
  };
}

export type SiteBodFormFields = Omit<SiteBod, 'id' | 'createdAt' | 'updatedAt'>;
