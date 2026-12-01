/* ============================================================
   Web-LLM Service — local Qwen2.5-0.5B-Instruct
   All inference happens in the browser via WebGPU.
   ============================================================ */

import {
  CreateMLCEngine,
  type MLCEngine,
  type ChatCompletionMessageParam,
  type InitProgressReport,
} from '@mlc-ai/web-llm';

declare global {
  var __emohEngine: MLCEngine | null;
  var __emohEnginePromise: Promise<MLCEngine | null> | null;
  // true when running on the CPU (WASM) model instead of WebGPU
  var __useCloudFallback: boolean;
}

globalThis.__emohEngine = globalThis.__emohEngine || null;
globalThis.__emohEnginePromise = globalThis.__emohEnginePromise || null;
globalThis.__useCloudFallback = globalThis.__useCloudFallback || false;

type GpuAdapter = Awaited<ReturnType<NonNullable<Navigator['gpu']>['requestAdapter']>>;

async function getGpuAdapter(): Promise<GpuAdapter> {
  try {
    return navigator.gpu ? await navigator.gpu.requestAdapter() : null;
  } catch {
    return null;
  }
}

function modelIdFor(adapter: GpuAdapter): string {
  const hasF16 = !!adapter && adapter.features.has('shader-f16');
  return hasF16 ? 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC' : 'Qwen2.5-0.5B-Instruct-q4f32_1-MLC';
}

export async function getModelId(): Promise<string> {
  return modelIdFor(await getGpuAdapter());
}

/** Which engine is answering: GPU, CPU, or nothing loaded yet. */
export function getLLMBackend(): 'webgpu' | 'wasm' | null {
  if (globalThis.__emohEngine) return 'webgpu';
  return globalThis.__useCloudFallback ? 'wasm' : null;
}

// Download problems are retryable, so they must not be mistaken for "this device has no WebGPU".
function isDownloadError(err: unknown): boolean {
  return !navigator.onLine || /network|failed to fetch|load failed|quota/i.test(String(err));
}

/**
 * Initialize the LLM engine.
 * Uses WebGPU when the device has it, otherwise downloads the CPU (WASM) model.
 * The progress callback fires as model files download.
 */
export async function initLLM(
  onProgress?: (report: InitProgressReport) => void
): Promise<void> {
  if (isLLMReady()) return;

  if (globalThis.__emohEnginePromise) {
    await globalThis.__emohEnginePromise;
    return;
  }

  globalThis.__emohEnginePromise = (async () => {
    try {
      const adapter = await getGpuAdapter();
      if (adapter) {
        try {
          const engine = await CreateMLCEngine(modelIdFor(adapter), {
            initProgressCallback: onProgress
          }, {
            context_window_size: 2048
          });
          globalThis.__emohEngine = engine;
          return engine;
        } catch (err) {
          if (isDownloadError(err)) throw err;
          console.warn('WebGPU engine failed. Falling back to the local CPU model.', err);
        }
      }

      await initWasmModel(onProgress);
      globalThis.__useCloudFallback = true;
      return null;
    } finally {
      globalThis.__emohEnginePromise = null;
    }
  })();

  await globalThis.__emohEnginePromise;
}

export async function unloadLLM() {
  if (globalThis.__emohEngine) {
    try {
      globalThis.__emohEngine.unload();
    } catch(e) {}
    globalThis.__emohEngine = null;
  }
}

/**
 * Check if the LLM engine is ready.
 */
export function isLLMReady(): boolean {
  return globalThis.__emohEngine !== null || globalThis.__useCloudFallback;
}

/**
 * Send a chat completion request to the local LLM.
 * Returns the full response text.
 *
 * @param systemPrompt - The dynamically built system prompt
 * @param userMessage  - The user's current message
 * @param onChunk      - Optional callback for streaming tokens
 */
export async function chatCompletion(
  systemPrompt: string,
  userMessage: string,
  onChunk?: (partialText: string) => void
): Promise<string> {
  if (globalThis.__useCloudFallback) {
    return freeChatCompletion(systemPrompt, userMessage, onChunk);
  }

  if (!globalThis.__emohEngine) {
    throw new Error('LLM engine not initialized. Call initLLM() first.');
  }

  const messages: ChatCompletionMessageParam[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userMessage },
  ];

  // Use streaming for real-time display
  if (onChunk) {
    let fullText = '';
    const stream = await globalThis.__emohEngine.chat.completions.create({
      messages,
      stream: true,
      max_tokens: 200,
      temperature: 0.7,
      top_p: 0.9,
    });

    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta?.content || '';
      fullText += delta;
      onChunk(fullText);
    }

    return fullText;
  }

  // Non-streaming fallback
  const response = await globalThis.__emohEngine.chat.completions.create({
    messages,
    max_tokens: 200,
    temperature: 0.7,
    top_p: 0.9,
  });

  return response.choices[0]?.message?.content || '';
}

/**
 * Generate a structured memory extraction from the conversation.
 * Returns JSON with { summary, mood, themes }.
 */
export async function extractMemory(
  userText: string,
  emohReply: string
): Promise<string> {
  if (globalThis.__useCloudFallback) {
    return freeExtractMemory(userText, emohReply);
  }

  if (!globalThis.__emohEngine) {
    throw new Error('LLM engine not initialized.');
  }

  const messages: ChatCompletionMessageParam[] = [
    {
      role: 'system',
      content: `You are a journal analysis assistant. Given a user's message and a buddy's reply, extract structured data.
Respond with ONLY valid JSON in this exact format:
{"summary": "one sentence summary of what the user shared", "mood": "one of: happy, sad, anxious, calm, angry, neutral", "themes": ["theme1", "theme2"]}
Do not include any other text.`,
    },
    {
      role: 'user',
      content: `User said: "${userText}"\nBuddy replied: "${emohReply}"`,
    },
  ];

  const response = await globalThis.__emohEngine.chat.completions.create({
    messages,
    max_tokens: 150,
    temperature: 0.3,
  });

  return response.choices[0]?.message?.content || '{}';
}

/* ============================================================
   100% Local CPU Fallback (WASM) 
   Used when WebGPU is not available (e.g. some Windows PCs).
   Downloaded during initLLM() so it also works offline afterwards.
   ============================================================ */

import { pipeline } from '@huggingface/transformers';

let wasmTextGen: any = null;
let wasmTextGenPromise: Promise<any> | null = null;

async function initWasmModel(onProgress?: (report: InitProgressReport) => void) {
  if (wasmTextGen) return;
  if (!wasmTextGenPromise) {
    const started = Date.now();
    wasmTextGenPromise = pipeline('text-generation', 'Xenova/Qwen1.5-0.5B-Chat', {
      device: 'wasm',
      progress_callback: (x: any) => {
        // Only the weights file is big enough to be worth reporting
        if (onProgress && x.status === 'progress' && String(x.file).endsWith('.onnx')) {
          onProgress({
            text: 'Downloading CPU model',
            progress: x.progress / 100,
            timeElapsed: (Date.now() - started) / 1000,
          });
        }
      },
    }).catch((err) => {
      wasmTextGenPromise = null;
      throw err;
    });
  }
  wasmTextGen = await wasmTextGenPromise;
}

async function freeChatCompletion(
  systemPrompt: string,
  userMessage: string,
  onChunk?: (partialText: string) => void
): Promise<string> {
  await initWasmModel();
  
  
  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userMessage }
  ];
  
  const text = wasmTextGen.tokenizer.apply_chat_template(messages, { tokenize: false, add_generation_prompt: true });
  
  const out = await wasmTextGen(text, { 
    max_new_tokens: 150, 
    temperature: 0.7, 
    do_sample: true,
    return_full_text: false 
  });
  
  let generated = out[0].generated_text.replace(/<\|im_end\|>/g, '').trim();
  
  if (onChunk) onChunk(generated);
  return generated;
}

async function freeExtractMemory(userText: string, emohReply: string): Promise<string> {
  await initWasmModel();
  
  const messages = [
    { role: 'system', content: "Extract data as JSON: {\"summary\": \"...\", \"mood\": \"happy\", \"themes\": [\"x\"]}" },
    { role: 'user', content: `User: "${userText}"\nBuddy: "${emohReply}"` }
  ];
  
  const text = wasmTextGen.tokenizer.apply_chat_template(messages, { tokenize: false, add_generation_prompt: true });
  const out = await wasmTextGen(text, { 
    max_new_tokens: 100, 
    temperature: 0.1,
    return_full_text: false 
  });
  
  let generated = out[0].generated_text.replace(/<\|im_end\|>/g, '').trim();
  
  const jsonMatch = generated.match(/\{[\s\S]*\}/);
  return jsonMatch ? jsonMatch[0] : '{}';
}
