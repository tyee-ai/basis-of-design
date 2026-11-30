type MammothResult = { value: string; messages: Array<{ message: string }> };

type MammothInput = { arrayBuffer: ArrayBuffer } | { buffer: Uint8Array };

type MammothModule = {
  convertToMarkdown: (input: MammothInput) => Promise<MammothResult>;
  extractRawText: (input: MammothInput) => Promise<MammothResult>;
};

async function loadMammoth(): Promise<MammothModule> {
  const mod = await import('mammoth');
  return (mod.default ?? mod) as unknown as MammothModule;
}

function mammothInput(arrayBuffer: ArrayBuffer): MammothInput {
  // Node mammoth prefers a Buffer-like Uint8Array; browsers use ArrayBuffer.
  const BufferCtor = (globalThis as { Buffer?: { from: (ab: ArrayBuffer) => Uint8Array } })
    .Buffer;
  if (BufferCtor) {
    return { buffer: BufferCtor.from(arrayBuffer) };
  }
  return { arrayBuffer };
}

/** Convert a .docx ArrayBuffer to markdown (best-effort via mammoth). */
export async function docxToMarkdown(arrayBuffer: ArrayBuffer): Promise<{
  markdown: string;
  messages: string[];
}> {
  const mammoth = await loadMammoth();
  const result = await mammoth.convertToMarkdown(mammothInput(arrayBuffer));
  const messages = (result.messages ?? [])
    .map((m) => m.message)
    .filter(Boolean);
  return {
    markdown: result.value?.trim() || '',
    messages,
  };
}

/** Plain-text fallback if markdown conversion is empty. */
export async function docxToPlainText(arrayBuffer: ArrayBuffer): Promise<string> {
  const mammoth = await loadMammoth();
  const result = await mammoth.extractRawText(mammothInput(arrayBuffer));
  return result.value?.trim() || '';
}
